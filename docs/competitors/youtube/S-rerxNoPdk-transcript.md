# This Open-Source Tool Cloned OpenAI's Skydive (Any Model)

- **Video ID:** `S-rerxNoPdk`
- **URL:** https://www.youtube.com/watch?v=S-rerxNoPdk
- **Duration:** 1:51 (111s)
- **Language:** en

---

[00:00] OpenAI just launched Skyvern, a real-time AI that watches your Mac and hijacks your mouse while you talk. Within hours, a solo developer claimed he used Skyvern itself to clone it in 30 minutes, and his open source repo exploded on GitHub overnight. Here is how Freefall works under the hood, and the catch, the hype is skipping. First, why Skyvern mattered. Old computer use agents ran like a slideshow. Snap a screenshot, upload it,

[00:26] click once, repeat. Skyvern streams live desktop video and audio straight into GPT 6.1 Terra, acting up to 26 times faster. The catch? It is locked to $100 to $500 pro plans, blocks pro users in Europe and the UK, and burns your entire weekly fastest quota in 2.7 hours. Freefall strips out the lock-in under an MIT license, plugging into Claude, Gemini, OpenRouter, or local Ollama models with zero vendor SDKs. Its architecture is a clean split brain

[00:55] pipeline. A native Swift app uses screen capture kit to send only change frames to a local Python brain. A fast decision model answers quick checks like whether an action is risky or finished. Meanwhile, the planner streams one command per line so your Mac starts clicking mid-generation. Better yet, background mode drives apps through the macOS accessibility tree without stealing your mouse cursor, while a local safety gate blocks deletes

[01:18] and payments in code instead of trusting the LLM. It even ships an MCP server so Claude, code, and Codex can drive your desktop. Now, keep your skeptic hat on. Freefall is a day one release. Its own README admits live mode is a preview, real benchmarks are unfinished, and the OpenAI real-time backend has not even been tested live. Plus, just

[01:38] like Skyvern, it is macOS only. Wrapping standard APIs will not magically match a custom video model overnight. Still, watching open source clone a flagship OpenAI launch in hours proves the UI moat is paper thin.
