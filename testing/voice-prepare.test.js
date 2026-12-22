// VOICE_PREPARE handler (v0.3.5) — vm harness with mocked chrome + fetch.
//
// Proves the two things the «голосовое не сработало» report needed:
//   1. the happy path mints credentials and returns the shape voice.js expects;
//   2. every failure answers {success:false, error} with a Russian, step-named
//      message (never a hang, never an English stack, never a silent undefined),
//      and the failing step lands in the [BG][VOICE] log.
//
// No real keys, tokens or network: fetch is a stub and the keys below are
// obviously fake placeholders.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');

function loadBackground({ keys = {}, settings = {}, fetchImpl } = {}) {
  const state = {
    jev_keys: { zaiKey: '', typesafeKey: '', jevskiKey: '', cmdKey: '', ocKey: '', geminiKey: '', openaiKey: '', ...keys },
    jev_settings: { ...settings }
  };
  const fetches = [];      // every non-bridge fetch: {url, opts}
  const timeouts = [];     // ms values handed to AbortSignal.timeout
  const logs = [];         // console lines (JevLog prints through console)
  const messageListeners = [];

  // Fake AbortSignal: records the requested timeout instead of arming a real
  // timer (the harness would otherwise keep Node alive for 15s per call).
  class FakeAbortSignal {
    constructor() { this.aborted = false; this.reason = null; }
    addEventListener() {}
    removeEventListener() {}
    static timeout(ms) { timeouts.push(ms); return new FakeAbortSignal(); }
  }

  const fetchFn = async (url, opts = {}) => {
    const u = String(url);
    // MCP bridge poll/result traffic is background noise — never asserted on.
    if (u.includes('localhost:8766/api/poll')) return { ok: false, status: 204, json: async () => null };
    if (u.includes('localhost:8766/api/result')) return { ok: true, status: 200, json: async () => ({ ok: true }) };
    fetches.push({ url: u, opts });
    if (!fetchImpl) throw new Error('unexpected fetch: ' + u);
    return fetchImpl(u, opts, fetches.length);
  };

  const tab = { id: 7, active: true, windowId: 1, url: 'https://example.com/', title: 'Example' };
  const chrome = {
    runtime: {
      id: 'jevski-test',
      onMessage: { addListener: fn => messageListeners.push(fn) },
      onInstalled: { addListener: () => {} },
      getURL: p => 'chrome-extension://jevski/' + String(p).replace(/^\/+/, ''),
      getManifest: () => ({ version: '0.3.5' }),
      sendMessage: () => {}
    },
    alarms: { create: () => {}, onAlarm: { addListener: () => {} } },
    tabs: {
      query: async () => [tab],
      get: async () => tab,
      sendMessage: async () => ({ ready: true }),
      onActivated: { addListener: () => {} },
      group: async () => 1,
      ungroup: async () => {},
      create: async () => ({ id: 8 }),
      update: async () => ({}),
      remove: async () => {}
    },
    tabGroups: { update: async () => {} },
    scripting: { executeScript: async () => [{ result: true }], insertCSS: async () => {}, removeCSS: async () => {} },
    sidePanel: { setPanelBehavior: async () => {} },
    action: { onClicked: { addListener: () => {} }, setBadgeText: () => {}, setBadgeBackgroundColor: () => {}, setTitle: () => {} },
    storage: {
      local: {
        get: async (keys_) => {
          if (typeof keys_ === 'string') return { [keys_]: state[keys_] };
          if (Array.isArray(keys_)) return Object.fromEntries(keys_.map(k => [k, state[k]]));
          return { ...state };
        },
        set: async (obj) => { Object.assign(state, obj); }
      },
      session: { get: async () => ({}), set: async () => {}, remove: async () => {} }
    },
    windows: { update: async () => ({}) }
  };

  const sandbox = {
    console: {
      log: (...a) => logs.push(a.join(' ')),
      warn: (...a) => logs.push(a.join(' ')),
      error: (...a) => logs.push(a.join(' '))
    },
    URL, URLSearchParams, AbortSignal: FakeAbortSignal, AbortController,
    chrome, fetch: fetchFn,
    setTimeout: () => 0, clearTimeout: () => {}, setInterval: () => 0, clearInterval: () => {}
  };
  const ctx = vm.createContext(sandbox);
  sandbox.importScripts = (...files) => {
    for (const f of files) {
      const full = path.join(ROOT, 'src', f);
      if (!fs.existsSync(full)) throw new Error('missing script: ' + f);
      vm.runInContext(fs.readFileSync(full, 'utf8'), ctx, { filename: f });
    }
  };
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'src', 'background.js'), 'utf8'), ctx, { filename: 'background.js' });

  const send = message => new Promise((resolve) => {
    const listener = messageListeners[0];
    if (!listener) throw new Error('message listener not registered');
    listener(message, { id: chrome.runtime.id }, resolve);
  });
  return { send, fetches, timeouts, logs, state };
}

const ok = (body) => ({ ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body) });
const fail = (status, body) => ({ ok: false, status, json: async () => ({}), text: async () => String(body || '') });

// ── google ──────────────────────────────────────────────────────────────

test('VOICE_PREPARE google: mints interaction + token, returns the voice.js shape', async () => {
  const GEMINI_KEY = 'fake-gemini-key-for-tests';
  const env = loadBackground({
    keys: { geminiKey: GEMINI_KEY },
    settings: { voiceProvider: 'google' },
    fetchImpl: async (url) => {
      if (url.endsWith('/v1beta/interactions')) return ok({ id: 'int-test-1' });
      if (url.includes('/interactions/int-test-1/auth_tokens')) {
        return ok({ auth_token: 'fake-short-lived-token', expires_at: '2026-12-22T11:00:00Z' });
      }
      throw new Error('unexpected url: ' + url);
    }
  });
  const res = await env.send({ type: 'VOICE_PREPARE', context: 'https://example.com/ — Example' });
  assert.equal(res.success, true);
  assert.equal(res.provider, 'google');
  assert.equal(res.model, 'gemini-live-duplex-1');
  assert.equal(res.voice, 'Fola');
  assert.equal(res.language, 'ru-RU');
  assert.equal(res.interactionId, 'int-test-1');
  assert.equal(res.authToken, 'fake-short-lived-token');
  assert.equal(res.expiresAt, '2026-12-22T11:00:00Z');
  assert.match(res.instructions, /Jevski/);
  assert.match(res.instructions, /example\.com/);

  // both requests went out, each armed with a hard timeout
  assert.equal(env.fetches.length, 2);
  assert.ok(env.fetches[0].url.endsWith('/v1beta/interactions'));
  assert.match(env.fetches[1].url, /\/interactions\/int-test-1\/auth_tokens$/);
  assert.equal(env.timeouts.length, 2);
  assert.ok(env.timeouts.every(ms => ms >= 5000), 'fetches must carry a timeout signal');

  // the long-lived key never reaches the wire as a URL and never reaches the log
  assert.ok(!env.fetches.some(f => f.url.includes(GEMINI_KEY)), 'key must not leak into URLs');
  assert.ok(!env.logs.some(l => l.includes(GEMINI_KEY)), 'key must not leak into logs');
  assert.ok(!env.logs.some(l => l.includes('fake-short-lived-token')), 'token must not leak into logs');
  assert.ok(env.logs.some(l => l.includes('[VOICE]') && l.includes('VOICE_PREPARE google/gemini-live-duplex-1: start')));
  assert.ok(env.logs.some(l => l.includes('ready (token minted')), 'success must be logged, not silent');
});

test('VOICE_PREPARE google: accepts the {name:"interactions/<id>"} response form', async () => {
  const env = loadBackground({
    keys: { geminiKey: 'fake-key' },
    settings: { voiceProvider: 'google' },
    fetchImpl: async (url) => url.endsWith('/v1beta/interactions')
      ? ok({ name: 'interactions/abc-9' })
      : ok({ token: 'tok-alt' })
  });
  const res = await env.send({ type: 'VOICE_PREPARE' });
  assert.equal(res.success, true);
  assert.equal(res.interactionId, 'abc-9');
  assert.equal(res.authToken, 'tok-alt');
});

test('VOICE_PREPARE google: missing key answers in Russian, no fetches', async () => {
  const env = loadBackground({ keys: {}, settings: { voiceProvider: 'google' } });
  const res = await env.send({ type: 'VOICE_PREPARE' });
  assert.equal(res.success, false);
  assert.equal(typeof res.error, 'string');
  assert.match(res.error, /Нет API-ключа Gemini/);
  assert.match(res.error, /VOICE/);
  assert.equal(env.fetches.length, 0);
});

test('VOICE_PREPARE google: HTTP 401 → Russian error naming the failing step', async () => {
  const env = loadBackground({
    keys: { geminiKey: 'fake-key' },
    settings: { voiceProvider: 'google' },
    fetchImpl: async () => fail(401, '{"error":{"code":401}}')
  });
  const res = await env.send({ type: 'VOICE_PREPARE' });
  assert.equal(res.success, false);
  assert.match(res.error, /создание сеанса/);
  assert.match(res.error, /ключ отклонён \(HTTP 401\)/);
  assert.ok(env.logs.some(l => l.includes('FAILED') && l.includes('HTTP 401')));
});

test('VOICE_PREPARE google:429 → Russian "limit" error (voice is NOT the CC 429)', async () => {
  const env = loadBackground({
    keys: { geminiKey: 'fake-key' },
    settings: { voiceProvider: 'google' },
    fetchImpl: async () => fail(429, 'rate limited')
  });
  const res = await env.send({ type: 'VOICE_PREPARE' });
  assert.equal(res.success, false);
  assert.match(res.error, /лимит запросов \(HTTP 429\)/);
  assert.ok(!env.fetches.some(f => f.url.includes('commandcode')), 'voice must not touch the chat provider');
});

test('VOICE_PREPARE google: response without auth_token fails loudly, never undefined', async () => {
  const env = loadBackground({
    keys: { geminiKey: 'fake-key' },
    settings: { voiceProvider: 'google' },
    fetchImpl: async (url) => url.endsWith('/v1beta/interactions')
      ? ok({ id: 'int-x' })
      : ok({}) // no auth_token
  });
  const res = await env.send({ type: 'VOICE_PREPARE' });
  assert.equal(res.success, false);
  assert.match(res.error, /выпуск токена/);
  assert.match(res.error, /auth_token/);
  assert.ok(res.error.length > 20, 'error must be a readable sentence, not a code');
});

test('VOICE_PREPARE google: network failure names the step', async () => {
  const env = loadBackground({
    keys: { geminiKey: 'fake-key' },
    settings: { voiceProvider: 'google' },
    fetchImpl: async () => { throw new Error('net down'); }
  });
  const res = await env.send({ type: 'VOICE_PREPARE' });
  assert.equal(res.success, false);
  assert.match(res.error, /создание сеанса/);
  assert.match(res.error, /net down/);
});

test('VOICE_PREPARE google: timeout maps to a Russian "no answer in 15 s" error', async () => {
  const env = loadBackground({
    keys: { geminiKey: 'fake-key' },
    settings: { voiceProvider: 'google' },
    fetchImpl: async () => {
      const e = new Error('The operation timed out');
      e.name = 'TimeoutError';
      throw e;
    }
  });
  const res = await env.send({ type: 'VOICE_PREPARE' });
  assert.equal(res.success, false);
  assert.match(res.error, /не ответил за 15 с/);
  assert.ok(env.timeouts.every(ms => ms === 15000), 'the15s timeout must be requested');
});

// ── openai ──────────────────────────────────────────────────────────────

test('VOICE_PREPARE openai: mints an ephemeral client secret', async () => {
  const env = loadBackground({
    keys: { openaiKey: 'fake-openai-key' },
    settings: { voiceProvider: 'openai' },
    fetchImpl: async () => ok({ value: 'ek_fake_secret', expires_at: 1790000000 })
  });
  const res = await env.send({ type: 'VOICE_PREPARE' });
  assert.equal(res.success, true);
  assert.equal(res.provider, 'openai');
  assert.equal(res.model, 'gpt-realtime-2.1');
  assert.equal(res.clientSecret, 'ek_fake_secret');
  assert.equal(res.expiresAt, 1790000000);
  assert.equal(env.fetches.length, 1);
  assert.ok(env.fetches[0].url.includes('/v1/realtime/client_secrets'));
  assert.ok(!env.logs.some(l => l.includes('fake-openai-key')), 'key must not leak into logs');
  assert.ok(!env.logs.some(l => l.includes('ek_fake_secret')), 'secret must not leak into logs');
});

test('VOICE_PREPARE openai: response without value fails loudly', async () => {
  const env = loadBackground({
    keys: { openaiKey: 'fake-openai-key' },
    settings: { voiceProvider: 'openai' },
    fetchImpl: async () => ok({ session: { type: 'realtime' } })
  });
  const res = await env.send({ type: 'VOICE_PREPARE' });
  assert.equal(res.success, false);
  assert.match(res.error, /выпуск секрета клиента/);
  assert.match(res.error, /value/);
});

test('VOICE_PREPARE: stale cross-provider defaults never reach the provider', async () => {
  // getSettings() prefills voiceModel/voiceName with the GOOGLE values, so an
  // OpenAI profile carries gemini-live-duplex-1/Fola unless the user retyped
  // them — the session was minted with a Gemini model and rejected.
  const openai = loadBackground({
    keys: { openaiKey: 'fake-openai-key' },
    settings: { voiceProvider: 'openai', voiceModel: 'gemini-live-duplex-1', voiceName: 'Fola' },
    fetchImpl: async () => ok({ value: 'ek_x' })
  });
  const resOpenai = await openai.send({ type: 'VOICE_PREPARE' });
  assert.equal(resOpenai.success, true);
  assert.equal(resOpenai.model, 'gpt-realtime-2.1');
  assert.equal(resOpenai.voice, 'alloy');
  assert.ok(!openai.fetches[0].opts.body.includes('gemini-live-duplex-1'), 'gemini model must not be sent to OpenAI');

  const google = loadBackground({
    keys: { geminiKey: 'fake-key' },
    settings: { voiceProvider: 'google', voiceModel: 'gpt-realtime-2.1', voiceName: 'alloy' },
    fetchImpl: async (url) => url.endsWith('/v1beta/interactions') ? ok({ id: 'i' }) : ok({ auth_token: 't' })
  });
  const resGoogle = await google.send({ type: 'VOICE_PREPARE' });
  assert.equal(resGoogle.success, true);
  assert.equal(resGoogle.model, 'gemini-live-duplex-1');
  assert.equal(resGoogle.voice, 'Fola');
  assert.ok(!google.fetches[0].opts.body.includes('gpt-realtime-2.1'), 'gpt model must not be sent to Gemini');
});

test('VOICE_PREPARE: a user-chosen model and voice are respected', async () => {
  const env = loadBackground({
    keys: { openaiKey: 'fake-openai-key' },
    settings: { voiceProvider: 'openai', voiceModel: 'gpt-realtime-mini', voiceName: 'verse' },
    fetchImpl: async () => ok({ value: 'ek_y' })
  });
  const res = await env.send({ type: 'VOICE_PREPARE' });
  assert.equal(res.success, true);
  assert.equal(res.model, 'gpt-realtime-mini');
  assert.equal(res.voice, 'verse');
});

// ── provider independence from the failing chat keys ────────────────────

test('VOICE_PREPARE: a Command Code / z.ai outage cannot break voice', async () => {
  // Chat provider configured AND failing (429s elsewhere) — voice only reads
  // its own VOICE-tab key, so prepare must still succeed.
  const env = loadBackground({
    keys: { cmdKey: 'fake-cc-key', geminiKey: 'fake-key' },
    settings: { llmProvider: 'commandcode', voiceProvider: 'google' },
    fetchImpl: async (url) => {
      if (url.includes('commandcode')) return fail(429, 'rate limit');
      if (url.endsWith('/v1beta/interactions')) return ok({ id: 'int-cc' });
      return ok({ auth_token: 'tok-cc' });
    }
  });
  const res = await env.send({ type: 'VOICE_PREPARE' });
  assert.equal(res.success, true);
  assert.equal(res.interactionId, 'int-cc');
  assert.ok(!env.fetches.some(f => f.url.includes('commandcode')), 'no chat-provider calls from VOICE_PREPARE');
});

test('VOICE_PREPARE: response contract is always {success, error|credentials}', async () => {
  const good = loadBackground({
    keys: { geminiKey: 'fake-key' },
    settings: { voiceProvider: 'google' },
    fetchImpl: async (url) => url.endsWith('/v1beta/interactions') ? ok({ id: 'i' }) : ok({ auth_token: 't' })
  });
  const okRes = await good.send({ type: 'VOICE_PREPARE' });
  assert.equal(okRes.success, true);
  assert.equal('error' in okRes, false);

  const bad = loadBackground({ keys: {}, settings: { voiceProvider: 'google' } });
  const badRes = await bad.send({ type: 'VOICE_PREPARE' });
  assert.equal(badRes.success, false);
  assert.equal(typeof badRes.error, 'string');
  assert.ok(badRes.error.trim().length > 0);
});
