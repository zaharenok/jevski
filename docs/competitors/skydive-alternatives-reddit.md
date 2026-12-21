# Reddit Competitor Scan: OpenAI Skydive Alternatives

- **Report date:** 2026-12-21 (19:15 UTC)
- **Primary window (Last 24h):** 2026-12-20 19:00 UTC → 2026-12-21 19:15 UTC
- **Secondary window (Last 7d — launch wave):** 2026-12-14 → 2026-12-20 (OpenAI Skydive launched ~Dec 14–15, 2026, triggering 120+ open-source clones on GitHub and Reddit within a week)
- **Subreddits covered:** `r/LocalLLaMA`, `r/OpenAI`, `r/SideProject`, `r/OpenSourceAI`, `r/opensourcealternative`, `r/browsers`, `r/DeepSeek`, `r/ClaudeCode`, `r/accelerate`, `r/madeinrust`, `r/sideprojects`, `r/aiToolForBusiness`, `r/TakeMyRepo`
- **Collection note:** Direct `reddit.com/search.json` returned HTTP 403 from this environment; threads were discovered and resolved via `site:reddit.com` web search and cross-verified against GitHub's public REST API (`api.github.com`) for exact repo URLs, stars, licenses, stacks, and timestamps.
- **Related internal teardown:** [fehJJVGhUUU-osmodive-analysis.md](fehJJVGhUUU-osmodive-analysis.md), [osmodive-code-teardown.md](osmodive-code-teardown.md) (`shreyvaughn/osmodive`, ★68).

---

## 1. Executive Summary

OpenAI's **Skydive** (real-time full-duplex video/audio desktop agent inside the ChatGPT app, initially macOS-only and gated behind Pro/Business tiers) triggered an immediate open-source gold rush. On `r/OpenSourceAI`, a community audit ([`1ymeypw`](https://www.reddit.com/r/OpenSourceAI/comments/1ymeypw/every_opensource_alternative_to_openai_skydive/)) tracked **121 GitHub repos** and compared 23 serious contenders within days.

**The biggest strategic finding for Jevski:**
Almost the entire Skydive-alternative wave consists of **OS-level desktop apps** (Python/SwiftUI, Electron, Rust/Tauri, Go) that demand full OS Screen Recording + Accessibility + Input Monitoring permissions and hijack the user's mouse. **Chrome MV3 browser extensions are virtually absent** from the conversation (the closest browser-scoped peer is `Parachute`, a Python CDP CLI without UI or voice). Meanwhile, the **#1 complaint on Reddit** about Skydive and its clones is **privacy/security** (giving an agent full read/write access to the entire OS + streaming the whole desktop) and **pixel-clicking inefficiency vs. DOM/APIs**.

---

## 2. Summary Comparison Table

### A. Last 24 Hours (Dec 20–21, 2026)

| Project | Repo / Site | Reddit Thread (Window) | Platform / Type | Stack & License | Vision vs. DOM/AX | Models / Voice / MCP | GitHub ★ (Dec 21) |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | ---: |
| **Nanodive** | [Nanodiveapp/nanodive](https://github.com/Nanodiveapp/nanodive) · [nanodive.app](https://nanodive.app) | [`r/OpenSourceAI`](https://www.reddit.com/r/OpenSourceAI/comments/1ypuf2e/i_built_free_open_source_nanodive_alternative/), [`r/browsers`](https://www.reddit.com/r/browsers/comments/1yqa28q/i_built_a_free_skydive_opensource_ai_that_uses/) (24h) | Cross-platform desktop (~6 MB) | Rust + Tauri · MIT | Screen vision + OS input | Ollama, local LLMs, OpenAI, Claude, Gemini · Voice + text · No account | 12 |
| **Chute** *(ex-Freefall)* | [RJ-14/chute](https://github.com/RJ-14/chute) · [chute.omnisyncfi.nl](https://chute.omnisyncfi.nl) | [`r/SideProject` (1)](https://www.reddit.com/r/SideProject/comments/1ypsnbf/freefall_an_opensource_crossplatform_alternative/), [`r/SideProject` (2)](https://www.reddit.com/r/SideProject/comments/1yprpp5/i_built_an_opensource_clone_of_openais_skydive/) (24h) | Cross-platform transparent overlay HUD | TypeScript / Electron · MIT | Screen vision + Actor-Verifier loop | Free-model failover, Ollama, BYOK · Voice + Live Captions | 2 |
| **Nyx** | [Kryzern/Nyx](https://github.com/Kryzern/Nyx) | [`r/SideProject`](https://www.reddit.com/r/SideProject/comments/1ypor77/i_built_nyx_an_opensource_skydive_for_windows/) (24h) | Windows-first desktop overlay | Python · OSS | Active window capture + Win input | Gemini Live (free AI Studio key), OpenAI, DeepSeek, OpenRouter, local · Hotkey voice/text | 46 |

*Also noted in Dec 20–21 GitHub/Reddit churn:* `r/aiToolForBusiness` discussion ([`1yq4a72`](https://www.reddit.com/r/aiToolForBusiness/comments/1yq4a72/has_anyone_here_tried_openais_skydive_or_any/)), plus fresh Dec 20–21 repos not yet widely threaded on Reddit (`luizsdev/mindsurf` ★19 Swift macOS, `lose4578/skyduplex` ★11 full-duplex Qwen engine, `swastikswarn/glide` ★3 Swift, `anycua/awesome-skydive` ★2).

---

### B. Last 7 Days (Dec 14–20, 2026 — Launch Wave Leaders)

| Project | Repo / Site | Reddit Threads (7d) | Platform / Type | Stack & License | Vision vs. DOM/AX | Models / Voice / MCP | GitHub ★ (Dec 21) |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | ---: |
| **Freefall** | [walidboulanouar/freefall](https://github.com/walidboulanouar/freefall) · [freefall.run](https://freefall.run) | [`r/opensourcealternative`](https://www.reddit.com/r/opensourcealternative/comments/1ym9g4i/freefall_free_open_source_alternative_to_openai/), [`r/accelerate`](https://www.reddit.com/r/accelerate/comments/1ylk5bh/the_same_day_openai_released_skydive_someone/), [`r/TakeMyRepo`](https://www.reddit.com/r/TakeMyRepo/comments/1yosf3u/freefall_an_open_source_agent_for_macos_that/) | macOS-first desktop (Win/Linux previews) | Python + SwiftUI · MIT | OS AX tree + screenshots | OpenAI, Claude, Gemini, OpenRouter, Ollama/LM Studio/vLLM · Local Whisper STT · MCP | 38,236 |
| **Opensky** | [saadkamal/opensky](https://github.com/saadkamal/opensky) · [site](https://saadkamal.github.io/opensky/) | [`r/digialps`](https://www.reddit.com/r/digialps/comments/1ymzv5c/opensky_080_17_dec_an_opensource_skydive/), [`r/OpenSourceAI`](https://www.reddit.com/r/OpenSourceAI/comments/1ymeypw/every_opensource_alternative_to_openai_skydive/) | macOS, Windows, Linux (signed installers) | JS / Electron · MIT | Screen vision + OS input | ChatGPT login, Gemini Live, BYOK, offline Ollama + Whisper | 6,990 |
| **DeskDive** | [lymvista/DeskDive](https://github.com/lymvista/DeskDive) · [site](https://lymvista.github.io/DeskDive/) | [`r/DeepSeek`](https://www.reddit.com/r/DeepSeek/comments/1yldqbd/i_built_deskdive_a_16_mb_rust_opensource/), [`r/OpenSourceAI`](https://www.reddit.com/r/OpenSourceAI/comments/1yljazu/i_built_deskdive_a_16_mb_rust_opensource/) | Cross-platform desktop (~10–14 MB binary) | Rust · Apache-2.0 | <6 ms local capture + fallback VLM | DeepSeek, Gemini Live, Ollama, any model · Voice · **stdio MCP** | 4,905 |
| **Dive Makeup** | [web-casa/divemakeup](https://github.com/web-casa/divemakeup) · [dive.makeup](https://dive.makeup) | [`r/OpenSourceAI` roundup](https://www.reddit.com/r/OpenSourceAI/comments/1ymeypw/every_opensource_alternative_to_openai_skydive/) | macOS 14+, Windows, Linux (~30 MB binary) | Go (CGO=0) | **Read-only tutor by default** + click-through annotations | BYOK (Qwen, Gemini Live, OpenAI, Ollama) · Real-time voice · **MCP** | 1,284 |
| **iCode Dive** | [icodehq/icode-dive](https://github.com/icodehq/icode-dive) · [site](https://icodehq.github.io/icode-dive/) | [`r/OpenSourceAI` roundup](https://www.reddit.com/r/OpenSourceAI/comments/1ymeypw/every_opensource_alternative_to_openai_skydive/) | Cross-platform voice harness for coding agents | Go + Electron · Apache-2.0 | Desktop harness | Bridges Claude Code, Codex, Gemini CLI, Cursor, Windsurf, Cline · Voice-first | 577 |
| **LocalDive** | [EschatiaLabs/localdive](https://github.com/EschatiaLabs/localdive) · [localdive.info](https://localdive.info) | [`r/OpenSourceAI`](https://www.reddit.com/r/OpenSourceAI/comments/1ymeypw/every_opensource_alternative_to_openai_skydive/), [`r/LocalLLaMA`](https://www.reddit.com/r/LocalLLaMA/comments/1ylshrm/are_there_any_openweight_versions_of_skydive_i/) | Cross-platform (`npx`/Homebrew/Scoop) | Python · Apache-2.0 | Local VLM vision (tiny/balanced/max profiles) | 100% offline Ollama/local VLMs · Local STT/TTS · **MCP** | 557 |
| **Open-Skydive** | [Valen-Team/open-skydive](https://github.com/Valen-Team/open-skydive) · [site](https://valen-team.github.io/open-skydive/) | [`r/OpenSourceAI` roundup](https://www.reddit.com/r/OpenSourceAI/comments/1ymeypw/every_opensource_alternative_to_openai_skydive/) | macOS, Windows, Linux desktop | JS / Electron · Apache-2.0 | Local OCR + screen annotations + click approval | ChatGPT, Codex, DeepSeek, Gemini · Local ASR | 552 |
| **Opensky / Ishara** | [Abhishek764/opensky](https://github.com/Abhishek764/opensky) · [site](https://abhishek764.github.io/opensky/) | [`r/projects`](https://www.reddit.com/r/projects/comments/1yla5xy/im_building_an_opensource_alternative_to_openai/) | Windows, macOS, Linux desktop | Python / PySide6 · MIT | Screen vision + on-screen drawing ("teaching mode") | BYOK · Multilingual voice (EN/Hindi/Hinglish) | 123 |
| **Parachute** | [andrewmlu/parachute](https://github.com/andrewmlu/parachute) | Mentioned in browser-agent / CDP threads | **Chrome background-tab CLI** (closest to Jevski) | Python + CDP · MIT | **Chrome DOM/CDP** in background tab, JSON output | Any model (OpenAI, Gemini, OpenRouter) · CLI for Claude Code/Codex · No UI/voice | 25 |
| **SkyTaps** | [himanshujain112/skytaps](https://github.com/himanshujain112/skytaps) | [`r/sideprojects`](https://www.reddit.com/r/sideprojects/comments/1yozp2v/skytaps_an_opensource_skydive_alternative_for/) | Android (no root) | Kotlin · AGPL-3.0 | Android Accessibility + screen | Gemini Live, ChatGPT · Voice + text | 9 |

---

## 3. Per-Competitor Breakdown

### Last 24 Hours (Dec 20–21, 2026)

#### 1. Nanodive (`Nanodiveapp/nanodive`)
- **Links:** [GitHub](https://github.com/Nanodiveapp/nanodive) · [nanodive.app](https://nanodive.app) · [`r/OpenSourceAI` (`1ypuf2e`)](https://www.reddit.com/r/OpenSourceAI/comments/1ypuf2e/i_built_free_open_source_nanodive_alternative/) · [`r/browsers` (`1yqa28q`)](https://www.reddit.com/r/browsers/comments/1yqa28q/i_built_a_free_skydive_opensource_ai_that_uses/) (posted Dec 20–21, 2026)
- **Type & Tech:** 6 MB Rust + Tauri desktop app; voice & text control; Ollama, local LLMs, OpenAI, Claude, Gemini; no account required.
- **Reddit Reception:** Positioned directly against *both* Skydive and Freefall ("tiny 6 MB alternative without Python/Electron bloat"). Early traction (★12, 14 forks within 48h). Cross-posting to `r/browsers` shows browser users are actively looking for lightweight Skydive-like control.
- **Takeaway for Jevski:** Small footprint + "no account required, bring any key or Ollama" is a winning hook on `r/browsers` and `r/OpenSourceAI`. Jevski is even lighter to install (Chrome extension, <1 MB, zero native binary / OS permission prompts).

#### 2. Chute — formerly Freefall (`RJ-14/chute`)
- **Links:** [GitHub](https://github.com/RJ-14/chute) · [chute.omnisyncfi.nl](https://chute.omnisyncfi.nl) · [`r/SideProject` (`1ypsnbf`)](https://www.reddit.com/r/SideProject/comments/1ypsnbf/freefall_an_opensource_crossplatform_alternative/) · [`r/SideProject` (`1yprpp5`)](https://www.reddit.com/r/SideProject/comments/1yprpp5/i_built_an_opensource_clone_of_openais_skydive/) (posted Dec 20–21, 2026)
- **Type & Tech:** Cross-platform Electron transparent overlay HUD with collapsible captions, free-model failover, Ollama support, and an **Actor-Verifier steering loop** (a second model checks the screen to confirm the step succeeded).
- **Reddit Reception:** Renamed from `freefall` to `chute` to avoid collision with `walidboulanouar/freefall`. Praised for addressing Linux users and free-tier model failover.
- **Takeaway for Jevski:** **Free-model failover** and **live minimalist captions** (a compact overlay showing what the agent is currently doing) are neat UX touches. Jevski already handles progress in the side panel + green cursor overlay, and uses deterministic DOM diff/fingerprint checks instead of paying for a second verifier LLM call on every step.

#### 3. Nyx (`Kryzern/Nyx`)
- **Links:** [GitHub](https://github.com/Kryzern/Nyx) · [`r/SideProject` (`1ypor77`)](https://www.reddit.com/r/SideProject/comments/1ypor77/i_built_nyx_an_opensource_skydive_for_windows/) (posted Dec 20, 2026)
- **Type & Tech:** Windows-first Python desktop agent; hotkeys `Ctrl+Space` (text) and `Ctrl+Shift+Space` (voice); built around **Gemini Live** (works on free Google AI Studio keys) plus OpenAI/DeepSeek/OpenRouter/local servers.
- **Reddit Reception:** Resonated with Windows users frustrated that Skydive and Freefall launched Mac-first (★46 in ~2 days).
- **Takeaway for Jevski:** Jevski already has `voice.js` with Gemini Live & OpenAI Realtime and works identically on Windows, macOS, and Linux via Chrome. Highlighting **"Works on Windows & Linux today — no Mac required, works with free Gemini/z.ai/BYOK"** directly taps this demand.

---

### Last 7 Days (Dec 14–20, 2026 — Launch Wave)

#### 4. Freefall (`walidboulanouar/freefall`) — Market Leader (★38.2k)
- **Links:** [GitHub](https://github.com/walidboulanouar/freefall) · [freefall.run](https://freefall.run) · [`r/opensourcealternative` (`1ym9g4i`)](https://www.reddit.com/r/opensourcealternative/comments/1ym9g4i/freefall_free_open_source_alternative_to_openai/) · [`r/accelerate` (`1ylk5bh`)](https://www.reddit.com/r/accelerate/comments/1ylk5bh/the_same_day_openai_released_skydive_someone/)
- **Type & Tech:** MIT-licensed macOS voice + screen agent (Python core + SwiftUI wrapper; Win/Linux previews). Supports OpenAI, Anthropic, Gemini, OpenRouter, Ollama, LM Studio, vLLM; local Whisper STT; modes: **Dry-run (default)**, **Guide**, **Drive**, **Background**; double-`Esc` emergency kill switch; MCP support.
- **Reddit Reception:** Exploded to 38k+ stars and hundreds of upvotes on `r/accelerate` & `r/LocalLLaMA` for shipping the same day as Skydive with a crisp slogan (*"Talk, it clicks"*). **Key criticisms on Reddit:** (1) Under the hood it's still a screenshot + AX tree loop, not true full-duplex video streaming like OpenAI's Terra model; (2) Requires invasive OS permissions (Screen Recording, Accessibility, Input Monitoring); (3) Linux/Windows and Wayland/fullscreen edge cases are still rough.
- **Takeaway for Jevski:** Worth borrowing: **Dry-run / Guide mode** (highlight where to click without clicking) and a universal **double-`Esc` kill switch** in the browser. Where Jevski is stronger: sandboxed to Chrome (no OS-wide permissions), true cross-platform parity, background-tab execution without stealing the cursor, and structured DOM + site playbooks.

#### 5. Opensky (`saadkamal/opensky`, ★7.0k) & Ishara/Opensky (`Abhishek764/opensky`, ★123)
- **Links:** [saadkamal/opensky](https://github.com/saadkamal/opensky) · [`r/digialps` (`1ymzv5c`)](https://www.reddit.com/r/digialps/comments/1ymzv5c/opensky_080_17_dec_an_opensource_skydive/) · [Abhishek764/opensky](https://github.com/Abhishek764/opensky) · [`r/projects` (`1yla5xy`)](https://www.reddit.com/r/projects/comments/1yla5xy/im_building_an_opensource_alternative_to_openai/)
- **Type & Tech:** `saadkamal/opensky` is an MIT Electron cross-platform app with **signed & notarized installers**, ChatGPT login, Gemini Live, BYOK, and offline Ollama + Whisper. `Abhishek764/opensky` focuses on Windows/Mac, multilingual voice (English/Hindi/Hinglish), and a "teaching mode" that circles UI targets on screen.
- **Reddit Reception:** Praised for cross-platform polish and signed installers; criticized in `r/LocalLLaMA` for sluggishness on small local VLMs and nagging click-confirmation prompts ("keep asking for allowance before clicking").
- **Takeaway for Jevski:** Avoid confirmation fatigue — Jevski's targeted auth/CAPTCHA pause (`awaitManualAuth`) + dangerous-action guard is much better UX than confirming every click.

#### 6. DeskDive (`lymvista/DeskDive`, ★4.9k)
- **Links:** [GitHub](https://github.com/lymvista/DeskDive) · [`r/DeepSeek` (`1yldqbd`)](https://www.reddit.com/r/DeepSeek/comments/1yldqbd/i_built_deskdive_a_16_mb_rust_opensource/) · [`r/OpenSourceAI` (`1yljazu`)](https://www.reddit.com/r/OpenSourceAI/comments/1yljazu/i_built_deskdive_a_16_mb_rust_opensource/)
- **Type & Tech:** 10–14 MB Rust binary (Linux/Win/Mac), <6 ms 1080p capture, DeepSeek / Gemini Live / Ollama / any model, physical Confirm safety lock, built-in **stdio MCP server** for Cursor, Claude Code, and Codex.
- **Reddit Reception:** Strong resonance on `r/DeepSeek` and `r/OpenSourceAI` for anti-Electron lightness, DeepSeek affordability, and first-class MCP integration.
- **Takeaway for Jevski:** Jevski already has a zero-dependency Node MCP server (`npx -y jevski-mcp`) with 26 tools + async jobs (`jev_chat` / `jev_job`). Promoting `jevski-mcp` directly to Claude Code / Cursor / Codex users as *"DOM-native browser control for your coding agent — zero screenshots, background tabs"* mirrors DeskDive's exact winning angle.

#### 7. Dive Makeup (`web-casa/divemakeup`, ★1.3k)
- **Links:** [GitHub](https://github.com/web-casa/divemakeup) · [dive.makeup](https://dive.makeup) · [`r/OpenSourceAI` (`1ymeypw`)](https://www.reddit.com/r/OpenSourceAI/comments/1ymeypw/every_opensource_alternative_to_openai_skydive/)
- **Type & Tech:** ~30 MB pure Go binary (`CGO=0`), macOS/Win/Linux, BYOK (Qwen, Gemini Live, OpenAI, Ollama), real-time voice, MCP. **Signature feature:** defaults to **read-only "screen tutor" mode** (click-through visual annotations) and requires explicit user opt-in before taking mouse/keyboard control.
- **Takeaway for Jevski:** Read-only tutor / annotate-before-act mode directly neutralizes Reddit's #1 fear (rogue clicks on banking/email tabs).

#### 8. LocalDive (`EschatiaLabs/localdive`, ★557) & iCode Dive (`icodehq/icode-dive`, ★577)
- **Links:** [EschatiaLabs/localdive](https://github.com/EschatiaLabs/localdive) · [icodehq/icode-dive](https://github.com/icodehq/icode-dive) · [`r/OpenSourceAI` (`1ymeypw`)](https://www.reddit.com/r/OpenSourceAI/comments/1ymeypw/every_opensource_alternative_to_openai_skydive/)
- **Type & Tech:** `LocalDive` ships hardware-tiered offline profiles (`tiny`/`balanced`/`max`) via `npx`/Homebrew/Scoop + MCP. `iCode Dive` positions as a voice-first control layer specifically for coding agents (Claude Code, Codex, Cursor, Windsurf, Cline).
- **Takeaway for Jevski:** Adding a 1-click **Local (Ollama / LM Studio)** provider preset in Jevski Settings unlocks the entire `r/LocalLLaMA` privacy crowd.

#### 9. Parachute (`andrewmlu/parachute`, ★25) — Closest Direct Competitor
- **Links:** [GitHub](https://github.com/andrewmlu/parachute) (created 2026-12-16, Python + CDP, MIT)
- **Type & Tech:** *"Skydive for the rest of us. Up to 6× faster Chrome tasks, from one CLI your agent can call."* Executes goals in a **background tab of your existing Chrome** via CDP with any model and returns structured JSON.
- **Takeaway for Jevski:** Validates Jevski's exact core thesis (background-tab Chrome automation + agent CLI/MCP > pixel-streaming desktop takeover). Jevski is already ahead with a full Chrome side-panel chat UI, duplex voice (`voice.js`), 26-tool MCP server (`jevski-mcp`), visual cursor overlay, site playbooks, JSON-endpoint fallback, and auth/CAPTCHA pause-and-resume — without requiring Chrome to be launched with `--remote-debugging-port`.

---

## 4. Key Reddit Sentiment Themes (Cross-Thread Synthesis)

1. **Privacy & OS-wide blast radius is the #1 objection** ([`r/LocalLLaMA` `1yndlc9`](https://www.reddit.com/r/LocalLLaMA/comments/1yndlc9/what_do_we_think_skydive_is_and_when_could_an/)): Users balk at streaming their entire desktop video feed to the cloud or giving an experimental agent OS-level read/write access next to banking/work apps, plus "Screen Prompt Injection" fears.
2. **DOM vs. Pixels debate favors Jevski for web tasks** ([`r/OpenAI` `1ylmdvc`](https://www.reddit.com/r/OpenAI/comments/1ylmdvc/does_skydive_read_the_pages_dom_or_just_watch_the/)): Skeptics call pixel-clicking a browser "a solution looking for a problem" compared to DOM/MCP/APIs — slower, pricier, and unable to read exact hrefs/styles/structured data.
3. **Platform & paywall fatigue:** Mac-first launches and $100+/mo ChatGPT Pro caps drove massive demand for **Windows/Linux**, **BYOK**, **free API tiers (Gemini/DeepSeek)**, and **Ollama**.
4. **Safety UX matters:** Users love **Dry-run / Tutor mode** (Freefall, Dive Makeup) and **double-`Esc` instant stop**, but hate nagging confirmation popups on every click (Opensky critique).

---

## 5. Top 5 Actionable Product & Marketing Takeaways for Jevski

1. **Own the "Browser-Sandboxed Skydive Alternative" niche (Marketing — immediate):**
   - Out of 120+ Skydive alternatives on GitHub/Reddit, almost none are Chrome MV3 extensions. Position Jevski explicitly on `r/browsers`, `r/chrome_extensions`, `r/OpenSourceAI`, and `r/SideProject` as: **"Skydive for Chrome — sandboxed to browser tabs, no OS-wide permissions, works in background tabs without stealing your mouse, DOM-first (faster & cheaper than video streaming), duplex voice + MCP for Claude/Cursor, Mac/Win/Linux."**
2. **Add a 1-click `Local (Ollama / LM Studio)` provider preset (Product — high impact):**
   - `r/LocalLLaMA` is the highest-intent audience in this wave. Exposing `http://localhost:11434/v1` as an explicit provider option in Settings (alongside z.ai / Command Code) lets Jevski credibly claim **"100% local / $0 / zero screen data leaves your machine."**
3. **Add a `Guide / Dry-Run` mode + `Esc Esc` emergency stop (Product — trust builder):**
   - Borrowing Freefall's and Dive Makeup's most praised safety UX: a toggle where Jevski moves its green cursor and highlights the next target element without clicking (tutor mode), plus a global double-`Esc` hotkey to immediately halt `autoExecuteLoop`.
4. **Lean into `jevski-mcp` for the Claude Code / Cursor / Codex wave (Marketing + DX):**
   - DeskDive (★4.9k), iCode Dive (★577), and Parachute (★25) all gained traction by pitching themselves as the browser/GUI hands for coding agents. Publish a short comparison/demo showing `npx -y jevski-mcp` automating logged-in Chrome tabs in the background for Claude Code & Cursor without `--remote-debugging-port`.
5. **Surface Jevski's built-in voice (`voice.js`) & auth breakpoints in demos (Marketing):**
   - Every viral Skydive clone leads with a 20-second *"Talk, it clicks"* clip (Gemini Live / OpenAI Realtime). Jevski already ships duplex voice (`voice.js`) plus automatic pause-and-resume on login walls and CAPTCHAs (`awaitManualAuth`) — demoing voice → background tab → automatic login pause is a clear differentiator over raw pixel-clicking clones.
