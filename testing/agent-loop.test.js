'use strict';
// JevAgentLoop one-call agent engine:
//   (1) pure module — compact prompt build + strict response validation
//   (2) background wiring — resolveAgentEngine routing + runOneCallStep
//       (batch execution guards: verified=false, navigation, oscillation,
//       repeated action, Google search contract, stop/budget)
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

const AL = require('../src/core/jev-agent-loop.js');

// Shared DOM fixture — snapshot shape as jev-snapshot.js produces it
function makeDom() {
  return {
    url: 'https://example.com/form',
    title: 'Contact',
    h: 800,
    text: 'Contact form\nEmail address\nFull name\nNewsletter signup',
    scroll: { y: 0, height: 900 },
    actions: [
      { id: 'e1', node: 12, kind: 'fill', role: 'textbox', label: 'Email', value: 'old@mail' },
      { id: 'e2', node: 13, kind: 'fill', role: 'textbox', label: 'Full name', value: '' },
      { id: 'e3', node: 14, kind: 'click', role: 'button', label: 'Subscribe' },
      { id: 'e4', node: 15, kind: 'select', role: 'combobox', label: 'Plan → Pro', value: 'pro', current_value: 'Free' },
      { id: 'e5', node: 15, kind: 'select', role: 'combobox', label: 'Plan → Enterprise', value: 'enterprise', current_value: 'Free' },
      { id: 'e6', node: 16, kind: 'click', role: 'link', label: 'About us' }
    ],
    page_key: [1, 'https://example.com/form', 0, 0, 1200, 800, 'k'],
    guards: {}
  };
}

// ── buildOneCallMessages ──

test('buildOneCallMessages: system + user pair with strict JSON contract', () => {
  const msgs = AL.buildOneCallMessages({ goal: 'подписаться на рассылку', dom: makeDom() });
  assert.equal(msgs.length, 2);
  assert.equal(msgs[0].role, 'system');
  assert.equal(msgs[1].role, 'user');
  assert.match(msgs[0].content, /STRICT JSON/);
  assert.match(msgs[0].content, /"actions":\[/);
  assert.match(msgs[0].content, /1 to 4 sequential steps/);
  assert.match(msgs[1].content, /GOAL: подписаться на рассылку/);
  assert.match(msgs[1].content, /URL: https:\/\/example\.com\/form/);
  assert.match(msgs[1].content, /PAGE TEXT:/);
  assert.match(msgs[1].content, /ELEMENTS:/);
  assert.match(msgs[1].content, /STATE: scroll y=0 page_height=900 viewport=800 more_below=true/);
});

test('buildOneCallMessages: element lines use [node] role "label" (val=…) format', () => {
  const msgs = AL.buildOneCallMessages({ goal: 'x', dom: makeDom() });
  const user = msgs[1].content;
  assert.match(user, /\[12\] textbox "Email" \(val=old@mail\)/, 'fill keeps current value');
  assert.match(user, /\[14\] button "Subscribe"/, 'click without value has no meta');
  assert.match(user, /\[15\] combobox "Plan → Pro" \(val=Free, options=pro\|enterprise\)/, 'select lists current + option values');
});

test('buildOneCallMessages: skills, site hints, selected region, osc warning', () => {
  const msgs = AL.buildOneCallMessages({
    goal: 'buy stuff',
    dom: makeDom(),
    skills: { ids: ['youtube-comments'], hints: ['Use the JSON endpoint recipe.'], checks: [] },
    siteHints: ['Google hints: use the search box first.'],
    selectedRegion: { bbox: { x: 10, y: 20, w: 300, h: 40 }, elements: [{ tag: 'button', label: 'Subscribe' }], text: 'Newsletter signup' },
    oscWarn: true
  });
  const user = msgs[1].content;
  assert.match(user, /SKILLS:\nactive: youtube-comments\nUse the JSON endpoint recipe\./);
  assert.match(user, /SITE HINTS:\nGoogle hints: use the search box first\./);
  assert.match(user, /SELECTED REGION:\nbbox: x=10 y=20 w=300 h=40/);
  assert.match(user, /elements: button "Subscribe"/);
  assert.match(user, /text: Newsletter signup/);
  assert.match(user, /OSCILLATION WARNING/);
  // Clean build carries none of the optional blocks
  const clean = AL.buildOneCallMessages({ goal: 'x', dom: makeDom() })[1].content;
  assert.ok(!clean.includes('SKILLS:'), 'no skills block when absent');
  assert.ok(!clean.includes('SELECTED REGION:'), 'no region block when absent');
  assert.ok(!clean.includes('OSCILLATION WARNING'), 'no warning when absent');
});

test('buildOneCallMessages: recent steps carry executed/actual/verified post-effects', () => {
  const msgs = AL.buildOneCallMessages({
    goal: 'x',
    dom: makeDom(),
    history: [
      { role: 'user', content: 'skipped — chat shape' },
      { step: 1, operation: 'TYPE_TEXT', target: 'e1', executed: true, pageChanged: false, value: 'typed', actualValue: 'typed', error: null },
      { step: 2, operation: 'CLICK', target: 'e3', executed: false, error: 'Element not found', verified: false }
    ]
  });
  const lines = msgs[1].content.split('\n').filter(l => l.startsWith('step='));
  assert.equal(lines.length, 2, 'chat-shaped entries skipped, last 5 steps kept');
  assert.match(lines[0], /step=1 TYPE_TEXT target=e1 executed=true changed=false value=typed actual=typed/);
  assert.match(lines[1], /step=2 CLICK target=e3 executed=false verified=false error=Element not found/);
});

// ── parseOneCallResponse ──

test('parseOneCallResponse: single click action validates against dom', () => {
  const r = AL.parseOneCallResponse(
    JSON.stringify({ thought: 'click subscribe', actions: [{ kind: 'click', node: 14 }], done: false, blocked: false, answer: null }),
    makeDom()
  );
  assert.deepEqual(r, { thought: 'click subscribe', actions: [{ kind: 'click', node: 14 }], done: false, blocked: false, answer: null });
});

test('parseOneCallResponse: batch of 3 (fill + fill + click) passes with submit flags', () => {
  const r = AL.parseOneCallResponse(
    JSON.stringify({
      thought: 'fill form and submit',
      actions: [
        { kind: 'fill', node: 12, value: 'a@b.c', submit: false },
        { kind: 'fill', node: 13, value: 'Oleg', submit: false },
        { kind: 'click', node: 14 }
      ],
      done: false, blocked: false, answer: null
    }),
    makeDom()
  );
  assert.ok(r, 'batch parses');
  assert.equal(r.actions.length, 3);
  assert.deepEqual(r.actions.map(a => a.kind), ['fill', 'fill', 'click']);
  assert.equal(r.actions[0].submit, false);
  assert.equal(r.actions[1].submit, false);
  assert.equal(r.actions[2].node, 14);
});

test('parseOneCallResponse: fenced JSON and embedded JSON salvage', () => {
  const obj = { thought: 't', actions: [{ kind: 'click', node: 14 }], done: false, blocked: false, answer: null };
  const fenced = AL.parseOneCallResponse('```json\n' + JSON.stringify(obj) + '\n```', makeDom());
  assert.ok(fenced, 'fences stripped');
  const embedded = AL.parseOneCallResponse('Sure! Here is my plan:\n' + JSON.stringify(obj) + '\nHope that helps.', makeDom());
  assert.ok(embedded, 'embedded object salvaged');
});

test('parseOneCallResponse: fill defaults submit=true, scroll/key are nodeless', () => {
  const r = AL.parseOneCallResponse(
    JSON.stringify({ thought: '', actions: [
      { kind: 'fill', node: 12, value: 'x' },
      { kind: 'scroll' },
      { kind: 'scroll', delta: 300 },
      { kind: 'key', key: 'ArrowUp' }
    ], done: false, blocked: false }),
    makeDom()
  );
  assert.ok(r);
  assert.equal(r.actions[0].submit, true, 'auto-Enter contract preserved on omission');
  assert.deepEqual(r.actions[1], { kind: 'scroll', node: null, delta: null });
  assert.deepEqual(r.actions[2], { kind: 'scroll', node: null, delta: 300 });
  assert.deepEqual(r.actions[3], { kind: 'key', node: null, key: 'ArrowUp' });
});

test('parseOneCallResponse: select value must match a listed option', () => {
  const ok = AL.parseOneCallResponse(
    JSON.stringify({ thought: '', actions: [{ kind: 'select', node: 15, value: 'pro' }], done: false, blocked: false }),
    makeDom()
  );
  assert.ok(ok, 'valid option value accepted');
  const bad = AL.parseOneCallResponse(
    JSON.stringify({ thought: '', actions: [{ kind: 'select', node: 15, value: 'not-an-option' }], done: false, blocked: false }),
    makeDom()
  );
  assert.equal(bad, null, 'invented option value → null');
});

test('parseOneCallResponse: rejects unknown nodes, kinds, values, oversized batches', () => {
  const D = makeDom();
  assert.equal(AL.parseOneCallResponse(JSON.stringify({ thought: '', actions: [{ kind: 'click', node: 999 }] }), D), null, 'nonexistent node');
  assert.equal(AL.parseOneCallResponse(JSON.stringify({ thought: '', actions: [{ kind: 'fill', node: 14, value: 'x' }] }), D), null, 'fill on click-only element');
  assert.equal(AL.parseOneCallResponse(JSON.stringify({ thought: '', actions: [{ kind: 'fill', node: 12 }] }), D), null, 'fill without string value');
  assert.equal(AL.parseOneCallResponse(JSON.stringify({ thought: '', actions: [{ kind: 'fill', node: 12, value: 42 }] }), D), null, 'non-string value');
  assert.equal(AL.parseOneCallResponse(JSON.stringify({ thought: '', actions: [{ kind: 'drag', node: 14 }] }), D), null, 'unknown kind');
  assert.equal(AL.parseOneCallResponse(JSON.stringify({ thought: '', actions: [{ kind: 'key', key: '!!!' }] }), D), null, 'invalid key name');
  assert.equal(AL.parseOneCallResponse(JSON.stringify({ thought: '', actions: [{ kind: 'click', node: 'e14' }] }), D), null, 'non-integer node');
  const five = { thought: '', actions: [{ kind: 'click', node: 14 }, { kind: 'click', node: 16 }, { kind: 'scroll' }, { kind: 'key', key: 'Enter' }, { kind: 'click', node: 14 }] };
  assert.equal(AL.parseOneCallResponse(JSON.stringify(five), D), null, 'batch > 4 rejected');
});

test('parseOneCallResponse: done/blocked without actions, invalid JSON → null', () => {
  const D = makeDom();
  const done = AL.parseOneCallResponse(JSON.stringify({ thought: 'all done', actions: [], done: true, blocked: false, answer: '42 EUR' }), D);
  assert.deepEqual(done, { thought: 'all done', actions: [], done: true, blocked: false, answer: '42 EUR' });
  const blocked = AL.parseOneCallResponse(JSON.stringify({ thought: 'stuck', actions: [], done: false, blocked: true, answer: null }), D);
  assert.equal(blocked.blocked, true);
  // neither actions nor done/blocked → invalid
  assert.equal(AL.parseOneCallResponse(JSON.stringify({ thought: '', actions: [], done: false, blocked: false }), D), null);
  assert.equal(AL.parseOneCallResponse('{"thought": broken json', D), null, 'broken JSON');
  assert.equal(AL.parseOneCallResponse('', D), null);
  assert.equal(AL.parseOneCallResponse(null, D), null);
  assert.equal(AL.parseOneCallResponse('[]', D), null, 'non-object JSON');
  assert.equal(AL.parseOneCallResponse('plain prose only', D), null, 'no JSON inside');
});

// ── background wiring (vm harness) ──

const code = fs.readFileSync(path.join(__dirname, '..', 'src', 'background.js'), 'utf8');

const store = {};
const sentMessages = [];
const L = { addListener() {} };
const ctx = {
  console,
  // never-resolving timers: background.js starts its MCP poll loop on load —
  // a yielding timer would spin forever, a real one would keep node alive
  setTimeout: () => 0, setInterval: () => 0, clearTimeout() {}, clearInterval() {},
  AbortSignal,
  crypto: { randomUUID: () => 'x' },
  importScripts() {},
  JevAgentLoop: AL,
  JevP12: { createSubmitGuard: () => ({ check: async () => ({ ok: true }) }) },
  JevGuards: require('../src/core/jev-guards.js'),
  JevRunPool: require('../src/core/jev-run-pool.js').JevRunPool,
  JevTask: require('../src/core/jev-task.js').JevTask || undefined,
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
    tabs: { query: async () => [], onUpdated: L, onRemoved: L, onActivated: L, group: async () => {}, create: async () => ({ id: 99 }), update: async () => ({}) },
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
vm.runInContext(code + '\n;globalThis.__x = { resolveAgentEngine, runOneCallStep, Storage, computeStateKey, domActions };', ctx);
const X = ctx.__x;

// test-local overrides for background globals (function declarations are
// writable global bindings — later references resolve to the override)
function stubLLM(content) { ctx.callZaiAPI = async () => ({ content }); }
function stubExecutor(fn) { ctx.executeActionOnTab = async (tabId, action) => fn(action, tabId); }
function stubTabUrl(url) {
  ctx.chrome.tabs.get = async () => ({ id: 7, url, title: 'T' });
}
function stubWaitForPageLoad() { ctx.waitForPageLoad = async () => {}; }
function stubGetDOMSnapshot(dom) { ctx.getDOMSnapshot = async () => ({ success: true, dom }); }

function makeState(over = {}) {
  return {
    running: true, tabId: 7, goal: 'subscribe to the newsletter',
    maxSteps: 12, step: 1, history: [], lastActionExecuted: false,
    prevFingerprint: undefined, url: 'https://example.com/form', title: 'Contact',
    ...over
  };
}
function makeCtx(over = {}) {
  return { settings: null, skillContext: null, escalateModel: null, googleReady: null, goalSearchMode: null, searchUrlNow: 'https://example.com/form', subtasks: [], subtaskIndex: 0, ...over };
}

test('resolveAgentEngine: default onecall for chat providers, explicit systemone, key-less fallback', () => {
  assert.equal(X.resolveAgentEngine({ zaiKey: 'k' }, {}), 'onecall');
  assert.equal(X.resolveAgentEngine({ zaiKey: 'k' }, { agentEngine: 'onecall' }), 'onecall');
  assert.equal(X.resolveAgentEngine({ zaiKey: 'k' }, { agentEngine: 'systemone' }), 'systemone');
  assert.equal(X.resolveAgentEngine({ cmdKey: 'k', zaiKey: 'k' }, {}), 'onecall', 'synthesized zaiKey counts');
  assert.equal(X.resolveAgentEngine({}, {}), 'systemone', 'no chat key → System One');
  assert.equal(X.resolveAgentEngine(null, {}), 'systemone');
});

test('getSettings: agentEngine defaults to onecall', async () => {
  delete store.jev_settings;
  const s = await X.Storage.getSettings();
  assert.equal(s.agentEngine, 'onecall');
});

test('runOneCallStep: done stops the run and carries the inline answer', async () => {
  stubLLM(JSON.stringify({ thought: 'all visible', actions: [], done: true, blocked: false, answer: 'Subscribed ✓' }));
  stubTabUrl('https://example.com/form');
  stubWaitForPageLoad();
  const state = makeState();
  const res = await X.runOneCallStep(state, makeDom(), makeCtx());
  assert.equal(res.directive, 'break');
  assert.equal(state.stopReason, 'done');
  assert.equal(state.oneCallAnswer, 'Subscribed ✓');
  const entry = state.history.at(-1);
  assert.equal(entry.operation, 'DONE');
  assert.equal(entry.done, true);
  assert.equal(entry.executed, true);
});

test('runOneCallStep: blocked stops the run', async () => {
  stubLLM(JSON.stringify({ thought: 'no element', actions: [], done: false, blocked: true }));
  stubTabUrl('https://example.com/form');
  const state = makeState();
  const res = await X.runOneCallStep(state, makeDom(), makeCtx());
  assert.equal(res.directive, 'break');
  assert.equal(state.stopReason, 'blocked');
  assert.equal(state.history.at(-1).operation, 'BLOCKED');
});

test('runOneCallStep: batch of fill+fill+click executes all three as steps', async () => {
  stubLLM(JSON.stringify({
    thought: 'fill form then submit',
    actions: [
      { kind: 'fill', node: 12, value: 'a@b.c', submit: false },
      { kind: 'fill', node: 13, value: 'Oleg', submit: false },
      { kind: 'click', node: 14 }
    ],
    done: false, blocked: false
  }));
  stubTabUrl('https://example.com/form');
  stubWaitForPageLoad();
  const executed = [];
  stubExecutor(async (action) => { executed.push(action); return { success: true, actualValue: action.value ?? null }; });
  const state = makeState();
  const res = await X.runOneCallStep(state, makeDom(), makeCtx());
  assert.equal(res.directive, 'continue');
  assert.equal(executed.length, 3, 'all batch steps executed');
  assert.deepEqual({ ...executed[0] }, { node: 12, kind: 'fill', value: 'a@b.c', submit: false });
  assert.deepEqual({ ...executed[2] }, { node: 14, kind: 'click' });
  assert.deepEqual(state.history.map(h => h.operation), ['TYPE_TEXT', 'TYPE_TEXT', 'CLICK']);
  assert.equal(state.history[0].executed, true);
  assert.equal(state.history[0].submitted, undefined, 'mid-batch fill does not submit');
  assert.equal(state.step, 3, 'batch steps increment the run budget');
  assert.equal(state.lastExecutedOp, 'CLICK');
  assert.equal(state.lastActionExecuted, true);
  assert.ok(state.history.every(h => h.target != null), 'history entries carry targets');
});

test('runOneCallStep: verified=false stops the batch after the failed step', async () => {
  stubLLM(JSON.stringify({
    thought: 'fill two fields',
    actions: [
      { kind: 'fill', node: 12, value: 'x', submit: false },
      { kind: 'fill', node: 13, value: 'y', submit: false }
    ],
    done: false, blocked: false
  }));
  stubTabUrl('https://example.com/form');
  stubWaitForPageLoad();
  const executed = [];
  stubExecutor(async (action) => {
    executed.push(action);
    if (action.node === 12) return { success: true, verified: false }; // React rolled it back
    return { success: true };
  });
  const state = makeState();
  const res = await X.runOneCallStep(state, makeDom(), makeCtx());
  assert.equal(res.directive, 'continue', 'run continues with a fresh decision');
  assert.equal(executed.length, 1, 'second batch step never executed');
  assert.equal(state.history[0].executed, false);
  assert.match(state.history[0].error, /verified=false/);
});

test('runOneCallStep: navigation mid-batch cancels the remaining steps', async () => {
  stubLLM(JSON.stringify({
    thought: 'fill then submit',
    actions: [
      { kind: 'fill', node: 12, value: 'x', submit: false },
      { kind: 'click', node: 14 }
    ],
    done: false, blocked: false
  }));
  stubWaitForPageLoad();
  let calls = 0;
  ctx.chrome.tabs.get = async () => ({ id: 7, url: ++calls === 1 ? 'https://example.com/form' : 'https://example.com/thanks', title: 'T' });
  const executed = [];
  stubExecutor(async (action) => { executed.push(action); return { success: true }; });
  const state = makeState();
  const res = await X.runOneCallStep(state, makeDom(), makeCtx());
  assert.equal(res.directive, 'continue');
  assert.equal(executed.length, 1, 'post-navigation click never ran');
  assert.equal(state.history.at(-1).operation, 'NOTE');
  assert.match(state.history.at(-1).explanation, /перезагрузилась/);
});

test('runOneCallStep: parse failure falls back to the System One path', async () => {
  stubLLM('I cannot do that in JSON, sorry — the button looks broken.');
  const state = makeState();
  const res = await X.runOneCallStep(state, makeDom(), makeCtx());
  assert.equal(res.directive, 'fallback');
  assert.ok(!state.stopReason, 'no stop reason set on fallback');
});

test('runOneCallStep: fatal provider error propagates to the per-step catch', async () => {
  ctx.callZaiAPI = async () => {
    const err = new Error('z.ai: исчерпан лимит плана или баланс (429)');
    err.fatal = true; err.status = 429;
    throw err;
  };
  const state = makeState();
  await assert.rejects(() => X.runOneCallStep(state, makeDom(), makeCtx()));
});

test('runOneCallStep: user Stop between the call and execution breaks cleanly', async () => {
  stubLLM(JSON.stringify({ thought: 't', actions: [{ kind: 'click', node: 14 }], done: false, blocked: false }));
  const executed = [];
  stubExecutor(async (a) => { executed.push(a); return { success: true }; });
  const state = makeState({ running: false });
  const res = await X.runOneCallStep(state, makeDom(), makeCtx());
  assert.equal(res.directive, 'break');
  assert.equal(executed.length, 0, 'nothing executed after stop');
});

test('runOneCallStep: oscillation recovery warns once, then stops the run', async () => {
  const dom = makeDom();
  const key = X.computeStateKey(dom);
  stubLLM(JSON.stringify({ thought: 'click nav again', actions: [{ kind: 'click', node: 16 }], done: false, blocked: false }));
  stubTabUrl(dom.url);
  stubWaitForPageLoad();
  stubExecutor(async () => ({ success: true }));

  const state = makeState({ stateKeyHistory: [key, key] });
  const res = await X.runOneCallStep(state, dom, makeCtx());
  assert.equal(res.directive, 'continue', 'first oscillation → one recovery attempt');
  assert.equal(state.oscRecovered, true);
  assert.equal(state.oscWarn, true, 'next prompt carries the warning');
  assert.equal(state.history.length, 0, 'recovery does not fabricate a step');

  // Second oscillation stops for real (recovery consumed — oscWarn cleared by the first run)
  const state2 = makeState({ stateKeyHistory: [key, key], oscRecovered: true });
  const res2 = await X.runOneCallStep(state2, dom, makeCtx());
  assert.equal(res2.directive, 'break');
  assert.equal(state2.stopReason, 'oscillation');
});

test('runOneCallStep: repeated identical action stops with no_progress', async () => {
  stubLLM(JSON.stringify({ thought: 'click subscribe', actions: [{ kind: 'click', node: 14 }], done: false, blocked: false }));
  stubTabUrl('https://example.com/form');
  stubWaitForPageLoad();
  stubExecutor(async () => ({ success: true }));
  const state = makeState({
    history: [{ step: 1, operation: 'CLICK', target: 'e3', executed: true, explanation: 'click subscribe' }]
  });
  const res = await X.runOneCallStep(state, makeDom(), makeCtx());
  assert.equal(res.directive, 'break');
  assert.equal(state.stopReason, 'no_progress');
  assert.equal(state.history.at(-1).done, true);
});

test('runOneCallStep: Google contract — pre-submit batch restricted to the search box', async () => {
  // expose the site-profile search contract functions to the vm global
  ctx.isGoogleSearchUrl = (u) => /(^|\.)google\./.test(String(u));
  ctx.googleGoalQuery = (goal) => String(goal || '');
  const gDom = makeDom();
  gDom.url = 'https://www.google.com/';
  // a batch aimed at ordinary page elements → BLOCKED before execution
  stubLLM(JSON.stringify({ thought: 'click about us', actions: [{ kind: 'click', node: 16 }], done: false, blocked: false }));
  stubTabUrl(gDom.url);
  stubWaitForPageLoad();
  stubExecutor(async () => ({ success: true }));
  const state = makeState({ url: gDom.url });
  const res = await X.runOneCallStep(state, gDom, makeCtx({ goalSearchMode: 'search', searchUrlNow: gDom.url }));
  assert.equal(res.directive, 'break');
  assert.equal(state.stopReason, 'no_progress');
  assert.equal(state.running, false, 'recordAutoSearchStop ended the run');
  assert.match(state.history.at(-1).explanation, /поле и кнопка поиска/);

  // a batch targeting the search input passes and executes
  const sDom = makeDom();
  sDom.url = 'https://www.google.com/';
  sDom.actions.unshift({ id: 'e0', node: 11, kind: 'fill', role: 'searchbox', label: 'Search', value: '', isSearchInput: true });
  stubLLM(JSON.stringify({ thought: 'type query', actions: [{ kind: 'fill', node: 11, value: 'jevski mcp' }] }));
  stubTabUrl(sDom.url);
  const executed = [];
  stubExecutor(async (a) => { executed.push(a); return { success: true }; });
  const state2 = makeState({ url: sDom.url });
  const res2 = await X.runOneCallStep(state2, sDom, makeCtx({ goalSearchMode: 'search', searchUrlNow: sDom.url }));
  assert.equal(res2.directive, 'continue');
  assert.equal(executed.length, 1);
  assert.equal(executed[0].submit, true, 'search fill auto-submits');
  assert.equal(state2.expectedQuery, 'jevski mcp');
  assert.equal(state2.searchSubmitted, true);
  delete ctx.isGoogleSearchUrl;
  delete ctx.googleGoalQuery;
});

test('runOneCallStep: Google DONE without verified evidence is rejected', async () => {
  ctx.isGoogleSearchUrl = (u) => /(^|\.)google\./.test(String(u));
  ctx.googleGoalQuery = (goal) => String(goal || '');
  const gDom = makeDom();
  gDom.url = 'https://www.google.com/search?q=x';
  stubLLM(JSON.stringify({ thought: 'results are there', actions: [], done: true, blocked: false }));
  stubTabUrl(gDom.url);
  const state = makeState({ url: gDom.url, expectedQuery: 'x' });
  const res = await X.runOneCallStep(state, gDom, makeCtx({ goalSearchMode: 'search', searchUrlNow: gDom.url }));
  assert.equal(res.directive, 'break');
  assert.equal(state.stopReason, 'no_progress');
  assert.match(state.history.at(-1).explanation, /not confirmed/);
  delete ctx.isGoogleSearchUrl;
  delete ctx.googleGoalQuery;
});

test('runOneCallStep: subtask DONE advances the stage, final DONE stops', async () => {
  stubLLM(JSON.stringify({ thought: 'stage 1 done', actions: [], done: true, blocked: false }));
  stubTabUrl('https://example.com/form');
  stubWaitForPageLoad();
  const c = makeCtx({ subtasks: ['open menu', 'click history'], subtaskIndex: 0 });
  const state = makeState();
  const res = await X.runOneCallStep(state, makeDom(), c);
  assert.equal(res.directive, 'continue');
  assert.equal(c.subtaskIndex, 1, 'stage advanced');
  assert.equal(state.stopReason, undefined, 'run continues');
  const res2 = await X.runOneCallStep(state, makeDom(), c);
  assert.equal(res2.directive, 'break');
  assert.equal(state.stopReason, 'done');
});

test('runOneCallStep: escalation model reaches the chat call, jev models ignored', async () => {
  const seen = [];
  ctx.callZaiAPI = async (messages, settings) => {
    seen.push(settings && settings.model);
    return { content: JSON.stringify({ thought: 't', actions: [], done: true, blocked: false }) };
  };
  stubTabUrl('https://example.com/form');
  const state = makeState();
  await X.runOneCallStep(state, makeDom(), makeCtx({ escalateModel: 'glm-5.4' }));
  assert.equal(seen[0], 'glm-5.4', 'chat escalation model used');
  const state2 = makeState();
  await X.runOneCallStep(state2, makeDom(), makeCtx({ escalateModel: 'jev-strong' }));
  assert.notEqual(seen[1], 'jev-strong', 'System One namespace model never used for chat');
});

test('runOneCallStep: budget guard stops the batch at maxSteps', async () => {
  stubLLM(JSON.stringify({
    thought: 'fill and click',
    actions: [
      { kind: 'fill', node: 12, value: 'x', submit: false },
      { kind: 'click', node: 14 }
    ],
    done: false, blocked: false
  }));
  stubTabUrl('https://example.com/form');
  stubWaitForPageLoad();
  const executed = [];
  stubExecutor(async (a) => { executed.push(a); return { success: true }; });
  const state = makeState({ maxSteps: 1 });
  const res = await X.runOneCallStep(state, makeDom(), makeCtx());
  assert.equal(res.directive, 'continue');
  assert.equal(executed.length, 1, 'second step would exceed the budget');
  assert.equal(state.step, 1);
});
