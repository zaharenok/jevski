'use strict';
// v0.3.5 (issue #1): a transient provider 429 must not kill an auto run.
// The SW log showed successes interleaved with rate_limit errors a second
// apart, yet the first 429 in the decision path stopped the run with a false
// «закончился». This file pins the fix at both levels:
//   unit — bounded backoff + Retry-After, honest stop wording, the one-shot
//           run cool-down, analyzeTaskIntent fail-open, PREDICT staying quiet;
//   loop — a node:vm harness (fix-log-128 pattern): transient 429 → retry →
//           run continues; 429 at run start → fail-open; retries exhausted →
//           cool-down → resume; second exhaustion → graceful honest stop.
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const BACKGROUND_SRC = fs.readFileSync(path.join(ROOT, 'src', 'background.js'), 'utf8');

function clone(v) { return v == null ? v : JSON.parse(JSON.stringify(v)); }

// ── Scripted provider responses ──
function resp429(retryAfter) {
  return {
    ok: false, status: 429,
    headers: { get: h => (retryAfter != null && String(h).toLowerCase() === 'retry-after' ? String(retryAfter) : null) },
    text: async () => JSON.stringify({ error: { message: 'Too many requests', type: 'rate_limit_error' } }),
    json: async () => ({})
  };
}
function resp401() {
  return { ok: false, status: 401, headers: { get: () => null }, text: async () => 'Unauthorized', json: async () => ({}) };
}
function respChat(content) {
  return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content } }], usage: { total_tokens: 5 } }) };
}

const DONE_PLAN = JSON.stringify({ thought: 'все условия выполнены', actions: [], done: true, answer: 'Найдено: поезда Вена — Прага' });
const ANALYSIS_OK = JSON.stringify({ acceptance: [], constraints: [], choices: [], goal_type: 'search', subject: 'поезда', expected_elements: 'search box', site: null, answer_lang: 'ru', subtasks: [] });
const NAV_NULL = JSON.stringify({ url: null, remaining_task: null });
const GOAL = 'найди поезд Вена Прага на oebb';
const OEBB_URL = 'https://shop.oebbtickets.at/en';

function classifyChat(body) {
  const sys = String((body && body.messages && body.messages[0] && body.messages[0].content) || '');
  if (sys.startsWith('Analyze the user task')) return 'analysis';
  if (sys.includes('классификатор навигационных намерений')) return 'nav';
  return 'decision';
}

// ── Background harness (fix-log-128 pattern) with a scriptable chat ──
function loadBackground({ domFixture, tabUrl } = {}) {
  const recorded = { tabCreates: [], tabUpdates: [], executes: [], runtimeMessages: [], sessionSets: [], typeSafeCalls: [], chat: [] };
  const state = { jev_keys: { typesafeKey: 'ts-test', zaiKey: 'zai-test' }, jev_settings: { llmProvider: 'zai', apiBaseUrl: 'https://api.z.ai/api/coding/paas/v4' }, jev_sessions: [] };
  const fixtureObj = typeof domFixture === 'function' ? domFixture() : domFixture;
  let tab = { id: 7, active: true, windowId: 1, index: 1, url: tabUrl || (fixtureObj ? fixtureObj.url : 'https://excalidraw.com/'), title: fixtureObj ? fixtureObj.title : 'Excalidraw', status: 'complete' };
  const createdTabs = [];
  const dom = () => clone(fixtureObj || {
    url: 'https://excalidraw.com/', title: 'Excalidraw',
    text: ('Interactive whiteboard canvas with tools and shapes for drawing. Select the rectangle tool ' +
      'ellipse tool line arrow text shapes layers palette undo redo export. ').repeat(4),
    actions: [
      { id: 'e1', node: 1, kind: 'click', label: 'Rectangle', role: 'button' },
      { id: 'e2', node: 2, kind: 'click', label: 'Ellipse', role: 'button' },
      { id: 'e3', node: 3, kind: 'click', label: 'Text', role: 'button' }
    ],
    w: 1200, h: 800, scroll: { y: 0, height: 800 }
  });

  // Per-kind chat script: env.chat.analysis/decision/nav — each returns a response.
  const chat = {
    nav: () => respChat(NAV_NULL),
    analysis: () => respChat(ANALYSIS_OK),
    decision: () => respChat(DONE_PLAN)
  };

  const listeners = [];
  const chromeStub = {
    runtime: {
      id: 'jevski-test-extension',
      onMessage: { addListener: fn => listeners.push(fn) },
      onInstalled: { addListener: () => {} },
      onStartup: { addListener: () => {} },
      getURL: p => 'chrome-extension://jevski/' + String(p).replace(/^\/+/, ''),
      getManifest: () => ({ version: '0.3.5' }),
      sendMessage: async msg => { recorded.runtimeMessages.push(msg); return { approved: true }; }
    },
    alarms: { create: () => {}, onAlarm: { addListener: () => {} } },
    tabs: {
      query: async () => [tab],
      get: async id => {
        if (id === tab.id) return tab;
        const made = createdTabs.find(t => t.id === id);
        if (made) return made;
        throw new Error('No tab with id ' + id);
      },
      sendMessage: async (id, msg) => {
        if (msg.type === 'PING') return { ready: true };
        if (msg.type === 'SERIALIZE_DOM') return { success: true, dom: dom() };
        if (msg.type === 'EXECUTE_ACTION') { recorded.executes.push(msg.action); return { success: true, result: 'clicked' }; }
        return { ready: true };
      },
      onActivated: { addListener: () => {} },
      onUpdated: { addListener: () => {} },
      onRemoved: { addListener: () => {} },
      group: async () => 1,
      ungroup: async () => {},
      create: async opts => {
        recorded.tabCreates.push(opts);
        const t = { id: 100 + createdTabs.length, active: !!opts.active, windowId: 1, index: createdTabs.length + 2, url: opts.url, title: '', status: 'complete' };
        createdTabs.push(t);
        return t;
      },
      update: async (id, props) => {
        recorded.tabUpdates.push({ id, props });
        const t = id === tab.id ? tab : createdTabs.find(t => t.id === id);
        if (t) Object.assign(t, props);
        return t || {};
      },
      remove: async () => {},
      insertCSS: async () => {}
    },
    tabGroups: { update: async () => {} },
    scripting: { executeScript: async () => [{ result: null }], insertCSS: async () => {}, removeCSS: async () => {} },
    sidePanel: { setOptions() {}, setPanelBehavior: () => ({ catch() {} }), open: async () => {} },
    action: { setBadgeText() {}, setBadgeBackgroundColor() {}, setTitle() {}, onClicked: { addListener: () => {} } },
    commands: { onCommand: { addListener: () => {} } },
    webNavigation: { onCommitted: { addListener: () => {} } },
    contextMenus: { create() {}, onClicked: { addListener: () => {} } },
    storage: {
      local: {
        get: async keys => {
          if (typeof keys === 'string') return { [keys]: clone(state[keys]) };
          if (Array.isArray(keys)) return Object.fromEntries(keys.map(k => [k, clone(state[k])]));
          return clone(state);
        },
        set: async obj => { Object.assign(state, clone(obj)); }
      },
      session: {
        get: async key => {
          const k = Array.isArray(key) ? key[0] : key;
          return state[k] !== undefined ? { [k]: clone(state[k]) } : {};
        },
        set: async obj => { Object.assign(state, clone(obj)); recorded.sessionSets.push(clone(obj)); },
        remove: async () => {}
      }
    },
    windows: { update: async () => ({}) }
  };

  let pollParked = false;
  const fetchFn = async (url, opts = {}) => {
    const u = String(url);
    if (u.includes('localhost:8766/api/poll')) {
      if (pollParked) return new Promise(() => {}); // park the poll loop forever
      pollParked = true;
      return { ok: true, status: 204, json: async () => ({}) };
    }
    if (u.includes('localhost:8766/api/result')) return { ok: true, status: 200, json: async () => ({ ok: true }) };
    if (u.startsWith('chrome-extension://')) return { ok: false, status: 404, json: async () => ({}), text: async () => 'nf' };
    if (u.includes('api.typesafe.ai')) {
      return { ok: true, status: 200, json: async () => ({ model: 'jev-test', answers: { check0: { choice: 'MET' }, outcome: { choice: 'MET' }, operation: { choice: 'DONE', confidence: 1 } } }) };
    }
    if (u.includes('api.z.ai')) {
      let body = {};
      try { body = JSON.parse(opts.body || '{}'); } catch {}
      const kind = classifyChat(body);
      const resp = chat[kind]();
      recorded.chat.push({ kind, status: resp.status });
      return resp;
    }
    return { ok: false, status: 404, text: async () => 'nf', json: async () => ({}) };
  };

  const sandbox = {
    console: { log: () => {}, warn: () => {}, error: () => {} },
    URL, URLSearchParams, AbortSignal,
    chrome: chromeStub,
    fetch: fetchFn,
    setTimeout, clearTimeout, setInterval: () => 0, clearInterval: () => {},
    performance: { now: () => Date.now() },
    structuredClone: v => clone(v)
  };
  const ctx = vm.createContext(sandbox);
  sandbox.importScripts = (...files) => {
    for (const f of files) {
      const full = path.join(ROOT, 'src', f);
      if (!fs.existsSync(full)) throw new Error('missing script: ' + f);
      vm.runInContext(fs.readFileSync(full, 'utf8'), ctx, { filename: f });
    }
  };
  vm.runInContext(BACKGROUND_SRC +
    '\n;globalThis.__x = { RATE_LIMIT_RETRY, RATE_LIMIT_COOL_DOWN, rateLimitRetryDelayMs, rateLimitCoolDownMs, rateLimitExhaustedMessage, isTransientRateLimit, withRateLimitRetry, autoRateLimitCoolDown, callZaiAPI, analyzeTaskIntent };',
    ctx, { filename: 'background.js' });
  // Shrink the backoff so tests run in milliseconds (production: 1.5s/3s + 20–30s cool-down).
  const X = ctx.__x;
  X.RATE_LIMIT_RETRY.baseMs = 2;
  X.RATE_LIMIT_RETRY.jitterMs = 0;
  X.RATE_LIMIT_COOL_DOWN.minMs = 1;
  X.RATE_LIMIT_COOL_DOWN.maxMs = 1;

  const send = (message, sender = { id: chromeStub.runtime.id }) => new Promise(resolve => {
    listeners[0](message, sender, resolve);
  });
  return { ctx, X, chrome: chromeStub, tab, createdTabs, recorded, state, send, chat };
}

const OEBB_DOM = () => ({
  url: OEBB_URL, title: 'ÖBB Tickets',
  text: ('departure point or station arrival search connection timetable fares Vienna Prague direct train ' +
    '08:14 12:42 268 min 39,90 EUR changes 0 comfortable regional sparkasse journey planner ').repeat(4),
  actions: [
    { id: 'e1', node: 1, kind: 'fill', label: 'departure point or station', role: 'combobox', isSearchInput: true },
    { id: 'e2', node: 2, kind: 'click', label: 'Search', role: 'button', isSubmit: true },
    { id: 'e3', node: 3, kind: 'click', label: 'Timetable', role: 'button' }
  ],
  w: 1200, h: 800, scroll: { y: 0, height: 800 }
});

async function waitFor(fn, timeoutMs) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    if (await fn()) return true;
    await new Promise(r => setTimeout(r, 25));
  }
  return false;
}

async function startAutoRun(env, goal, { maxSteps = 5 } = {}) {
  const started = await env.send({ type: 'AUTO_EXECUTE_START', goal, maxSteps, lock: false });
  assert.equal(started.success, true, `auto run failed to start: ${JSON.stringify(started)}`);
  await waitFor(() => env.send({ type: 'AUTO_EXECUTE_STATUS' }).then(s => s.success && !s.running), 15000);
  return env.send({ type: 'AUTO_EXECUTE_STATUS' });
}

const decisionStatuses = env => env.recorded.chat.filter(c => c.kind === 'decision').map(c => c.status);
const countKind = (env, kind) => env.recorded.chat.filter(c => c.kind === kind).length;

// ── Unit: delay math ──

test('rateLimitRetryDelayMs: Retry-After wins (clamped), else exponential backoff', () => {
  const { X } = loadBackground();
  const R = X.RATE_LIMIT_RETRY;
  assert.equal(X.rateLimitRetryDelayMs(0, { retryAfterMs: 1234 }), 1234, 'Retry-After is used verbatim when inside the cap');
  assert.equal(X.rateLimitRetryDelayMs(0, { retryAfterMs: 999999 }), R.capMs, 'absurd Retry-After is capped');
  assert.equal(X.rateLimitRetryDelayMs(0, {}), R.baseMs, 'attempt 0 waits the base (jitter shrunk to 0 in the harness)');
  assert.equal(X.rateLimitRetryDelayMs(1, {}), R.baseMs * 2, 'attempt 1 doubles');
});

test('rateLimitCoolDownMs: Retry-After wins (3s floor), else 20–30s jitter window', () => {
  const { X } = loadBackground();
  const CD = X.RATE_LIMIT_COOL_DOWN;
  assert.equal(X.rateLimitCoolDownMs({ retryAfterMs: 40000 }), 40000, 'provider Retry-After respected');
  assert.equal(X.rateLimitCoolDownMs({ retryAfterMs: 500 }), 3000, 'floor keeps a real pause');
  const cd = X.rateLimitCoolDownMs({});
  assert.ok(cd >= CD.minMs && cd <= CD.maxMs, `cool-down ${cd} inside [${CD.minMs}, ${CD.maxMs}]`);
});

// ── Unit: honest stop wording ──

test('rateLimitExhaustedMessage: honest temporary wording for both 429 classes', () => {
  const { X } = loadBackground();
  const quotaMsg = X.rateLimitExhaustedMessage({
    status: 429, code: 'quota_exceeded', resetAt: '2026-12-22T02:01:27.272Z',
    message: 'Command Code: исчерпан лимит плана или баланс (429).'
  });
  assert.ok(!/закончился/.test(quotaMsg), 'never the false «закончился»');
  assert.ok(!/исчерпан лимит плана/.test(quotaMsg), 'never the quota wording while the provider may still work');
  assert.match(quotaMsg, /Command Code/, 'keeps the provider label');
  assert.match(quotaMsg, /попробуй чуть позже/, 'honest advice');
  assert.match(quotaMsg, /сброс/, 'keeps the reset hint when known');
  const rlMsg = X.rateLimitExhaustedMessage({ status: 429, code: 'rate_limit', message: 'z.ai: превышен лимит запросов (429).' });
  assert.match(rlMsg, /попробуй чуть позже/);
});

// ── Unit: one cool-down per run ──

test('autoRateLimitCoolDown: first 429 resumes once, second is fatal, non-429 never spends it', async () => {
  const env = loadBackground();
  const { X } = env;
  const rlErr = { status: 429, code: 'rate_limit', message: 'z.ai: превышен лимит запросов (429)' };
  const state = { running: true, step: 3, history: [] };
  assert.equal(await X.autoRateLimitCoolDown(state, rlErr), 'resume');
  assert.equal(state.rateLimitCooled, true, 'flag spent after the one allowed cool-down');
  assert.equal(await X.autoRateLimitCoolDown(state, rlErr), 'fatal', 'second 429 stops the run');
  const fresh = { running: true, step: 1, history: [] };
  const quotaErr = { status: 402, code: 'quota_exceeded', message: 'z.ai: закончился баланс (402)' };
  assert.equal(await X.autoRateLimitCoolDown(fresh, quotaErr), 'fatal', 'a real 402 is immediately fatal');
  assert.ok(!fresh.rateLimitCooled, 'non-429 never spends the cool-down');
  const stopped = { running: false, step: 1, history: [] };
  assert.equal(await X.autoRateLimitCoolDown(stopped, rlErr), 'stopped', 'user stop during the pause wins');
  const note = env.recorded.runtimeMessages.find(m => m.operation === 'NOTE' && /пауза/.test(m.explanation || ''));
  assert.ok(note, 'the panel sees the cool-down NOTE');
});

// ── Unit: bounded retry through callZaiAPI ──

test('callZaiAPI: transient 429 retries with backoff and succeeds', async () => {
  const env = loadBackground();
  let n = 0;
  env.chat.decision = () => (++n === 1 ? resp429() : respChat(DONE_PLAN));
  const r = await env.X.callZaiAPI([{ role: 'user', content: 'ping' }], { model: 'glm-4-flash' });
  assert.match(r.content, /"done":true/, 'second attempt succeeds');
  assert.deepEqual(decisionStatuses(env), [429, 200], 'exactly one retry');
});

test('callZaiAPI: Retry-After on the 429 drives the backoff delay', async () => {
  const env = loadBackground();
  let n = 0;
  env.chat.decision = () => (++n === 1 ? resp429('0') : respChat(DONE_PLAN));
  const r = await env.X.callZaiAPI([{ role: 'user', content: 'ping' }], { model: 'glm-4-flash' });
  assert.match(r.content, /"done":true/);
  assert.deepEqual(decisionStatuses(env), [429, 200]);
});

test('callZaiAPI: persistent 429 rejects after exactly the bounded attempts', async () => {
  const env = loadBackground();
  env.chat.decision = () => resp429();
  await assert.rejects(
    () => env.X.callZaiAPI([{ role: 'user', content: 'ping' }], { model: 'glm-4-flash' }),
    err => err.status === 429 && err.code === 'rate_limit'
  );
  assert.equal(countKind(env, 'decision'), env.X.RATE_LIMIT_RETRY.attempts, 'bounded — no hammering');
});

test('callZaiAPI: 401 is never retried (a dead key does not fix itself)', async () => {
  const env = loadBackground();
  env.chat.decision = () => resp401();
  await assert.rejects(
    () => env.X.callZaiAPI([{ role: 'user', content: 'ping' }], { model: 'glm-4-flash' }),
    err => err.code === 'auth_error'
  );
  assert.equal(countKind(env, 'decision'), 1, 'single attempt on auth errors');
});

test('callZaiAPI: noRateLimitRetry (PREDICT) fails fast on a single attempt', async () => {
  const env = loadBackground();
  env.chat.decision = () => resp429();
  await assert.rejects(
    () => env.X.callZaiAPI([{ role: 'user', content: 'hi' }], { model: 'glm-4-flash' }, { json: true, noRateLimitRetry: true }),
    err => err.status === 429
  );
  assert.equal(countKind(env, 'decision'), 1, 'best-effort predictions never sit in a backoff');
});

// ── Unit: task analysis fails open (the run-start path from the log) ──

test('analyzeTaskIntent: persistent 429 fails open — the run start survives', async () => {
  const env = loadBackground();
  env.chat.analysis = () => resp429();
  const out = await env.X.analyzeTaskIntent(GOAL, { model: 'glm-4-flash' }, {});
  assert.equal(out, null, 'fail-open: no analysis rather than a dead run');
  assert.equal(countKind(env, 'analysis'), env.X.RATE_LIMIT_RETRY.attempts, 'bounded retries, then give up quietly');
});

// ── Loop: transient 429 → retry → run continues ──

test('auto run: transient 429 in the decision is retried and the run continues', async () => {
  const env = loadBackground({ domFixture: OEBB_DOM(), tabUrl: OEBB_URL });
  let n = 0;
  env.chat.decision = () => (++n === 1 ? resp429() : respChat(DONE_PLAN));
  const st = await startAutoRun(env, GOAL);
  assert.equal(st.stopReason, 'done', 'run reaches done after the retry');
  assert.ok(!st.fatalError, 'no fatal error on a transient 429');
  assert.deepEqual(decisionStatuses(env), [429, 200], 'the retried decision succeeded');
});

// ── Loop: 429 at run start (task analysis) → fail-open ──

test('auto run: 429 at start (task analysis) fails open — the run still works', async () => {
  const env = loadBackground({ domFixture: OEBB_DOM(), tabUrl: OEBB_URL });
  env.chat.analysis = () => resp429();
  const st = await startAutoRun(env, GOAL);
  assert.equal(st.stopReason, 'done', 'analysis is optional — the run proceeds without it');
  assert.ok(!st.fatalError);
  assert.equal(countKind(env, 'analysis'), env.X.RATE_LIMIT_RETRY.attempts);
  assert.deepEqual(decisionStatuses(env), [200], 'the first decision already runs');
});

// ── Loop: retries exhausted → cool-down → resume → done ──

test('auto run: exhausted retries cool down once and the run resumes', async () => {
  const env = loadBackground({ domFixture: OEBB_DOM(), tabUrl: OEBB_URL });
  let n = 0;
  env.chat.decision = () => (++n <= 3 ? resp429() : respChat(DONE_PLAN));
  const st = await startAutoRun(env, GOAL);
  assert.equal(st.stopReason, 'done', 'the resumed step finishes the run');
  assert.ok(!st.fatalError, 'one cool-down is not a failure');
  assert.deepEqual(decisionStatuses(env), [429, 429, 429, 200], '3 retries, cool-down, then success');
  const note = env.recorded.runtimeMessages.find(m => m.operation === 'NOTE' && /пауза/.test(m.explanation || ''));
  assert.ok(note, 'the panel shows the pause NOTE');
});

// ── Loop: second exhaustion → graceful honest stop ──

test('auto run: second exhaustion stops gracefully with an honest rate-limit message', async () => {
  const env = loadBackground({ domFixture: OEBB_DOM(), tabUrl: OEBB_URL });
  env.chat.decision = () => resp429();
  const st = await startAutoRun(env, GOAL);
  assert.equal(st.stopReason, 'rate_limit', '429 exhaustion reports rate_limit, never quota_exceeded');
  assert.match(String(st.fatalError), /попробуй чуть позже/, 'honest temporary wording');
  assert.ok(!/закончился|исчерпан лимит плана/.test(String(st.fatalError)), 'never the false «закончился»');
  assert.equal(countKind(env, 'decision'), env.X.RATE_LIMIT_RETRY.attempts * 2, 'two bounded rounds: retries + one resumed step');
  const notes = env.recorded.runtimeMessages.filter(m => m.operation === 'NOTE' && /пауза/.test(m.explanation || ''));
  assert.equal(notes.length, 1, 'exactly one cool-down attempt');
  const answer = env.recorded.runtimeMessages.find(m => m.operation === 'ANSWER');
  assert.ok(answer && /попробуй чуть позже/.test(answer.explanation || ''), 'the chat carries the honest answer');
});

// ── PREDICT stays non-fatal and quiet ──

test('PREDICT_INPUT: a 429 is non-fatal, un-retried, and the cooldown gates the next call', async () => {
  const env = loadBackground({ domFixture: OEBB_DOM(), tabUrl: OEBB_URL });
  env.chat.decision = () => resp429();
  const r1 = await env.send({ type: 'PREDICT_INPUT', mode: 'complete', input: 'найди го', history: [] });
  assert.equal(r1.success, true, 'predictions never fail the chat');
  assert.equal((r1.suggestions || []).length, 0, 'empty suggestions, no error surfaced');
  assert.equal(countKind(env, 'decision'), 1, 'noRateLimitRetry — a single attempt');
  const r2 = await env.send({ type: 'PREDICT_INPUT', mode: 'complete', input: 'найди го', history: [] });
  assert.equal(r2.cooldown, true, 'the recorded cooldown skips the provider for the next calls');
  assert.equal(countKind(env, 'decision'), 1, 'no extra provider traffic while cooling down');
});

// ── Source contract: the panel never claims an exhausted quota for rate_limit ──

test('sidepanel maps stop=rate_limit to an honest temporary message', () => {
  const src = fs.readFileSync(path.join(ROOT, 'src', 'sidepanel.js'), 'utf8');
  assert.match(src, /statusText = '⚠ лимит запросов — попробуй чуть позже'/);
});
