'use strict';
// Osmodive features: (1) model auto-escalation on stuck auto runs
// (escalationModel setting, shouldEscalateAuto trigger, escalateAutoModel
// NOTE emission), (2) the Local (Ollama / LM Studio) provider preset —
// explicit-only routing, placeholder key synthesis, OpenAI-compatible chat
// on localhost:11434/v1 without a mandatory key.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

const code = fs.readFileSync(path.join(__dirname, '..', 'src', 'background.js'), 'utf8');

// Mutable chrome.storage.local backing store — tests seed jev_settings/jev_keys
const store = {};
const sentMessages = []; // chrome.runtime.sendMessage recordings (escalation NOTE)
const L = { addListener() {} };
const ctx = {
  console,
  // no-op timers: background.js starts its MCP poll loop on load — real
  // timers would keep the node:test process alive forever
  setTimeout: () => 0, setInterval: () => 0, clearTimeout() {}, clearInterval() {},
  AbortSignal,
  crypto: { randomUUID: () => 'x' },
  importScripts() {},
  JevP12: { createSubmitGuard: () => ({ check: async () => ({ ok: true }) }) },
  JevRunPool: require('../src/core/jev-run-pool.js').JevRunPool,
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
    tabs: { query: async () => [], onUpdated: L, onRemoved: L, onActivated: L, group: async () => {}, create: async () => ({}), update: async () => ({}) },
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
// throwProviderHttpError classifies failures through JevGuards — the real
// module (normally importScripts'd by the service worker) must be present.
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'src', 'core', 'jev-guards.js'), 'utf8'), ctx);
vm.runInContext(code + '\n;globalThis.__x = { resolveLLMProvider, localActive, localApiBaseUrl, escalationModelFor, shouldEscalateAuto, escalateAutoModel, Storage, callZaiAPI, LOCAL_BASE };', ctx);
const X = ctx.__x;
const { Storage, LOCAL_BASE } = X;

function seedSettings(patch = {}) {
  store.jev_settings = { llmProvider: 'zai', model: 'glm-4-flash', ...patch };
}
function clearKeys() { delete store.jev_keys; }

test('resolveLLMProvider: local is explicit-only, never auto-selected', () => {
  seedSettings({ llmProvider: 'local' });
  assert.equal(X.resolveLLMProvider({}, store.jev_settings), 'local');
  // no llmProvider + only local-ish keys → never auto-local
  assert.equal(X.resolveLLMProvider({}, {}), 'zai');
  assert.equal(X.resolveLLMProvider({ ocKey: 'k' }, {}), 'opencode');
  assert.equal(X.resolveLLMProvider({ cmdKey: 'k' }, {}), 'commandcode');
  assert.equal(X.localActive({}, { llmProvider: 'local' }), true);
  assert.equal(X.localActive({}, { llmProvider: 'zai' }), false);
});

test('escalationModelFor: provider defaults when the setting is empty', () => {
  assert.equal(X.escalationModelFor({ llmProvider: 'zai' }, {}), 'glm-5.4');
  // Command Code: GLM lives under 'zai-org/' — 'z-ai/glm-5.4' 400s on the
  // endpoint (the bug this default change fixes)
  assert.equal(X.escalationModelFor({ llmProvider: 'commandcode' }, {}), 'zai-org/GLM-5.4');
  assert.equal(X.escalationModelFor({ llmProvider: 'opencode' }, {}), 'glm-5.4');
  assert.equal(X.escalationModelFor({ llmProvider: 'local' }, {}), 'glm-5.4');
});

test('escalationModelFor: explicit escalationModel wins over the default', () => {
  assert.equal(X.escalationModelFor({ llmProvider: 'zai', escalationModel: 'glm-4.6' }, {}), 'glm-4.6');
  assert.equal(X.escalationModelFor({ llmProvider: 'commandcode', escalationModel: 'z-ai/glm-4.6' }, {}), 'z-ai/glm-4.6');
});

test('getSettings: escalationModel defaults to empty string', async () => {
  clearKeys();
  delete store.jev_settings;
  const s = await Storage.getSettings();
  assert.equal(s.escalationModel, '');
});

test('getEffectiveKeys: local synthesizes the placeholder key, not a typesafe key', async () => {
  seedSettings({ llmProvider: 'local' });
  clearKeys();
  const keys = await Storage.getEffectiveKeys();
  assert.equal(keys.zaiKey, 'local'); // placeholder — z.ai-role gates pass
  assert.equal(keys.effectiveProvider, 'local');
  assert.ok(!keys.typesafeKey, 'decisions keep the user key — none synthesized');
  // A user-entered zaiKey wins over the placeholder
  store.jev_keys = { zaiKey: 'sk-real' };
  const keys2 = await Storage.getEffectiveKeys();
  assert.equal(keys2.zaiKey, 'sk-real');
  clearKeys();
});

test('localApiBaseUrl: preset, stale remote default and custom server', () => {
  assert.equal(X.localApiBaseUrl({}), LOCAL_BASE);
  assert.equal(X.localApiBaseUrl({ apiBaseUrl: 'http://localhost:1234/v1' }), 'http://localhost:1234/v1');
  // stale remote provider default (switched provider, URL not yet followed)
  assert.equal(X.localApiBaseUrl({ apiBaseUrl: 'https://api.z.ai/api/coding/paas/v4' }), LOCAL_BASE);
  assert.equal(X.localApiBaseUrl({ apiBaseUrl: 'https://opencode.ai/inference/go/' }), LOCAL_BASE);
});

test('local chat call: OpenAI-compatible POST, Bearer local placeholder, default model', async () => {
  seedSettings({ llmProvider: 'local', model: '' });
  clearKeys();
  const calls = [];
  const realFetch = ctx.fetch;
  ctx.fetch = async (url, opts) => {
    if (String(url).includes('/api/poll')) return { ok: true, status: 200, json: async () => ({}) };
    calls.push({ url: String(url), opts });
    return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: 'hi' } }], usage: { total_tokens: 5 } }) };
  };
  const r = await X.callZaiAPI([{ role: 'user', content: 'ping' }], store.jev_settings);
  ctx.fetch = realFetch;
  assert.equal(r.content, 'hi');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, `${LOCAL_BASE}/chat/completions`);
  assert.equal(calls[0].opts.headers.Authorization, 'Bearer local');
  const body = JSON.parse(calls[0].opts.body);
  assert.equal(body.model, 'llama3.2'); // default when settings.model is empty
  assert.equal(body.messages.length, 1);
});

test('local chat call: settings.model and a stored key are respected', async () => {
  seedSettings({ llmProvider: 'local', model: 'qwen3:8b' });
  store.jev_keys = { zaiKey: 'lm-studio-key' };
  const calls = [];
  const realFetch = ctx.fetch;
  ctx.fetch = async (url, opts) => {
    if (String(url).includes('/api/poll')) return { ok: true, status: 200, json: async () => ({}) };
    calls.push({ url: String(url), opts });
    return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: 'ok' } }] }) };
  };
  await X.callZaiAPI([{ role: 'user', content: 'ping' }], store.jev_settings);
  ctx.fetch = realFetch;
  assert.equal(calls[0].opts.headers.Authorization, 'Bearer lm-studio-key');
  assert.equal(JSON.parse(calls[0].opts.body).model, 'qwen3:8b');
  clearKeys();
});

test('shouldEscalateAuto: two consecutive no-change steps trigger, one does not', () => {
  // pageChanged of the current step measures the PREVIOUS action, so one
  // history entry with pageChanged:false + current false = two in a row
  const state = { history: [{ pageChanged: true }] };
  assert.equal(X.shouldEscalateAuto(state, false), false, 'first no-change measurement');
  state.history.push({ pageChanged: false });
  assert.equal(X.shouldEscalateAuto(state, false), true, 'two in a row = stuck');
  assert.equal(X.shouldEscalateAuto(state, true), false, 'page changed — not stuck');
  // one attempt per run
  state.escalationDone = true;
  assert.equal(X.shouldEscalateAuto(state, false), false);
  // non-step history entries (CHECK — no pageChanged) never trigger
  const state2 = { history: [{ pageChanged: false }, { operation: 'CHECK' }] };
  assert.equal(X.shouldEscalateAuto(state2, false), false);
});

test('shouldEscalateAuto: no-action stages (DONE/NOTE/SUBTASK) never count as stuck', () => {
  // multi-stage done progress executes nothing — a page-less pair of stages is
  // normal flow, not a stuck run (Skool Discovery «назови 5 групп»)
  for (const op of ['DONE', 'NOTE', 'SUBTASK', 'BLOCKED', 'CHECK', 'GUIDE']) {
    const state = { history: [{ operation: op, pageChanged: false }] };
    assert.equal(X.shouldEscalateAuto(state, false), false, `${op} stage must not escalate`);
  }
  // real action steps still trigger
  const state = { history: [{ operation: 'CLICK', pageChanged: false }] };
  assert.equal(X.shouldEscalateAuto(state, false), true, 'two real action steps with no change = stuck');
});

test('callZaiAPI: unsupported escalation model falls back to the base model once', async () => {
  seedSettings({ llmProvider: 'local', model: 'glm-4-flash' });
  clearKeys();
  const bodies = [];
  const realFetch = ctx.fetch;
  ctx.fetch = async (url, opts) => {
    if (String(url).includes('/api/poll')) return { ok: true, status: 200, json: async () => ({}) };
    bodies.push(JSON.parse(opts.body).model);
    if (bodies.length === 1) {
      return {
        ok: false, status: 400,
        text: async () => JSON.stringify({ error: { message: 'Model "z-ai/glm-5.4" is not supported on this endpoint.', type: 'invalid_request_error', param: 'model', code: 'unsupported_model' } })
      };
    }
    return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: 'ok' } }] }) };
  };
  const r = await X.callZaiAPI([{ role: 'user', content: 'ping' }], { ...store.jev_settings, model: 'z-ai/glm-5.4' });
  ctx.fetch = realFetch;
  assert.deepEqual(bodies, ['z-ai/glm-5.4', 'glm-4-flash'], 'one retry on the user\'s base model');
  assert.equal(r.content, 'ok', 'the run continues on the base model instead of dying');
});

test('callZaiAPI: unsupported BASE model is not retried — the error surfaces', async () => {
  seedSettings({ llmProvider: 'local', model: 'glm-4-flash' });
  clearKeys();
  const bodies = [];
  const realFetch = ctx.fetch;
  ctx.fetch = async (url, opts) => {
    if (String(url).includes('/api/poll')) return { ok: true, status: 200, json: async () => ({}) };
    bodies.push(JSON.parse(opts.body).model);
    return {
      ok: false, status: 400,
      text: async () => JSON.stringify({ error: { message: 'Model "glm-4-flash" is not supported on this endpoint.', code: 'unsupported_model' } })
    };
  };
  await assert.rejects(
    () => X.callZaiAPI([{ role: 'user', content: 'ping' }], store.jev_settings),
    (err) => err.code === 'unsupported_model');
  ctx.fetch = realFetch;
  assert.equal(bodies.length, 1, 'same model — no blind retry');
});

test('escalateAutoModel: flags the run once, emits the ⚡ NOTE, honors the setting', async () => {
  seedSettings({ llmProvider: 'zai', model: 'glm-4-flash' });
  clearKeys();
  sentMessages.length = 0;
  const state = { step: 4, history: [] };
  assert.equal(await X.escalateAutoModel(state), true);
  assert.equal(state.escalated, true, 'next decision step consumes the escalation');
  assert.equal(state.escalationDone, true, 'one attempt per run');
  assert.equal(state.escalationModel, 'glm-5.4');
  const note = sentMessages.find(m => m.operation === 'NOTE');
  assert.ok(note, 'panel progress NOTE emitted');
  assert.match(note.explanation, /⚡ эскалация модели → glm-5\.4/);
  // second call is a no-op
  assert.equal(await X.escalateAutoModel(state), false);
  assert.equal(sentMessages.filter(m => m.operation === 'NOTE').length, 1);
});

test('escalateAutoModel: skips when the model in use is already the escalation model', async () => {
  seedSettings({ llmProvider: 'zai', model: 'glm-5.4' });
  sentMessages.length = 0;
  const state = { step: 2, history: [] };
  assert.equal(await X.escalateAutoModel(state), false);
  assert.ok(!state.escalated);
  assert.ok(!state.escalationDone);
  assert.equal(sentMessages.filter(m => m.operation === 'NOTE').length, 0);
});

test('escalateAutoModel: explicit escalationModel is what the NOTE reports', async () => {
  seedSettings({ llmProvider: 'commandcode', model: 'z-ai/glm-5.3-flash', escalationModel: 'z-ai/glm-4.6' });
  sentMessages.length = 0;
  const state = { step: 1, history: [] };
  assert.equal(await X.escalateAutoModel(state), true);
  assert.equal(state.escalationModel, 'z-ai/glm-4.6');
  const note = sentMessages.find(m => m.operation === 'NOTE');
  assert.match(note.explanation, /⚡ эскалация модели → z-ai\/glm-4\.6/);
});
