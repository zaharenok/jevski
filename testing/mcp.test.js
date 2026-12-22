'use strict';
// MCP bridge contract: spawn the real jev-mcp.js on a free port and talk to it over HTTP.
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

const KEY = 'unit-test-key';
const SERVER = path.join(__dirname, '..', 'mcp', 'jev-mcp.js');

function freePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.once('error', reject);
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
  });
}

function connectable(host, port) {
  return new Promise((resolve) => {
    const s = net.connect({ host, port });
    const timer = setTimeout(() => done(false), 800);
    function done(ok) { clearTimeout(timer); s.destroy(); resolve(ok); }
    s.once('connect', () => done(true));
    s.once('error', () => done(false));
  });
}

function request(port, method, urlPath, { key, body, headers } = {}) {
  return new Promise((resolve, reject) => {
    const h = { ...(headers || {}) };
    if (key) h.Authorization = `Bearer ${key}`;
    if (body !== undefined) h['Content-Type'] = 'application/json';
    const req = http.request({ host: '127.0.0.1', port, method, path: urlPath, headers: h }, (res) => {
      let data = '';
      res.on('data', (c) => { data += c; });
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, text: data }));
    });
    req.on('error', reject);
    if (body !== undefined) req.write(JSON.stringify(body));
    req.end();
  });
}

async function startServer(t, env = {}) {
  const port = await freePort();
  const child = spawn(process.execPath, [SERVER], {
    env: { ...process.env, JEV_PORT: String(port), JEVSKI_API_KEY: KEY, ...env },
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  child.stderr.resume();
  t.after(() => child.kill());
  for (let i = 0; i < 50; i++) {
    try {
      const r = await request(port, 'GET', '/health');
      if (r.status === 200) return port;
    } catch {}
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('jev-mcp.js did not start');
}

function lanAddress() {
  for (const list of Object.values(os.networkInterfaces())) {
    for (const addr of list || []) {
      if (addr.family === 'IPv4' && !addr.internal) return addr.address;
    }
  }
  return null;
}

test('bridge: /health is public, every other route needs the bearer key', async (t) => {
  const port = await startServer(t);
  const health = await request(port, 'GET', '/health');
  assert.equal(health.status, 200);
  assert.equal(JSON.parse(health.text).status, 'ok');
  const routes = [
    ['GET', '/api/poll'], ['POST', '/api/poll'], ['POST', '/api/result', { id: 1, result: {} }],
    ['GET', '/api/status'], ['GET', '/api/sse'], ['GET', '/api/sessions'],
    ['POST', '/api/command', { tool: 'jev_status', args: {} }],
  ];
  for (const [method, urlPath, body] of routes) {
    const denied = await request(port, method, urlPath, { body });
    assert.equal(denied.status, 401, `${method} ${urlPath} without a key`);
    assert.match(denied.text, /Unauthorized/);
    assert.equal((await request(port, method, urlPath, { key: 'wrong-key', body })).status, 401, `${method} ${urlPath} wrong key`);
  }
});

test('bridge: a command round-trips through /api/poll and /api/result when the key is sent', async (t) => {
  const port = await startServer(t);
  const command = request(port, 'POST', '/api/command', { key: KEY, body: { tool: 'jev_status', args: {} } });
  const polled = await request(port, 'GET', '/api/poll', { key: KEY });
  assert.equal(polled.status, 200);
  const cmd = JSON.parse(polled.text);
  assert.equal(cmd.tool, 'jev_status');
  const posted = await request(port, 'POST', '/api/result', { key: KEY, body: { id: cmd.id, result: { success: true, content: 'pong' } } });
  assert.equal(posted.status, 200);
  const answer = await command;
  assert.equal(answer.status, 200);
  assert.deepEqual(JSON.parse(answer.text), { ok: true, result: { success: true, content: 'pong' } });
});

test('bridge: no CORS headers, preflight is not answered', async (t) => {
  const port = await startServer(t);
  const preflight = await request(port, 'OPTIONS', '/api/command', {
    headers: { Origin: 'https://evil.example', 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'authorization,content-type' },
  });
  assert.equal(preflight.status, 401); // a preflight carries no key and is never answered with CORS headers
  assert.equal(preflight.headers['access-control-allow-origin'], undefined);
  const health = await request(port, 'GET', '/health', { headers: { Origin: 'https://evil.example' } });
  assert.equal(health.headers['access-control-allow-origin'], undefined);
});

test('bridge: binds 127.0.0.1 by default and JEV_HOST widens the bind', async (t) => {
  const lan = lanAddress();
  const port = await startServer(t);
  assert.equal(await connectable('::1', port), false, 'must not listen on the IPv6 wildcard');
  if (lan) assert.equal(await connectable(lan, port), false, 'must not listen on the LAN address');
  const wide = await startServer(t, { JEV_HOST: '0.0.0.0' });
  assert.equal(await connectable('127.0.0.1', wide), true);
  if (lan) assert.equal(await connectable(lan, wide), true);
});

test('bridge: --stdio answers MCP tools/list with the full tool set', async (t) => {
  const port = await freePort();
  const child = spawn(process.execPath, [SERVER, '--stdio'], {
    env: { ...process.env, JEV_PORT: String(port), JEVSKI_API_KEY: KEY },
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  child.stderr.resume();
  t.after(() => child.kill());
  const reply = new Promise((resolve, reject) => {
    let buf = '';
    const timer = setTimeout(() => reject(new Error('no tools/list answer within 5s')), 5000);
    child.stdout.on('data', (c) => {
      buf += c;
      const line = buf.split('\n').find((l) => l.includes('"tools"'));
      if (line) { clearTimeout(timer); resolve(JSON.parse(line)); }
    });
    child.once('exit', (code) => { clearTimeout(timer); reject(new Error(`stdio bridge exited (${code})`)); });
  });
  child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }) + '\n');
  const msg = await reply;
  assert.equal(msg.id, 1);
  // v0.3.0 grew the bridge to 34 tools — the authoritative list is the TOOLS
  // array in mcp/jev-mcp.js; this pins the count so additions update the test.
  assert.equal(msg.result.tools.length, 34);
  assert.ok(msg.result.tools.every((tool) => tool.name.startsWith('jev_') && tool.description.length > 0));
  assert.ok(msg.result.tools.some((tool) => tool.name === 'jev_visual_locate'), 'visual grounding tool listed');
});

// ── v0.3.6 security hardening ────────────────────────────────────────────

// Spawn with an explicit env (no process.env re-spread: callers delete keys
// from their copy, and re-spread here would silently restore them).
function spawnToExit(env) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [SERVER], { env, stdio: ['ignore', 'pipe', 'pipe'] });
    let err = '';
    child.stderr.on('data', (c) => { err += c; });
    const timer = setTimeout(() => { child.kill(); reject(new Error('bridge did not exit within 5s:\n' + err)); }, 5000);
    child.on('exit', (code) => { clearTimeout(timer); resolve({ code, err }); });
    child.on('error', reject);
  });
}

test('bridge: refuses a non-loopback bind while the public default key is configured', async () => {
  const env = { ...process.env, JEV_HOST: '0.0.0.0', JEV_PORT: String(await freePort()) };
  delete env.JEVSKI_API_KEY; // fall back to the built-in default
  const { code, err } = await spawnToExit(env);
  assert.equal(code, 1, 'must exit instead of binding all interfaces');
  assert.match(err, /Refusing to bind/);
  assert.match(err, /JEVSKI_API_KEY/);
});

test('bridge: an explicitly empty JEVSKI_API_KEY fails closed', async () => {
  const env = { ...process.env, JEVSKI_API_KEY: '', JEV_PORT: String(await freePort()) };
  const { code, err } = await spawnToExit(env);
  assert.equal(code, 1, 'an operator who blanked the key must not get the public default');
  assert.match(err, /set but empty/);
});

test('bridge: foreign Origin and Host are rejected even with a valid key', async (t) => {
  const port = await startServer(t);
  const evilOrigin = await request(port, 'POST', '/api/command', {
    key: KEY, headers: { Origin: 'https://evil.example' }, body: { tool: 'jev_status', args: {} },
  });
  assert.equal(evilOrigin.status, 403, 'a cross-origin page must not drive the bridge');
  const nullOrigin = await request(port, 'GET', '/api/status', { key: KEY, headers: { Origin: 'null' } });
  assert.equal(nullOrigin.status, 403, 'Origin: null (sandboxed iframe) is a page too');
  const evilHost = await request(port, 'GET', '/api/status', { key: KEY, headers: { Host: `evil.example:${port}` } });
  assert.equal(evilHost.status, 400, 'DNS-rebinding Host must not pass on a loopback bind');
  const extOrigin = await request(port, 'GET', '/api/status', { key: KEY, headers: { Origin: 'chrome-extension://abcdefghijklmnop' } });
  assert.equal(extOrigin.status, 200, 'the extension origin keeps working');
  const plain = await request(port, 'GET', '/api/status', { key: KEY });
  assert.equal(plain.status, 200, 'native clients (no Origin) keep working');
});

test('bridge: request bodies are capped at 1 MB', async (t) => {
  const port = await startServer(t);
  const big = { tool: 'jev_status', args: { pad: 'x'.repeat(1024 * 1024 + 64) } };
  const r = await request(port, 'POST', '/api/command', { key: KEY, body: big });
  assert.equal(r.status, 413);
  assert.match(r.text, /too large/);
});
