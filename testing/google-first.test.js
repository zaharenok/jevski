'use strict';
// Regression: «открой гугл и найди статью … дай саммари» ran on the current
// site instead of Google — question-type classification + same-site
// continuation both suppressed Google-first. An explicit engine mention must
// override both. Workspace apps (google docs) must NOT trigger it.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const code = fs.readFileSync(path(), 'utf8');
function path() { return require('node:path').join(__dirname, '..', 'src', 'background.js'); }

const L = { addListener(){} };
const ctx = {
  console,
  // no-op timers: background.js starts its MCP poll loop on load — real
  // timers would keep the node:test process alive forever
  setTimeout: () => 0, setInterval: () => 0, clearTimeout() {}, clearInterval() {},
  AbortSignal, // real host API — LLM fetches pass AbortSignal.timeout(...)
  crypto: { randomUUID: () => 'x' },
  importScripts() {},
  JevP12: { createSubmitGuard: () => ({ check: async () => ({ ok: true }) }) },
  chrome: {
    runtime: { onMessage: L, onInstalled: L, onStartup: L, getURL: p => p, id: 'test' },
    storage: { local: { get: async () => ({}), set: async () => {} } },
    tabs: { query: async () => [], onUpdated: L, onRemoved: L, onActivated: L, group: async () => {}, create: async () => ({}), update: async () => ({}) },
    scripting: { executeScript: async () => ({}) },
    alarms: { create() {}, onAlarm: L },
    sidePanel: { setOptions() {}, setPanelBehavior: () => ({ catch(){} }), open: async () => {} },
    action: { setBadgeText() {}, setBadgeBackgroundColor() {}, onClicked: L },
    tabGroups: { update: async () => {}, query: async () => [] },
    commands: { onCommand: L },
    webNavigation: { onCommitted: L },
    contextMenus: { create() {}, onClicked: L }
  },
  fetch: async () => ({ ok: true, status: 200, json: async () => ({}) })
};
vm.createContext(ctx);
// The pool module is normally importScripts'd — load it the same way (as a
// vm-context global) before background.js, mirroring the service worker.
vm.runInContext(fs.readFileSync(require('node:path').join(__dirname, '..', 'src', 'core', 'jev-run-pool.js'), 'utf8'), ctx);
vm.runInContext(code + '\n;globalThis.__x = { wantsGoogleFirst, explicitGoogleSearch, navTargetFromGoal, siteHasNamedDomain };', ctx);
const { wantsGoogleFirst, navTargetFromGoal, siteHasNamedDomain } = ctx.__x;

const cont = { url: 'https://how2austria.com/vse-stati/', priorGoal: 'открой свежие статьи how2austria' };

test('explicit «открой гугл» overrides question-type + same-site continuation', () => {
  const goal = 'открой гугл и найди статью про внж в австрии и дай саммари';
  assert.equal(
    wantsGoogleFirst(goal, { goal_type: 'question' }, null, cont),
    true,
    'the exact failed case: explicit Google must force Google-first'
  );
});

test('«найди в гугле» also forces Google', () => {
  assert.equal(wantsGoogleFirst('найди в гугле курс евро', { goal_type: 'question' }, null, cont), true);
});

test('workspace apps are NOT the search engine', () => {
  // the workspace analysis pins the app's site (site-profiles hints) — even
  // with the app named, Google-first must stay off; GOOGLE_APP_RE keeps the
  // explicit-engine override from firing on app mentions
  assert.equal(wantsGoogleFirst('заполни таблицу в google docs', { goal_type: 'task', site: 'docs.google.com' }, null, cont), false);
  assert.equal(wantsGoogleFirst('сделай презентацию в гугл слайдах', { goal_type: 'task', site: 'docs.google.com' }, null, cont), false);
});

test('plain follow-up on the same site still skips Google (continuation intact)', () => {
  assert.equal(wantsGoogleFirst('найди статью про внж', { goal_type: 'question' }, null, cont), false);
});

test('explicit Google still respects playbooks and extraction goals', () => {
  assert.equal(wantsGoogleFirst('открой гугл и найди статьи', {}, { goto: '/x/' }, cont), false);
  assert.equal(wantsGoogleFirst('открой гугл и вытащи цены с aviasales', {}, null, cont), false);
});

test('never hijacks a freshly navigated site or already-open real website to Google', () => {
  assert.equal(
    wantsGoogleFirst('найди цены на нефть', { goal_type: 'search', site: null }, null, { navigatedSite: 'yahoo.com' }),
    false,
    'freshly navigated Yahoo tab must not be overwritten by Google-first'
  );
  assert.equal(
    wantsGoogleFirst('найди цены на нефть', { goal_type: 'search', site: null }, null, { url: 'https://finance.yahoo.com/' }),
    false,
    'already-open non-Google website must stay on that site'
  );
});

test('single-letter domains (x.com, t.co, z.ai) resolve directly instead of Google', () => {
  assert.equal(siteHasNamedDomain('открой x.com и скажи о чем первый твит там?'), true);
  assert.equal(siteHasNamedDomain('зайди на z.ai'), true);
  assert.equal(siteHasNamedDomain('check t.co/abc'), true);
  assert.equal(wantsGoogleFirst('открой x.com и скажи о чем первый твит там?', null, null, { url: 'https://www.google.com/' }), false);
  const r1 = navTargetFromGoal('открой x.com и скажи о чем первый твит там?');
  assert.equal(r1?.url, 'https://x.com');
  assert.equal(r1?.newTab, false);
  const r2 = navTargetFromGoal('открой x.com в новой вкладке и скажи о чем первый твит там?');
  assert.equal(r2?.url, 'https://x.com');
  assert.equal(r2?.newTab, true);
});
