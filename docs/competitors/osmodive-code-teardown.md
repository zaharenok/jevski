# Code Teardown: OsmoDive (`shreyvaughn/osmodive`)

- **Repository:** https://github.com/shreyvaughn/osmodive (MIT, Swift macOS + C# Windows)
- **Analyzed files:** `Sources/Dive/Engine.swift`, `Sources/Dive/Look.swift`, `Sources/DiveCore/Model.swift`, `Router.swift`, `Done.swift`, `Glimpse.swift`, `Fit.swift`, `Safety.swift`, `Sites.swift`
- **Why it matters for Jevski:** OsmoDive achieves sub-second step latency and very low token cost using a plain-text streaming DSL, speculative next-screen targeting, and lazy text/vision loading.

---

## 1. Key Architectural Patterns to Adopt in Jevski

### A. Line-by-Line Streaming Plain-Text DSL (vs. JSON)
In `Model.swift` (`Step.parse` + `Prompt.system`), the model outputs **only step lines, zero prose, zero thinking**:
```
click 12 "Search"
type 4 "Vienna"
key return
look
```
Full vocabulary:
- `click N "label"` — click element `N` with label verification
- `type N "text"` / `type "text"` — type into field `N` (or focused field), without auto-Enter unless `key return` follows
- `key cmd+s` / `key return` / `key escape`
- `scroll down 9` / `scroll down end` / `scroll up 12`
- `web youtube "jazz"` / `web example.com ""` — direct URL navigation/search
- `look` — screen changed, re-snapshot and plan again
- `read` — re-snapshot WITH page text (lazy text loading!)
- `see` — re-snapshot WITH compressed screenshot (lazy vision!)
- `point X Y "desc"` — click pixel coordinates from the latest screenshot
- `note "plan: 1..., 2..."` — persistent memory note that survives history truncation
- `hard` — self-escalate to the stronger model
- `say "short answer"` — concise user-facing reply
- `done` — task finished

**Speed advantage:** With SSE streaming (`stream: true`), line 1 can be parsed and executed *while* the LLM is still generating line 2, and omitting JSON wrappers + `thought` cuts output tokens by 5–10×.

### B. Label Verification on Click (`Step.names`)
Every `click N "label"` must quote the first words of that element's label. Before clicking, `Step.names(raw, target)` normalizes both strings (`Router.key`) and verifies exact or prefix match. If the LLM hallucinated the wrong index `N`, the click is aborted before hitting the wrong button!

### C. Speculative Future-Screen Planning (`click 0 "Send"` / `type 0 "To" "text"`)
When the model knows what control will appear after an earlier step (e.g. clicking "Compose" opens "To", "Subject", "Send"), it writes index `0` plus the expected label.
The engine executes step 1, waits for the DOM to settle, re-snapshots, and resolves `"Send"` via `Step.find(name, targets, typing)` (exact match first, then unique prefix match). If uniquely found, it executes immediately **with zero extra LLM round-trip**! Only on miss/ambiguity does it ask the LLM again.

### D. Lazy `read` and Lazy `see` (Minimal Default Prompt)
- Default turn sends **ONLY** `Targets:` (numbered compact list `1 button Login`, `2 field Search (on)`), recent steps, and the user request. **No page body text and no screenshot** (~300–500 tokens).
- `read`: model explicitly asks for page text only when answering a question or summarizing.
- `see`: model explicitly asks for a single JPEG (`max 1200px`, `quality 0.6`) only when DOM labels are insufficient (charts, canvas, unnamed icons).

### E. Self-Escalation (`hard`) + Persistent Notes (`note "..."`)
- Fast model can emit `hard` on line 1 to hand the turn directly to `escalationModel`.
- `Prompt.recent(history)` keeps **all** `note:` entries plus the latest 30 steps so multi-step plans and collected facts (prices, names, URLs) never get truncated.

### F. Prompt-Injection Defense (`Safety.swift` + `Prompt.quote`)
- Every control label and page text snippet is single-line sanitized and double-quote escaped so untrusted page text cannot break prompt boundaries.
- `Safety.checkWeb` blocks navigation to domains/search queries containing words the user never requested (prevents URL data exfiltration via prompt injection).
- `Safety.keepsQuestion` enforces confirmation on unrequested Send/Pay/Delete even in auto mode.

---

## 2. Where Jevski Can Go Further Than OsmoDive

1. **Cross-platform Chrome MV3 + true background tabs** (OsmoDive is macOS desktop-only and shares one physical mouse).
2. **L2 Quadtree Visual Grounding (`2×2` grid)** instead of raw `point X Y` pixel guessing — higher accuracy on canvas/charts/icons for small vision models.
3. **Batch `gestures`** for canvas drawing (Excalidraw/Figma) in 1 call.
4. **MCP server bridge** for Claude Code / Cursor / Codex.
