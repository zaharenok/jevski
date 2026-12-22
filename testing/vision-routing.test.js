'use strict';
// v0.3.10 vision routing: screenshots and visual grounding ride a
// vision-capable model instead of the text-only chat model. settings.visionModel
// overrides; otherwise a provider-known vision model is auto-picked when the
// chat model is known text-only. A failed auto route is retired for the SW
// lifetime (an explicit override never is). Also here: the TypeSafe auth-dead
// memoization — one 401 marks the key dead until the settings change, so the
// drawing pipeline stops burning judge/review calls on an expired key.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

const code = fs.readFileSync(path.join(__dirname, '..', 'src', 'background.js'), 'utf8');

const store = {};
const L = { addListener() {} };
const ctx = {
  console: { log() {}, warn() {}, error() {} },
  setTimeout: () => 0, setInterval: () => 0, clearTimeout() {}, clearInterval() {},
  AbortSignal,
  crypto: { randomUUID: () => 'x' },
  importScripts() {},
  JevQuadtree: require('../src/core/jev-quadtree.js'),
  JevGuards: require('../src/core/jev-guards.js'),
  JevP12: { createSubmitGuard: () => ({ check: async () => ({ ok: true }) }) },
  JevRunPool: require('../src/core/jev-run-pool.js').JevRunPool,
  JevAgentLoop: require('../src/core/jev-agent-loop.js'),
  JevTask: require('../src/core/jev-task.js').JevTask || undefined,
  JevGoal: require('../src/core/jev-goal.js'),
  JevScene: require('../src/core/jev-scene.js'),
  JevDrawingPlan: require('../src/core/drawing-plan.js'),
  JevFastPath: require('../src/core/jev-fastpath.js').JevFastPath || undefined,
  chrome: {
    runtime: {
      onMessage: L, onInstalled: L, onStartup: L, getURL: p => p, id: 'test',
      sendMessage: async () => ({ success: true })
    },
    storage: {
      local: {
        get: async (k) => (k in store ? { [k]: store[k] } : {}),
        set: async (obj) => Object.assign(store, obj)
      }
    },
    tabs: {
      query: async () => [{ id: 7, active: true, windowId: 1 }],
      get: async () => ({ id: 7, url: 'https://example.com', title: 'T' }),
      captureVisibleTab: async () => { throw new Error('capture boom'); },
      onUpdated: L, onRemoved: L, onActivated: L, group: async () => {}, create: async () => ({ id: 99 }), update: async () => ({})
    },
    scripting: { executeScript: async () => [{ result: { width: 800, height: 600, dpr: 1 } }] },
    alarms: { create() {}, onAlarm: L },
    sidePanel: { setOptions() {}, setPanelBehavior: () => ({ catch() {} }), open: async () => {} },
    action: { setBadgeText() {}, setBadgeBackgroundColor() {}, onClicked: L },
    tabGroups: { update: async () => {}, query: async () => [] },
    commands: { onCommand: L },
    webNavigation: { onCommitted: L },
    contextMenus: { create() {}, onClicked: L }
  },
  fetch: async () => ({ ok: false, status: 401, text: async () => 'bad key', headers: { get: () => null } })
};
vm.createContext(ctx);
vm.runInContext(code + '\n;globalThis.__x = { resolveVisionModel, typeSafeUsable, callTypesafeAPI, clearProviderCooldowns, visualLocateOnTab, Storage };', ctx);
const X = ctx.__x;

function reset(over = {}) {
  delete store.jev_settings;
  delete store.jev_keys;
  Object.assign(store, over);
}

// ── resolveVisionModel: the routing matrix ──

test('override wins over the auto pick', async () => {
  reset({ jev_keys: { zaiKey: 'k' }, jev_settings: { visionModel: 'gpt-4o', model: 'glm-5.3-flash' } });
  await X.clearProviderCooldowns();
  assert.equal(await X.resolveVisionModel(await X.Storage.getSettings()), 'gpt-4o');
});

test('text-only chat model on z.ai → glm-4.6v', async () => {
  reset({ jev_keys: { zaiKey: 'k' } });
  await X.clearProviderCooldowns();
  assert.equal(await X.resolveVisionModel(await X.Storage.getSettings()), 'glm-4.6v');
});

test('Command Code → provider-scoped zai-org/GLM-4.6v', async () => {
  reset({ jev_keys: { cmdKey: 'ck' }, jev_settings: { llmProvider: 'commandcode' } });
  await X.clearProviderCooldowns();
  assert.equal(await X.resolveVisionModel(await X.Storage.getSettings()), 'zai-org/GLM-4.6v');
});

test('OpenCode → plain glm-4.6v', async () => {
  reset({ jev_keys: { ocKey: 'ok' }, jev_settings: { llmProvider: 'opencode' } });
  await X.clearProviderCooldowns();
  assert.equal(await X.resolveVisionModel(await X.Storage.getSettings()), 'glm-4.6v');
});

test('vision-capable chat model → no reroute (null)', async () => {
  reset({ jev_keys: { zaiKey: 'k' }, jev_settings: { model: 'glm-4.6v' } });
  await X.clearProviderCooldowns();
  assert.equal(await X.resolveVisionModel(await X.Storage.getSettings()), null);
});

test('unknown-capability chat model → no reroute (null)', async () => {
  reset({ jev_keys: { zaiKey: 'k' }, jev_settings: { model: 'my-custom-llm' } });
  await X.clearProviderCooldowns();
  assert.equal(await X.resolveVisionModel(await X.Storage.getSettings()), null);
});

test('local provider has no known vision id → null', async () => {
  reset({ jev_settings: { llmProvider: 'local', apiBaseUrl: 'http://localhost:11434/v1' } });
  await X.clearProviderCooldowns();
  assert.equal(await X.resolveVisionModel(await X.Storage.getSettings()), null);
});

// ── visual route failure retires the AUTO pick, never the override ──

test('failed grounding retires the auto vision model for resolveVisionModel', async () => {
  reset({ jev_keys: { zaiKey: 'k' } });
  await X.clearProviderCooldowns();
  assert.equal(await X.resolveVisionModel(await X.Storage.getSettings()), 'glm-4.6v', 'sanity: auto pick active');
  // captureVisibleTab throws → the catch marks the auto route dead
  const res = await X.visualLocateOnTab(7, { target: 'canvas shape' });
  assert.equal(res.success, false);
  assert.equal(await X.resolveVisionModel(await X.Storage.getSettings()), null, 'auto pick retired');
  // A settings save re-arms the route (clearProviderCooldowns)
  await X.clearProviderCooldowns();
  assert.equal(await X.resolveVisionModel(await X.Storage.getSettings()), 'glm-4.6v', 're-armed after settings save');
});

test('an explicit override survives a grounding failure', async () => {
  reset({ jev_keys: { zaiKey: 'k' }, jev_settings: { visionModel: 'gpt-4o' } });
  await X.clearProviderCooldowns();
  const res = await X.visualLocateOnTab(7, { target: 'canvas shape' });
  assert.equal(res.success, false);
  assert.equal(await X.resolveVisionModel(await X.Storage.getSettings()), 'gpt-4o', 'override never retired');
});

// ── TypeSafe auth-dead memoization ──

test('typeSafeUsable: key gates, one 401 marks dead, settings save re-arms', async () => {
  reset({ jev_keys: { typesafeKey: 'ts' } });
  await X.clearProviderCooldowns();
  assert.equal(await X.typeSafeUsable(await X.Storage.getEffectiveKeys(), await X.Storage.getSettings()), true);
  // 401 from api.typesafe.ai → typesafeAuthDead set by callTypesafeAPI
  await assert.rejects(() => X.callTypesafeAPI({ model: 'jev-latest', state: {} }));
  assert.equal(await X.typeSafeUsable(await X.Storage.getEffectiveKeys(), await X.Storage.getSettings()), false, 'dead after one 401');
  await X.clearProviderCooldowns();
  assert.equal(await X.typeSafeUsable(await X.Storage.getEffectiveKeys(), await X.Storage.getSettings()), true, 're-armed after settings save');
});

test('typeSafeUsable: no key at all → false', async () => {
  reset();
  await X.clearProviderCooldowns();
  assert.equal(await X.typeSafeUsable(await X.Storage.getEffectiveKeys(), await X.Storage.getSettings()), false);
});
