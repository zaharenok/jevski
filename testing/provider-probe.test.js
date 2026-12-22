'use strict';
// v0.3.8 validation probe — the user must LEARN about a falling provider at
// validation time (VALIDATE + MODELS), not mid-chat through 400/429 storms:
//   background — after the key passes /models, FETCH_MODELS runs ONE tiny
//                chat completion (max_tokens 8, temperature 0, no retries)
//                and answers probe:{status,model,message}; a failed probe is
//                data, never an error; a failed validation never persists
//                anything;
//   panel — a failed validation keeps the stored model in the select (the
//           model:'' incident), success with a missing stored model
//           preselects the first chat-capable model WITHOUT saving, and the
//           probe verdict renders as a line under the models select.
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const BACKGROUND_SRC = fs.readFileSync(path.join(ROOT, 'src', 'background.js'), 'utf8');
const SIDEPANEL_SRC = fs.readFileSync(path.join(ROOT, 'src', 'sidepanel.js'), 'utf8');
const SIDEPANEL_HTML = fs.readFileSync(path.join(ROOT, 'src', 'sidepanel.html'), 'utf8');
const ProbeUI = require(path.join(ROOT, 'src', 'core', 'provider-probe-ui.js'));

const ZAI_BASE = 'https://api.z.ai/api/coding/paas/v4';
const OC_BASE = 'https://opencode.ai/inference/go';

// ── Scripted provider responses ──
function respModels(list) {
  return { ok: true, status: 200, json: async () => ({ data: list.map(id => ({ id })) }) };
}
function respModelsError(status, body) {
  return { ok: false, status, headers: { get: () => null }, text: async () => body, json: async () => JSON.parse(body) };
}
function respChatOk() {
  return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: 'ok' } }], usage: { total_tokens: 5 } }) };
}
function respChatError(status, body) {
  return { ok: false, status, headers: { get: () => null }, text: async () => body, json: async () => JSON.parse(body) };
}

// ── Background harness (model-resilience pattern) ──
function loadBackground({ settings = {}, models = () => respModels(['glm-5.3-flash', 'glm-4.7-flash']), chat = respChatOk } = {}) {
  const recorded = { modelsFetches: [], chatCalls: [], storageSets: [] };
  const state = {
    jev_keys: { zaiKey: 'zai-test', typesafeKey: 'ts-test' },
    jev_settings: { llmProvider: 'zai', apiBaseUrl: ZAI_BASE, model: 'glm-5.3-flash', ...settings },
    jev_sessions: []
  };

  const listeners = [];
  const chromeStub = {
    runtime: {
      id: 'jevski-test-extension',
      onMessage: { addListener: fn => listeners.push(fn) },
      onInstalled: { addListener: () => {} },
      onStartup: { addListener: () => {} },
      getURL: p => 'chrome-extension://jevski/' + String(p).replace(/^\/+/, ''),
      getManifest: () => ({ version: '0.3.8' }),
      sendMessage: async () => ({ approved: true })
    },
    alarms: { create: () => {}, onAlarm: { addListener: () => {} } },
    tabs: {
      query: async () => [],
      get: async () => { throw new Error('no tab'); },
      sendMessage: async () => ({ ready: true }),
      onActivated: { addListener: () => {} },
      onUpdated: { addListener: () => {} },
      onRemoved: { addListener: () => {} },
      group: async () => 1,
      ungroup: async () => {},
      create: async () => ({ id: 1 }),
      update: async () => ({}),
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
    windows: { update: async () => ({}) },
    storage: {
      local: {
        get: async keys => {
          if (typeof keys === 'string') return { [keys]: JSON.parse(JSON.stringify(state[keys] ?? null)) };
          if (Array.isArray(keys)) return Object.fromEntries(keys.map(k => [k, JSON.parse(JSON.stringify(state[k] ?? null))]));
          return JSON.parse(JSON.stringify(state));
        },
        set: async obj => {
          recorded.storageSets.push(Object.keys(obj));
          Object.assign(state, JSON.parse(JSON.stringify(obj)));
        }
      },
      session: {
        get: async key => ({}),
        set: async () => {},
        remove: async () => {}
      }
    }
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
    if (u.endsWith('/models')) {
      recorded.modelsFetches.push({ url: u, method: (opts.method || 'GET') });
      return models();
    }
    if (u.includes('/chat/completions')) {
      let body = {};
      try { body = JSON.parse(opts.body || '{}'); } catch {}
      recorded.chatCalls.push({
        url: u,
        model: body.model,
        max_tokens: body.max_tokens,
        temperature: body.temperature,
        messages: body.messages,
        headers: opts.headers || {}
      });
      return chat();
    }
    return { ok: false, status: 404, text: async () => 'nf', json: async () => ({}) };
  };

  const sandbox = {
    console: { log: () => {}, warn: () => {}, error: () => {} },
    URL, URLSearchParams, AbortSignal,
    crypto: { randomUUID: () => '12345678-90ab-cdef-1234-567890abcdef' },
    chrome: chromeStub,
    fetch: fetchFn,
    setTimeout, clearTimeout, setInterval: () => 0, clearInterval: () => {},
    performance: { now: () => Date.now() },
    structuredClone: v => JSON.parse(JSON.stringify(v))
  };
  const ctx = vm.createContext(sandbox);
  sandbox.importScripts = (...files) => {
    for (const f of files) {
      const full = path.join(ROOT, 'src', f);
      if (!fs.existsSync(full)) throw new Error('missing script: ' + f);
      vm.runInContext(fs.readFileSync(full, 'utf8'), ctx, { filename: f });
    }
  };
  vm.runInContext(BACKGROUND_SRC, ctx, { filename: 'background.js' });

  const send = (message, sender = { id: chromeStub.runtime.id }) => new Promise(resolve => {
    listeners[0](message, sender, resolve);
  });
  return { chrome: chromeStub, recorded, state, send };
}

const fetchModelsMsg = (over = {}) => ({
  type: 'FETCH_MODELS',
  provider: 'zai',
  baseUrl: ZAI_BASE,
  apiKey: 'zai-test',
  ...over
});

// ── (1) Probe classification: each class → correct payload + message ──

test('probe ok: one models GET + one tiny chat POST, probe carries model and Russian ok line', async () => {
  const env = loadBackground();
  const r = await env.send(fetchModelsMsg());
  assert.equal(r.success, true, 'validation succeeds');
  assert.equal(r.validated, true);
  assert.ok(r.models.length >= 2, 'model list returned');
  assert.equal(env.recorded.modelsFetches.length, 1, 'exactly one /models request');
  assert.equal(env.recorded.chatCalls.length, 1, 'exactly ONE probe chat call (cost discipline)');
  const call = env.recorded.chatCalls[0];
  assert.equal(call.model, 'glm-5.3-flash', 'probe uses the stored model');
  assert.equal(call.max_tokens, 8, 'tiny probe budget');
  assert.equal(call.temperature, 0, 'deterministic probe');
  assert.equal(call.url, `${ZAI_BASE}/chat/completions`, 'real z.ai chat path');
  assert.ok(Array.isArray(call.messages) && call.messages.length >= 1, 'trivial prompt shipped');
  assert.equal(r.probe.status, 'ok');
  assert.equal(r.probe.model, 'glm-5.3-flash');
  assert.ok(r.probe.message.includes('Ключ ок'), `ok message: ${r.probe.message}`);
  assert.ok(r.probe.message.includes('отвечает'), `ok message names the working model: ${r.probe.message}`);
});

test('probe auth: chat 401 → status auth, key advice', async () => {
  const env = loadBackground({ chat: () => respChatError(401, '{"error":{"message":"bad key"}}') });
  const r = await env.send(fetchModelsMsg());
  assert.equal(r.success, true, 'the key LIST is valid — models still come back');
  assert.ok(r.models.length >= 1);
  assert.equal(r.probe.status, 'auth');
  assert.ok(r.probe.message.includes('ключ'), `auth message: ${r.probe.message}`);
});

test('probe unsupported_model: z.ai 400 code 1211 "Unknown Model"', async () => {
  const env = loadBackground({
    settings: { model: 'glm-4-flash' },
    chat: () => respChatError(400, '{"error":{"code":"1211","message":"Unknown Model: glm-4-flash"}}')
  });
  const r = await env.send(fetchModelsMsg());
  assert.equal(r.success, true);
  assert.equal(r.probe.status, 'unsupported_model');
  assert.equal(r.probe.model, 'glm-4-flash');
  assert.ok(r.probe.message.includes('не поддерживается'), `message: ${r.probe.message}`);
  assert.ok(r.probe.message.includes('выбери из списка'), `message directs to the list: ${r.probe.message}`);
});

test('probe rate_or_credits: 429 "insufficient credits while other requests are still running"', async () => {
  const env = loadBackground({
    chat: () => respChatError(429, '{"error":{"message":"insufficient credits while other requests are still running"}}')
  });
  const r = await env.send(fetchModelsMsg());
  assert.equal(r.success, true);
  assert.equal(r.probe.status, 'rate_or_credits');
  assert.ok(r.probe.message.includes('кредиты'), `message: ${r.probe.message}`);
  assert.ok(r.probe.message.includes('баланс'), `message mentions the balance: ${r.probe.message}`);
});

test('probe network: fetch throws → status network, calm line, no throw into the chat', async () => {
  const env = loadBackground({ chat: () => { throw new TypeError('fetch failed'); } });
  const r = await env.send(fetchModelsMsg());
  assert.equal(r.success, true, 'probe failure stays data');
  assert.equal(r.probe.status, 'network');
  assert.ok(r.probe.message.includes('недоступен'), `message: ${r.probe.message}`);
});

test('probe other: unexpected 500 carries a short body excerpt', async () => {
  const env = loadBackground({ chat: () => respChatError(500, '{"error":{"message":"server exploded badly and in detail"}}') });
  const r = await env.send(fetchModelsMsg());
  assert.equal(r.success, true);
  assert.equal(r.probe.status, 'other');
  assert.ok(r.probe.message.includes('500'), `message: ${r.probe.message}`);
});

// ── (2) Cost + honesty guards around the probe ──

test('failed key validation: no probe request, no probe field, nothing persisted', async () => {
  const env = loadBackground({ models: () => respModelsError(401, '{"error":"unauthorized"}') });
  const before = JSON.stringify(env.state.jev_settings);
  const r = await env.send(fetchModelsMsg());
  assert.equal(r.success, false);
  assert.ok(r.error.includes('401'), `error names the failure: ${r.error}`);
  assert.equal(r.probe, undefined, 'no probe on a failed validation');
  assert.equal(env.recorded.chatCalls.length, 0, 'the dead key never reaches the chat endpoint');
  assert.equal(JSON.stringify(env.state.jev_settings), before, 'validation persists nothing');
  assert.equal(env.recorded.storageSets.filter(k => k.includes('jev_settings')).length, 0, 'no settings write');
});

test('successful validation never rewrites the stored model (no auto-save)', async () => {
  const env = loadBackground({ settings: { model: 'glm-4-flash' } });
  await env.send(fetchModelsMsg());
  assert.equal(env.state.jev_settings.model, 'glm-4-flash', 'stored model untouched by validation');
  assert.equal(env.recorded.storageSets.filter(k => k.includes('jev_settings')).length, 0, 'no settings write');
});

test('opencode probe rides the real Go chat path with the session header', async () => {
  const env = loadBackground({
    models: () => respModels(['glm-5.3-flash', 'qwen3-coder']),
    chat: respChatOk
  });
  const r = await env.send(fetchModelsMsg({ provider: 'opencode', baseUrl: OC_BASE, apiKey: 'oc-test' }));
  assert.equal(r.success, true);
  assert.equal(r.probe.status, 'ok');
  const call = env.recorded.chatCalls[0];
  assert.equal(call.url, `${OC_BASE}/openai/v1/chat/completions`, 'the OpenCode Go chat endpoint');
  assert.equal(call.headers['x-opencode-session'], 'jev_1234567890abcdef12345678', 'session header present');
  assert.equal(call.model, 'glm-5.3-flash', 'plain model id (provider-scoped ids fall back to the default)');
});

// ── (3) Panel: probe verdict lines ──

test('describeProbe maps every classification to its honest line + color', () => {
  const ok = ProbeUI.describeProbe({ status: 'ok', model: 'glm-5.3-flash', message: 'Ключ ок, модель glm-5.3-flash отвечает' });
  assert.ok(ok.text.includes('отвечает'));
  assert.equal(ok.color, '#00ff41');

  const unsup = ProbeUI.describeProbe({ status: 'unsupported_model', model: 'glm-4-flash', message: 'Ключ ок, но модель glm-4-flash провайдером не поддерживается — выбери из списка' });
  assert.ok(unsup.text.includes('не поддерживается'));
  assert.equal(unsup.color, '#ffb347');

  const rate = ProbeUI.describeProbe({ status: 'rate_or_credits', model: 'glm-5.3-flash', message: 'Провайдер отвечает, но лимит/кредиты исчерпаны — подожди или пополни баланс' });
  assert.ok(rate.text.includes('лимит/кредиты исчерпаны'));
  assert.equal(rate.color, '#ffb347');

  const net = ProbeUI.describeProbe({ status: 'network', model: 'glm-5.3-flash', message: 'Провайдер недоступен (сеть или таймаут)' });
  assert.ok(net.text.includes('недоступен'));
  assert.equal(net.color, '#ffb347');

  const auth = ProbeUI.describeProbe({ status: 'auth', model: 'glm-5.3-flash', message: 'z.ai: неверный API-ключ (401) — проверь ключ в настройках.' });
  assert.ok(auth.text.includes('ключ'));
  assert.equal(auth.color, '#ff3333');

  const fallback = ProbeUI.describeProbe(null, 'key rejected');
  assert.equal(fallback.text, 'key rejected');
});

// ── (4) Panel: the select never loses the stored model ──

// Minimal <select> stub — the same surface fetchModels touches. Assigning
// innerHTML = '' clears the options, like the real element.
function stubSelect(options, value) {
  const el = {
    options,
    innerHTML: '',
    style: {},
    appendChild(opt) { el.options.push(opt); },
    querySelector(sel) {
      const m = sel.match(/\[value="((?:[^"\\]|\\.)*)"\]/);
      return m && el.options.some(o => o.value === m[1]) ? {} : null;
    }
  };
  Object.defineProperty(el, 'innerHTML', {
    get: () => '',
    set: (v) => { if (v === '') el.options.length = 0; }
  });
  el.value = value || '';
  return el;
}
const opt = (id) => ({ value: id, textContent: id });

test('failed validation keeps the stored model in the (rendered) select', () => {
  const sel = stubSelect([opt('glm-4-flash'), opt('glm-5.3-flash')], 'glm-4-flash');
  const keeps = ProbeUI.keepSelectOnFailure(sel);
  assert.equal(keeps, true, 'select still carries a real model');
  assert.equal(sel.value, 'glm-4-flash', 'stored model stays selected');
  assert.equal(sel.innerHTML, '', 'failure path never rewrites the options');
});

test('failed validation with only the placeholder keeps it hidden', () => {
  const sel = stubSelect([{ value: '', textContent: '— validate the key to load models —' }], '');
  assert.equal(ProbeUI.keepSelectOnFailure(sel), false, 'nothing real to keep');
});

test('success with stored model missing from list preselects the first chat model', () => {
  const sel = stubSelect([{ value: '', textContent: '— validate the key to load models —' }], '');
  const chosen = ProbeUI.applyModelsToSelect(sel, ['glm-4.7-flash', 'glm-5.3-flash'], 'glm-4-flash');
  assert.equal(chosen, 'glm-4.7-flash', 'first chat-capable model preselected');
  assert.equal(sel.value, 'glm-4.7-flash');
  assert.equal(sel.options.length, 2, 'list rendered');
});

test('success re-selects the stored model when the provider still lists it', () => {
  const sel = stubSelect([opt('z-ai/glm-4-flash')], 'z-ai/glm-4-flash');
  const chosen = ProbeUI.applyModelsToSelect(sel, ['z-ai/glm-5.3-flash', 'z-ai/glm-4-flash'], 'z-ai/glm-4-flash');
  assert.equal(chosen, 'z-ai/glm-4-flash', 'stored model wins');
  assert.equal(sel.value, 'z-ai/glm-4-flash');
});

test('applyModelsToSelect never leaves an empty select on a non-empty list', () => {
  const sel = stubSelect([], '');
  ProbeUI.applyModelsToSelect(sel, ['glm-5.3-flash'], '');
  assert.ok(sel.options.length >= 1 && sel.value, `select holds "${sel.value}"`);
});

// ── (5) Structural guards: wiring + the old destroy bug stays dead ──

test('sidepanel wires the probe line under the models select and never destroys it', () => {
  assert.match(SIDEPANEL_HTML, /id="model-probe-status"/, 'probe line element present');
  assert.match(SIDEPANEL_HTML, /<script src="core\/provider-probe-ui\.js"><\/script>/, 'probe UI helpers load before sidepanel.js');
  assert.ok(!SIDEPANEL_SRC.includes('— no models found —'), 'the old empty-the-select bug stays dead');
  const fm = SIDEPANEL_SRC.slice(SIDEPANEL_SRC.indexOf('async function fetchModels'), SIDEPANEL_SRC.indexOf('async function refreshTabs'));
  assert.ok(!/saveSettingsForm|SAVE_SETTINGS/.test(fm), 'validation never saves (selection only)');
  assert.match(fm, /keepSelectOnFailure/, 'failure path keeps the select');
  assert.match(fm, /applyModelsToSelect/, 'success path goes through the tested helper');
  assert.match(fm, /renderProbeLine\(response\.probe/, 'probe verdict rendered');
});
