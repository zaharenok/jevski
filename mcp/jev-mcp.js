#!/usr/bin/env node
/**
 * Jevski MCP bridge
 * Bridges MCP clients (Claude, Cursor, external agents) to the Chrome extension.
 *
 * Usage:
 *   node jev-mcp.js                    # HTTP server on :8766
 *   node jev-mcp.js --stdio            # MCP stdio mode
 *   node jev-mcp.js --tailscale        # Also bind Tailscale IPv4 if Tailscale is running
 *   node jev-mcp.js --install-daemon   # macOS: run permanently via launchd (survives reboot, auto-restarts)
 *   node jev-mcp.js --uninstall-daemon # macOS: stop and remove the daemon
 *   JEV_PORT=9000 node jev-mcp.js      # Custom port
 *   JEV_HOST=0.0.0.0 node jev-mcp.js    # Bind all interfaces (default: 127.0.0.1 only;
                                        #   refuses to start while JEVSKI_API_KEY is unset/default)
 *   JEV_TAILSCALE=1 node jev-mcp.js     # Same as --tailscale (auto-bind Tailscale interface)
 *   JEV_MCP_URL=http://100.x.y.z:8766 node jev-mcp.js --stdio  # Forward stdio calls to a remote bridge
 *   JEVSKI_API_KEY=key1,key2 node jev-mcp.js  # Multi-key auth (comma-separated)
 */

const http = require('http');
const readline = require('readline');
const crypto = require('crypto');

// Package version — read from package.json so npm-published builds report correctly
let PKG_VERSION = '0.0.0';
try { PKG_VERSION = JSON.parse(require('fs').readFileSync(require('path').join(__dirname, '..', 'package.json'), 'utf8')).version; } catch {}

const PORT = parseInt(process.env.JEV_PORT || '8766', 10);
// Bind loopback only: the bridge is driven by the extension and by local MCP
// clients, never by other machines (set JEV_HOST=0.0.0.0 or --tailscale to change).
const HOST = process.env.JEV_HOST || '127.0.0.1';
const SELF_HOST = (HOST === '0.0.0.0' || HOST === '::') ? '127.0.0.1' : HOST;
const SELF_URL = `http://${SELF_HOST.includes(':') ? `[${SELF_HOST}]` : SELF_HOST}:${PORT}`;
const REMOTE_MCP_URL = (process.env.JEV_MCP_URL || '').trim().replace(/\/+$/, '');
const TAILSCALE_WANTED = process.argv.includes('--tailscale') || process.env.JEV_TAILSCALE === '1' || process.env.JEV_TAILSCALE === 'true';
// Support multiple API keys (comma-separated).
// The built-in default key is public — it lives in this repo and in every
// README — so it is only ever accepted on a loopback bind: assertBindIsSafe()
// refuses any non-loopback bind (0.0.0.0 / LAN / Tailscale) while the default
// key is the one configured (v0.3.6 hardening).
const DEFAULT_KEY = 'test-key-change-me';
const ENV_KEY = process.env.JEVSKI_API_KEY;
if (ENV_KEY !== undefined && !ENV_KEY.split(',').some(k => k.trim())) {
  console.error('[jevski-mcp] JEVSKI_API_KEY is set but empty — refusing to start without a key. Unset it to use the built-in default (loopback only), or set a strong key.');
  process.exit(1);
}
const API_KEYS = (ENV_KEY === undefined ? DEFAULT_KEY : ENV_KEY).split(',').map(k => k.trim()).filter(Boolean);
const LOOPBACK_BIND = HOST === 'localhost' || HOST === '::1' || /^127\./.test(HOST);

function assertBindIsSafe(bindHost, label) {
  const loopback = bindHost === 'localhost' || bindHost === '::1' || /^127\./.test(bindHost);
  if (loopback || !API_KEYS.includes(DEFAULT_KEY)) return;
  console.error(`[jevski-mcp] Refusing to bind ${bindHost}:${PORT}${label || ''} with the built-in default key — anyone who can reach the port would control the browser. Set JEVSKI_API_KEY to a strong key first.`);
  process.exit(1);
}

function detectTailscale() {
  try {
    const { execFileSync } = require('child_process');
    const ip = execFileSync('tailscale', ['ip', '-4'], { encoding: 'utf8', timeout: 1500, stdio: ['ignore', 'pipe', 'ignore'] })
      .trim().split(/\r?\n/)[0]?.trim();
    if (!ip || !/^100\./.test(ip)) return null;
    let dnsName = null;
    try {
      const raw = execFileSync('tailscale', ['status', '--self', '--json'], { encoding: 'utf8', timeout: 1500, stdio: ['ignore', 'pipe', 'ignore'] });
      const st = JSON.parse(raw);
      const d = st?.Self?.DNSName;
      if (d) dnsName = String(d).replace(/\.$/, '');
    } catch {}
    return { ip, dnsName, url: `http://${dnsName || ip}:${PORT}`, ipUrl: `http://${ip}:${PORT}` };
  } catch {
    return null;
  }
}
let tailscaleInfo = null;

// ── Command Queue ──
let commandQueue = [];           // [{ id, tool, args, timestamp }]
let resultCallbacks = new Map(); // id → { resolve, reject, timeout, tool }
let cmdCounter = 0;
let sseSubscribers = new Map();  // id → res

function commandTimeoutMs(tool, args) {
  if (tool === 'jev_chat' && args && args.auto && !args.async) {
    const budget = Number(args.timeoutMs) > 0 ? Number(args.timeoutMs) : 180000;
    return Math.min(budget, 600000) + 5000;
  }
  if (tool === 'jev_wait' || tool === 'jev_wait_for') {
    const raw = args ? (args.timeoutMs ?? args.timeout) : undefined;
    const budget = Number(raw) > 0 ? Number(raw) : 10000;
    return Math.min(budget, 60000) + 5000;
  }
  if (tool === 'jev_scrape') return 120000;
  if (tool === 'jev_visual_locate') return 90000; // ≤3 vision round-trips on one screenshot
  return 60000;
}

function enqueueCommand(tool, args) {
  return new Promise((resolve, reject) => {
    // Bounded queue: an offline extension must not let commands accumulate
    // forever (memory DoS with the default key in play).
    if (commandQueue.length >= 500) {
      reject(new Error('Command queue is full (500) — the extension is not consuming commands'));
      return;
    }
    const id = ++cmdCounter;
    const timeoutMs = commandTimeoutMs(tool, args);
    const timeout = setTimeout(() => {
      resultCallbacks.delete(id);
      // Drop an unpolled command too, or it stays queued after its caller left.
      commandQueue = commandQueue.filter(c => c.id !== id);
      reject(new Error(`Command ${id} (${tool}) timed out after ${Math.round(timeoutMs / 1000)}s`));
    }, timeoutMs);
    resultCallbacks.set(id, { resolve, reject, timeout, tool, args });
    commandQueue.push({ id, tool, args, timestamp: Date.now() });
    console.error(`[jevski-mcp] Enqueued command #${id}: ${tool}`);
  });
}

// Indirection so stdio mode can swap local enqueue for HTTP forwarding when
// another jev-mcp process already owns the port.
let execCommand = enqueueCommand;

// Forward a tool call to the jev-mcp server that owns the port (or a remote
// Tailscale bridge configured via JEV_MCP_URL). Its /api/command endpoint
// enqueues locally and resolves when the extension posts the result.
async function forwardCommand(tool, args) {
  const base = REMOTE_MCP_URL || `http://127.0.0.1:${PORT}`;
  const resp = await fetch(`${base}/api/command`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${API_KEYS[0]}` },
    body: JSON.stringify({ tool, args })
  });
  const data = await resp.json();
  if (!data.ok) throw new Error(data.error || 'forwarded command failed');
  return data.result;
}

// ── Auth ──
// Hash-then-compare so a custom key cannot be probed by response timing.
function keyMatches(candidate) {
  if (typeof candidate !== 'string' || !candidate) return false;
  const a = crypto.createHash('sha256').update(candidate).digest();
  return API_KEYS.some(k => crypto.timingSafeEqual(a, crypto.createHash('sha256').update(k).digest()));
}

function checkAuth(req, parsedUrl) {
  const authHeader = req.headers['authorization'] || '';
  const token = authHeader.replace('Bearer ', '');
  const urlKey = (parsedUrl || new URL(req.url, `http://localhost:${PORT}`)).searchParams.get('key');
  return keyMatches(token) || (urlKey != null && keyMatches(urlKey));
}

// Read a JSON request body with a hard 1 MB cap — unbounded accumulation let
// any key holder (the default key is public) exhaust the bridge's memory.
// Calls onDone(parsed) or, on an oversize/invalid body, answers itself.
function readJsonBody(req, res, onDone) {
  let body = '';
  let answered = false;
  req.on('data', (c) => {
    if (answered) return;
    body += c;
    if (body.length > 1024 * 1024) {
      answered = true;
      res.writeHead(413, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Request body too large (1 MB max)' }));
      // Destroy only after the response is on the wire — killing the socket
      // first would cut the 413 off mid-flight.
      res.once('finish', () => { try { req.destroy(); } catch {} });
    }
  });
  req.on('end', () => {
    if (answered) return;
    answered = true;
    try {
      onDone(JSON.parse(body || '{}'));
    } catch (err) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: err.message }));
    }
  });
  req.on('error', () => {
    if (answered) return;
    answered = true;
    res.writeHead(400, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Request stream failed' }));
  });
}

// ── HTTP Server ──
function handleHttp(req, res) {
  // No CORS: web pages must not be able to call the bridge. The extension holds host
  // permission for <all_urls> / http://localhost:8766/* and is not subject to CORS.

  const parsedUrl = new URL(req.url, `http://localhost:${PORT}`);
  const pathname = parsedUrl.pathname;

  // Health check (no auth)
  if (req.method === 'GET' && pathname === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      status: 'ok',
      queue: commandQueue.length,
      callbacks: resultCallbacks.size,
      sseClients: sseSubscribers.size,
      keys: API_KEYS.length,
      port: PORT,
      ...(tailscaleInfo ? { tailscale: tailscaleInfo } : {})
    }));
    return;
  }

  if (!checkAuth(req, parsedUrl)) {
    res.writeHead(401, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Unauthorized. Set Authorization: Bearer <key>' }));
    return;
  }

  // v0.3.6: browser pages must never drive or read the bridge.
  // - Origin: a cross-origin page POST is the CSRF shape (simple requests
  //   skip preflight, so "no CORS headers" never stopped them). Only the
  //   extension's own origin is allowed; native clients (curl, MCP daemons)
  //   send no Origin at all.
  // - Host: on a loopback bind a rebound DNS name would make a page
  //   same-origin with the bridge and able to READ responses (sessions, SSE,
  //   queue). Anything but our own loopback/tailnet names is rejected.
  const origin = req.headers.origin;
  if (origin && !origin.startsWith('chrome-extension://')) {
    res.writeHead(403, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Origin not allowed' }));
    return;
  }
  if (LOOPBACK_BIND) {
    const hostName = String(req.headers.host || '').replace(/:\d+$/, '').replace(/^\[|\]$/g, '');
    const allowedHosts = ['localhost', '127.0.0.1', '::1', SELF_HOST];
    if (tailscaleInfo) {
      allowedHosts.push(tailscaleInfo.ip);
      if (tailscaleInfo.dnsName) allowedHosts.push(tailscaleInfo.dnsName);
    }
    if (!allowedHosts.includes(hostName)) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Host header not allowed' }));
      return;
    }
  }

  // SSE stream — external agents subscribe for live updates
  if (req.method === 'GET' && pathname === '/api/sse') {
    if (sseSubscribers.size >= 8) { // unbounded fan-out was a memory/CPU amplifier
      res.writeHead(503, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Too many SSE subscribers (8 max)' }));
      return;
    }
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'Connection': 'keep-alive'
    });
    res.write('data: {"type":"connected"}\n\n');
    const sseId = ++cmdCounter;
    sseSubscribers.set(sseId, res);
    res.on('close', () => sseSubscribers.delete(sseId));
    return;
  }

  // Extension polls for commands (long-poll)
  if (req.method === 'GET' && pathname === '/api/poll') {
    if (commandQueue.length === 0) {
      let finished = false;
      let checkInterval = null;
      let pollTimeout = null;
      const cleanup = () => {
        finished = true;
        if (checkInterval) { clearInterval(checkInterval); checkInterval = null; }
        if (pollTimeout) { clearTimeout(pollTimeout); pollTimeout = null; }
      };
      res.on('close', () => { if (!res.writableEnded) cleanup(); });
      checkInterval = setInterval(() => {
        if (commandQueue.length > 0 && !finished) {
          cleanup();
          const cmd = commandQueue.shift();
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify(cmd));
        }
      }, 200);
      pollTimeout = setTimeout(() => {
        if (!finished) {
          cleanup();
          res.writeHead(204);
          res.end();
        }
      }, 25000);
      return;
    }
    const cmd = commandQueue.shift();
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(cmd));
    return;
  }

  // Extension posts results — also broadcast to SSE subscribers
  if (req.method === 'POST' && pathname === '/api/result') {
    readJsonBody(req, res, (payload) => {
      const { id, result, error } = payload || {};
      const cb = resultCallbacks.get(id);
      if (cb) {
        clearTimeout(cb.timeout);
        resultCallbacks.delete(id);
        if (error) cb.reject(new Error(error));
        else cb.resolve(result);
        console.error(`[jevski-mcp] Result for #${id}: ${error ? 'ERROR' : 'OK'}`);
      }
      // Broadcast to SSE subscribers
      const sseData = JSON.stringify({ id, result, error, timestamp: Date.now() });
      for (const [sid, sseRes] of sseSubscribers) {
        try { sseRes.write(`data: ${sseData}\n\n`); } catch {}
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
    });
    return;
  }

  // POST /api/poll (compat)
  if (req.method === 'POST' && pathname === '/api/poll') {
    if (commandQueue.length === 0) { res.writeHead(204); res.end(); return; }
    const cmd = commandQueue.shift();
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(cmd));
    return;
  }

  // Self-diagnostics: local bridge info + best-effort extension status
  if (req.method === 'GET' && pathname === '/api/status') {
    const local = { status: 'ok', mcpVersion: PKG_VERSION, port: PORT, uptimeSec: Math.round(process.uptime()),
      queue: commandQueue.length, keys: API_KEYS.length, sseClients: sseSubscribers.size };
    const timeoutP = new Promise((_, rej) => setTimeout(() => rej(new Error('extension not reachable')), 5000));
    Promise.race([enqueueCommand('jev_status', {}), timeoutP])
      .then(ext => {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ...local, extension: ext }));
      })
      .catch(e => {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ...local, extension: null, extensionError: e.message }));
      });
    return;
  }

  // ── Session endpoints (for external agents) ──
  if (req.method === 'GET' && pathname.startsWith('/api/session/')) {
    const jobId = decodeURIComponent(pathname.slice('/api/session/'.length));
    enqueueCommand('jev_job', { jobId }).then(r => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(r));
    }).catch(e => {
      res.writeHead(502, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: e.message }));
    });
    return;
  }
  if (req.method === 'GET' && pathname === '/api/sessions') {
    // Proxy to extension
    enqueueCommand('jev_list_sessions', {}).then(r => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(r));
    }).catch(e => {
      res.writeHead(502, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: e.message }));
    });
    return;
  }

  if (req.method === 'POST' && pathname === '/api/sessions/replay') {
    readJsonBody(req, res, async (payload) => {
      try {
        const { sessionId } = payload || {};
        const r = await enqueueCommand('jev_replay_session', { sessionId });
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(r));
      } catch (e) {
        res.writeHead(502, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: e.message }));
      }
    });
    return;
  }

  // ── Agent endpoint — send a goal, get live progress via SSE ──
  if (req.method === 'POST' && pathname === '/api/agent') {
    readJsonBody(req, res, async (payload) => {
      try {
        const { goal, maxSteps = 20, tabId, timeoutMs } = payload || {};
        if (!goal) { res.writeHead(400); res.end(JSON.stringify({ error: 'goal required' })); return; }
        const r = await enqueueCommand('jev_chat', { message: goal, tabId, auto: true, maxSteps, ...(timeoutMs ? { timeoutMs } : {}) });
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(r));
      } catch (e) {
        res.writeHead(502, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: e.message }));
      }
    });
    return;
  }

  // Command endpoint — MCP stdio bridges forward tool calls here when another
  // jev-mcp process owns the port. Enqueues locally, resolves with the result.
  if (req.method === 'POST' && pathname === '/api/command') {
    readJsonBody(req, res, async (payload) => {
      try {
        const { tool, args } = payload || {};
        const result = await enqueueCommand(tool, args || {});
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true, result }));
      } catch (e) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: false, error: e.message }));
      }
    });
    return;
  }

  res.writeHead(404, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ error: 'Not found' }));
}
const server = http.createServer(handleHttp);

// ── MCP Protocol (stdio) ──
const TOOLS = [
  // v0.3.0 primary precision pipeline: snapshot (indented AX tree + inline iframes) → act (flying green cursor + auto diff)
  { name: 'jev_snapshot', description: 'Capture the page as an indented accessibility tree with inline same-origin iframes. Each actionable element carries [ref=eN] for jev_act. Parks the green cursor on the page. Start the loop here: jev_snapshot -> jev_act -> (reads back a diff).', inputSchema: { type: 'object', properties: { tabId: { type: 'number', description: 'Tab ID (defaults to active tab)' }, settle: { type: 'boolean', default: true }, maxNodes: { type: 'number' }, maxLines: { type: 'number' } } } },
  { name: 'jev_act', description: 'Act on the page using refs from jev_snapshot (with animated flying green cursor) and automatically read back a diff. kinds: click, type (into focused element or ref), fill (single ref+value or batch fields[]), press (key/combo e.g. "Enter", "Control+a"), hover, focus, check, uncheck, select (dropdown value), scroll (direction+amount), drag (ref+targetRef), and coordinate fallbacks (click_at, type_at, hover_at, drag_at).', inputSchema: { type: 'object', properties: { tabId: { type: 'number' }, kind: { type: 'string', enum: ['click','click_at','type','type_at','fill','press','hover','hover_at','focus','check','uncheck','select','scroll','drag','drag_at'] }, ref: { type: 'string', description: 'Target element ref from jev_snapshot, e.g. "e12"' }, targetRef: { type: 'string', description: 'Target ref for kind="drag"' }, value: { type: 'string', description: 'Value for fill/select' }, text: { type: 'string', description: 'Text for type/type_at' }, key: { type: 'string', description: 'Key/combo for press, e.g. "Enter", "Escape", "Control+a"' }, fields: { type: 'array', description: 'Batch fill: [{ref, value, submit?}]', items: { type: 'object', properties: { ref: { type: 'string' }, value: { type: 'string' }, submit: { type: 'boolean' } }, required: ['ref','value'] } }, clear: { type: 'boolean' }, submit: { type: 'boolean', description: 'Press Enter after fill' }, direction: { type: 'string', enum: ['up','down','left','right'] }, amount: { type: 'number', description: 'Scroll notches (default 3)' }, button: { type: 'string', enum: ['left','middle','right'] }, clickCount: { type: 'number' }, x: { type: 'number' }, y: { type: 'number' }, startX: { type: 'number' }, startY: { type: 'number' }, endX: { type: 'number' }, endY: { type: 'number' }, diff: { description: 'Post-action diff detail: "full" (default), "summary", "none", or max char count number' } }, required: ['kind'] } },
  { name: 'jev_diff', description: 'Show what changed on the page since the last jev_snapshot / jev_act / jev_diff without re-dumping the whole tree.', inputSchema: { type: 'object', properties: { tabId: { type: 'number' }, detail: { description: '"full" (default), "summary", or max char count number' } } } },
  { name: 'jev_grep', description: 'Search the page without dumping it. over="ax" greps the accessibility tree lines (matches keep [ref=eN]!); over="content" greps visible text lines.', inputSchema: { type: 'object', properties: { tabId: { type: 'number' }, pattern: { type: 'string', description: 'Case-insensitive regex pattern' }, over: { type: 'string', enum: ['ax','content'], default: 'ax' }, limit: { type: 'number', default: 50 } }, required: ['pattern'] } },
  { name: 'jev_read', description: 'Extract page content as markdown (default), plain text, or a deduplicated list of links. Supports CSS selector subtree and viewportOnly.', inputSchema: { type: 'object', properties: { tabId: { type: 'number' }, format: { type: 'string', enum: ['markdown','text','links'], default: 'markdown' }, selector: { type: 'string', description: 'Restrict to a CSS subtree' }, viewportOnly: { type: 'boolean' }, includeImages: { type: 'boolean' }, includeLinks: { type: 'boolean', default: true } } } },
  { name: 'jev_navigate', description: 'Navigate a tab (url, back, forward, reload), wait for load + settle, and automatically return a fresh jev_snapshot (old refs are invalidated).', inputSchema: { type: 'object', properties: { tabId: { type: 'number' }, action: { type: 'string', enum: ['url','back','forward','reload'], default: 'url' }, url: { type: 'string', description: 'Required when action is "url"' } } } },
  { name: 'jev_screenshot', description: 'Capture a screenshot of the visible tab (returned inline as an image). Set annotate=true to overlay numbered [eN] refs from a fresh snapshot.', inputSchema: { type: 'object', properties: { tabId: { type: 'number' }, annotate: { type: 'boolean', default: false, description: 'Overlay numbered [eN] refs on interactive elements' }, format: { type: 'string', enum: ['jpeg','png'], default: 'jpeg' }, quality: { type: 'number', default: 80 } } } },
  { name: 'jev_list_tabs', description: 'List all open Chrome tabs → [{id, title, url, active}]', inputSchema: { type: 'object', properties: {} } },
  { name: 'jev_open_tab', description: 'Open a URL in a new tab → {id, url, title}', inputSchema: { type: 'object', properties: { url: { type: 'string' }, active: { type: 'boolean', default: true } }, required: ['url'] } },
  { name: 'jev_switch_tab', description: 'Switch to a tab by ID', inputSchema: { type: 'object', properties: { tabId: { type: 'number' } }, required: ['tabId'] } },
  { name: 'jev_close_tab', description: 'Close a tab by ID', inputSchema: { type: 'object', properties: { tabId: { type: 'number' } }, required: ['tabId'] } },
  { name: 'jev_unlock_tab', description: 'Release a stale tab lock that blocks other tabs (auto runs release their own lock)', inputSchema: { type: 'object', properties: { tabId: { type: 'number', description: 'Locked tab id to release (optional — releases whatever is locked)' } } } },
  { name: 'jev_get_snapshot', description: 'Get a DOM snapshot: interactive elements with node IDs, roles and labels; actions carry href/src of links and media — read URLs directly instead of clicking', inputSchema: { type: 'object', properties: { tabId: { type: 'number' } } } },
  { name: 'jev_execute', description: 'Execute one action on a tab: click, fill and select need a snapshot node; scroll is nodeless (delta or value in px); slider works with drag points or nodeless (node + expectValue/value/delta); drag is HTML5 DnD or mouse transport; select with rect/from+to = area selection; gesture takes points in CSS-px viewport coordinates and durationMs; gestures runs a whole multi-stroke scene in one call (single before/after screenshot pair)', inputSchema: { type: 'object', properties: { tabId: { type: 'number' }, action: { type: 'object', properties: { node: { type: 'number', description: 'Snapshot node ID (required for click/fill/select; omit for scroll/gesture/slider nodeless)' }, kind: { type: 'string', enum: ['click','fill','select','scroll','gesture','gestures','drag','slider','keys','key','hint'] }, value: { type: 'string', description: 'Text to type, option value to select, scroll px, or numeric target for kind:"slider"' }, delta: { type: 'number', description: 'Scroll delta in px for kind:"scroll" (default 560); or relative value move for kind:"slider"' }, points: { type: 'array', description: 'Viewport CSS px path for gesture, drag or slider', items: { type: 'object', properties: { x: { type: 'number' }, y: { type: 'number' } }, required: ['x','y'] } }, strokes: { type: 'array', description: 'Stroke list for kind:"gestures" — the whole scene in one call; executed sequentially with a short pause between strokes', items: { type: 'object', properties: { points: { type: 'array', description: 'Viewport CSS px path of the stroke', items: { type: 'object', properties: { x: { type: 'number' }, y: { type: 'number' } }, required: ['x','y'] } }, durationMs: { type: 'number', description: 'Stroke duration in ms (default 400)' }, pauseMs: { type: 'number', description: 'Pause after this stroke in ms (default 40)' } }, required: ['points'] } }, from: { type: 'object', description: 'Drag start point {x,y} in viewport CSS px', properties: { x: { type: 'number' }, y: { type: 'number' } } }, to: { type: 'object', description: 'Drag end / area-select end point {x,y}', properties: { x: { type: 'number' }, y: { type: 'number' } } }, fromNode: { type: 'number', description: 'Snapshot node ID to drag from (resolved to center)' }, toNode: { type: 'number', description: 'Snapshot node ID to drag to (resolved to center)' }, rect: { type: 'object', description: 'Area selection rectangle {x,y,width,height}; kind:"select"+rect = area selection, kind:"select"+node+value = dropdown select', properties: { x: { type: 'number' }, y: { type: 'number' }, width: { type: 'number' }, height: { type: 'number' } } }, mode: { type: 'string', enum: ['auto','html5','mouse'], description: 'Drag transport: auto decides HTML5 DnD vs mouse drag by the source element' }, data: { type: 'string', description: 'text/plain payload set on the DataTransfer for HTML5 dragstart' }, expectSelector: { type: 'string', description: 'CSS selector that must exist after drag/area-select release (verification)' }, durationMs: { type: 'number', description: 'Gesture duration in ms' }, expectValue: { type: 'number' }, key: { type: 'string' }, combo: { type: 'string' }, sequence: { type: 'array', items: { type: 'string' } }, target: { type: 'string', description: 'CSS selector for hint' }, arrow: { type: 'boolean' }, text: { type: 'string' }, clear: { type: 'boolean' }, submit: { type: 'boolean', description: 'Press Enter after fill' } }, required: ['kind'] } }, required: ['tabId','action'] } },
  { name: 'jev_chat', description: "Send a goal to the Jevski agent. auto:true runs the full browser loop and returns {done, answer, plan[], steps[], finalPage, stopReason} — answer is the bare factual result (no page intros or closing remarks), null when no chat model is configured, then form the answer yourself from steps and finalPage. Up to 3 tabs run in parallel; a task for a busy tab queues (≤3) and starts when that tab frees; the 4th distinct busy tab is refused with a limit error. Add async:true to get {jobId, status:'running'|'queued'} immediately (avoids MCP client tool timeouts) and poll jev_job. For manual control loop jev_get_snapshot → jev_execute", inputSchema: { type: 'object', properties: { message: { type: 'string' }, tabId: { type: 'number' }, auto: { type: 'boolean', description: 'Auto-execute mode, sensitive submissions may require confirmation' }, async: { type: 'boolean', description: 'Return immediately with {jobId}; poll jev_job for the result' }, maxSteps: { type: 'number', description: 'Max steps in auto mode (default 20)' }, timeoutMs: { type: 'number', description: 'Blocking-mode wait budget (default 180000)' } }, required: ['message'] } },
  { name: 'jev_job', description: 'Poll an async jev_chat run → {jobId, status: running|queued|awaiting_auth|done, phase?, queued?, auth?{since, deadline, reason}, step?, stopReason?, answer?, plan?, steps?, finalPage?}. queued means the task waits for its tab while another run finishes — keep polling. awaiting_auth means the run paused at a login wall or captcha: the user solves it, the run resumes — keep polling until done', inputSchema: { type: 'object', properties: { jobId: { type: 'string' } }, required: ['jobId'] } },
  { name: 'jev_wait', description: "Wait for page readiness → {ok, waitedMs}: for:'load' (document complete), for:'selector' (CSS selector appears), for:'text' (text appears). Use instead of guessing sleep durations between steps", inputSchema: { type: 'object', properties: { tabId: { type: 'number' }, for: { type: 'string', enum: ['load', 'selector', 'text'] }, selector: { type: 'string', description: 'CSS selector to appear (for:"selector")' }, text: { type: 'string', description: 'Text to appear on the page (for:"text")' }, timeoutMs: { type: 'number', description: 'Max wait — default 10000, cap 60000' } }, required: ['for'] } },
  { name: 'jev_find', description: "Find elements and text by substring query → {count, matches:[{type:'element', label, href, tag} | {type:'text', context}]}. Returns hrefs without clicking; map a label to a node ID with jev_get_snapshot", inputSchema: { type: 'object', properties: { tabId: { type: 'number' }, query: { type: 'string' } }, required: ['query'] } },
  { name: 'jev_status', description: 'Extension self-diagnostics → {extensionVersion, lock, autoRunning, sessionId, step, goal, activeRuns:[{tabId, goal, step, running, queued}], runs:{running, queued, maxRuns}, payloadSlice, keys:{zai, typesafe, jevski, cmd, provider, relay}} — booleans and provider name only, never key values. Use when a run behaves oddly or to see all parallel runs (up to 3 tabs)', inputSchema: { type: 'object', properties: {} } },
  { name: 'jev_scrape', description: 'Extract structured data from a page by task or CSS selectors (for example all comments under a YouTube video). Opens url if given, else uses the current tab; scroll-loads lazy content → {count, items[]}', inputSchema: { type: 'object', properties: { url: { type: 'string', description: 'Page to open (optional — current tab if omitted)' }, goal: { type: 'string', description: 'What to extract, plain language — selectors are derived from a verified recipe or GLM' }, selectors: { type: 'object', description: 'Explicit plan overriding goal: { root, fields: {name: {sel, attr?}}, scrollToEnd, maxScrolls }', properties: { root: { type: 'string' }, fields: { type: 'object' }, scrollToEnd: { type: 'boolean' }, maxScrolls: { type: 'number' } }, required: ['root'] }, maxItems: { type: 'number', description: 'Cap on returned items (default 1000)' } } } },
  { name: 'jev_automate', description: 'Run a multi-step automation sequence — steps: {action: open|snapshot|click|fill|select|scroll|chat|close, …}; returns one result per step', inputSchema: { type: 'object', properties: { steps: { type: 'array', items: { type: 'object' } } }, required: ['steps'] } },
  { name: 'jev_get_page_text', description: 'Get visible text from the current page (up to 6000 chars)', inputSchema: { type: 'object', properties: { tabId: { type: 'number' } } } },
  { name: 'jev_get_elements', description: 'Get a structured list of interactive elements with labels, roles and surrounding context', inputSchema: { type: 'object', properties: { tabId: { type: 'number' }, limit: { type: 'number', description: 'Max elements to return', default: 50 } } } },
  { name: 'jev_find_element', description: 'Find the element that best matches a natural-language intent and return it with context', inputSchema: { type: 'object', properties: { intent: { type: 'string', description: 'What to find, e.g. "PR button", "search field", "submit"' }, tabId: { type: 'number' } }, required: ['intent'] } },
  { name: 'jev_type_text', description: 'Type text into an element by snapshot node ID', inputSchema: { type: 'object', properties: { tabId: { type: 'number' }, node: { type: 'number', description: 'Node ID from snapshot' }, text: { type: 'string' } }, required: ['node', 'text'] } },
  { name: 'jev_click', description: 'Click an element by snapshot node ID', inputSchema: { type: 'object', properties: { tabId: { type: 'number' }, node: { type: 'number' } }, required: ['node'] } },
  { name: 'jev_evaluate', description: 'Execute JavaScript on the page and return the result', inputSchema: { type: 'object', properties: { tabId: { type: 'number' }, expression: { type: 'string' } }, required: ['expression'] } },
  { name: 'jev_wait_for', description: "Wait for an element matching a CSS selector to appear (legacy — prefer jev_wait with for:'selector')", inputSchema: { type: 'object', properties: { tabId: { type: 'number' }, selector: { type: 'string', description: 'CSS selector to wait for' }, timeout: { type: 'number', description: 'Max wait in ms', default: 5000 } }, required: ['selector'] } },
  { name: 'jev_multi_step', description: 'Execute actions in sequence on one tab — steps: {action: click|type|wait|scroll|open|evaluate, …}; returns one result per step', inputSchema: { type: 'object', properties: { tabId: { type: 'number' }, steps: { type: 'array', items: { type: 'object' } } }, required: ['steps'] } },
  { name: 'jev_list_sessions', description: 'List saved automation sessions (auto-run history)', inputSchema: { type: 'object', properties: {} } },
  { name: 'jev_replay_session', description: 'Replay a saved session on the current tab', inputSchema: { type: 'object', properties: { sessionId: { type: 'string' } }, required: ['sessionId'] } },
  { name: 'jev_delete_session', description: 'Delete a saved session', inputSchema: { type: 'object', properties: { sessionId: { type: 'string' } }, required: ['sessionId'] } },
  { name: 'jev_segment_resolve', description: 'Resolve which element matches a natural language goal using text-segment probability analysis', inputSchema: { type: 'object', properties: { goal: { type: 'string' }, tabId: { type: 'number' } }, required: ['goal'] } },
  { name: 'jev_visual_locate', description: 'Visual grounding for DOM-less targets (canvas shapes, charts, maps, unnamed icons): ONE screenshot, recursive 2×2 (final level 2×2 or 3×3) sector narrowing by a vision model → {found, x, y in CSS px, box, trace, ms}; click:true dispatches a pointer click at the located point. Give a purely visual description ("red close button", "blue star icon") — no DOM labels involved', inputSchema: { type: 'object', properties: { target: { type: 'string', description: 'Visual description of what to find, e.g. "red close button" or "blue star icon"' }, tabId: { type: 'number', description: 'Target tab (default: active tab; must be the visible tab — the capture photographs the visible tab)' }, depth: { type: 'integer', minimum: 1, maximum: 3, default: 2, description: 'Narrowing levels: depth 2 → 25%×25% precision, 3 → 12.5%×12.5%' }, finalGrid: { type: 'integer', enum: [2, 3], default: 2, description: 'Grid of the last level: 2 → quarter cells, 3 → ninth cells' }, click: { type: 'boolean', default: false, description: 'Dispatch a pointer click at the located coordinates' } }, required: ['target'] } }
];

function sendResponse(id, result) {
  process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, result }) + '\n');
}

function sendError(id, code, message) {
  process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, error: { code, message } }) + '\n');
}

async function handleMcp(msg) {
  const { id, method, params } = msg;
  switch (method) {
    case 'initialize':
      sendResponse(id, { protocolVersion: '2024-11-05', capabilities: { tools: {} }, serverInfo: { name: 'jevski', version: PKG_VERSION } });
      break;
    case 'tools/list':
      sendResponse(id, { tools: TOOLS });
      break;
    case 'tools/call': {
      try {
        const result = await execCommand(params.name, params.arguments || {});
        if (result && result._mcpImage && result.data) {
          const meta = { tabId: result.tabId, url: result.url, title: result.title, annotated: !!result.annotated, annotatedCount: result.annotatedCount || 0 };
          sendResponse(id, {
            content: [
              { type: 'image', data: result.data, mimeType: result.mimeType || 'image/jpeg' },
              { type: 'text', text: JSON.stringify(meta) }
            ]
          });
        } else {
          sendResponse(id, { content: [{ type: 'text', text: typeof result === 'string' ? result : JSON.stringify(result, null, 2) }] });
        }
      } catch (err) {
        sendResponse(id, { content: [{ type: 'text', text: `Error: ${err.message}` }], isError: true });
      }
      break;
    }
    case 'notifications/initialized':
      break;
    default:
      if (id !== undefined) sendError(id, -32601, `Unknown: ${method}`);
  }
}

// ── Persistent daemon (macOS launchd) ──
// Install once: the server then runs in the background forever — at login,
// after reboots, and launchd KeepAlive resurrects it after kill/crash.
async function installDaemon() {
  const fs = require('fs'), os = require('os'), pth = require('path'), net = require('net');
  const { execSync } = require('child_process');
  if (process.platform !== 'darwin') { console.error('[jevski-mcp] --install-daemon supports macOS (launchd) only'); process.exit(1); }
  // Port must be free — otherwise launchd KeepAlive would crash-loop on EADDRINUSE
  const busy = await new Promise((resolve) => {
    const s = net.connect({ port: PORT, host: '127.0.0.1' }, () => { s.destroy(); resolve(true); });
    s.on('error', () => resolve(false));
    s.setTimeout(1200, () => { s.destroy(); resolve(true); });
  });
  if (busy) {
    let healthy = false;
    try { const r = await fetch(`${SELF_URL}/health`, { signal: AbortSignal.timeout(1200) }); healthy = r.ok; } catch {}
    console.error(healthy
      ? `[jevski-mcp] port ${PORT} already serves a healthy Jev MCP — daemon not installed. To switch: lsof -ti :${PORT} | xargs kill, then re-run --install-daemon`
      : `[jevski-mcp] port ${PORT} is busy but /health does not answer — stale process. Free it: lsof -ti :${PORT} | xargs kill, then re-run --install-daemon`);
    process.exit(1);
  }
  const home = os.homedir();
  const plist = pth.join(home, 'Library', 'LaunchAgents', 'com.jevski.mcp.plist');
  const log = pth.join(home, 'Library', 'Logs', 'jevski-mcp.log');
  // When invoked via `npx`, __filename lives inside ~/.npm/_npx/<hash> which can be pruned.
  // Copy the self-contained server + package.json to a stable path so launchd never breaks.
  let scriptPath = __filename;
  if (/[\\/]_npx[\\/]/.test(__filename)) {
    const stableDir = pth.join(home, 'Library', 'Application Support', 'jevski-mcp');
    fs.mkdirSync(stableDir, { recursive: true });
    scriptPath = pth.join(stableDir, 'jev-mcp.js');
    fs.copyFileSync(__filename, scriptPath);
    fs.chmodSync(scriptPath, 0o755);
    const pkgSrc = pth.join(__dirname, '..', 'package.json');
    if (fs.existsSync(pkgSrc)) fs.copyFileSync(pkgSrc, pth.join(stableDir, 'package.json'));
  }
  fs.mkdirSync(pth.dirname(plist), { recursive: true });
  fs.writeFileSync(plist, `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>com.jevski.mcp</string>
  <key>ProgramArguments</key>
  <array>
    <string>${process.execPath}</string>
    <string>${scriptPath}</string>
  </array>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>StandardOutPath</key><string>${log}</string>
  <key>StandardErrorPath</key><string>${log}</string>
  <key>EnvironmentVariables</key>
  <dict><key>PATH</key><string>/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin</string></dict>
</dict>
</plist>
`);
  try { execSync(`launchctl bootout gui/${process.getuid()}/com.jevski.mcp 2>/dev/null || true`); } catch {}
  execSync(`launchctl bootstrap gui/${process.getuid()} ${JSON.stringify(plist)}`);
  for (let i = 0; i < 20; i++) {
    try { const r = await fetch(`${SELF_URL}/health`, { signal: AbortSignal.timeout(800) }); if (r.ok) break; } catch {}
    await new Promise(r => setTimeout(r, 300));
  }
  console.log('[jevski-mcp] daemon installed (launchd: com.jevski.mcp)');
  console.log('[jevski-mcp]   runs now, at login, and auto-restarts after kill/crash/reboot (KeepAlive)');
  console.log(`[jevski-mcp]   script: ${scriptPath}`);
  console.log(`[jevski-mcp]   log: ${log}`);
  console.log(`[jevski-mcp]   stop & remove: node "${scriptPath}" --uninstall-daemon`);
  try { const r = await fetch(`${SELF_URL}/health`); console.log('[jevski-mcp]   health:', (await r.json()).status); } catch { console.error('[jevski-mcp]   not healthy yet — check the log'); process.exit(1); }
}
function uninstallDaemon() {
  const fs = require('fs'), os = require('os'), pth = require('path');
  const { execSync } = require('child_process');
  const home = os.homedir();
  const plist = pth.join(home, 'Library', 'LaunchAgents', 'com.jevski.mcp.plist');
  const stableDir = pth.join(home, 'Library', 'Application Support', 'jevski-mcp');
  try { execSync(`launchctl bootout gui/${process.getuid()}/com.jevski.mcp 2>/dev/null || true`); } catch {}
  try { fs.unlinkSync(plist); } catch {}
  try { fs.rmSync(stableDir, { recursive: true, force: true }); } catch {}
  console.log('[jevski-mcp] daemon removed — server stopped, will not auto-start');
}

function startTailscaleListener() {
  if (!TAILSCALE_WANTED) return;
  if (HOST === '0.0.0.0' || HOST === '::') return; // already listening on all interfaces
  const ts = detectTailscale();
  if (!ts) {
    console.error('[jevski-mcp] --tailscale requested, but Tailscale CLI/IPv4 was not detected');
    return;
  }
  const tsServer = http.createServer(handleHttp);
  tsServer.once('error', (err) => {
    console.error(`[jevski-mcp] Tailscale bind ${ts.ip}:${PORT} failed:`, err.message);
  });
  assertBindIsSafe(ts.ip, ' (--tailscale)'); // tailnet exposure needs a real key
  tsServer.listen(PORT, ts.ip, () => {
    tailscaleInfo = ts;
    console.error(`[jevski-mcp] Tailscale bridge active: ${ts.url} (${ts.ipUrl})`);
  });
}

// ── Main ──
if (process.argv.includes('--install-daemon')) {
  installDaemon().catch(e => { console.error('[jevski-mcp] install failed:', e.message); process.exit(1); });
} else if (process.argv.includes('--uninstall-daemon')) {
  uninstallDaemon();
} else if (process.argv.includes('--stdio')) {
  console.error('[jevski-mcp] stdio mode');
  const rl = readline.createInterface({ input: process.stdin });
  rl.on('line', async line => { try { await handleMcp(JSON.parse(line)); } catch(e) { console.error(e); } });
  rl.on('close', () => process.exit(0));
  if (REMOTE_MCP_URL) {
    console.error(`[jevski-mcp] forwarding tool calls to remote bridge ${REMOTE_MCP_URL}`);
    execCommand = forwardCommand;
  } else {
    // The extension long-polls /api/poll of whichever process owns the port.
    // Own it so a bare stdio spawn is self-contained; if another jev-mcp already
    // owns it, forward tool calls there — a stdio process that only enqueues
    // locally would strand every call for 60s.
    server.once('error', (err) => {
      if (err && err.code === 'EADDRINUSE') {
        console.error(`[jevski-mcp] port ${PORT} owned by another jev-mcp — forwarding tool calls to it`);
        execCommand = forwardCommand;
      } else {
        console.error('[jevski-mcp] server error:', err.message);
      }
    });
    assertBindIsSafe(HOST); // same rule as HTTP mode: exposure needs a real key
    server.listen(PORT, HOST, () => startTailscaleListener());
  }
} else {
  // HTTP mode: fail with actionable diagnostics, never a raw stack trace.
  server.once('error', async (err) => {
    if (err && err.code === 'EADDRINUSE') {
      let healthy = false;
      try {
        const r = await fetch(`${SELF_URL}/health`, { signal: AbortSignal.timeout(1500) });
        healthy = r.ok;
      } catch {}
      if (healthy) {
        console.error(`[jevski-mcp] port ${PORT} already serves a healthy Jev MCP — the extension connects to it; no second instance needed.`);
      } else {
        console.error(`[jevski-mcp] port ${PORT} is busy but /health does not answer — stale process (e.g. suspended with Ctrl+Z). Free it:`);
        console.error(`[jevski-mcp]   lsof -ti :${PORT} | xargs kill`);
      }
      process.exit(1);
    }
    console.error('[jevski-mcp] server error:', err.message);
    process.exit(1);
  });
  console.error(`[jevski-mcp] v${PKG_VERSION} ${SELF_URL} (${API_KEYS.length} key(s))`);
  assertBindIsSafe(HOST); // 0.0.0.0 / LAN bind must never run on the public default key
  server.listen(PORT, HOST, () => startTailscaleListener());
}
