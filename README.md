# Jevski MCP

**Give your AI assistant a browser it can actually use.**

Jevski connects MCP clients such as Claude Desktop and Cursor to a Chrome extension. Your assistant can inspect the current page, navigate tabs, click buttons, fill forms, and extract information from the web.

[Website](https://jevski.com) · [GitHub](https://github.com/zaharenok/jevski-browser) · [MCP client setup](https://github.com/zaharenok/jevski-browser/blob/main/MCP_CONFIG.md) · [Development plan](https://github.com/zaharenok/jevski-browser/blob/main/docs/plans/open-skydive/README.md)

### What you can do

- **Understand a page:** read visible text, inspect interactive elements, and collect links.
- **Take action:** open tabs, click, type, select options, and scroll.
- **Delegate a goal:** start an autonomous task and follow its progress, or control each step from your MCP client.
- **Extract data:** gather structured information from a page, including lazy-loaded content.

The MCP bridge runs locally with **zero runtime dependencies**. You need Node.js 18 or newer and the Jevski Chrome extension. Autonomous decisions require configured provider keys; MCP clients can also inspect pages and execute actions directly.

## Architecture

```
MCP Client (Claude / Cursor / etc.)
        │ stdio (JSON-RPC 2.0)
        ▼
   jev-mcp.js          ← Node.js, zero dependencies
        │ HTTP localhost:8766
        ▼
Chrome Extension        ← background.js, side panel, content scripts
        │ chrome.tabs / chrome.scripting
        ▼
  Active Tab DOM
```

**Two modes, one file:**

| Mode | Command | Who talks to it |
|------|---------|-----------------|
| HTTP server | `npx -y jevski-mcp` (or `node jev-mcp.js`) | Chrome extension + HTTP/SSE clients on `:8766` |
| MCP stdio | `npx -y jevski-mcp --stdio` (or `node jev-mcp.js --stdio`) | Claude Desktop, Cursor, etc. (stdin/stdout) |

In `--stdio` mode, `jev-mcp.js` binds `:8766` automatically so a bare client-spawned process is self-contained. If another `jev-mcp.js` (e.g. the background daemon) already owns `:8766`, stdio forwards tool calls to it via `POST /api/command`.

## Quick Start

### 1. Load the extension

1. Open `chrome://extensions`
2. Enable **Developer mode**
3. Click **Load unpacked** → select the `jevski/` folder (the one with `manifest.json`)

On first open the side panel shows a short onboarding guide: how Jevski works, where page data goes, and where to pick a start path — free trial early access, your own Command Code / z.ai + TypeSafe key, a Jevski access key, or an MCP client.

### 2. Start the MCP server

On macOS, install the launchd daemon to start the server automatically and restart it after a failure:

```bash
npx -y jevski-mcp@latest --install-daemon
```

Or run in the foreground of a terminal: `npx -y jevski-mcp`. From the repo: `node jev-mcp.js`, or `./mcp.sh install|uninstall|start|status|stop`.

Health check:
```bash
curl http://localhost:8766/health
# → {"status":"ok","queue":0,"callbacks":0,"sseClients":0,"keys":1,"port":8766}
```

### 3. Configure your MCP client

See [MCP client setup](https://github.com/zaharenok/jevski-browser/blob/main/MCP_CONFIG.md) for Claude Desktop, Cursor, Windsurf, and others.

## MCP Tools (26)

| Tool | Description |
|------|-------------|
| `jev_list_tabs` | List all open Chrome tabs |
| `jev_open_tab` | Open a URL in a new tab |
| `jev_switch_tab` | Switch focus to a tab by ID |
| `jev_close_tab` | Close a tab by ID |
| `jev_unlock_tab` | Release a stale tab lock |
| `jev_get_snapshot` | Get a DOM snapshot — interactive elements with indices, roles, labels, `href`/`src` |
| `jev_execute` | Perform an action (`click`, `fill`, `select`, or nodeless `scroll`) on a tab |
| `jev_chat` | Send a goal to the Jevski AI agent (`auto: true` for autonomous loop, `async: true` to return `{ jobId }` immediately) |
| `jev_job` | Poll status/result of an async `jev_chat` run (`running`, `awaiting_auth`, `done`) |
| `jev_wait` | Wait for page readiness (`load`, `selector`, or `text`) |
| `jev_find` | Find elements or text matching a substring query (returns `href`s without clicking) |
| `jev_status` | Extension self-diagnostics (version, active keys/provider booleans, tab lock, running session) |
| `jev_scrape` | Extract structured data by task or CSS selectors (e.g. collect all YouTube comments); scroll-loads lazy content |
| `jev_automate` | Run a multi-step automation sequence |
| `jev_get_page_text` | Get visible text from current page (up to 6000 chars) |
| `jev_get_elements` | Get structured list of interactive elements with labels, roles, and context |
| `jev_find_element` | Find element matching natural language intent |
| `jev_type_text` | Type text into a specific element by node ID |
| `jev_click` | Click an element by node ID |
| `jev_evaluate` | Execute JavaScript on the page and return result |
| `jev_wait_for` | Wait for an element matching a selector to appear |
| `jev_multi_step` | Execute multiple actions in sequence |
| `jev_list_sessions` | List saved automation sessions |
| `jev_replay_session` | Replay a saved session on the current tab |
| `jev_delete_session` | Delete a saved session |
| `jev_segment_resolve` | Resolve which element matches a goal via text-segment probability |

## HTTP API

All endpoints except `/health` require `Authorization: Bearer <key>` or `?key=<key>` (default key: `test-key-change-me`).

```
GET  /health               → bridge health check (no auth)
GET  /api/status           → bridge info + live extension self-diagnostics
POST /api/command          → run any jev_* tool: {"tool":"jev_list_tabs","args":{}}
POST /api/agent            → run autonomous loop: {"goal":"...","maxSteps":20}
GET  /api/sse              → SSE stream for live step updates and tool results
GET  /api/session/:id      → poll async job status/result (jev_job)
GET  /api/sessions         → list saved sessions (jev_list_sessions)
POST /api/sessions/replay  → replay a saved session: {"sessionId":"..."}
```

Example:
```bash
curl -s http://localhost:8766/api/command \
  -H "Authorization: Bearer test-key-change-me" \
  -H "Content-Type: application/json" \
  -d '{"tool":"jev_list_tabs","args":{}}'
```

## SSE Stream

External agents can subscribe to live progress:
```bash
curl -N -H "Authorization: Bearer $API_KEY" http://localhost:8766/api/sse
# Events: {"type":"connected"}, {"id":N, "result":{"type":"step", ...}}, ...
```

## Environment Variables

| Variable | Default | Description |
|----------|---------|-------------|
| `JEV_PORT` | `8766` | HTTP server port |
| `JEVSKI_API_KEY` | `test-key-change-me` | API key(s) for HTTP endpoints. Supports comma-separated multiple keys for rotation. Required in `Authorization: Bearer <key>` header or `?key=<key>` query param. `/health` is exempt. |

## Troubleshooting

**«✗ Failed to fetch» / `CONNECT ✗` к `http://localhost:8766` в сайдпанели** — сервер не запущен. Это самая частая причина: расширение стучится на `:8766`, а слушать некому. Лечение: `./mcp.sh` из корня репозитория, затем в сайдпанели нажать CONNECT ещё раз. Проверка: `curl http://localhost:8766/health`.

**Сервер запущен, но «Failed to fetch» остаётся** — проверь, что порт совпадает: расширение шлёт на захардкоженный `MCP_URL` в `background.js` (`http://localhost:8766`), сервер берет порт из `JEV_PORT`. Ключ тоже должен совпадать: `MCP_KEY` в `background.js` = `JEVSKI_API_KEY` (по умолчанию `test-key-change-me`).

## License

The Jevski browser extension and MCP server are distributed under the [MIT License](https://github.com/zaharenok/jevski-browser/blob/main/LICENSE). The private relay, internal planning notes and `open-skydive/` prototype are outside the scope of this license.
