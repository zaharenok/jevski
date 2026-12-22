<div align="center">

<img src="docs/banner.svg" alt="jevski — the open-source browser agent for Chrome" width="880">

# jevski

**The unleashed open-source Skydive alternative to control your browser.**

Runs inside Chrome on macOS, Windows, and Linux (works in the EU, UK, and worldwide). DOM-first speed, 2x2 visual grounding, voice, Ollama or BYOK, and 27 MCP tools.

[Website](https://jevski.com) · [Chrome Web Store](https://chromewebstore.google.com/detail/jevski/hddikpbagbnnfkkhhiebejbkfoocgpej) · [Install](#-install) · [Features](#-features) · [Demo](#-see-it-work) · [MCP](#-mcp-bridge) · [Safety](#-safety-and-privacy)

**English** · [Русский](docs/README.ru.md) · [Deutsch](docs/README.de.md) · [Español](docs/README.es.md) · [Français](docs/README.fr.md) · [Português](docs/README.pt-BR.md) · [日本語](docs/README.ja.md) · [한국어](docs/README.ko.md) · [中文](docs/README.zh.md)

[![License: MIT](https://img.shields.io/badge/License-MIT-00330d?labelColor=0a0a0a&style=flat-square)](LICENSE)
[![MCP](https://img.shields.io/badge/MCP-27_tools-00330d?labelColor=0a0a0a&style=flat-square)](#-mcp-bridge)
[![Chrome](https://img.shields.io/badge/Chrome-extension-00330d?labelColor=0a0a0a&style=flat-square)](#-install)
[![Node](https://img.shields.io/badge/node-18%2B-00330d?labelColor=0a0a0a&style=flat-square)](docs/MCP_CONFIG.md)

</div>

---

## 🧠 What Jevski does differently

| Without Jevski | With Jevski |
|---|---|
| You re-click the same filters, forms, and checkouts on every site | Give one task in Chrome's side panel and let Jevski handle the clicking, typing, and scrolling |
| Agents that guess pixels from desktop video streams | Reads real DOM elements, labels, and links first, falling back to 2x2 visual grounding only on canvas or icons |
| You have to guess what the agent clicked | A visible green cursor marks every click, keystroke, and scroll; press Escape twice anywhere to stop |
| One vendor's cloud, one model, macOS-only or geo-blocked | Bring your own key (z.ai, OpenCode Go, Command Code, TypeSafe), run locally with Ollama, or use a Jevski key |
| Closed binary with OS-wide admin permissions | MIT-licensed Chrome MV3 extension with zero dependencies and no access outside your browser |

## Jevski vs OpenAI Skydive

If you are looking for an open-source Skydive alternative for web work, here is how Jevski compares:

| | OpenAI Skydive | Jevski |
|---|---|---|
| **Platform** | macOS desktop app | Chrome extension on macOS, Windows, and Linux |
| **Availability** | Geo-restricted in EU, UK, and Switzerland | Works worldwide |
| **Pricing & limits** | Tied to paid ChatGPT plans with weekly hour caps | Free, MIT open source; BYOK, Ollama ($0 local), or Jevski Cloud |
| **Models** | OpenAI models only | Any model: z.ai, OpenCode Go, Command Code, TypeSafe, Ollama, LM Studio |
| **Permissions & privacy** | OS-wide Screen Recording and Accessibility access | Sandboxed to Chrome tabs; never touches desktop files or `chrome://` |
| **How it acts** | Full-screen video stream and pixel clicks | DOM-first (buttons, fields, links, Shadow DOM), plus 2x2 visual grounding for canvas and icons |
| **Multitasking** | Shares your physical mouse cursor | Runs in background tabs (up to 3 parallel tasks) without taking over your mouse |
| **Safety controls** | Built-in prompts | Guide (Dry-Run) outline mode, `Esc x2` instant stop, login/CAPTCHA pause, confirmation on destructive submits |
| **Coding agents (MCP)** | Closed app | 27-tool MCP server (`npx -y jevski-mcp`) for Claude Code, Cursor, Codex, and Windsurf |

For full desktop apps outside the browser (like Finder, Blender, or Premiere Pro), a native OS agent makes sense. For everything that happens in Chrome, Jevski stays faster, cheaper, and sandboxed to your browser.

## ⚡ Features

- **Auto mode:** give a goal and Jevski runs read, decide, act, and check until the task finishes, verifying page changes before reporting Done.
- **Guide (Dry-Run) mode:** outlines the next element in green without clicking so you stay in full control on sensitive tabs.
- **Esc x2 kill switch:** press Escape twice anywhere on the page or in the side panel to stop immediately.
- **1-click saved workflows:** save any completed run as a shortcut chip or re-run it by name or voice.
- **Pauses for logins and captchas:** waits for you to sign in or pass the check, then resumes. Never attempts to bypass captchas.
- **Data extraction:** pulls names, prices, and links from lists (including lazy-loaded pages) and exports clean JSON.
- **18 built-in skills:** site knowledge for Excalidraw, Google Search, Docs, Sheets, Maps, YouTube, Amazon, Booking, WordPress, and ÖBB, plus drawing, forms, research, and price comparison.
- **27 MCP tools:** drive your logged-in Chrome from Claude Desktop, Claude Code, Cursor, Windsurf, VS Code, or Codex (`npx -y jevski-mcp`).
- **Plain JavaScript:** no build step, no bundler, no telemetry.

## 📦 Install

**From the Chrome Web Store (recommended):**
[Install Jevski from Chrome Web Store](https://chromewebstore.google.com/detail/jevski/hddikpbagbnnfkkhhiebejbkfoocgpej)

**From a ZIP (manual / developer install):**

1. Download `jevski-<version>.zip` from [Releases](https://github.com/zaharenok/jevski/releases/latest) and unzip it.
2. Open `chrome://extensions` and enable **Developer mode**.
3. Click **Load unpacked** and select the folder that contains `manifest.json`.
4. Open the Jevski side panel. The first-run guide walks you through connecting your own key, Ollama, a Jevski key, or an MCP client.

**From source:**

```sh
git clone https://github.com/zaharenok/jevski.git
cd jevski
```

Then **Load unpacked** → select the `jevski/` folder.

The optional MCP bridge needs Node.js 18 or newer: `npx -y jevski-mcp`.

## ⏱ See it work

<img src="docs/demo.gif" alt="Jevski collecting every article title from a news archive: the side panel shows the task while the green cursor scans the page" width="720">

<img src="docs/how-it-works.svg" alt="The Jevski loop: read the page, decide the next action, act with the green cursor, check what changed" width="880">

| Step | What happens |
|---|---|
| **01 Read** | Jevski finds the links, fields and buttons on the page. |
| **02 Decide** | It chooses the next action based on your goal. |
| **03 Act** | The green cursor shows you where Jevski clicks or types. |
| **04 Check** | It checks what changed and stops when the task is complete. |

Decisions come from a small, fast model that answers structured questions — *click, type, select, scroll, done or blocked* —
over real page elements. Free-text answers come from a chat model. No screenshots, no pixel guessing.

## 🔌 MCP bridge

Give your AI client a browser it can actually use. The bridge runs locally with **zero runtime dependencies**.

```sh
npx -y jevski-mcp
```

```json
{
  "mcpServers": {
    "jevski": { "command": "npx", "args": ["-y", "jevski-mcp", "--stdio"] }
  }
}
```

Works with Claude Desktop, Cursor, Windsurf, VS Code and any MCP client — see [MCP client setup](docs/MCP_CONFIG.md).
Two modes, one file: `npx -y jevski-mcp` starts the HTTP server on `:8766`; `--stdio` speaks MCP over stdin/stdout and binds the port for you.

### MCP tools (26)

| Tool | Description |
|------|-------------|
| `jev_list_tabs` | List all open Chrome tabs |
| `jev_open_tab` | Open a URL in a new tab |
| `jev_switch_tab` | Switch focus to a tab by ID |
| `jev_close_tab` | Close a tab by ID |
| `jev_unlock_tab` | Release a stale tab lock |
| `jev_get_snapshot` | Get a DOM snapshot — interactive elements with indices, roles, labels, `href`/`src` |
| `jev_execute` | Perform an action on a tab: `click`, `fill`, `select` (need a snapshot node) or nodeless `scroll`; also `gesture`, `drag`, `slider`, `keys` |
| `jev_chat` | Send a goal to the Jevski AI agent (`auto: true` for autonomous loop, `async: true` to return `{ jobId }` immediately) |
| `jev_job` | Poll status/result of an async `jev_chat` run (`running`, `awaiting_auth`, `done`) |
| `jev_wait` | Wait for page readiness (`load`, `selector`, or `text`) |
| `jev_find` | Find elements or text matching a substring query (returns `href`s without clicking) |
| `jev_status` | Extension self-diagnostics (version, active keys/provider booleans, tab lock, running session) |
| `jev_scrape` | Extract structured data by task or CSS selectors (e.g. collect all YouTube comments); scroll-loads lazy content |
| `jev_automate` | Run a multi-step automation sequence (`open`, `snapshot`, `click`, `fill`, `select`, `scroll`, `chat`, `close`) |
| `jev_get_page_text` | Get visible text from current page (up to 6000 chars) |
| `jev_get_elements` | Get structured list of interactive elements with labels, roles, and context |
| `jev_find_element` | Find the element that best matches a natural-language intent |
| `jev_type_text` | Type text into a specific element by node ID |
| `jev_click` | Click an element by node ID |
| `jev_evaluate` | Execute JavaScript on the page and return result |
| `jev_wait_for` | Wait for an element matching a CSS selector to appear (legacy — prefer `jev_wait`) |
| `jev_multi_step` | Execute actions in sequence on one tab (`click`, `type`, `wait`, `scroll`, `open`, `evaluate`) |
| `jev_list_sessions` | List saved automation sessions |
| `jev_replay_session` | Replay a saved session on the current tab |
| `jev_delete_session` | Delete a saved session |
| `jev_segment_resolve` | Resolve which element matches a goal via text-segment probability |

### Architecture

```
MCP Client (Claude / Cursor / etc.)
        │ stdio (JSON-RPC 2.0)
        ▼
   jev-mcp.js          ← Node.js, zero dependencies (mcp/jev-mcp.js)
        │ HTTP localhost:8766
        ▼
Chrome Extension        ← src/background.js, side panel, content scripts
        │ chrome.tabs / chrome.scripting
        ▼
  Active Tab DOM
```

**Two modes, one file:**

| Mode | Command | Who talks to it |
|------|---------|-----------------|
| HTTP server | `npx -y jevski-mcp` (or `node mcp/jev-mcp.js`) | Chrome extension + HTTP/SSE clients on `:8766` |
| MCP stdio | `npx -y jevski-mcp --stdio` (or `node mcp/jev-mcp.js --stdio`) | Claude Desktop, Cursor, etc. (stdin/stdout) |

In `--stdio` mode, `jev-mcp.js` binds `:8766` automatically so a bare client-spawned process is self-contained. If another `jev-mcp.js` (e.g. the background daemon) already owns `:8766`, stdio forwards tool calls to it via `POST /api/command` (paths here refer to `mcp/jev-mcp.js` in a source checkout).

### HTTP API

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

### SSE stream

External agents can subscribe to live progress:
```bash
curl -N -H "Authorization: Bearer $API_KEY" http://localhost:8766/api/sse
# Events: {"type":"connected"}, {"id":N, "result":{"type":"step", ...}}, ...
```

### Environment variables

| Variable | Default | Description |
|----------|---------|-------------|
| `JEV_PORT` | `8766` | HTTP server port |
| `JEV_HOST` | `127.0.0.1` | Bind address for the HTTP server. Use `0.0.0.0` to reach the bridge from other machines on your network — a strong `JEVSKI_API_KEY` is required, the bridge refuses to start on a non-loopback bind with the built-in default key. |
| `JEVSKI_API_KEY` | `test-key-change-me` | API key(s) for HTTP endpoints. Supports comma-separated multiple keys for rotation. Required in `Authorization: Bearer <key>` header or `?key=<key>` query param. `/health` is exempt. |

### Troubleshooting

**"✗ Failed to fetch" / `CONNECT ✗` next to `http://localhost:8766` in the side panel** — nothing is listening on port 8766. Start the bridge with `npx -y jevski-mcp` (or `mcp/mcp.sh` from a source checkout; on macOS `npx -y jevski-mcp@latest --install-daemon` installs it permanently), then press CONNECT in the side panel again. Check with `curl http://localhost:8766/health`.

**The bridge runs but "Failed to fetch" stays** — the port must match: the extension calls `http://localhost:8766` (hard-coded `MCP_URL` in `background.js`), the bridge takes its port from `JEV_PORT`. The key must match too: `MCP_KEY` in `background.js` equals `JEVSKI_API_KEY` (both default to `test-key-change-me`).

## 🔑 Use any model

Jevski is open source all the way down. Bring your own keys, or let Jevski Cloud carry them.

| | Bring your own keys | Jevski Cloud |
|---|---|---|
| What you need | A z.ai key + a TypeSafe key, **or** one Command Code key | One Jevski key |
| Where requests go | Straight from your browser to the provider | Through `relay.jevski.com` — provider keys never enter the extension |
| What you pay | The provider, at their prices | A Jevski subscription |
| The extension | This repo, MIT | Same extension, same repo |

The core is complete with your own keys — nothing is held back. Jevski Cloud is the easy path for people who do not want
to manage provider keys, and it is how the project pays for itself. Jevski Cloud is in early access:
[join the waitlist](https://jevski.com/early-access/).

## 🧩 Skills

Skills are small, declarative JSON files that tell Jevski what a site or task needs. No scripts, no downloads: the catalog
ships with the extension, and only bundled skills ever reach the model.

| Type | Skills |
|---|---|
| **Core** | `mouse-control` · `keyboard` · `drag-drop` |
| **Tasks** | `drawing` · `form-filling` · `data-extraction` · `research` · `price-comparison` |
| **Sites** | `amazon` · `booking` · `excalidraw` · `google-docs` · `google-maps` · `google-search` · `google-sheets` · `oebb` · `wordpress` · `youtube` |

Each site skill lives in [`skills/sites/<id>/`](skills/sites) next to a human-readable `SKILL.md`. Open the SKILLS panel in the
side panel to see which skills are active on the current page, pin them or turn them off.

## 🛡 Safety and privacy

**You stay in control**

- **Stop at any time** — the ■ STOP button ends the run, and the loop also stops on its own: when the task is done or blocked,
  after three steps with no page change, on state oscillation, on a repeated identical action, or at the step limit.
- **Restricted pages** — `chrome://`, the Chrome Web Store and other internal URLs are never touched.
- **Logins and captchas are yours** — Jevski pauses at login walls and captcha challenges and resumes when you are through.
- **Every step is visible** — the green cursor shows where it acts; the side panel prints every action.

**What leaves your browser**

| What | Where | When |
|---|---|---|
| Page URL, title, visible text, the tag/role/label of interactive elements (links include their URL), and your task | The provider you chose — z.ai, Command Code, TypeSafe — or `relay.jevski.com` | On every decision step |

That is the whole list. No screenshots, no cookies, no browsing history — the extension does not ask for those permissions
(`sidePanel`, `activeTab`, `storage`, `scripting`, `tabs`, `tabGroups`, `alarms`). The list of your open tabs is used by the
side-panel tab manager and the local MCP bridge. There is no telemetry or analytics; keys and session logs stay in `chrome.storage.local`
on your machine. The skills modules make no network requests, and only bundled built-in skills are ever sent to the model.

**MCP stays local** — the bridge binds to `127.0.0.1:8766` (override with `JEV_HOST`), rejects requests that carry a foreign
`Origin` (web pages cannot drive it) and, on a loopback bind, only accepts `localhost`/`127.0.0.1` Host headers (which stops a
DNS-rebinding page from reading responses); every endpoint except `/health` requires a bearer key. The default key
`test-key-change-me` is public, so it is loopback-only: the bridge refuses to start on `0.0.0.0`, a LAN address or Tailscale
while that key is configured — set your own with `JEVSKI_API_KEY` first.

Found a security issue? Please use GitHub's private vulnerability reporting (**Security → Report a vulnerability**) instead
of a public issue.

## 📊 Jevski compared

| | Jevski | OpenAI Skydive |
|---|---|---|
| Open source | **Yes — MIT, this repo** | No |
| Models | z.ai, Command Code, TypeSafe, or Jevski Cloud | OpenAI only |
| Where it runs | A Chrome extension — any desktop OS that runs Chrome | macOS app |
| Price | Free with your own keys; optional Jevski Cloud subscription | ChatGPT Pro, from $100 a month |

Jevski is an independent project with no affiliation to or endorsement from OpenAI. Details for other products as of December 2026.

## ❓ FAQ

**How is Jevski different from OpenAI Skydive?**
Jevski focuses on Chrome tabs. You type a task in the side panel, and Jevski reads the page's links, buttons and fields. You can also connect an MCP client. Jevski is open source under the MIT license.

**Chrome extension or MCP server?**
Both, and they share the same brain. The MV3 extension does the browser work from its side panel. `jev-mcp.js` is a zero-dependency Node bridge that exposes 26 MCP tools to Claude Desktop, Cursor, Windsurf or any MCP client. The stdio bridge starts the HTTP server on port 8766 for you.

**Do I need my own API keys?**
No. Bring keys for z.ai, Command Code or TypeSafe — or use a single Jevski Cloud key: requests route through relay.jevski.com and real provider keys never enter the extension.

**How does it handle logins and captchas?**
It pauses. When the auto loop hits a login wall or a captcha challenge, it waits for you to finish. Once you are through, it takes a fresh snapshot and resumes. It does not solve captchas automatically.

**Can an auto run spin forever?**
No. It stops on done or blocked, and the loop has guards: three consecutive steps with no page change, oscillation between two states or bare URLs, repeated identical actions, a max step count, restricted pages, and the stop button. Every step is printed in the log.

**Which sites can it drive?**
Any page you can use in Chrome, with guards for restricted chrome:// and Web Store URLs. Jevski reads elements by stable IDs and labels instead of hard-coded selectors, and built-in playbooks make common flows deterministic and LLM-free.

**Is it free?**
The extension and bridge are MIT-licensed open source. Direct mode works with your own API keys. The hosted Jevski Cloud key is the paid option.

## 🤝 Contributing

- ⭐ **Star this repo** if Jevski saved you a hundred clicks — it helps others find it
- 💬 **Join the discussion** — [GitHub Discussions](https://github.com/zaharenok/jevski/discussions) for ideas, questions and show-and-tell
- 🐛 [Open an issue](https://github.com/zaharenok/jevski/issues) with the steps to reproduce and your Chrome version
- 🔀 **PRs welcome** — plain JavaScript, no build step. Run the tests first:

```sh
node --test testing/*.test.js
```

Repo conventions for people and coding agents live in [AGENTS.md](AGENTS.md); a portable "let the Jev model decide every
browser step" skill is in [docs/agents/jev-decide.md](docs/agents/jev-decide.md).

## 📄 License

[MIT](LICENSE) © 2026 zaharenok

Jevski Cloud is a hosted service and is not part of this repository.
