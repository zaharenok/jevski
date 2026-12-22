'use strict';
// Bug-report flow (v0.3.5): the ⚑ handler must never fail silently and must
// never claim success it cannot verify.
//
// Contract being pinned down here:
//   sidepanel.js  — reportBugWith() surfaces the exact error in a .report-status
//                   line, offers a prefilled GitHub issue as a manual fallback,
//                   dedupes identical reports within a minute (same goal+url),
//                   and retries the BUILD_BUG_REPORT message once.
//   background.js — BUILD_BUG_REPORT builds both URLs locally (no network at
//                   all: submission happens on jevski.com, never in the
//                   extension) and reports failures as {success:false,error}.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

const root = path.join(__dirname, '..');
const sidepanelSrc = fs.readFileSync(path.join(root, 'src', 'sidepanel.js'), 'utf8');
const backgroundSrc = fs.readFileSync(path.join(root, 'src', 'background.js'), 'utf8');
const css = fs.readFileSync(path.join(root, 'src', 'style.css'), 'utf8');

// ── Static wiring ──────────────────────────────────────────────────────────

test('sidepanel.js: report handler never swallows errors', () => {
  const fnStart = sidepanelSrc.indexOf('async function reportBugWith');
  assert.ok(fnStart > -1, 'reportBugWith exists');
  const fnBody = sidepanelSrc.slice(fnStart, fnStart + 3500);
  assert.doesNotMatch(
    fnBody,
    /catch \(_\) \{\}/,
    'no empty catch inside reportBugWith — failures must be shown'
  );
  assert.match(sidepanelSrc, /Не смог открыть форму отчёта/, 'exact error shown in Russian');
  assert.match(sidepanelSrc, /создать ишью на GitHub вручную/, 'manual GitHub fallback link');
  // The success line must never claim the report was sent — only that the
  // form opened; submission happens on the site, after the user presses Send.
  assert.match(
    sidepanelSrc,
    /Форма отчёта открыта на jevski\.com\/report, лог уже прикреплён/,
    'honest success wording (form opened, not report sent)'
  );
  assert.doesNotMatch(
    sidepanelSrc,
    /reportStatus\([^)]*Отчёт отправлен|reportStatus\([^)]*Ишью создано/,
    'never claims a sent report or a created issue'
  );
});

test('sidepanel.js: duplicate protection + retry + fallback URL', () => {
  assert.match(sidepanelSrc, /REPORT_DEDUPE_MS = 60000/, '60s dedupe window');
  assert.match(sidepanelSrc, /key === lastReport\.key && lastReport\.tabId/, 'same goal+url reuses the tab');
  assert.match(sidepanelSrc, /chrome\.tabs\.update\(lastReport\.tabId/, 're-activates the open form');
  assert.match(sidepanelSrc, /attempt < 2/, 'one retry for a dropped SW message');
  assert.match(sidepanelSrc, /REPORT_GITHUB_NEW = 'https:\/\/github\.com\/zaharenok\/jevski\/issues\/new'/, 'prefilled GitHub fallback');
  assert.match(sidepanelSrc, /reportStatus\(msgEl, text, linkUrl, linkLabel\)/, 'status line helper exists');
  // every ⚑ entry point passes the element the status line lives in
  assert.match(sidepanelSrc, /reportBugWith\(repBtn, msgEl\)/, 'assistant message carries its own status line');
  assert.match(sidepanelSrc, /reportBugWith\(repBtn, autoProgressEl\)/, 'run block carries its own status line');
});

test('sidepanel.js: the handler body itself has no empty catch', () => {
  const start = sidepanelSrc.indexOf('async function reportBugWith');
  assert.ok(start > -1, 'handler exists');
  const body = sidepanelSrc.slice(start, start + 4500);
  assert.doesNotMatch(body, /catch \(_\) \{\}/, 'no silent catch inside reportBugWith');
});

test('style.css: .report-status is styled', () => {
  assert.match(css, /\.report-status \{/, 'status line styled');
  assert.match(css, /\.report-status a \{/, 'fallback link styled');
});

test('background.js: BUILD_BUG_REPORT logs to the buffer and reports errors honestly', () => {
  assert.match(backgroundSrc, /case 'BUILD_BUG_REPORT'/, 'handler registered');
  assert.match(backgroundSrc, /JevLog\('REPORT', 'bug report link built'/, 'success traced in LOG buffer');
  assert.match(backgroundSrc, /JevLog\('REPORT', 'build failed'/, 'failure traced in LOG buffer');
  assert.match(backgroundSrc, /sendResponse\(\{ success: false, error: err\.message \}\);/, 'failure is not masked');
});

// ── vm harness: BUILD_BUG_REPORT handler (success / failure / timeout) ─────

const messageListeners = [];
let fetchCalls = [];
const store = {};
const L = { addListener() {} };
const ctx = {
  console,
  // no-op timers: the MCP poll loop and every setTimeout must not keep the
  // node:test process alive (mcpPollLoop resolves instantly and never repeats)
  setTimeout: () => 0,
  setInterval: () => 0,
  clearTimeout() {},
  clearInterval() {},
  AbortSignal,
  crypto: { randomUUID: () => 'x' },
  // base64url payload for jevski.com/report#data= needs TextEncoder/btoa —
  // Buffer is not present inside the vm context
  TextEncoder,
  btoa,
  importScripts(...files) {
    for (const f of files) {
      vm.runInContext(fs.readFileSync(path.join(root, 'src', f), 'utf8'), ctx, { filename: f });
    }
  },
  chrome: {
    runtime: {
      onMessage: { addListener: fn => messageListeners.push(fn) },
      onInstalled: L,
      onStartup: L,
      getURL: p => p,
      id: 'jevski-test-extension',
      getManifest: () => ({ version: '0.3.5' }),
      sendMessage: async () => ({ success: true })
    },
    storage: {
      local: {
        get: async k => (k in store ? { [k]: store[k] } : {}),
        set: async obj => Object.assign(store, obj)
      }
    },
    tabs: {
      query: async () => [{ id: 7, url: 'https://example.com/page', title: 'Example' }],
      get: async () => ({ id: 7, url: 'https://example.com/page' }),
      create: async opts => ({ id: 42, url: opts.url }),
      update: async (id, opts) => ({ id, active: opts.active }),
      onUpdated: L, onRemoved: L, onActivated: L,
      group: async () => {}
    },
    scripting: { executeScript: async () => ({}) },
    alarms: { create() {}, onAlarm: L },
    sidePanel: { setOptions() {}, setPanelBehavior: () => ({ catch() {} }), open: async () => {} },
    action: { setBadgeText() {}, setBadgeBackgroundColor() {}, onClicked: L },
    tabGroups: { update: async () => {}, query: async () => [] },
    commands: { onCommand: L },
    webNavigation: { onCommitted: L },
    contextMenus: { create() {}, onClicked: L },
    windows: { getCurrent: async () => ({ id: 1, focused: true }) }
  },
  // Every network call is recorded: BUILD_BUG_REPORT must make ZERO of them.
  fetch: async (...args) => {
    fetchCalls.push(String(args[0] || ''));
    if (String(args[0]).includes('localhost:8766')) {
      return { ok: true, status: 200, json: async () => ({ commands: [] }), text: async () => '[]' };
    }
    return { ok: false, status: 404, text: async () => 'not found', json: async () => ({}) };
  }
};
vm.createContext(ctx);
vm.runInContext(backgroundSrc + '\n;globalThis.__x = { openBugReportForm };', ctx, { filename: 'background.js' });
const X = ctx.__x;

assert.equal(messageListeners.length, 1, 'background registers exactly one onMessage listener');

function dispatch(message, { timeoutMs = 2000 } = {}) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`BUILD_BUG_REPORT did not respond within ${timeoutMs}ms`)),
      timeoutMs
    );
    const ok = messageListeners[0](message, {}, res => {
      clearTimeout(timer);
      resolve(res);
    });
    if (ok !== true) {
      clearTimeout(timer);
      reject(new Error('listener did not return true — response channel closed'));
    }
  });
}

test('BUILD_BUG_REPORT: success returns both URLs, builds nothing over the network', async () => {
  fetchCalls = [];
  const res = await dispatch({
    type: 'BUILD_BUG_REPORT',
    goal: 'найди AAA группу в поиске',
    url: 'https://www.skool.com/skoolmagicwriter',
    userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/159'
  });
  assert.equal(res.success, true);
  assert.ok(res.reportUrl.startsWith('https://jevski.com/report#data='), 'site report URL');
  assert.ok(res.githubIssueUrl.startsWith('https://github.com/zaharenok/jevski/issues/new?title='), 'GitHub fallback URL');
  assert.ok(res.markdown.includes('### Environment'), 'redacted markdown body');
  // the goal travels inside the site payload, not the GitHub markdown
  const payload = JSON.parse(Buffer.from(res.reportUrl.split('#data=')[1], 'base64url').toString('utf8'));
  assert.equal(payload.goal, 'найди AAA группу в поиске', 'goal carried into the report payload');
  assert.deepEqual(fetchCalls, [], 'no network: the extension never submits the issue itself');
});

test('BUILD_BUG_REPORT: a builder failure is reported, never a false success', async () => {
  fetchCalls = [];
  const original = ctx.chrome.runtime.getManifest;
  ctx.chrome.runtime.getManifest = () => { throw new Error('manifest unavailable'); };
  try {
    const res = await dispatch({ type: 'BUILD_BUG_REPORT', goal: 'x', url: 'https://example.com' });
    assert.equal(res.success, false, 'failure is surfaced as success:false');
    assert.equal(res.error, 'manifest unavailable', 'exact error message');
    assert.equal(res.reportUrl, undefined, 'no reportUrl on failure — nothing to open');
    assert.deepEqual(fetchCalls, [], 'still no network on the failure path');
  } finally {
    ctx.chrome.runtime.getManifest = original;
  }
});

test('BUILD_BUG_REPORT: responds even when the service worker is busy (no hang)', async () => {
  // Same dispatch, but the assertion is that a response arrives at all —
  // a hang would reject with the timeout error from dispatch().
  const res = await dispatch({ type: 'BUILD_BUG_REPORT', goal: 'timeout probe', url: '' }, { timeoutMs: 1500 });
  assert.equal(res.success, true);
});

// ── v0.3.11: report from anywhere — composer ⚑, page context menu, hotkey ──

test('report-from-anywhere wiring: menu, hotkey and composer button registered', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8'));
  assert.ok(manifest.permissions.includes('contextMenus'), 'contextMenus permission present');
  assert.ok(manifest.commands['report-bug'], 'Alt+Shift+B command declared');
  assert.equal(manifest.commands['report-bug'].suggested_key.default, 'Alt+Shift+B');
  assert.match(backgroundSrc, /case 'BUILD_BUG_REPORT': \{\n          try \{\n            const payload = await buildBugReportPayload\(message\)/, 'panel handler rides the shared builder');
  assert.match(backgroundSrc, /if \(info\?\.menuItemId === REPORT_MENU_ID\) openBugReportForm\('context-menu'\)/, 'context menu opens the form');
  assert.match(backgroundSrc, /if \(command === 'report-bug'\) openBugReportForm\('hotkey'\)/, 'hotkey opens the form');
  assert.match(backgroundSrc, /setupReportContextMenu\(\);/, 'menu is (re)created on install');
  assert.match(sidepanelSrc, /getElementById\('btn-report'\)\?\.addEventListener\('click'/, 'composer ⚑ is wired');
});

test('openBugReportForm: opens the form directly, dedupes within 60s', async () => {
  const created = [];
  const origCreate = ctx.chrome.tabs.create;
  ctx.chrome.tabs.create = async opts => { created.push(opts.url); return { id: created.length + 40, url: opts.url }; };
  try {
    await X.openBugReportForm('context-menu');
    assert.equal(created.length, 1, 'one tab');
    assert.ok(created[0].startsWith('https://jevski.com/report#data='), 'the form URL carries the log payload');
    await X.openBugReportForm('hotkey');
    assert.equal(created.length, 1, 'same page within 60s → tab reactivated, not duplicated');
  } finally {
    ctx.chrome.tabs.create = origCreate;
  }
});

test('openBugReportForm: builder failure falls back to GitHub issues, never a silent no-op', async () => {
  const created = [];
  const origCreate = ctx.chrome.tabs.create;
  const origQuery = ctx.chrome.tabs.query;
  const origManifest = ctx.chrome.runtime.getManifest;
  ctx.chrome.tabs.create = async opts => { created.push(opts.url); return { id: 40, url: opts.url }; };
  // A different page URL bypasses the dedupe state left by the previous test
  ctx.chrome.tabs.query = async () => [{ id: 8, url: 'https://other.example/page', title: 'Other' }];
  ctx.chrome.runtime.getManifest = () => { throw new Error('manifest unavailable'); };
  try {
    await X.openBugReportForm('context-menu');
    assert.deepEqual(created, ['https://github.com/zaharenok/jevski/issues/new'], 'honest fallback page');
  } finally {
    ctx.chrome.tabs.create = origCreate;
    ctx.chrome.tabs.query = origQuery;
    ctx.chrome.runtime.getManifest = origManifest;
  }
});
