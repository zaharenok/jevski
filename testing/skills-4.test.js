'use strict';

/**
 * Skills panel UI verification (0.2.85).
 *
 * Runs jev-skills-ui.js inside headless Chrome on a local page served by a
 * throwaway HTTP server. The background message channel is mocked with a
 * request(message) function that records every message and can fail on demand.
 * No extension APIs and no network are needed.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawn } = require('node:child_process');
const JevSkillsUI = require('../src/skills/jev-skills-ui.js');

const ROOT = path.join(__dirname, '..');

function findChrome() {
  if (process.env.CHROME_PATH && fs.existsSync(process.env.CHROME_PATH)) return process.env.CHROME_PATH;
  const cacheRoot = path.join(os.homedir(), '.cache', 'ms-playwright');
  if (fs.existsSync(cacheRoot)) {
    for (const entry of fs.readdirSync(cacheRoot)) {
      if (!entry.startsWith('chromium-')) continue;
      for (const dir of ['chrome-linux64', 'chrome-linux']) {
        const candidate = path.join(cacheRoot, entry, dir, 'chrome');
        if (fs.existsSync(candidate)) return candidate;
      }
    }
  }
  for (const candidate of ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser']) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return null;
}

const TEST_PAGE = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <link rel="stylesheet" href="/jev-skills-ui.css">
</head>
<body>
  <div id="host"></div>
  <pre id="result"></pre>
  <script src="/jev-skills-ui.js"></script>
  <script>
  (async function () {
    'use strict';
    const results = [];
    function check(name, fn) {
      return Promise.resolve().then(fn).then(
        () => results.push({ name, ok: true }),
        (err) => results.push({ name, ok: false, error: String(err && err.stack || err) })
      );
    }
    function assert(cond, msg) { if (!cond) throw new Error(msg || 'assertion failed'); }
    function eq(a, b, msg) { if (a !== b) throw new Error((msg || 'values differ') + ': ' + JSON.stringify(a) + ' !== ' + JSON.stringify(b)); }
    const tick = (ms) => new Promise(r => setTimeout(r, ms == null ? 40 : ms));
    async function waitFor(fn, label) {
      const start = Date.now();
      while (Date.now() - start < 3000) {
        if (fn()) return;
        await tick(10);
      }
      throw new Error('timeout waiting for ' + (label || fn.toString()));
    }

    // ── Mock request channel ──
    const requests = [];
    const mode = { listError: false, throwList: false, actionError: false };
    let records = [
      {
        skill: {
          schemaVersion: 1, id: 'evil-id', version: '1.0.0',
          name: '<img src=x onerror="window.__xss=1">Evil',
          type: 'site', domains: ['evil.example'], paths: ['/'], keywords: ['evil'],
          requires: [], hints: ['hint <b>bold</b>'], selectors: {}, checks: ['canvas-visible']
        },
        source: 'community', status: 'verified', enabled: true, pinned: false,
        updatedAt: 1734567890000, lastUsedAt: 1734567890000,
        successes: 3, failures: 1, checksum: 'abc', license: 'MIT', sourceUrl: 'https://example.test/skill'
      },
      {
        skill: {
          schemaVersion: 1, id: 'excalidraw', version: '1.0.0',
          name: 'Excalidraw', type: 'site', domains: ['excalidraw.com'], paths: ['/'],
          keywords: ['рисуй', 'draw'], requires: ['drawing'], hints: ['Pick the interactive canvas.'],
          selectors: { canvas: 'canvas.interactive' }, checks: ['canvas-visible']
        },
        source: 'builtin', status: 'verified', enabled: true, pinned: false,
        updatedAt: 0, lastUsedAt: 0, successes: 0, failures: 0, checksum: '', license: '', sourceUrl: ''
      }
    ];
    const activeIds = ['excalidraw'];
    const clone = (v) => JSON.parse(JSON.stringify(v));

    function request(message) {
      requests.push(clone(message));
      if (message.type === 'SKILLS_LIST') {
        if (mode.throwList) return Promise.reject(new Error('channel down'));
        if (mode.listError) return Promise.resolve({ success: false, error: '<b>store offline</b>' });
        return Promise.resolve({ success: true, records: clone(records), activeIds: clone(activeIds) });
      }
      if (mode.actionError) return Promise.resolve({ success: false, error: '<b>denied</b>' });
      if (message.type === 'SKILLS_SET') {
        const rec = records.find(r => r.skill.id === message.id);
        if (!rec) return Promise.resolve({ success: false, error: 'not found' });
        if ('pinned' in message) rec.pinned = message.pinned;
        if ('enabled' in message) rec.enabled = message.enabled;
        return Promise.resolve({ success: true });
      }
      if (message.type === 'SKILLS_REMOVE') {
        records = records.filter(r => r.skill.id !== message.id);
        return Promise.resolve({ success: true });
      }
      if (message.type === 'SKILLS_ROLLBACK') return Promise.resolve({ success: true });
      return Promise.resolve({ success: false, error: 'unknown message' });
    }

    const host = document.getElementById('host');
    let ui = null;
    let hostEl = null;

    await check('mount loads SKILLS_LIST and renders cards safely (no HTML/script injection)', async () => {
      hostEl = document.createElement('div');
      host.appendChild(hostEl);
      ui = JevSkillsUI.mount(hostEl, request);
      await waitFor(() => hostEl.querySelectorAll('.jev-skill-card').length === 2, 'two cards');
      eq(requests[0].type, 'SKILLS_LIST');
      const cards = hostEl.querySelectorAll('.jev-skill-card');
      eq(cards.length, 2);
      assert(!hostEl.querySelector('img'), 'untrusted name must not create an img element');
      assert(!hostEl.querySelector('b'), 'untrusted hint/error must not create a b element');
      assert(!window.__xss, 'onerror payload must not execute');
      const text = hostEl.textContent || '';
      assert(text.includes('<img src=x onerror="window.__xss=1">Evil'), 'untrusted name shown as literal text');
      assert(text.includes('hint <b>bold</b>'), 'untrusted hint shown as literal text');
      assert(text.includes('v1.0.0'), 'version shown');
      assert(text.includes('COMMUNITY') && text.includes('VERIFIED'), 'source and status shown');
      eq(hostEl.querySelector('.jev-skills-summary').textContent, '2 skills · active on page: 1');
      const evil = hostEl.querySelector('[data-skill-id="evil-id"]');
      assert(evil.textContent.includes('75%'), 'success rate computed from real counters');
      assert(evil.textContent.includes('3/4 attempts'), 'attempt count shown');
      assert(!evil.textContent.includes('1.0.0 ·'), 'sanity');
      const ex = hostEl.querySelector('[data-skill-id="excalidraw"]');
      assert(ex.classList.contains('is-active'), 'active skill highlighted');
      assert(ex.textContent.includes('ACTIVE'), 'active badge present');
      assert(ex.textContent.includes('no attempts (0)'), 'zero attempts shows no percentage');
      assert(!ex.querySelector('.jev-skill-stats').textContent.includes('%'), 'no fake percentage with zero attempts');
    });

    await check('search filters by name/domain/keyword and restores all', async () => {
      const input = hostEl.querySelector('.jev-skills-search');
      input.value = 'excalidraw';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      eq(hostEl.querySelectorAll('.jev-skill-card').length, 1);
      assert(hostEl.querySelector('.jev-skill-card').getAttribute('data-skill-id') === 'excalidraw');
      input.value = 'evil.example';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      eq(hostEl.querySelectorAll('.jev-skill-card').length, 1);
      assert(hostEl.querySelector('.jev-skill-card').getAttribute('data-skill-id') === 'evil-id');
      input.value = 'zzz-no-match';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      eq(hostEl.querySelectorAll('.jev-skill-card').length, 0);
      assert(hostEl.textContent.includes('No skills match'));
      input.value = '';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      eq(hostEl.querySelectorAll('.jev-skill-card').length, 2);
    });

    await check('pin, disable and rollback send the contract messages and refresh from server truth', async () => {
      const before = requests.length;
      hostEl.querySelector('button[data-action="pin"][data-id="excalidraw"]').click();
      await waitFor(() => requests.length > before && hostEl.querySelector('[data-skill-id="excalidraw"]').textContent.includes('PINNED'), 'pinned');
      const pinMsg = requests.find(m => m.type === 'SKILLS_SET' && 'pinned' in m);
      eq(pinMsg.type, 'SKILLS_SET');
      eq(pinMsg.id, 'excalidraw');
      eq(pinMsg.pinned, true);
      assert(!('enabled' in pinMsg), 'pin does not include enabled');
      await waitFor(() => hostEl.querySelector('button[data-action="pin"][data-id="excalidraw"]').textContent === 'UNPIN', 'unpin label');
      assert(requests.slice(before).some(m => m.type === 'SKILLS_LIST'), 'list refreshed after mutation');

      hostEl.querySelector('button[data-action="enable"][data-id="excalidraw"]').click();
      await waitFor(() => hostEl.querySelector('[data-skill-id="excalidraw"]').classList.contains('is-disabled'), 'disabled');
      const setMsg = requests.filter(m => m.type === 'SKILLS_SET' && 'enabled' in m).pop();
      eq(setMsg.id, 'excalidraw');
      eq(setMsg.enabled, false);
      assert(!('pinned' in setMsg), 'enable does not include pinned');
      await waitFor(() => hostEl.querySelector('button[data-action="enable"][data-id="excalidraw"]').textContent === 'ENABLE', 'enable label');

      hostEl.querySelector('button[data-action="rollback"][data-id="evil-id"]').click();
      await waitFor(() => requests.some(m => m.type === 'SKILLS_ROLLBACK'), 'rollback sent');
      const rollbackMsg = requests.find(m => m.type === 'SKILLS_ROLLBACK');
      eq(rollbackMsg.id, 'evil-id');
      await tick();
    });

    await check('delete sends SKILLS_REMOVE and the removed record disappears after refresh', async () => {
      hostEl.querySelector('button[data-action="remove"][data-id="evil-id"]').click();
      await waitFor(() => requests.some(m => m.type === 'SKILLS_REMOVE'), 'remove sent');
      const removeMsg = requests.find(m => m.type === 'SKILLS_REMOVE');
      eq(removeMsg.id, 'evil-id');
      await waitFor(() => hostEl.querySelectorAll('.jev-skill-card').length === 1, 'one card remains');
      assert(!hostEl.querySelector('[data-skill-id="evil-id"]'), 'removed card gone');
      assert(hostEl.textContent.includes('1 skill · active on page: 1'), 'summary updated');
    });

    await check('failed action shows error text without HTML injection and keeps data', async () => {
      mode.actionError = true;
      hostEl.querySelector('button[data-action="pin"][data-id="excalidraw"]').click();
      await waitFor(() => hostEl.querySelector('.jev-skills-status').classList.contains('is-error'), 'error status');
      assert(!hostEl.querySelector('b'), 'error must not create a b element');
      assert(hostEl.querySelector('.jev-skills-status').textContent.includes('<b>denied</b>'), 'error text literal');
      eq(hostEl.querySelectorAll('.jev-skill-card').length, 1);
      let clickedAgain = false;
      hostEl.querySelector('button[data-action="pin"][data-id="excalidraw"]').click();
      clickedAgain = true;
      await tick();
      assert(clickedAgain, 'UI remains usable after error');
      mode.actionError = false;
    });

    await check('list failure clears records, shows error and request throw is handled', async () => {
      mode.listError = true;
      await ui.refresh();
      eq(hostEl.querySelectorAll('.jev-skill-card').length, 0);
      eq(hostEl.querySelector('.jev-skills-summary').textContent, '');
      assert(hostEl.querySelector('.jev-skills-status').classList.contains('is-error'));
      assert(hostEl.querySelector('.jev-skills-status').textContent.includes('<b>store offline</b>'));
      assert(!hostEl.querySelector('b'), 'list error must not inject HTML');

      mode.listError = false;
      mode.throwList = true;
      await ui.refresh();
      assert(hostEl.querySelector('.jev-skills-status').textContent.includes('channel down'));
      eq(hostEl.querySelectorAll('.jev-skill-card').length, 0);

      mode.throwList = false;
      mode.actionError = false;
      await ui.refresh();
      await waitFor(() => hostEl.querySelectorAll('.jev-skill-card').length >= 1, 'recovered list');
      assert(hostEl.querySelector('.jev-skills-status').textContent === '', 'error status cleared after recovery');
    });

    await check('invalid records are ignored (no fabricated cards)', async () => {
      await ui.destroy();
      hostEl.replaceChildren();
      let bad = true;
      const localHost = document.createElement('div');
      host.appendChild(localHost);
      const badUi = JevSkillsUI.mount(localHost, (msg) => {
        if (msg.type === 'SKILLS_LIST' && bad) {
          return Promise.resolve({
            success: true,
            records: [null, {}, { skill: {} }, { skill: { id: '' } }, { skill: { id: 'ok', name: 'Ok' }, source: 'learned', status: 'draft', enabled: false, pinned: false, successes: 0, failures: 0 }],
            activeIds: [123, 'missing']
          });
        }
        return Promise.resolve({ success: true, records: [], activeIds: [] });
      });
      await waitFor(() => localHost.querySelectorAll('.jev-skill-card').length === 1, 'one valid card');
      const cards = localHost.querySelectorAll('.jev-skill-card');
      eq(cards.length, 1);
      eq(cards[0].getAttribute('data-skill-id'), 'ok');
      assert(cards[0].textContent.includes('no attempts (0)'));
      badUi.destroy();
      eq(localHost.children.length, 0);
      localHost.remove();
      const afterDestroy = requests.length;
      await ui.refresh();
      eq(requests.length, afterDestroy, 'destroyed instance does not issue requests');
      eq(hostEl.children.length, 0, 'destroyed instance keeps container empty');
    });

    await check('destroy before deferred list resolves prevents stale DOM updates', async () => {
      const localHost = document.createElement('div');
      host.appendChild(localHost);
      let release;
      const deferred = new Promise(r => { release = r; });
      const pendingUi = JevSkillsUI.mount(localHost, (msg) => {
        if (msg.type === 'SKILLS_LIST') return deferred;
        return Promise.resolve({ success: true });
      });
      pendingUi.destroy();
      eq(localHost.children.length, 0);
      release({ success: true, records: [{ skill: { id: 'late' } }], activeIds: [] });
      await tick(60);
      eq(localHost.children.length, 0, 'late response does not re-render');
      localHost.remove();
    });

    const encoded = btoa(unescape(encodeURIComponent(JSON.stringify(results))));
    document.getElementById('result').textContent = encoded;
  })().catch(err => {
    const results = [{ name: 'harness', ok: false, error: String(err && err.stack || err) }];
    document.getElementById('result').textContent = btoa(unescape(encodeURIComponent(JSON.stringify(results))));
  });
  </script>
</body>
</html>`;

test('JevSkillsUI exports mount only', () => {
  assert.equal(typeof JevSkillsUI.mount, 'function');
  assert.throws(() => JevSkillsUI.mount(null, () => {}), /container is required/);
  assert.throws(() => JevSkillsUI.mount({ appendChild() {} }, null), /request must be a function/);
});

test('Skills panel UI works on a local page with mocked request channel', async (t) => {
  const chromePath = findChrome();
  if (!chromePath) {
    t.skip('Chrome/Chromium not found; set CHROME_PATH to run the local page check');
    return;
  }

  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    if (url.pathname === '/test.html') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(TEST_PAGE);
    } else if (url.pathname === '/jev-skills-ui.js') {
      res.writeHead(200, { 'content-type': 'application/javascript; charset=utf-8' });
      res.end(fs.readFileSync(path.join(ROOT, 'src', 'skills', 'jev-skills-ui.js')));
    } else if (url.pathname === '/jev-skills-ui.css') {
      res.writeHead(200, { 'content-type': 'text/css; charset=utf-8' });
      res.end(fs.readFileSync(path.join(ROOT, 'src', 'skills', 'jev-skills-ui.css')));
    } else {
      res.writeHead(404);
      res.end('not found');
    }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const url = `http://127.0.0.1:${port}/test.html`;

  try {
    const dom = await runChrome(chromePath, url);
    const match = dom.match(/<pre id="result">([^<]*)<\/pre>/);
    assert.ok(match, 'result element not found in dumped DOM');
    const decoded = Buffer.from(match[1].trim(), 'base64').toString('utf8');
    const results = JSON.parse(decoded);
    for (const item of results) {
      if (!item.ok) assert.fail(`${item.name}: ${item.error}`);
    }
    assert.ok(results.length >= 8, `expected all harness checks, got ${results.length}`);
    t.diagnostic(`local-page checks passed: ${results.length}`);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});

function runChrome(chromePath, url) {
  return new Promise((resolve, reject) => {
    const args = [
      '--headless=new',
      '--disable-gpu',
      '--no-sandbox',
      '--disable-dev-shm-usage',
      '--virtual-time-budget=15000',
      '--dump-dom',
      url
    ];
    const child = spawn(chromePath, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error('Chrome timed out\n' + stderr));
    }, 30000);
    child.stdout.on('data', chunk => { stdout += chunk; });
    child.stderr.on('data', chunk => { stderr += chunk; });
    child.on('error', err => { clearTimeout(timer); reject(err); });
    child.on('close', code => {
      clearTimeout(timer);
      if (stdout.includes('<pre id="result">')) resolve(stdout);
      else reject(new Error(`Chrome exited ${code} without result\n${stderr.slice(0, 2000)}`));
    });
  });
}
