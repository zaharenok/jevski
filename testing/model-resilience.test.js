'use strict';
// v0.3.7 provider resilience, pinned at both levels (rate-limit pattern):
//   unit — an empty stored settings.model restores the provider default (and
//          z.ai never sees the dead glm-4-flash again); an unsupported_model
//          400 logs once and never replays as a json-mode retry; Google-first
//          with the analysis unavailable needs a real search intent and the
//          query never carries the answer tail;
//   loop — a TypeSafe 401 in manual chat fails open to the chat-LLM decision
//          (or the text answer for questions) with ONE honest notice, instead
//          of killing the whole message.
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const BACKGROUND_SRC = fs.readFileSync(path.join(ROOT, 'src', 'background.js'), 'utf8');

function clone(v) { return v == null ? v : JSON.parse(JSON.stringify(v)); }

// ── Scripted provider responses ──
function respChat(content) {
  return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content } }], usage: { total_tokens: 5 } }) };
}
function resp400UnknownModel(model) {
  const body = JSON.stringify({ error: { code: '1211', message: `Unknown Model: ${model}` } });
  return { ok: false, status: 400, headers: { get: () => null }, text: async () => body, json: async () => JSON.parse(body) };
}
function respTypesafe401() {
  return { ok: false, status: 401, headers: { get: () => null }, text: async () => 'Unauthorized', json: async () => ({}) };
}
function respTypesafeDone() {
  return { ok: true, status: 200, json: async () => ({ model: 'jev-test', answers: { check0: { choice: 'MET' }, outcome: { choice: 'MET' }, operation: { choice: 'DONE', confidence: 1 } } }) };
}

const ANALYSIS_OK = JSON.stringify({ acceptance: [], constraints: [], choices: [], goal_type: 'command', subject: 'openbot', expected_elements: '', site: null, answer_lang: 'ru', subtasks: [] });
const NAV_NULL = JSON.stringify({ url: null, remaining_task: null });

// ── Background harness (fix-log-128 pattern) ──
function loadBackground({ settings = {}, tabUrl, typesafe = respTypesafeDone, analysis, zaiAlways, decision } = {}) {
  const recorded = { tabCreates: [], tabUpdates: [], executes: [], zaiFetches: [], typesafeFetches: [], warns: [] };
  const state = {
    jev_keys: { typesafeKey: 'ts-test', zaiKey: 'zai-test' },
    jev_settings: { llmProvider: 'zai', apiBaseUrl: 'https://api.z.ai/api/coding/paas/v4', ...settings },
    jev_sessions: []
  };
  const tab = { id: 7, active: true, windowId: 1, index: 1, url: tabUrl || 'https://openbot.org/', title: 'OpenBot', status: 'complete' };
  const dom = () => clone({
    url: tab.url, title: 'OpenBot',
    text: ('OpenBot is a browser agent. Docs GitHub quick start about pricing contact. ').repeat(4),
    actions: [
      { id: 'e1', node: 1, kind: 'click', label: 'Docs', role: 'link' },
      { id: 'e2', node: 2, kind: 'click', label: 'GitHub', role: 'link' },
      { id: 'e3', node: 3, kind: 'fill', label: 'search', role: 'searchbox' }
    ],
    w: 1200, h: 800, scroll: { y: 0, height: 800 }
  });

  const chat = {
    nav: () => respChat(NAV_NULL),
    analysis: () => (analysis ? analysis() : respChat(ANALYSIS_OK)),
    decision: () => respChat(typeof decision === 'function' ? decision() : decision)
  };

  const listeners = [];
  const chromeStub = {
    runtime: {
      id: 'jevski-test-extension',
      onMessage: { addListener: fn => listeners.push(fn) },
      onInstalled: { addListener: () => {} },
      onStartup: { addListener: () => {} },
      getURL: p => 'chrome-extension://jevski/' + String(p).replace(/^\/+/, ''),
      getManifest: () => ({ version: '0.3.7' }),
      sendMessage: async msg => { recorded.runtimeMessages.push(msg); return { approved: true }; }
    },
    alarms: { create: () => {}, onAlarm: { addListener: () => {} } },
    tabs: {
      query: async () => [tab],
      get: async id => (id === tab.id ? tab : (() => { throw new Error('No tab ' + id); })()),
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
        return { id: 100 + recorded.tabCreates.length, active: !!opts.active, url: opts.url, status: 'complete' };
      },
      update: async (id, props) => { recorded.tabUpdates.push({ id, props }); Object.assign(tab, props); return tab; },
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
          if (typeof keys === 'string') return { [keys]: clone(state[keys]) };
          if (Array.isArray(keys)) return Object.fromEntries(keys.map(k => [k, clone(state[k])]));
          return clone(state);
        },
        set: async obj => { Object.assign(state, clone(obj)); }
      },
      session: {
        get: async key => { const k = Array.isArray(key) ? key[0] : key; return state[k] !== undefined ? { [k]: clone(state[k]) } : {}; },
        set: async obj => { Object.assign(state, clone(obj)); },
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
    if (u.includes('api.typesafe.ai')) {
      recorded.typesafeFetches.push(u);
      return typesafe();
    }
    if (u.includes('api.z.ai')) {
      let body = {};
      try { body = JSON.parse(opts.body || '{}'); } catch {}
      recorded.zaiFetches.push({ model: body.model, json: !!(body.response_format && body.response_format.type === 'json_object') });
      if (zaiAlways) return zaiAlways(body);
      const sys = String((body.messages && body.messages[0] && body.messages[0].content) || '');
      const kind = sys.startsWith('Analyze the user task') ? 'analysis'
        : sys.includes('классификатор навигационных намерений') ? 'nav'
        : 'decision';
      return chat[kind]();
    }
    return { ok: false, status: 404, text: async () => 'nf', json: async () => ({}) };
  };

  const sandbox = {
    console: {
      log: () => {},
      warn: (...a) => { recorded.warns.push(a.map(String).join(' ')); },
      error: () => {}
    },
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
    '\n;globalThis.__x = { Storage, callZaiAPI, callZaiAPINative, wantsGoogleFirst, googleSearchQueryFor, navTargetFromGoal, clearProviderCooldowns };',
    ctx, { filename: 'background.js' });
  const X = ctx.__x;

  const send = (message, sender = { id: chromeStub.runtime.id }) => new Promise(resolve => {
    listeners[0](message, sender, resolve);
  });
  return { ctx, X, chrome: chromeStub, recorded, state, send };
}

const GOOGLE = 'https://www.google.com/';

// ── (1a) Settings guard: empty stored model → provider default ──

test('empty stored model restores the provider default on read', async () => {
  const env = loadBackground({ settings: { model: '' } });
  const s = await env.X.Storage.getSettings();
  assert.equal(s.model, 'glm-5.3-flash', 'empty model → z.ai default restored');
  const warnCount = env.recorded.warns.filter(w => w.includes('stored chat model was empty')).length;
  assert.ok(warnCount >= 1, 'the restore is logged');
  await env.X.Storage.getSettings();
  await env.X.Storage.getSettings();
  assert.equal(env.recorded.warns.filter(w => w.includes('stored chat model was empty')).length, warnCount, 'logged once — later reads stay silent');
});

test('empty model with commandcode provider restores the stored CC model', async () => {
  const env = loadBackground({ settings: { model: '', llmProvider: 'commandcode', cmdModel: 'z-ai/glm-5.4' } });
  const s = await env.X.Storage.getSettings();
  assert.equal(s.model, 'z-ai/glm-5.4', 'cmdModel wins for commandcode');
});

test('whitespace-only stored model restores the default too', async () => {
  const env = loadBackground({ settings: { model: '   ' } });
  const s = await env.X.Storage.getSettings();
  assert.equal(s.model, 'glm-5.3-flash');
});

// ── (1b) The z.ai call never carries the dead fallback model ──

test('z.ai request with empty settings.model sends glm-5.3-flash, never glm-4-flash', async () => {
  const env = loadBackground();
  await env.X.callZaiAPINative([{ role: 'user', content: 'hi' }], { model: '', apiBaseUrl: 'https://api.z.ai/api/coding/paas/v4' }, {});
  assert.equal(env.recorded.zaiFetches[0].model, 'glm-5.3-flash', 'request body carries the live default');
});

// ── (2) unsupported_model 400 → one log line, no json-mode replay ──

test('unsupported_model 400 on a json call: single request, no json-retry log', async () => {
  const env = loadBackground({
    settings: { model: 'glm-5.3-flash' },
    zaiAlways: body => resp400UnknownModel(body.model || 'none')
  });
  const settings = await env.X.Storage.getSettings();
  let threw = null;
  try {
    await env.X.callZaiAPI([{ role: 'user', content: '{}' }], settings, { json: true });
  } catch (err) { threw = err; }
  assert.ok(threw, 'the 400 propagates');
  assert.equal(threw.code, 'unsupported_model');
  assert.equal(env.recorded.zaiFetches.length, 1, 'exactly one provider request (no json-mode replay)');
  assert.equal(env.recorded.warns.filter(w => w.includes('json mode rejected')).length, 0, 'no "json mode rejected" log for a model-id 400');
});

// ── (3) TypeSafe 401 in manual chat fails open ──

test('manual chat with TypeSafe 401: chat-LLM decision card instead of fatal', async () => {
  const env = loadBackground({ typesafe: respTypesafe401, decision: 'click 1 "Docs"' });
  const r = await env.send({ type: 'CHAT_MESSAGE', userMessage: 'открой документацию openbot' });
  assert.equal(r.success, true, `expected fail-open success, got: ${JSON.stringify({ success: r.success, content: r.content })}`);
  assert.ok(r.content.includes('TypeSafe недоступен'), 'ONE honest notice present');
  assert.ok(r.action, 'decision card returned');
  assert.equal(r.action.action.kind, 'click');
  assert.equal(r.action.action.node, 1);
  assert.equal(r.typeSafeResult?.fallbackEngine, 'onecall');
  assert.ok(env.recorded.typesafeFetches.length >= 1, 'TypeSafe was actually called (and 401ed)');
});

test('manual question with TypeSafe 401: chat-LLM text answer instead of fatal', async () => {
  const env = loadBackground({
    typesafe: respTypesafe401,
    decision: 'say "OpenBot — открытый браузерный агент."\ndone'
  });
  const r = await env.send({ type: 'CHAT_MESSAGE', userMessage: 'что это за проект?' });
  assert.equal(r.success, true, `expected fail-open success, got: ${JSON.stringify({ success: r.success, content: r.content })}`);
  assert.ok(r.content.includes('TypeSafe недоступен'), 'notice present');
  assert.ok(r.content.includes('браузерный агент'), 'the answer text is delivered');
  assert.equal(r.action ?? null, null, 'no action card for an answer');
});

test('manual chat with TypeSafe 401 and unusable chat reply: falls through to the text answer', async () => {
  const env = loadBackground({
    typesafe: respTypesafe401,
    decision: 'blocked'
  });
  const r = await env.send({ type: 'CHAT_MESSAGE', userMessage: 'открой документацию openbot' });
  assert.equal(r.success, true, `text answer expected, got: ${JSON.stringify({ success: r.success, content: r.content })}`);
  assert.ok(r.content.includes('TypeSafe недоступен'), 'notice carried into the text answer');
  assert.ok(!r.action, 'no decision card');
});

// ── (4) Analysis failure keeps navigation sane ──

test('wantsGoogleFirst with null analysis: only real search intents go to Google', () => {
  const env = loadBackground();
  const W = env.X.wantsGoogleFirst;
  assert.equal(W('дай инфо?', null, null, { url: GOOGLE }), false, 'bare follow-up keeps the page');
  assert.equal(W('поищи openbot и скажи коротко о чем этот проект', null, null, { url: GOOGLE }), true, 'search verb still Google-first');
  assert.equal(W('найди отель в вене', null, null, { url: GOOGLE }), true);
  assert.equal(W('что это за проект?', { goal_type: 'question' }, null, { url: GOOGLE }), false, 'analysis present: unchanged');
  assert.equal(W('найди цены на нефть', { goal_type: 'search', site: null }, null, { url: 'https://finance.yahoo.com/' }), false, 'real site keeps priority');
});

test('googleSearchQueryFor strips the answer tail and the search verb', () => {
  const env = loadBackground();
  const Q = env.X.googleSearchQueryFor;
  assert.equal(Q('поищи openbot и скажи коротко о чем этот проект', null), 'openbot');
  assert.equal(Q('найди отель в вене', null), 'отель в вене');
  assert.equal(Q('найди статьи про внж и дай инфо', null), 'статьи про внж');
  assert.equal(Q('поиск openbot', null), 'openbot');
  assert.equal(Q('openbot', null), 'openbot', 'no verb, no tail — unchanged');
});

test('google-first navigation query never contains the question tail (loop)', async () => {
  const env = loadBackground({
    tabUrl: GOOGLE,
    typesafe: respTypesafeDone,
    analysis: () => respChat('not json at all'), // analysis fails → null (fail-open)
    decision: 'done'
  });
  await env.send({ type: 'CHAT_MESSAGE', userMessage: 'поищи openbot и скажи коротко о чем этот проект' });
  const qUpdate = env.recorded.tabUpdates.find(u => String(u.props.url || '').includes('google.com/search'));
  assert.ok(qUpdate, 'google-first navigation happened');
  const q = decodeURIComponent(String(qUpdate.props.url).split('q=')[1] || '');
  assert.ok(!q.includes('скажи'), `query must not carry the answer tail: ${q}`);
  assert.equal(q, 'openbot');
});
