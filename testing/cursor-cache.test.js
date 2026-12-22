'use strict';
// Cursor/snapshot-cache invariant (v0.3.7, «курсор перестал появляться» report):
// a cached-snapshot read must never skip the visual session. The fingerprint
// cache dedupes the returned snapshot DATA — the MAIN-world injection, the
// SERIALIZE_DOM round-trip, the control-tab paint and (since v0.3.7) the
// __jevVisualPing cursor re-show all still run on every getDOMSnapshot call.
// Background contract over the real background.js (vm harness).
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');

function makeDom(overrides = {}) {
  // Fresh object each call, equal content → equal fingerprints (cache hit).
  return {
    url: 'https://example.com/',
    title: 'Example',
    text: 'Войти в аккаунт',
    page_key: [12345, 'https://example.com/', 0, 0, 800, 600],
    actions: [
      { node: 5, id: 'e5', kind: 'click', label: 'Войти' },
      { node: 6, id: 'e6', kind: 'click', label: 'Регистрация' }
    ],
    guards: {},
    ...overrides
  };
}

function loadBackground({ domFactory } = {}) {
  const code = fs.readFileSync(path.join(ROOT, 'src', 'background.js'), 'utf8');
  const L = { addListener() {} };
  // Ordered log of every page-facing side effect: injection, serialize,
  // visual ping, control-tab paint — order assertions run over this list.
  const events = [];
  let factory = domFactory || (() => makeDom());
  const ctx = {
    console,
    setTimeout: () => 0, setInterval: () => 0, clearTimeout() {}, clearInterval() {},
    AbortSignal, crypto: { randomUUID: () => 'x' },
    importScripts(...files) {
      for (const f of files) {
        vm.runInContext(fs.readFileSync(path.join(ROOT, 'src', f), 'utf8'), ctx, { filename: f });
      }
    },
    chrome: {
      runtime: { onMessage: L, onInstalled: L, onStartup: L, getURL: p => p, id: 'test', sendMessage: async () => null },
      storage: { local: { get: async () => ({}), set: async () => {} } },
      tabs: {
        get: async () => ({ id: 1, url: 'https://example.com/' }),
        query: async () => [{ id: 1, url: 'https://example.com/' }],
        sendMessage: async (tabId, msg) => {
          if (msg.type === 'SERIALIZE_DOM') {
            events.push('serialize');
            return { success: true, dom: factory() };
          }
          return { success: true };
        },
        onUpdated: L, onRemoved: L, onActivated: L,
        group: async () => 42, ungroup: async () => {},
        create: async () => ({ id: 2 }), update: async () => ({})
      },
      scripting: {
        executeScript: async (opts) => {
          if (Array.isArray(opts.files) && opts.files.some(f => /jev-snapshot\.js$/.test(f))) {
            events.push('inject');
          } else if (opts.world === 'MAIN' && typeof opts.func === 'function') {
            events.push('ping');
          }
          return {};
        },
        insertCSS: async () => ({}), removeCSS: async () => ({})
      },
      alarms: { create() {}, onAlarm: L },
      sidePanel: { setOptions() {}, setPanelBehavior: () => ({ catch() {} }), open: async () => {} },
      action: { setBadgeText() {}, setBadgeBackgroundColor() {}, onClicked: L },
      tabGroups: {
        update: async () => { events.push('tabpaint'); return {}; },
        query: async () => []
      },
      commands: { onCommand: L },
      webNavigation: { onCommitted: L },
      contextMenus: { create() {}, onClicked: L }
    },
    fetch: async () => ({ ok: true, status: 200, json: async () => ({}) })
  };
  vm.createContext(ctx);
  vm.runInContext(code + '\n;globalThis.__x = { getDOMSnapshot, computeFingerprint };', ctx);
  return { ctx, events, x: ctx.__x, setDomFactory: f => { factory = f; } };
}

const injects = e => e.filter(x => x === 'inject').length;
const pings = e => e.filter(x => x === 'ping').length;
const serializes = e => e.filter(x => x === 'serialize').length;
const tabpaints = e => e.filter(x => x === 'tabpaint').length;

test('cached-snapshot read keeps the visual session: injection, serialize, ping, tab paint', async () => {
  const { events, x } = loadBackground();
  const r1 = await x.getDOMSnapshot(1);
  assert.ok(r1 && r1.success && r1.dom, 'first read returns a snapshot');
  const r2 = await x.getDOMSnapshot(1); // identical page → cache hit

  // Cache actually dedupes DATA: the second call returns the cached object.
  assert.equal(r2, r1, 'identical page → cached snapshot object returned');

  // …but a cache hit is not a free pass to skip the visual session:
  assert.equal(serializes(events), 2, 'SERIALIZE_DOM still runs (fingerprint needs a fresh DOM)');
  assert.equal(injects(events), 2, 'MAIN-world injection stays unconditional on cache hits');
  assert.equal(tabpaints(events), 2, 'markControlledTab fires on cached reads — badge/outline never rot');
  assert.equal(pings(events), 1, 'cached read fires exactly one __jevVisualPing');

  // Ordering per call: inject → serialize (fingerprint compares AFTER a full
  // snapshot), and the ping only ever lands after its serialize.
  const i1 = events.indexOf('inject'), s1 = events.indexOf('serialize');
  assert.ok(i1 > -1 && s1 > -1 && i1 < s1, 'first call: injection precedes the serialize');
  const i2 = events.lastIndexOf('inject'), s2 = events.lastIndexOf('serialize'), p = events.indexOf('ping');
  assert.ok(i2 > s1 && s2 > i2, 'second call: fresh injection precedes its serialize');
  assert.ok(p > s2, 'visual ping fires from the cache-hit branch (after the fingerprint compare)');
});

test('fingerprint cache still prevents redundant snapshot data: changed page busts, force bypasses', async () => {
  const { events, x, setDomFactory } = loadBackground();
  const r1 = await x.getDOMSnapshot(1);
  const r2 = await x.getDOMSnapshot(1);
  assert.equal(r2, r1, 'warm cache returns the cached object');

  setDomFactory(() => makeDom({ text: 'совсем другая страница' }));
  const r3 = await x.getDOMSnapshot(1);
  assert.notEqual(r3, r1, 'changed page text → cache busted, fresh object served');
  const r4 = await x.getDOMSnapshot(1);
  assert.equal(r4, r3, 'cache re-armed on the new content');

  const forced = await x.getDOMSnapshot(1, { force: true });
  assert.notEqual(forced, r4, 'force:true bypasses the cache');
  assert.equal(injects(events), 5, 'every read (cached or forced) injected the MAIN world — 5 reads, 5 injections');
  assert.equal(serializes(events), 5, 'every read serialized the page — the cache dedupes data, not perception');
  assert.equal(pings(events), 2, 'each of the two cache hits pinged; misses and force do not');
});

test('MAIN world ships __jevVisualPing and the cached branch wires it in', () => {
  const snapSrc = fs.readFileSync(path.join(ROOT, 'src', 'core', 'jev-snapshot.js'), 'utf8');
  const bgSrc = fs.readFileSync(path.join(ROOT, 'src', 'background.js'), 'utf8');
  assert.match(snapSrc, /window\.__jevVisualPing = __jevVisualPing/, 'exported to the MAIN world');
  assert.match(snapSrc, /function __jevVisualPing\(\) \{\s*try \{\s*const ov = __jevOverlay\(\);\s*__jevEnsureCursor\(ov\);/,
    'ping refreshes the overlay and re-shows the cursor (no movement — calm-cursor contract)');
  assert.match(bgSrc, /page unchanged — reusing cached snapshot[\s\S]*?__jevVisualPing[\s\S]*?return lastDomSnapshot;/,
    'cached branch pings the visual layer before returning cached data');
});

test('MCP jev_get_snapshot rides the same funnel — cursor parity for MCP agents', () => {
  const bgSrc = fs.readFileSync(path.join(ROOT, 'src', 'background.js'), 'utf8');
  assert.match(bgSrc, /case 'jev_get_snapshot': \{[\s\S]*?await getDOMSnapshot\(tabId\)/,
    'MCP snapshot route uses getDOMSnapshot (cache + injection + ping behave identically)');
});
