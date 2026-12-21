# YouTube Competitive Intelligence: Skydive Wave & OpenCode 2.0 (8 Videos)

- **Collected:** 2026-12-21 via local YTTP (`http://127.0.0.1:3100/mcp`)
- **Transcripts folder:** [docs/competitors/youtube/](youtube/)

---

## 1. Index of 8 Videos

| # | Video ID | Title | Duration | Core Topic / Tools Featured |
| :- | :--- | :--- | :-: | :--- |
| 1 | [`iX0Aly05eNs`](youtube/iX0Aly05eNs-transcript.md) | Dear ChatGPT, I Replaced SkyDive… 100% Local | 11:37 | **Freefall** running 100% locally ($0) via Ollama; demos on government forms, video editing, Blender/Premiere |
| 2 | [`nuDQ-xR0nLY`](youtube/nuDQ-xR0nLY-transcript.md) | This Lets You Run ChatGPT Skydive With ANY Model | 15:07 | **Hover** — Jarvis-style agent + **Google Decision Model 2** ("Google's take on Jev") + Gemini Live / Fish Audio + **"Save this workflow as..."** + queueing follow-up prompts while a task runs |
| 3 | [`n-KAMxddIpo`](youtube/n-KAMxddIpo-transcript.md) | It's Skydive, but FREE and Private | 9:10 | **Freefall** benchmarked across local models (Qwen 4 thinking ON vs OFF!); notes **Skydive is blocked in EU / UK / Switzerland** |
| 4 | [`3I3YAlca58o`](youtube/3I3YAlca58o-transcript.md) | I Tested The Viral FREE And UNLIMITED OpenAI Skydive Repo | 5:35 | **Freefall** side-by-side vs Skydive; highlights `Esc Esc` kill switch, safety confirmation on password/delete/pay, and $100 Pro 5h/week cap |
| 5 | [`pd5C2szwL50`](youtube/pd5C2szwL50-transcript.md) | How I Got OpenAI Skydive for FREE (5 Min Setup) | 5:33 | **Freefall** (free Gemini key) + **Benson** (native Swift Mac app, MIT, local wake word "Hey Benson", fast `listening/thinking/working` status) |
| 6 | [`S-rerxNoPdk`](youtube/S-rerxNoPdk-transcript.md) | This Open-Source Tool Cloned OpenAI's Skydive (Any Model) | 1:51 | Crisp architecture breakdown of **Freefall**: changed-frames capture, split-brain fast decision + line-by-line streaming planner, background AX mode, local code safety gate, MCP server |
| 7 | [`07nIkv31Uc0`](youtube/07nIkv31Uc0-transcript.md) | Skydive open source + AI coding tools + top 10 repos of the week | 37:33 | Roundup of 3 Skydive clones (**OpenSkydive**, etc.) + major warning on **supply-chain / malware risk** of giving OS-admin access to random open-source desktop repos |
| 8 | [`PXDLWDmqy_s`](youtube/PXDLWDmqy_s-transcript.md) | OpenCode 2.0 Does Everything. Is That a Problem? | 12:30 | **OpenCode 2.0** (native Rust UI, background runners, **scheduled automations / cron**, side pop-up quick Q&A `/btw`, web UI over localhost, security warning on exposing local links) |

---

## 2. Biggest Insights & Actionable Ideas for Jevski

### 1. Massive EU / UK / Switzerland Marketing Hook (`n-KAMxddIpo`, `S-rerxNoPdk`)
- OpenAI Skydive is **blocked in the EU, UK, and Switzerland** AND burns its weekly fastest quota in ~2.7–5 hours even on Pro.
- **For Jevski:** Put **"Works in EU, UK & worldwide — no geo-block, no $100 Pro cap, Mac/Win/Linux"** front and center in the Chrome Web Store description and Reddit launch posts.

### 2. "Thinking ON" Eliminates False "Done" (`n-KAMxddIpo`)
- Real local benchmark on 24 tasks: **Qwen 4 with thinking OFF claimed `done` prematurely 31 times**; with **thinking ON**, false `done` dropped to **1 time** (avg 8.5s/task).
- **For Jevski:** Validates our `VISION.md` #1 rule ("zero false Done") and suggests offering a **Verify-before-Done / Thinking toggle** (or auto-enabling reasoning on `escalationModel` when a task claims `done` without deterministic proof).

### 3. "Save This Workflow" — One-Click Replayable Macros (`nuDQ-xR0nLY` — Hover)
- Killer demo in Hover: *"Open all the top headlines in new tabs"* → *"Great, save this workflow as TechCrunch."*
- **For Jevski:** After any successful run, offer a **`SAVE WORKFLOW`** button in the sidepanel (saves goal + learned steps/playbook into local storage / user skills) so repeated daily tasks run in 1 click or via voice!

### 4. Supply-Chain / OS-Admin Fear Favors Chrome MV3 Sandboxing (`07nIkv31Uc0`)
- Major theme in the 37-min podcast: installing random open-source desktop clones grants **OS administrator / Accessibility / Screen Recording** access, creating a huge malware/supply-chain risk.
- **For Jevski:** Browser-sandboxed Chrome MV3 extension = **zero OS admin privileges, zero native binary execution, zero access outside Chrome tabs**. This is our strongest trust moat.

### 5. `Esc Esc` Emergency Kill Switch + Live States (`3I3YAlca58o`, `pd5C2szwL50`)
- Every reviewer praised Freefall's **`Esc Esc` instant stop** and Benson's crisp 3-state indicator (`listening → thinking → working`).
- **For Jevski:** Add global double-`Esc` listener in `content.js` / `sidepanel.js` to immediately fire `AUTO_EXECUTE_STOP`.

### 6. Keep Watching: Google Decision Model 2 (`nuDQ-xR0nLY`) & OpenCode 2.0 Automations (`PXDLWDmqy_s`)
- **Google Decision Model 2** ("Google's take on Jev") is specifically built for ultra-fast UI clicking — worth evaluating as an optional decision provider alongside System One / `jev-agent-loop.js`.
- **OpenCode 2.0** shows where agent UX is heading: background runners (we already have `jev-run-pool.js`!) + **browser-side scheduled automations** (`chrome.alarms`) + localhost-only security (matches our `127.0.0.1` loopback MCP bridge).
