# MCP Server Configuration

Add the Jevski MCP server to your AI client. Runs via `npx -y jevski-mcp` — no clone or path setup needed.

## Run permanently (macOS)

One-time setup — after this the HTTP server runs in the background forever: survives reboots, auto-restarts if killed, nothing to keep open:

```bash
npx -y jevski-mcp@latest --install-daemon
```

Remove with `npx -y jevski-mcp@latest --uninstall-daemon`. Log: `~/Library/Logs/jevski-mcp.log`. When installed via `npx`, a stable copy is placed in `~/Library/Application Support/jevski-mcp/` so clearing npm's `_npx` cache does not break the daemon.

## Authentication

No key setup needed on localhost. The extension and the bridge share the same built-in default key — `npx -y jevski-mcp` works out of the box.

The default key is public (it is in the repository), so it is **loopback-only**: the bridge refuses to start when the bind address is `0.0.0.0`, a LAN address or Tailscale while `JEVSKI_API_KEY` is unset. Set a strong key before exposing the bridge, and note that an explicitly empty `JEVSKI_API_KEY=""` is rejected too (fail closed, never "no key").

If you harden a custom deployment, set a shared secret via env var (both the bridge and the extension's `MCP_KEY` in `background.js` must match):
```bash
JEVSKI_API_KEY=<your-secret>
```

The `/health` endpoint is exempt from auth.

## Claude Desktop

Edit `~/Library/Application Support/Claude/claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "jevski": {
      "command": "npx",
      "args": ["-y", "jevski-mcp", "--stdio"]
    }
  }
}
```

## Cursor

Edit `.cursor/mcp.json` (project root or `~/.cursor/mcp.json`):

```json
{
  "mcpServers": {
    "jevski": {
      "command": "npx",
      "args": ["-y", "jevski-mcp", "--stdio"]
    }
  }
}
```

## Windsurf

Edit `~/.windsurf/mcp.json`:

```json
{
  "mcpServers": {
    "jevski": {
      "command": "npx",
      "args": ["-y", "jevski-mcp", "--stdio"]
    }
  }
}
```

## VS Code (Copilot)

Edit `.vscode/mcp.json`:

```json
{
  "servers": {
    "jevski": {
      "command": "npx",
      "args": ["-y", "jevski-mcp", "--stdio"]
    }
  }
}
```

## Cline (VS Code extension)

Edit `~/.cline/mcp_settings.json`:

```json
{
  "mcpServers": {
    "jevski": {
      "command": "npx",
      "args": ["-y", "jevski-mcp", "--stdio"]
    }
  }
}
```

## Requirements

- Node.js ≥ 18
- The extension must be loaded in Chrome, and something must serve port 8766 — the client-spawned `jevski-mcp --stdio` does this automatically; start a separate `npx -y jevski-mcp` only if you also drive the extension over HTTP
- MCP clients connect via stdio — they spawn `jevski-mcp --stdio` automatically; if port 8766 is already owned by another jev-mcp, tool calls are forwarded to it

## Features & Tool Examples (26 tools total)

### Multi-key auth
```bash
JEVSKI_API_KEY=key1,key2,key3 npx -y jevski-mcp
```
First matching key is accepted (via `Authorization: Bearer <key>` header or `?key=<key>` query param). Use for key rotation or shared deployments. The extension sends its own key (`MCP_KEY` in `background.js`, default `test-key-change-me`) on every request — keep that key in the list, or the extension gets 401.

### Bind address
The bridge listens on `127.0.0.1:8766` only: the extension and locally spawned MCP clients reach it, other machines cannot. To expose it to your network, set a strong `JEVSKI_API_KEY` first and run `JEV_HOST=0.0.0.0 npx -y jevski-mcp` — the bridge exits with an error instead of binding while the built-in default key is still the configured one.

### Diagnostics & HTTP command bridge
```bash
curl -s -H "Authorization: Bearer test-key-change-me" http://localhost:8766/api/status
curl -s -H "Authorization: Bearer test-key-change-me" -H "Content-Type: application/json" \
  -d '{"tool":"jev_list_tabs","args":{}}' http://localhost:8766/api/command
```

### SSE stream for live progress
```bash
curl -N -H "Authorization: Bearer test-key-change-me" http://localhost:8766/api/sse
# Events: step progress, session completion
```

### Auto-execute via MCP (blocking or async)
Blocking (short goals):
```json
{ "name": "jev_chat", "arguments": { "message": "search Google for AI news", "auto": true, "maxSteps": 10 } }
```
Async (recommended for long goals to avoid ~60s MCP client timeouts):
```json
{ "name": "jev_chat", "arguments": { "message": "find cheapest flight from Vienna to Rome", "auto": true, "async": true } }
{ "name": "jev_job", "arguments": { "jobId": "sess_xxx" } }
```

### Page inspection, wait & scroll helpers
```json
{ "name": "jev_status", "arguments": {} }
{ "name": "jev_wait", "arguments": { "for": "selector", "selector": "main", "timeoutMs": 10000 } }
{ "name": "jev_find", "arguments": { "query": "Pricing" } }
{ "name": "jev_execute", "arguments": { "tabId": 123, "action": { "kind": "scroll", "delta": 600 } } }
{ "name": "jev_unlock_tab", "arguments": {} }
```

### Session & resolver tools
```json
{ "name": "jev_list_sessions", "arguments": {} }
{ "name": "jev_replay_session", "arguments": { "sessionId": "sess_xxx" } }
{ "name": "jev_delete_session", "arguments": { "sessionId": "sess_xxx" } }
{ "name": "jev_segment_resolve", "arguments": { "goal": "open PRs", "tabId": 123 } }
```

### Extraction (scraping)
```json
{ "name": "jev_scrape", "arguments": { "url": "https://www.youtube.com/watch?v=VIDEO_ID", "goal": "collect all comments" } }
```
Selectors are derived automatically: verified site recipe (YouTube comments built in) → GLM plan from the page → or pass explicit `selectors: { root, fields, scrollToEnd }`. Lazy content is scroll-loaded; result: `{ count, returned, truncated, url, items[] }`. Same pipeline in chat: "open the video and collect all comments".
