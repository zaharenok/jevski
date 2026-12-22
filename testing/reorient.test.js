'use strict';
// v0.3.5 — re-orientation after navigation in the auto loop: a step that
// lands on a different registrable host marks the stepLog, arms the next
// decision with page_reorient, resets the stale cross-site signals
// (URL-oscillation window, escalation prev-check) and re-runs the task
// analysis — capped at 2 per run, fail-open on a null result.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const bgCode = fs.readFileSync(path.join(ROOT, 'src', 'background.js'), 'utf8');
const loopCode = fs.readFileSync(path.join(ROOT, 'src', 'core', 'jev-agent-loop.js'), 'utf8');

// Every analysis answer handed to the next analyzeTaskIntent call; strings go
// through raw (a malformed reply must exercise the fail-open path).
let analysisQueue = [];

function loadBackground() {
  analysisQueue = [];
  const store = {};
  const sent = [];      // chrome.runtime.sendMessage recordings (reorient NOTE)
  const zaiCalls = [];  // bodies of /chat/completions requests (analysis calls)
  const L = { addListener() {} };
  const ctx = {
    console,
    // no-op timers: background.js starts its MCP poll loop on load — real
    // timers would keep the node:test process alive forever
    setTimeout: () => 0, setInterval: () => 0, clearTimeout() {}, clearInterval() {},
    AbortSignal, crypto: { randomUUID: () => 'x' },
    URL, URLSearchParams, TextEncoder, TextDecoder, // fresh vm contexts lack Node globals
    importScripts(...files) {
      for (const f of files) {
        vm.runInContext(fs.readFileSync(path.join(ROOT, 'src', f), 'utf8'), ctx, { filename: f });
      }
    },
    chrome: {
      runtime: {
        onMessage: L, onInstalled: L, onStartup: L, getURL: p => p, id: 'test',
        sendMessage: (msg) => { sent.push(msg); return Promise.resolve({ success: true }); }
      },
      storage: {
        local: {
          get: async (k) => (k in store ? { [k]: store[k] } : {}),
          set: async (obj) => Object.assign(store, obj)
        }
      },
      tabs: {
        get: async () => ({ id: 1, url: 'https://a.com/' }),
        query: async () => [], onUpdated: L, onRemoved: L, onActivated: L,
        group: async () => ({}), create: async () => ({}), update: async () => ({})
      },
      scripting: { executeScript: async () => ({}) },
      alarms: { create() {}, onAlarm: L },
      sidePanel: { setOptions() {}, setPanelBehavior: () => ({ catch() {} }), open: async () => {} },
      action: { setBadgeText() {}, setBadgeBackgroundColor() {}, onClicked: L },
      tabGroups: { update: async () => ({}), query: async () => [] },
      commands: { onCommand: L },
      webNavigation: { onCommitted: L },
      contextMenus: { create() {}, onClicked: L }
    },
    fetch: async (url, opts) => {
      const u = String(url);
      if (u.includes('/api/poll')) return { ok: true, status: 200, json: async () => ({}) };
      if (u.includes('/api/result')) return { ok: true, status: 200, json: async () => ({}) };
      if (u.includes('/chat/completions')) {
        zaiCalls.push(JSON.parse(opts.body));
        const next = analysisQueue.length ? analysisQueue.shift() : {
          acceptance: [], constraints: [], choices: [], goal_type: 'search',
          subject: 'new-terrain', expected_elements: 'x', site: null,
          answer_lang: 'ru', subtasks: ['s1', 's2']
        };
        return {
          ok: true, status: 200,
          json: async () => ({ choices: [{ message: { content: typeof next === 'string' ? next : JSON.stringify(next) } }] })
        };
      }
      return { ok: true, status: 200, json: async () => ({}) };
    }
  };
  vm.createContext(ctx);
  vm.runInContext(bgCode + '\n;globalThis.__x = { maybeReorient, shouldEscalateAuto, buildTypesafeRequest, registrableHost, JevAgentLoop, Storage };', ctx);
  store.jev_settings = { llmProvider: 'zai', model: 'glm-4-flash' };
  store.jev_keys = { zaiKey: 'test-key' };
  return { ctx, sent, zaiCalls, x: ctx.__x };
}

function seedState(patch = {}) {
  return {
    goal: 'найди самый дешёвый билет',
    step: 1,
    history: [{ step: 1, operation: 'CLICK', target: 'e1', executed: true, pageChanged: true }],
    taskAnalysis: { goal_type: 'search', subject: 'old-terrain', subtasks: ['old1', 'old2'] },
    urlHistory: ['https://a.com/x', 'https://a.com/y', 'https://a.com/x'],
    reorientCount: 0,
    ...patch
  };
}

test('reorient: first step arms the baseline, a host change re-analyzes with the new context', async () => {
  const { x, sent, zaiCalls } = loadBackground();
  const state = seedState();

  // Step 1 — baseline only, no analysis call
  assert.equal(await x.maybeReorient(state, { step: 1, url: 'https://www.a.com/page', title: 'A' }), null);
  assert.equal(state.lastOrigin, 'a.com', 'www. stripped');
  assert.equal(zaiCalls.length, 0, 'no re-analysis on the first step');
  assert.equal(state.reorientCount, 0);

  // The executed step navigated a.com → b.com
  state.step = 2;
  const marker = await x.maybeReorient(state, { step: 2, url: 'https://b.com/landed', title: 'B' });
  assert.deepEqual(JSON.parse(JSON.stringify(marker)), { from: 'a.com', to: 'b.com' });

  // Second analyzeTaskIntent call, with the landed page + reorient in context
  assert.equal(zaiCalls.length, 1, 'exactly one re-analysis');
  const userMsg = zaiCalls[0].messages.find(m => m.role === 'user').content;
  assert.match(userMsg, /Current page: B — https:\/\/b\.com\/landed/);
  assert.match(userMsg, /moved from a\.com to b\.com/);
  assert.match(userMsg, /NEW site/);
  assert.match(userMsg, /Task: найди самый дешёвый билет/);

  // taskAnalysis replaced by the fresh analysis
  assert.equal(state.taskAnalysis.subject, 'new-terrain');
  // Marker on the executed step's log + armed for the next decision payload
  assert.deepEqual(JSON.parse(JSON.stringify(state.history[0].pageReorient)), { from: 'a.com', to: 'b.com' });
  assert.deepEqual(JSON.parse(JSON.stringify(state.pendingReorient)), { from: 'a.com', to: 'b.com' });
  // Panel NOTE, same pattern as the escalation NOTE
  const note = sent.find(m => m.operation === 'NOTE');
  assert.ok(note, 'panel NOTE emitted');
  assert.match(note.explanation, /🧭 пере-ориентация: a\.com → b\.com/);
  assert.equal(state.reorientCount, 1);
});

test('reorient cap: the third host change still marks the step but never re-analyzes', async () => {
  const { x, zaiCalls } = loadBackground();
  const state = seedState({ history: [] });
  await x.maybeReorient(state, { step: 1, url: 'https://a.com/' });   // baseline
  state.step = 2; await x.maybeReorient(state, { step: 2, url: 'https://b.com/' }); // #1
  state.step = 3; await x.maybeReorient(state, { step: 3, url: 'https://c.com/' }); // #2
  assert.equal(zaiCalls.length, 2, 'two re-analyses per run');

  state.step = 4;
  const marker = await x.maybeReorient(state, { step: 4, url: 'https://d.com/' });
  assert.equal(zaiCalls.length, 2, 'third host change does NOT re-analyze');
  assert.equal(state.reorientCount, 2, 'cap holds');
  assert.deepEqual(JSON.parse(JSON.stringify(marker)), { from: 'c.com', to: 'd.com' }, 'marker still armed');
  assert.deepEqual(JSON.parse(JSON.stringify(state.pendingReorient)), { from: 'c.com', to: 'd.com' });
});

test('reorient: extraction runs never re-analyze', async () => {
  const { x, zaiCalls } = loadBackground();
  const state = seedState({ stopReason: 'extract' });
  await x.maybeReorient(state, { step: 1, url: 'https://a.com/' });
  state.step = 2;
  const marker = await x.maybeReorient(state, { step: 2, url: 'https://b.com/' });
  assert.ok(marker, 'the marker is still deterministic');
  assert.equal(zaiCalls.length, 0, 'no LLM call in extraction mode');
  assert.equal(state.reorientCount, 0);
});

test('reorient: a null re-analysis keeps the old taskAnalysis (fail-open)', async () => {
  const { x, zaiCalls } = loadBackground();
  const state = seedState();
  const old = state.taskAnalysis;
  await x.maybeReorient(state, { step: 1, url: 'https://a.com/' });
  analysisQueue = ['this is not json'];
  state.step = 2;
  const marker = await x.maybeReorient(state, { step: 2, url: 'https://b.com/' });
  assert.ok(marker, 'detection is independent of the analysis result');
  assert.equal(zaiCalls.length, 1, 'the analysis was attempted');
  assert.equal(state.taskAnalysis, old, 'old analysis kept on null');
  assert.equal(state.taskAnalysis.subject, 'old-terrain');
});

test('reorient: host change clears the URL-oscillation window and the escalation prev-check', async () => {
  const { x } = loadBackground();
  const state = seedState({
    history: [{ step: 1, operation: 'CLICK', target: 'e1', executed: true, pageChanged: false }],
    reorientCount: 2 // LLM capped out — the base reset must still run
  });
  // Two no-change steps in a row would escalate before the navigation…
  await x.maybeReorient(state, { step: 1, url: 'https://a.com/' }); // baseline
  assert.equal(x.shouldEscalateAuto(state, false), true, 'pre-reorient: stuck run escalates');
  assert.equal(state.urlHistory.length, 3, 'A,B,A window loaded');

  state.step = 2;
  await x.maybeReorient(state, { step: 2, url: 'https://b.com/' });

  assert.equal(state.urlHistory.length, 0, 'URL-oscillation window cleared');
  assert.equal(state.reorientPrevStep, 1);
  assert.equal(x.shouldEscalateAuto(state, false), false, 'prev-check reset — old-site step does not pair');
  assert.equal(state.reorientCount, 2, 'cap untouched by the reset');

  // …and the next real no-change pair on the NEW site escalates again
  state.history.push({ step: 2, operation: 'CLICK', target: 'e2', executed: true, pageChanged: false });
  assert.equal(x.shouldEscalateAuto(state, false), true, 'reset is one-shot — new-site stuck run still escalates');

  // Escalation stays once per run — a reorient never re-opens it
  const flagged = seedState({ escalationDone: true, escalated: false, reorientCount: 2 });
  await x.maybeReorient(flagged, { step: 1, url: 'https://a.com/' });
  flagged.step = 2;
  await x.maybeReorient(flagged, { step: 2, url: 'https://b.com/' });
  assert.equal(flagged.escalationDone, true, 'escalation flags untouched');
});

test('page_reorient rides the next TypeSafe decision payload', () => {
  const { x } = loadBackground();
  const dom = {
    url: 'https://b.com/', title: 'B', text: 'hello world',
    actions: [{ node: 1, id: 'e1', kind: 'click', label: 'A', rect: { x: 0, y: 0, w: 5, h: 5 } }],
    guards: {}
  };
  const req = x.buildTypesafeRequest(dom, 'goal', [], null, null, null, { reorient: { from: 'a.com', to: 'b.com' } });
  assert.deepEqual(JSON.parse(JSON.stringify(req.state.page_reorient)), { from: 'a.com', to: 'b.com' });
  const bare = x.buildTypesafeRequest(dom, 'goal', [], null, null, null, {});
  assert.ok(!('page_reorient' in bare.state), 'absent without a reorientation');
});

test('page_reorient rides the one-call decision prompt too', () => {
  const { x } = loadBackground();
  const dom = {
    url: 'https://b.com/', title: 'B', text: 'hello',
    actions: [{ node: 1, id: 'e1', kind: 'click', label: 'A' }],
    guards: {}
  };
  const msgs = x.JevAgentLoop.buildOneCallMessages({ goal: 'goal', dom, history: [], reorient: { from: 'a.com', to: 'b.com' } });
  const user = msgs.find(m => m.role === 'user').content;
  assert.match(user, /REORIENT: your previous step moved the page from a\.com to b\.com/);
  const bare = x.JevAgentLoop.buildOneCallMessages({ goal: 'goal', dom, history: [] });
  assert.ok(!/REORIENT:/.test(bare.find(m => m.role === 'user').content));
});

test('reorient is wired into the auto loop and both decision paths', () => {
  assert.match(bgCode, /await maybeReorient\(state, \{ step: state\.step, url: currentTab\?\.url \|\| '', title: currentTab\?\.title \|\| '' \}\);/,
    'detection runs after every executed step (top of the next iteration)');
  assert.match(bgCode, /reorient: reorientNow/, 'both the one-call ctx and the TypeSafe payload carry it');
  assert.equal((bgCode.match(/reorient: reorientNow/g) || []).length, 2, 'one-call + System One');
  assert.match(bgCode, /\(state\.reorientCount \|\| 0\) < 2/, 'the 2-per-run cap');
  assert.match(loopCode, /REORIENT: your previous step moved the page/);
});
