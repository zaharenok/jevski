<div align="center">

<img src="docs/banner.svg" alt="jevski — 开源的 Chrome 浏览器智能体" width="880">

# jevski

**开源的 Chrome AI 智能体。交给它一个任务，看绿色光标替你完成。**

一个侧边栏。任意网站。用你的密钥，或用我们的。

[安装](#-安装) · [功能](#-功能) · [演示](#-看它工作) · [MCP](#-mcp-桥接) · [安全](#-安全与隐私)

[English](README.md) · [Русский](README.ru.md) · [Deutsch](README.de.md) · **中文**

[![License: MIT](https://img.shields.io/badge/License-MIT-00330d?labelColor=0a0a0a&style=flat-square)](LICENSE)
[![MCP](https://img.shields.io/badge/MCP-26_tools-00330d?labelColor=0a0a0a&style=flat-square)](#-mcp-桥接)
[![Chrome](https://img.shields.io/badge/Chrome-extension-00330d?labelColor=0a0a0a&style=flat-square)](#-安装)
[![Node](https://img.shields.io/badge/node-18%2B-00330d?labelColor=0a0a0a&style=flat-square)](MCP_CONFIG.md)

</div>

---

## 🧠 它解决什么问题

浏览器智能体总要你相信一个黑盒。Jevski 的思路正好相反：

| 没有 Jevski | 有了 Jevski |
|---|---|
| 每个网站上都要重复点击同样的筛选器、表单和结账流程 | **在侧边栏里写一个任务** — Jevski 读取页面，替你点击、输入和滚动 |
| 靠截图来猜的智能体 | **基于 DOM** — 它读取真实的元素、标签和链接，每一步都打印在日志里 |
| 你不知道智能体刚才点了什么 | **可见的绿色光标**展示每一次点击、按键和滚动 — 随时可以停止 |
| 一家厂商的云，一家厂商的模型 | **你的密钥或我们的** — z.ai、Command Code 或 TypeSafe，或者一把 Jevski Cloud 密钥 |
| 一个无法审查的工具 | **MIT 许可，零依赖** — 整个智能体都在这个仓库里 |

## ⚡ 功能

- **自动模式** — 给一个目标，Jevski 循环执行读取 → 决策 → 行动 → 检查，直到任务完成。
- **逐步模式** — 关掉 AUTO，由你自己批准每一个操作。
- **可见的绿色光标** — 落在页面上，移动到 Jevski 即将点击或输入的位置。
- **在登录和验证码处暂停** — 它等你登录或完成验证，然后继续。它绝不会自动破解验证码。
- **提取数据** — 从列表中提取名称、价格和链接，包括滚动时才加载的内容。可导出为 JSON。
- **18 个内置技能** — 针对 Excalidraw、Google 搜索、文档、表格和地图、YouTube、Amazon、Booking、WordPress、ÖBB 的网站与任务知识，另有绘图、表单、调研和比价。可在 SKILLS 面板中置顶或禁用。
- **26 个 MCP 工具** — 从 Claude Desktop、Cursor、Windsurf、VS Code 或任何 MCP 客户端操控 Chrome。
- **没有隐藏** — 纯 JavaScript，无需构建步骤，无遥测。

## 📦 安装

**从 Chrome Web Store 安装** — 即将上线。

**从 ZIP 安装（30 秒）：**

1. 从 [Releases](https://github.com/zaharenok/jevski/releases/latest) 下载最新的 `jevski-<version>.zip` 并解压。
2. 打开 `chrome://extensions`，启用 **Developer mode**。
3. 点击 **Load unpacked**，选择包含 `manifest.json` 的文件夹。
4. 打开 Jevski 侧边栏。首次运行指南会说明 Jevski 如何工作、页面数据去了哪里，以及如何为它提供模型：你自己的密钥、一把 Jevski 密钥，或一个 MCP 客户端。

**从源码安装：**

```sh
git clone https://github.com/zaharenok/jevski.git
cd jevski
```

然后 **Load unpacked** → 选择 `jevski/` 文件夹。

可选的 MCP 桥接需要 Node.js 18 或更高版本：`npx -y jevski-mcp`。

## ⏱ 看它工作

<img src="docs/demo.gif" alt="Jevski 从新闻归档中收集全部文章标题：侧边栏显示任务，绿色光标扫过页面" width="720">

<img src="docs/how-it-works.svg" alt="Jevski 的循环：读取页面，决定下一步操作，用绿色光标行动，检查变化" width="880">

| 步骤 | 发生了什么 |
|---|---|
| **01 读取** | Jevski 找到页面上的链接、输入框和按钮。 |
| **02 决策** | 它根据你的目标选择下一步操作。 |
| **03 行动** | 绿色光标向你展示 Jevski 点击或输入的位置。 |
| **04 检查** | 它检查发生了什么变化，并在任务完成时停止。 |

决策来自一个小而快的模型，它基于真实的页面元素回答结构化问题 — *点击、输入、选择、滚动、完成或受阻*。
自由文本回答来自一个聊天模型。不用截图，不靠像素猜测。

## 🔌 MCP 桥接

给你的 AI 客户端一个真正能用的浏览器。桥接在本地运行，**运行时零依赖**。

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

适用于 Claude Desktop、Cursor、Windsurf、VS Code 和任何 MCP 客户端 — 见 [MCP 客户端配置](MCP_CONFIG.md)。
两种模式，一个文件：`npx -y jevski-mcp` 在 `:8766` 上启动 HTTP 服务器；`--stdio` 通过 stdin/stdout 讲 MCP，并替你绑定端口。

### MCP 工具（26 个）

| 工具 | 说明 |
|------|-------------|
| `jev_list_tabs` | 列出所有打开的 Chrome 标签页 |
| `jev_open_tab` | 在新标签页中打开一个 URL |
| `jev_switch_tab` | 按 ID 切换到某个标签页 |
| `jev_close_tab` | 按 ID 关闭一个标签页 |
| `jev_unlock_tab` | 释放失效的标签页锁 |
| `jev_get_snapshot` | 获取 DOM 快照 — 带索引、角色、标签、`href`/`src` 的可交互元素 |
| `jev_execute` | 在标签页上执行一个操作：`click`、`fill`、`select`（需要快照节点）或无需节点的 `scroll`；另有 `gesture`、`drag`、`slider`、`keys` |
| `jev_chat` | 向 Jevski AI 智能体发送一个目标（`auto: true` 为自主循环，`async: true` 立即返回 `{ jobId }`） |
| `jev_job` | 轮询异步 `jev_chat` 运行的状态/结果（`running`、`awaiting_auth`、`done`） |
| `jev_wait` | 等待页面就绪（`load`、`selector` 或 `text`） |
| `jev_find` | 查找匹配子串查询的元素或文本（返回 `href`，不点击） |
| `jev_status` | 扩展自诊断（版本、已启用的密钥/提供商布尔值、标签页锁、运行中的会话） |
| `jev_scrape` | 按任务或 CSS 选择器提取结构化数据（例如收集全部 YouTube 评论）；滚动加载惰性内容 |
| `jev_automate` | 运行多步自动化序列（`open`、`snapshot`、`click`、`fill`、`select`、`scroll`、`chat`、`close`） |
| `jev_get_page_text` | 获取当前页面的可见文本（最多 6000 字符） |
| `jev_get_elements` | 获取可交互元素的结构化列表，含标签、角色和上下文 |
| `jev_find_element` | 查找最匹配自然语言意图的元素 |
| `jev_type_text` | 按节点 ID 向指定元素输入文本 |
| `jev_click` | 按节点 ID 点击元素 |
| `jev_evaluate` | 在页面上执行 JavaScript 并返回结果 |
| `jev_wait_for` | 等待匹配 CSS 选择器的元素出现（旧版 — 建议优先使用 `jev_wait`） |
| `jev_multi_step` | 在一个标签页上依次执行多个操作（`click`、`type`、`wait`、`scroll`、`open`、`evaluate`） |
| `jev_list_sessions` | 列出已保存的自动化会话 |
| `jev_replay_session` | 在当前标签页上回放已保存的会话 |
| `jev_delete_session` | 删除已保存的会话 |
| `jev_segment_resolve` | 通过文本片段概率分析判定哪个元素匹配目标 |

### 架构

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

**两种模式，一个文件：**

| 模式 | 命令 | 谁与它通信 |
|------|---------|-----------------|
| HTTP 服务器 | `npx -y jevski-mcp`（或 `node jev-mcp.js`） | Chrome 扩展 + `:8766` 上的 HTTP/SSE 客户端 |
| MCP stdio | `npx -y jevski-mcp --stdio`（或 `node jev-mcp.js --stdio`） | Claude Desktop、Cursor 等（stdin/stdout） |

在 `--stdio` 模式下，`jev-mcp.js` 会自动绑定 `:8766`，因此由客户端直接拉起的进程可以独立运行。如果另一个 `jev-mcp.js`（例如后台守护进程）已经占用了 `:8766`，stdio 会通过 `POST /api/command` 把工具调用转发给它。

### HTTP API

除 `/health` 外，所有端点都需要 `Authorization: Bearer <key>` 或 `?key=<key>`（默认密钥：`test-key-change-me`）。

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

示例：
```bash
curl -s http://localhost:8766/api/command \
  -H "Authorization: Bearer test-key-change-me" \
  -H "Content-Type: application/json" \
  -d '{"tool":"jev_list_tabs","args":{}}'
```

### SSE 流

外部智能体可以订阅实时进度：
```bash
curl -N -H "Authorization: Bearer $API_KEY" http://localhost:8766/api/sse
# Events: {"type":"connected"}, {"id":N, "result":{"type":"step", ...}}, ...
```

### 环境变量

| 变量 | 默认值 | 说明 |
|----------|---------|-------------|
| `JEV_PORT` | `8766` | HTTP 服务器端口 |
| `JEV_HOST` | `127.0.0.1` | HTTP 服务器的绑定地址。设置为 `0.0.0.0` 可让局域网中的其他机器访问桥接 — 请先设置一个强 `JEVSKI_API_KEY`。 |
| `JEVSKI_API_KEY` | `test-key-change-me` | HTTP 端点的 API 密钥。支持逗号分隔的多个密钥以便轮换。必须在 `Authorization: Bearer <key>` 请求头或 `?key=<key>` 查询参数中提供。`/health` 除外。 |

### 故障排查

**侧边栏中 `http://localhost:8766` 旁显示 "✗ Failed to fetch" / `CONNECT ✗`** — 端口 8766 上没有任何进程在监听。用 `npx -y jevski-mcp` 启动桥接（在源码目录中可用 `./mcp.sh`；在 macOS 上 `npx -y jevski-mcp@latest --install-daemon` 会把它永久安装），然后在侧边栏中再次按下 CONNECT。可用 `curl http://localhost:8766/health` 检查。

**桥接已在运行，但 "Failed to fetch" 仍在** — 端口必须一致：扩展调用 `http://localhost:8766`（`background.js` 中硬编码的 `MCP_URL`），桥接的端口取自 `JEV_PORT`。密钥也必须一致：`background.js` 中的 `MCP_KEY` 必须等于 `JEVSKI_API_KEY`（两者默认都是 `test-key-change-me`）。

## 🔑 使用任意模型

Jevski 从头到尾都是开源的。带上你自己的密钥，或者交给 Jevski Cloud 保管。

| | 使用你自己的密钥 | Jevski Cloud |
|---|---|---|
| 你需要什么 | 一把 z.ai 密钥 + 一把 TypeSafe 密钥，**或者**一把 Command Code 密钥 | 一把 Jevski 密钥 |
| 请求发往哪里 | 从你的浏览器直接发往提供商 | 经由 `relay.jevski.com` — 提供商密钥永远不会进入扩展 |
| 你要付什么 | 按提供商自己的价格付费给提供商 | 一份 Jevski 订阅 |
| 扩展 | 就是这个仓库，MIT | 同一个扩展，同一个仓库 |

用你自己的密钥，核心功能就是完整的 — 没有任何保留。Jevski Cloud 是为不想自己管理提供商密钥的人准备的省事之路，
也是这个项目维持运转的方式。Jevski Cloud 目前处于早期访问阶段：
[加入等待名单](https://jevski.com/early-access/)。

## 🧩 技能

技能是很小的声明式 JSON 文件，告诉 Jevski 某个网站或任务需要什么。没有脚本，没有下载：目录
随扩展一起分发，只有打包在扩展里的技能才会到达模型。

| 类型 | 技能 |
|---|---|
| **核心** | `mouse-control` · `keyboard` · `drag-drop` |
| **任务** | `drawing` · `form-filling` · `data-extraction` · `research` · `price-comparison` |
| **网站** | `amazon` · `booking` · `excalidraw` · `google-docs` · `google-maps` · `google-search` · `google-sheets` · `oebb` · `wordpress` · `youtube` |

每个网站技能都位于 [`skills/sites/<id>/`](skills/sites)，旁边附有一份人可读的 `SKILL.md`。在侧边栏中打开 SKILLS
面板，可以查看当前页面上哪些技能处于活动状态，并把它们置顶或关闭。

## 🛡 安全与隐私

**由你掌控**

- **随时停止** — ■ STOP 按钮会结束运行，循环也会自行停止：任务完成或受阻时、
  连续三步页面没有变化时、状态来回震荡时、重复同一操作时，或达到步数上限时。
- **受限页面** — `chrome://`、Chrome Web Store 及其他内部 URL 永远不会被触碰。
- **登录和验证码由你处理** — Jevski 在登录墙和验证码前暂停，等你通过后再继续。
- **每一步都可见** — 绿色光标显示它的操作位置；侧边栏打印每一个操作。

**哪些数据会离开你的浏览器**

| 内容 | 去向 | 时机 |
|---|---|---|
| 页面 URL、标题、可见文本、可交互元素的标签/角色/名称（链接包含其 URL），以及你的任务 | 你选择的提供商 — z.ai、Command Code、TypeSafe — 或 `relay.jevski.com` | 每一个决策步骤 |

这就是全部。没有截图，没有 cookie，没有浏览历史 — 扩展不会申请这些权限
（`sidePanel`、`activeTab`、`storage`、`scripting`、`tabs`、`tabGroups`、`alarms`）。你打开的标签页列表供
侧边栏标签页管理器和本地 MCP 桥接使用。没有遥测或分析；密钥和会话日志保存在你机器上的 `chrome.storage.local`
中。技能模块不发起任何网络请求，只有打包的内置技能会被发送给模型。

**MCP 只在本地** — 桥接绑定到 `127.0.0.1:8766`（可用 `JEV_HOST` 覆盖），不发送 CORS 头，因此网页无法
调用它，并且除 `/health` 外的每个端点都需要 bearer 密钥。默认密钥是 `test-key-change-me`；请用
`JEVSKI_API_KEY` 设置你自己的密钥。

发现了安全问题？请使用 GitHub 的私密漏洞报告功能（**Security → Report a vulnerability**），而不是
公开的 issue。

## 📊 Jevski 对比

| | Jevski | OpenAI Skydive |
|---|---|---|
| 开源 | **是 — MIT，就在这个仓库** | 否 |
| 模型 | z.ai、Command Code、TypeSafe 或 Jevski Cloud | 仅 OpenAI |
| 运行环境 | 一个 Chrome 扩展 — 任何能运行 Chrome 的桌面系统 | macOS 应用 |
| 价格 | 用自己的密钥免费；可选的 Jevski Cloud 订阅 | ChatGPT Pro，每月 $100 起 |

Jevski 是一个独立项目，与 OpenAI 没有关联，也未获其背书。其他产品的信息截至 2026 年 12 月。

## ❓ 常见问题

**Jevski 与 OpenAI Skydive 有什么不同？**
Jevski 专注于 Chrome 标签页。你在侧边栏中输入一个任务，Jevski 读取页面上的链接、按钮和输入框。你也可以连接一个 MCP 客户端。Jevski 是采用 MIT 许可的开源项目。

**是 Chrome 扩展还是 MCP 服务器？**
两者都是，而且共用同一个大脑。MV3 扩展通过它的侧边栏完成浏览器端的工作。`jev-mcp.js` 是一个零依赖的 Node 桥接，向 Claude Desktop、Cursor、Windsurf 或任何 MCP 客户端暴露 26 个 MCP 工具。stdio 桥接会替你在 8766 端口启动 HTTP 服务器。

**我需要自己的 API 密钥吗？**
不需要。你可以使用 z.ai、Command Code 或 TypeSafe 的密钥 — 或者只用一把 Jevski Cloud 密钥：请求经由 relay.jevski.com 路由，真正的提供商密钥永远不会进入扩展。

**它如何处理登录和验证码？**
它会暂停。当自动循环遇到登录墙或验证码时，它会等你完成。通过之后，它会重新获取一份快照并继续。它不会自动破解验证码。

**自动运行会无限循环下去吗？**
不会。它在完成或受阻时停止，循环还有多重防护：连续三步页面没有变化、在两个状态或纯 URL 之间来回震荡、重复的相同操作、最大步数、受限页面，以及停止按钮。每一步都打印在日志里。

**它能操作哪些网站？**
任何你能在 Chrome 中使用的页面，并对受限的 chrome:// 和 Web Store URL 做了防护。Jevski 依据稳定的 ID 和标签来读取元素，而不是硬编码的选择器，内置的操作手册让常见流程是确定性的、不依赖 LLM。

**它是免费的吗？**
扩展和桥接是 MIT 许可的开源软件。直连模式使用你自己的 API 密钥。托管式的 Jevski Cloud 密钥是付费选项。

## 🤝 参与贡献

- ⭐ **给这个仓库点星**，如果 Jevski 替你省下了一百次点击 — 这能帮助其他人发现它
- 💬 **加入讨论** — [GitHub Discussions](https://github.com/zaharenok/jevski/discussions)，分享想法、提问和展示成果
- 🐛 [提交 issue](https://github.com/zaharenok/jevski/issues)，附上复现步骤和你的 Chrome 版本
- 🔀 **欢迎 PR** — 纯 JavaScript，无需构建步骤。请先运行测试：

```sh
node --test testing/*.test.js
```

面向人类和编程智能体的仓库约定见 [AGENTS.md](AGENTS.md)；一个可移植的「让 Jev 模型决定每一个
浏览器步骤」技能见 [docs/agents/jev-decide.md](docs/agents/jev-decide.md)。

## 📄 许可证

[MIT](LICENSE) © 2026 zaharenok

Jevski Cloud 是一项托管服务，不属于本仓库的一部分。
