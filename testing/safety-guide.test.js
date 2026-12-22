'use strict';
// Safety & control features (Freefall/Dive-Makeup/Qwen-4 inspired):
// (1) Esc×2 emergency kill switch — content.js + sidepanel.js send
//     AUTO_EXECUTE_STOP {reason:'esc_kill'}, background cancels gestures and
//     broadcasts a STOPPED step;
// (2) verify-before-done gate in runOneCallStep — a `done` with zero verified
//     progress triggers exactly ONE re-decide with full page text (escalation
//     model when configured); already-verified progress accepts done at once;
//     the ocDoneVerified flag makes looping impossible;
// (3) Guide / dry-run mode — settings.dryRun (DRY toggle) highlights click/
//     fill/select targets with the neon hand-drawn overlay instead of
//     executing and stops the run cleanly (stopReason 'dry_run').
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

const root = path.join(__dirname, '..');
const contentSrc = fs.readFileSync(path.join(root, 'src', 'content.js'), 'utf8');
const sidepanelSrc = fs.readFileSync(path.join(root, 'src', 'sidepanel.js'), 'utf8');
const html = fs.readFileSync(path.join(root, 'src', 'sidepanel.html'), 'utf8');
const css = fs.readFileSync(path.join(root, 'src', 'style.css'), 'utf8');
const code = fs.readFileSync(path.join(root, 'src', 'background.js'), 'utf8');

// ── Static wiring ──────────────────────────────────────────────────────────

test('content.js: double-Esc kill switch sends esc_kill (capture, 500ms, resets tracker)', () => {
  assert.match(contentSrc, /AUTO_EXECUTE_STOP/, 'sends the stop message');
  assert.match(contentSrc, /'esc_kill'/, 'carries the esc_kill reason');
  assert.match(contentSrc, /e\.key !== 'Escape'/, 'filters to Escape presses');
  assert.match(contentSrc, /now - lastEscAt <= 500/, 'double-tap window is 500ms');
  assert.match(contentSrc, /lastEscAt = 0/, 'resets the tracker after a kill');
  assert.match(contentSrc, /window\.addEventListener\('keydown'[\s\S]*?,\s*true\s*\);/,
    'capture-phase listener on window');
});

test('sidepanel.js: double-Esc kill switch stops the run and marks the panel', () => {
  assert.match(sidepanelSrc, /AUTO_EXECUTE_STOP/, 'sends the stop message');
  assert.match(sidepanelSrc, /'esc_kill'/, 'carries the esc_kill reason');
  assert.match(sidepanelSrc, /⏹ STOPPED \(Esc×2\)/, 'updates the status line');
  assert.match(sidepanelSrc, /document\.addEventListener\('keydown'[\s\S]*?,\s*true\s*\);/,
    'capture-phase listener on document');
});

test('background.js: esc_kill stop cancels gestures and broadcasts the STOPPED step', () => {
  assert.match(code, /reason === 'esc_kill'/, 'inspects the stop reason');
  assert.match(code, /operation: 'STOPPED'/, 'broadcasts a STOPPED step');
  assert.match(code, /⏹ Stopped by Esc×2/, 'with the kill-switch explanation');
  // gestures are cancelled on every stop path (P0.3) — incl. esc_kill
  assert.match(code, /cancelActiveGestures\(t, 'stopped'\)/, 'stop path cancels gestures');
});

test('sidepanel.html + style.css: DRY toggle sits next to AUTO, Brutalist styling', () => {
  assert.match(html, /id="btn-dry-toggle"/, 'button present');
  assert.match(html, /title="Guide \/ Dry-Run mode: highlight targets without clicking"/, 'title text');
  const autoPos = html.indexOf('id="btn-auto"');
  const dryPos = html.indexOf('id="btn-dry-toggle"');
  assert.ok(dryPos > autoPos, 'DRY sits right after AUTO in the header');
  assert.match(html, /<button id="btn-dry-toggle"[^>]*>DRY<\/button>/, 'label is DRY');
  for (const rule of ['#btn-dry-toggle {', '#btn-dry-toggle:hover {', '#btn-dry-toggle.on {']) {
    assert.match(css, new RegExp(rule.replace(/[{}]/g, m => '\\' + m).replace(/\s+/g, '\\s+')),
      `style.css carries ${rule}`);
  }
});

test('background.js: dryRun persists in settings (default false)', () => {
  assert.match(code, /dryRun: false/, 'settings default dryRun: false');
});

test('background.js: both auto-execution paths carry the dry-run GUIDE guard', () => {
  const branches = [...code.matchAll(/DRY-RUN: would \$\{[^}]+\} "/g)];
  assert.equal(branches.length, 2, 'one-call batch loop + System One execute path');
  assert.match(code, /state\.stopReason = 'dry_run'/, 'clean dry_run stop');
});

// ── runOneCallStep behavior (vm harness, real modules) ─────────────────────

// Mutable chrome.storage.local backing store — tests seed jev_settings
const store = {};
const sentMessages = []; // chrome.runtime.sendMessage recordings
const L = { addListener() {} };
const ctx = {
  console,
  // no-op timers: background.js starts its MCP poll loop on load — real
  // timers would keep the node:test process alive forever (waitForPageLoad
  // resolves instantly: the tabs.get stub reports status 'complete')
  setTimeout: () => 0, setInterval: () => 0, clearTimeout() {}, clearInterval() {},
  AbortSignal,
  crypto: { randomUUID: () => 'x' },
  importScripts(...files) {
    for (const f of files) {
      vm.runInContext(fs.readFileSync(path.join(root, 'src', f), 'utf8'), ctx, { filename: f });
    }
  },
  chrome: {
    runtime: {
      onMessage: L, onInstalled: L, onStartup: L, getURL: p => p, id: 'test',
      sendMessage: (msg) => { sentMessages.push(msg); return Promise.resolve({ success: true }); }
    },
    storage: {
      local: {
        get: async (k) => (k in store ? { [k]: store[k] } : {}),
        set: async (obj) => Object.assign(store, obj)
      }
    },
    tabs: {
      get: async () => ({ id: 1, url: 'https://example.com/form', title: 'Example', status: 'complete' }),
      query: async () => [], onUpdated: L, onRemoved: L, onActivated: L,
      group: async () => {}, create: async () => ({}), update: async () => ({})
    },
    scripting: { executeScript: async () => ({}) },
    alarms: { create() {}, onAlarm: L },
    sidePanel: { setOptions() {}, setPanelBehavior: () => ({ catch() {} }), open: async () => {} },
    action: { setBadgeText() {}, setBadgeBackgroundColor() {}, onClicked: L },
    tabGroups: { update: async () => {}, query: async () => [] },
    commands: { onCommand: L },
    webNavigation: { onCommitted: L },
    contextMenus: { create() {}, onClicked: L }
  },
  fetch: async () => ({ ok: true, status: 200, json: async () => ({}) })
};
vm.createContext(ctx);
vm.runInContext(code, ctx, { filename: 'background.js' });
vm.runInContext('globalThis.__x = { runOneCallStep, Storage, isQuestionGoal };', ctx);
const X = ctx.__x;

function seedSettings(patch = {}) {
  store.jev_settings = { llmProvider: 'zai', model: 'glm-4-flash', escalationModel: '', dryRun: false, ...patch };
}

function makeDom() {
  return {
    url: 'https://example.com/form',
    title: 'Example Form',
    text: 'Example page text with a form and a submit button.',
    h: 800,
    guards: {},
    actions: [
      { node: 7, kind: 'click', role: 'button', label: 'Submit order', id: 'e7', rect: { x: 100, y: 200, w: 120, h: 36 } },
      { node: 9, kind: 'fill', role: 'textbox', label: 'Email', id: 'e9', value: '', rect: { x: 100, y: 100, w: 220, h: 28 } }
    ]
  };
}

function makeState(patch = {}) {
  return {
    running: true, tabId: 1, goal: 'Submit the order form',
    step: 1, maxSteps: 20, history: [],
    ...patch
  };
}

function makeStepCtx(patch = {}) {
  return { settings: null, skillContext: undefined, subtasks: [], subtaskIndex: 0, ...patch };
}

// Scripted chat model: replies queue + per-call recordings (messages, settings.model)
function scriptModel(replies) {
  const calls = [];
  ctx.callZaiAPI = async (messages, settings) => {
    calls.push({ messages, model: settings && settings.model });
    if (!replies.length) throw new Error('no scripted reply left — unexpected extra call');
    return { content: replies.shift() };
  };
  return calls;
}

const executeCalls = [];
ctx.executeActionOnTab = async (tabId, action) => {
  executeCalls.push({ tabId, action });
  return { success: true, verified: true };
};

test('verify gate: unverified done triggers exactly one re-check with full text + escalation model', async () => {
  seedSettings({ escalationModel: 'glm-4.6' });
  const calls = scriptModel(['done', 'click 7']);
  const state = makeState();
  const res = await X.runOneCallStep(state, makeDom(), makeStepCtx());
  assert.equal(calls.length, 2, 'one decision + one verify re-check (no more)');
  assert.match(calls[0].messages[1].content, /PAGE TEXT: \(hidden this turn/,
    'first decision hides the page text');
  assert.equal(calls[0].model, 'glm-4-flash', 'first decision uses the run model');
  assert.match(calls[1].messages[1].content, /PAGE TEXT:\s*\nExample page text with a form/,
    're-check carries the full page text');
  assert.equal(calls[1].model, 'glm-4.6', 're-check runs on the escalation model');
  assert.equal(state.ocDoneVerified, true, 'gate flag set — max 1 re-check');
  assert.equal(state.stopReason, undefined, 'run did not stop');
  assert.equal(res.directive, 'continue', 're-check actions execute, loop continues');
  const click = executeCalls.find(c => c.action.kind === 'click');
  assert.ok(click, 'the re-checked action was really executed');
  assert.equal(click.action.node, 7);
  const entry = state.history.find(h => h.operation === 'CLICK');
  assert.ok(entry && entry.executed === true && entry.verified === true,
    'executed step records verified=true');
  // the STOPPED/GUIDE channels stayed quiet — this was a normal action step
  assert.equal(sentMessages.filter(m => m.operation === 'GUIDE').length, 0);
});

test('verify gate: already-verified progress accepts done immediately (no re-check)', async () => {
  seedSettings({ escalationModel: 'glm-4.6' });
  const calls = scriptModel(['done']);
  const state = makeState({
    history: [{ step: 1, operation: 'CLICK', executed: true, pageChanged: true, target: 'e7' }]
  });
  const res = await X.runOneCallStep(state, makeDom(), makeStepCtx());
  assert.equal(calls.length, 1, 'single decision — done accepted as-is');
  assert.equal(state.ocDoneVerified, undefined, 'gate never ran');
  assert.equal(state.stopReason, 'done');
  assert.equal(res.directive, 'break');
  const doneEntry = state.history.at(-1);
  assert.equal(doneEntry.operation, 'DONE');
  assert.equal(doneEntry.done, true);
});

test('verify gate: re-check confirming done is accepted — max 1 re-check, no loop', async () => {
  seedSettings();
  const calls = scriptModel(['done', 'done']);
  const state = makeState({
    // executed step with neither verified nor pageChanged progress
    history: [{ step: 1, operation: 'CLICK', executed: true, pageChanged: false, target: 'e7' }]
  });
  const res = await X.runOneCallStep(state, makeDom(), makeStepCtx());
  assert.equal(calls.length, 2, 'decision + exactly one re-check — never three');
  assert.equal(state.ocDoneVerified, true);
  assert.equal(state.stopReason, 'done', 'confirmed done is accepted');
  assert.equal(res.directive, 'break');
});

test('verify gate: question goals are read-only and exempt', async () => {
  seedSettings();
  assert.equal(X.isQuestionGoal('Какая погода в Вене?'), true, 'QUESTION_RE fixture sanity');
  const calls = scriptModel(['done']);
  const state = makeState({ goal: 'Какая погода в Вене?' });
  const res = await X.runOneCallStep(state, makeDom(), makeStepCtx());
  assert.equal(calls.length, 1, 'no re-check for a question goal');
  assert.equal(state.stopReason, 'done');
  assert.equal(res.directive, 'break');
});

test('verify gate: done right after a read/see re-decide is accepted (step already saw full text)', async () => {
  seedSettings();
  const calls = scriptModel(['read', 'done']);
  const state = makeState();
  const res = await X.runOneCallStep(state, makeDom(), makeStepCtx());
  assert.equal(calls.length, 2, 'read re-decide + done — no third call: the step already decided on full text');
  assert.equal(state.ocDoneVerified, undefined, 'gate did not run this step');
  assert.equal(state.stopReason, 'done');
  assert.equal(res.directive, 'break');
});

test('dry-run: settings.dryRun highlights the click target instead of executing, stops cleanly', async () => {
  seedSettings({ dryRun: true });
  scriptModel(['click 7']);
  executeCalls.length = 0;
  sentMessages.length = 0;
  const state = makeState();
  const res = await X.runOneCallStep(state, makeDom(), makeStepCtx());
  assert.equal(res.directive, 'break', 'run stops on the first would-be action');
  assert.equal(state.stopReason, 'dry_run', 'clean dry_run stop reason');
  assert.equal(executeCalls.length, 1, 'exactly one execute call — the highlight');
  const hint = executeCalls[0].action;
  assert.equal(hint.kind, 'hint', 'VIS-01 hint highlight, not the click');
  assert.equal(hint.target.x, 100);
  assert.equal(hint.target.y, 200);
  assert.equal(hint.target.width, 120, 'rect from the snapshot element (w)');
  assert.equal(hint.target.height, 36, 'rect from the snapshot element (h)');
  assert.equal(hint.frame, true);
  assert.equal(hint.style, 'handdrawn');
  assert.equal(executeCalls.filter(c => c.action.kind === 'click').length, 0,
    'the click itself never executed');
  const guide = state.history.at(-1);
  assert.equal(guide.operation, 'GUIDE');
  assert.equal(guide.explanation, 'DRY-RUN: would click "Submit order"');
  assert.equal(guide.done, true);
  const broadcast = sentMessages.find(m => m.type === 'AUTO_EXECUTE_STEP' && m.operation === 'GUIDE');
  assert.ok(broadcast, 'AUTO_EXECUTE_STEP GUIDE broadcast reached the panel');
  assert.equal(broadcast.explanation, 'DRY-RUN: would click "Submit order"');
});

test('dry-run: state.dryRun highlights a fill target too (no fill executed)', async () => {
  seedSettings({ dryRun: false });
  scriptModel(['type 9 "user@example.com"']);
  executeCalls.length = 0;
  sentMessages.length = 0;
  const state = makeState({ dryRun: true }); // run-level override
  const res = await X.runOneCallStep(state, makeDom(), makeStepCtx());
  assert.equal(res.directive, 'break');
  assert.equal(state.stopReason, 'dry_run');
  const hint = executeCalls[0].action;
  assert.equal(hint.kind, 'hint');
  assert.equal(hint.target.x, 100);
  assert.equal(hint.target.y, 100);
  assert.equal(hint.target.width, 220, 'fill element rect (w)');
  assert.equal(hint.target.height, 28, 'fill element rect (h)');
  const guide = state.history.at(-1);
  assert.equal(guide.operation, 'GUIDE');
  assert.equal(guide.explanation, 'DRY-RUN: would fill "Email"');
  assert.equal(executeCalls.filter(c => c.action.kind === 'fill').length, 0,
    'the fill never executed');
});

test('dry-run off: decisions execute normally (no GUIDE step, no hint)', async () => {
  seedSettings({ dryRun: false });
  scriptModel(['click 7']);
  executeCalls.length = 0;
  sentMessages.length = 0;
  const state = makeState();
  const res = await X.runOneCallStep(state, makeDom(), makeStepCtx());
  assert.equal(res.directive, 'continue');
  assert.equal(state.stopReason, undefined);
  const click = executeCalls.find(c => c.action.kind === 'click');
  assert.ok(click, 'normal click executed');
  assert.equal(executeCalls.filter(c => c.action.kind === 'hint').length, 0, 'no highlight');
  assert.equal(sentMessages.filter(m => m.operation === 'GUIDE').length, 0, 'no GUIDE broadcast');
  assert.equal(state.history.at(-1).operation, 'CLICK');
});

test('oscillation guard: no-action done stages never fake a page-state loop', async () => {
  // Three consecutive +done subtask stages on an UNCHANGED page. v0.3.3 fed
  // them to the A,B,A state-key detector and stopped the run with a false
  // «oscillation» before the final done could answer (Skool Discovery).
  seedSettings();
  const calls = scriptModel(['done', 'done', 'done', 'done']);
  executeCalls.length = 0;
  const state = makeState({ goal: 'Collect the group names from the Discovery page' });
  const stepCtx = makeStepCtx({
    subtasks: ['open the Discovery page', 'read the group list', 'compose the answer'],
    subtaskIndex: 0
  });

  const r1 = await X.runOneCallStep(state, makeDom(), stepCtx);
  assert.equal(r1.directive, 'continue', 'stage 1/3 done → next stage');
  assert.equal(stepCtx.subtaskIndex, 1);

  const r2 = await X.runOneCallStep(state, makeDom(), stepCtx);
  assert.equal(r2.directive, 'continue', 'stage 2/3 done → next stage');
  assert.equal(stepCtx.subtaskIndex, 2);

  const r3 = await X.runOneCallStep(state, makeDom(), stepCtx);
  assert.equal(r3.directive, 'break', 'final stage done ends the run');
  assert.equal(state.stopReason, 'done', 'clean done — NOT oscillation');
  assert.ok(!state.stateKeyHistory || state.stateKeyHistory.length === 0,
    'no-action stages never feed the state-key loop detector');
  assert.equal(executeCalls.length, 0, 'done stages execute nothing');
  assert.equal(calls.length, 4, 'decision + one verify re-check on stage 1, one decision per later stage');
});
