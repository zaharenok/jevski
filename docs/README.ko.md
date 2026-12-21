<div align="center">

<img src="banner.svg" alt="jevski: Chrome용 오픈소스 브라우저 에이전트" width="880">

# jevski

**브라우저를 마음대로 다루는 오픈소스 Skydive 대안.**

macOS, Windows, Linux의 Chrome 안에서 동작합니다(EU, 영국 포함 전 세계에서 사용 가능). DOM 우선의 속도, 2x2 비주얼 그라운딩, 음성 제어, Ollama 또는 BYOK, 27개의 MCP 도구.

[설치](#-설치) · [주요 기능](#-주요-기능) · [데모](#-동작-데모) · [MCP](#-mcp-브리지) · [보안](#-보안과-프라이버시)

[English](../README.md) · [Русский](README.ru.md) · [Deutsch](README.de.md) · [中文](README.zh.md) · [Español](README.es.md) · [Français](README.fr.md) · [日本語](README.ja.md) · [Português](README.pt-BR.md) · **한국어**

[![License: MIT](https://img.shields.io/badge/License-MIT-00330d?labelColor=0a0a0a&style=flat-square)](../LICENSE)
[![MCP](https://img.shields.io/badge/MCP-27_tools-00330d?labelColor=0a0a0a&style=flat-square)](#-mcp-브리지)
[![Chrome](https://img.shields.io/badge/Chrome-extension-00330d?labelColor=0a0a0a&style=flat-square)](#-설치)
[![Node](https://img.shields.io/badge/node-18%2B-00330d?labelColor=0a0a0a&style=flat-square)](MCP_CONFIG.md)

</div>

---

## 🧠 Jevski가 다른 점

| Jevski 없이 | Jevski와 함께 |
|---|---|
| 같은 필터, 폼, 결제 화면을 사이트마다 다시 클릭합니다 | Chrome 사이드 패널에 작업 하나를 주면 클릭, 입력, 스크롤을 Jevski가 처리합니다 |
| 데스크톱 영상에서 픽셀을 추측하는 에이전트 | 실제 DOM 요소와 라벨, 링크를 먼저 읽고 캔버스나 아이콘에서만 2x2 비주얼 그라운딩으로 보완합니다 |
| 에이전트가 뭘 클릭했는지 알 수 없습니다 | 초록 커서가 클릭, 키 입력, 스크롤을 모두 표시하고, Esc를 두 번 누르면 어디서든 멈춥니다 |
| 한 벤더의 클라우드, 한 모델, macOS 전용이나 지역 차단 | 내 키를 가져오세요(z.ai, OpenCode Go, Command Code, TypeSafe). Ollama로 로컬 실행도, Jevski 키도 가능합니다 |
| OS 전체 관리자 권한을 요구하는 폐쇄형 바이너리 | MIT 라이선스 Chrome MV3 확장. 의존성 없이 브라우저 밖은 접근하지 않습니다 |

## ⚡ 주요 기능

- **자동 모드:** 목표를 주면 읽기, 판단, 실행, 확인 사이클을 작업이 끝날 때까지 돌리고, 페이지 변화를 확인한 뒤에야 완료를 보고합니다.
- **가이드(드라이런) 모드:** 다음 요소를 클릭하지 않고 초록색으로 표시만 해서, 민감한 탭에서도 통제권이 당신에게 남습니다.
- **Esc 두 번 비상 정지:** 페이지에서든 사이드 패널에서든 Esc를 두 번 누르면 즉시 멈춥니다.
- **원클릭 저장 워크플로:** 끝낸 실행은 바로가기 칩으로 저장하고, 이름이나 음성으로 다시 돌립니다.
- **로그인·캡차에서 일시 정지:** 로그인이나 인증을 당신이 마칠 때까지 기다렸다가 이어서 진행합니다. 캡차를 우회하려 하지 않습니다.
- **데이터 추출:** 목록에서 이름, 가격, 링크를 뽑아(지연 로딩 페이지 포함) 깔끔한 JSON으로 내보냅니다.
- **내장 스킬 18종:** Excalidraw, Google 검색, Docs, Sheets, Maps, YouTube, Amazon, Booking, WordPress, ÖBB 사이트 지식과 그리기, 폼 입력, 리서치, 가격 비교가 들어 있습니다.
- **MCP 도구 27개:** 로그인된 Chrome을 Claude Desktop, Claude Code, Cursor, Windsurf, VS Code, Codex에서 움직입니다(`npx -y jevski-mcp`).
- **순수 JavaScript:** 빌드도, 번들러도, 텔레메트리도 없습니다.

## 📦 설치

**Chrome 웹 스토어에서(권장):**
[Chrome 웹 스토어에서 Jevski 설치](https://chromewebstore.google.com/detail/jevski/hddikpbagbnnfkkhhiebejbkfoocgpej)

**ZIP에서(수동/개발자 설치):**

1. [Releases](https://github.com/zaharenok/jevski/releases/latest)에서 `jevski-<version>.zip`을 내려받아 압축을 풉니다.
2. `chrome://extensions`을 열고 **개발자 모드**를 켭니다.
3. **Load unpacked**를 누르고 `manifest.json`이 있는 폴더를 선택합니다.
4. Jevski 사이드 패널을 엽니다. 첫 실행 가이드가 내 키, Ollama, Jevski 키, MCP 클라이언트 연결을 안내합니다.

**소스에서:**

```sh
git clone https://github.com/zaharenok/jevski.git
cd jevski
```

이후 **Load unpacked** → `jevski/` 폴더를 선택합니다.

선택 사항인 MCP 브리지에는 Node.js 18 이상이 필요합니다: `npx -y jevski-mcp`.

## ⏱ 동작 데모

<img src="demo.gif" alt="Jevski가 뉴스 아카이브에서 기사 제목을 모으는 모습: 사이드 패널에 작업이 표시되고 초록 커서가 페이지를 훑습니다" width="720">

<img src="how-it-works.svg" alt="Jevski 루프: 페이지 읽기, 다음 동작 판단, 초록 커서로 실행, 변화 확인" width="880">

| 단계 | 일어나는 일 |
|---|---|
| **01 읽기** | Jevski가 페이지의 링크, 필드, 버튼을 찾습니다. |
| **02 판단** | 목표에 맞춰 다음 동작을 고릅니다. |
| **03 실행** | 초록 커서가 어디를 클릭하고 어디에 입력하는지 보여줍니다. |
| **04 확인** | 무엇이 바뀌었는지 확인하고 작업이 끝나면 멈춥니다. |

판단은 작고 빠른 모델이 페이지의 실제 요소를 대상으로 구조화된 질문(클릭, 입력, 선택, 스크롤, 완료, 차단)에 답하는 방식으로 이뤄집니다. 자유로운 문장의 답은 챗 모델이 맡습니다. 스크린샷도 없고, 픽셀 추측도 없습니다.

## 🔌 MCP 브리지

AI 클라이언트에 진짜로 쓸 수 있는 브라우저를 주세요. 브리지는 로컬에서 돌고 **실행 의존성이 없습니다**.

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

Claude Desktop, Cursor, Windsurf, VS Code와 모든 MCP 클라이언트에서 동작합니다. 설정은 [MCP_CONFIG.md](MCP_CONFIG.md)를 보세요.
한 파일에 두 모드: `npx -y jevski-mcp`는 HTTP 서버를 8766 포트에 띄우고, `--stdio`는 stdin/stdout으로 MCP를 말하며 포트도 알아서 잡습니다.

### MCP 도구 (26)

| 도구 | 설명 |
|------|-------------|
| `jev_list_tabs` | 열려 있는 Chrome 탭 목록 |
| `jev_open_tab` | URL을 새 탭으로 열기 |
| `jev_switch_tab` | ID로 탭에 포커스 이동 |
| `jev_close_tab` | ID로 탭 닫기 |
| `jev_unlock_tab` | 남아 있는 탭 잠금 해제 |
| `jev_get_snapshot` | DOM 스냅샷 가져오기(인터랙티브 요소의 인덱스, 역할, 라벨, `href`/`src` 포함) |
| `jev_execute` | 탭에 동작 실행: `click`, `fill`, `select`(스냅샷 노드 필요) 또는 노드 없는 `scroll`. 그 외 `gesture`, `drag`, `slider`, `keys` |
| `jev_chat` | Jevski AI 에이전트에 목표 보내기(`auto: true`면 자율 루프, `async: true`면 `{ jobId }`를 즉시 반환) |
| `jev_job` | 비동기 `jev_chat` 실행의 상태·결과 폴링(`running`, `awaiting_auth`, `done`) |
| `jev_wait` | 페이지 준비 대기(`load`, `selector`, `text`) |
| `jev_find` | 부분 문자열에 맞는 요소나 텍스트 검색(클릭 없이 `href` 반환) |
| `jev_status` | 확장 자가 진단(버전, 활성 키/프로바이더, 탭 잠금, 실행 중 세션) |
| `jev_scrape` | 작업이나 CSS 셀렉터로 구조화 데이터 추출(예: YouTube 댓글 전부 수집). 스크롤로 지연 콘텐츠도 로드 |
| `jev_automate` | 여러 단계 자동화 시퀀스 실행(`open`, `snapshot`, `click`, `fill`, `select`, `scroll`, `chat`, `close`) |
| `jev_get_page_text` | 현재 페이지의 보이는 텍스트 가져오기(최대 6000자) |
| `jev_get_elements` | 인터랙티브 요소의 라벨, 역할, 맥락을 구조화해 가져오기 |
| `jev_find_element` | 자연어 의도에 가장 잘 맞는 요소 찾기 |
| `jev_type_text` | 노드 ID로 특정 요소에 텍스트 입력 |
| `jev_click` | 노드 ID로 요소 클릭 |
| `jev_evaluate` | 페이지에서 자바스크립트 실행 후 결과 반환 |
| `jev_wait_for` | CSS 셀렉터에 맞는 요소가 나타나기를 대기(레거시. `jev_wait` 권장) |
| `jev_multi_step` | 한 탭에 동작을 순서대로 실행(`click`, `type`, `wait`, `scroll`, `open`, `evaluate`) |
| `jev_list_sessions` | 저장된 자동화 세션 목록 |
| `jev_replay_session` | 저장된 세션을 현재 탭에서 재생 |
| `jev_delete_session` | 저장된 세션 삭제 |
| `jev_segment_resolve` | 텍스트 세그먼트 확률로 목표에 맞는 요소 판정 |

### 아키텍처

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

**한 파일에 두 모드:**

| 모드 | 명령 | 누가 쓰나 |
|------|------|-----------|
| HTTP 서버 | `npx -y jevski-mcp` (또는 `node jev-mcp.js`) | Chrome 확장 + `:8766`의 HTTP/SSE 클라이언트 |
| MCP stdio | `npx -y jevski-mcp --stdio` (또는 `node jev-mcp.js --stdio`) | Claude Desktop, Cursor 등 (stdin/stdout) |

`--stdio` 모드에서는 `jev-mcp.js`가 `:8766`을 자동으로 잡아서 클라이언트가 띄운 프로세스만으로 완결됩니다. 다른 `jev-mcp.js`(백그라운드 데몬 등)가 이미 `:8766`을 쓰고 있다면 stdio는 도구 호출을 `POST /api/command`로 전달합니다.

### HTTP API

`/health`를 제외한 모든 엔드포인트는 `Authorization: Bearer <키>` 또는 `?key=<키>`를 요구합니다(기본 키: `test-key-change-me`).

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

예시:

```bash
curl -s http://localhost:8766/api/command \
  -H "Authorization: Bearer test-key-change-me" \
  -H "Content-Type: application/json" \
  -d '{"tool":"jev_list_tabs","args":{}}'
```

### SSE 스트림

외부 에이전트는 진행 상황을 실시간으로 구독할 수 있습니다:

```bash
curl -N -H "Authorization: Bearer $API_KEY" http://localhost:8766/api/sse
# Events: {"type":"connected"}, {"id":N, "result":{"type":"step", ...}}, ...
```

### 환경 변수

| 변수 | 기본값 | 설명 |
|----------|--------|-------------|
| `JEV_PORT` | `8766` | HTTP 서버 포트 |
| `JEV_HOST` | `127.0.0.1` | HTTP 서버 바인드 주소. 네트워크의 다른 기기에서 브리지에 접근하려면 `0.0.0.0`을 쓰되, 그 전에 강한 `JEVSKI_API_KEY`를 설정하세요. |
| `JEVSKI_API_KEY` | `test-key-change-me` | HTTP 엔드포인트의 API 키. 쉼표로 여러 키를 나열해 로테이션할 수 있습니다. `Authorization: Bearer <키>` 헤더나 `?key=<키>` 쿼리로 전달합니다. `/health`는 제외. |

### 문제 해결

**사이드 패널의 `http://localhost:8766` 옆에 "✗ Failed to fetch"나 `CONNECT ✗`가 뜹니다:** 8766 포트에서 아무도 대기하지 않는다는 뜻입니다. `npx -y jevski-mcp`로 브리지를 띄우고(소스 체크아웃에서는 `./mcp.sh`, macOS에서는 `npx -y jevski-mcp@latest --install-daemon`으로 영구 설치) 패널에서 CONNECT를 다시 누르세요. `curl http://localhost:8766/health`로 확인할 수 있습니다.

**브리지는 도는데 "Failed to fetch"가 사라지지 않습니다:** 포트가 맞아야 합니다. 확장은 `http://localhost:8766`을 호출하고(`background.js`의 고정 `MCP_URL`) 브리지는 포트를 `JEV_PORT`에서 가져옵니다. 키도 맞아야 합니다: `background.js`의 `MCP_KEY`와 `JEVSKI_API_KEY`가 같아야 하고(기본값은 둘 다 `test-key-change-me`).

## 🔑 어떤 모델이든 사용

Jevski는 끝까지 오픈소스입니다. 키를 직접 가져오거나 Jevski Cloud에 맡기세요.

| | 내 키 가져오기 | Jevski Cloud |
|---|---|---|
| 필요한 것 | z.ai 키 + TypeSafe 키, **또는** Command Code 키 하나 | Jevski 키 하나 |
| 요청의 행선 | 브라우저에서 프로바이더로 곧장 | `relay.jevski.com` 경유. 프로바이더 키는 확장에 들어가지 않습니다 |
| 내는 돈 | 프로바이더에, 프로바이더 가격으로 | Jevski 구독료 |
| 확장 | 이 저장소, MIT | 같은 확장, 같은 저장소 |

내 키만 있으면 코어는 온전하고 빠진 기능이 없습니다. Jevski Cloud는 프로바이더 키 관리를 피하고 싶은 사람을 위한 쉬운 길이자 프로젝트가 유지되는 방법이기도 합니다. Jevski Cloud는 얼리 액세스 중:
[대기자 명단 등록](https://jevski.com/early-access/).

## 🧩 스킬

스킬은 사이트나 작업에 무엇이 필요한지 Jevski에게 알려주는 작고 선언적인 JSON 파일입니다. 스크립트도, 다운로드도 없습니다. 카탈로그는 확장에 함께 실려 오고, 모델에 도달하는 건 내장 스킬뿐입니다.

| 종류 | 스킬 |
|---|---|
| **핵심** | `mouse-control` · `keyboard` · `drag-drop` |
| **작업** | `drawing` · `form-filling` · `data-extraction` · `research` · `price-comparison` |
| **사이트** | `amazon` · `booking` · `excalidraw` · `google-docs` · `google-maps` · `google-search` · `google-sheets` · `oebb` · `wordpress` · `youtube` |

각 사이트 스킬은 읽기 쉬운 `SKILL.md`와 함께 [`skills/sites/<id>/`](../skills/sites)에 있습니다. 사이드 패널의 SKILLS 패널을 열면 현재 페이지에서 활성화된 스킬이 보이고, 고정하거나 끌 수 있습니다.

## 🛡 보안과 프라이버시

**통제권은 당신에게**

- **언제든 정지:** ■ STOP 버튼이 실행을 끝내고, 루프 자체도 멈춥니다. 작업 완료나 차단, 페이지 변화 없는 3연속 단계, 상태 진동, 같은 동작의 반복, 단계 상한에서 멈춥니다.
- **제한 페이지:** `chrome://`, Chrome 웹 스토어 등 내부 URL은 절대 건드리지 않습니다.
- **로그인과 캡차는 당신의 몫:** Jevski는 로그인 장벽과 캡차에서 멈춰 서고, 당신이 통과하면 이어서 갑니다.
- **모든 단계가 보입니다:** 초록 커서가 어디서 작동하는지 보여주고, 사이드 패널이 모든 동작을 출력합니다.

**브라우저 밖으로 나가는 것**

| 무엇을 | 어디로 | 언제 |
|---|---|---|
| 페이지 URL, 제목, 보이는 텍스트, 인터랙티브 요소의 태그/역할/라벨(링크는 URL 포함), 그리고 당신의 작업 | 당신이 고른 프로바이더: z.ai, Command Code, TypeSafe, 또는 `relay.jevski.com` | 판단 단계마다 |

이게 목록 전부입니다. 스크린샷도, 쿠키도, 방문 기록도 없습니다. 확장이 그런 권한을 요청하지 않으니까요(`sidePanel`, `activeTab`, `storage`, `scripting`, `tabs`, `tabGroups`, `alarms`). 열린 탭 목록은 사이드 패널의 탭 관리자와 로컬 MCP 브리지가 사용합니다. 텔레메트리도 애널리틱스도 없고, 키와 세션 로그는 당신 기기의 `chrome.storage.local`에 머뭅니다. 스킬 모듈은 네트워크 요청을 하지 않고, 모델에 보내지는 건 내장 스킬뿐입니다.

**MCP는 로컬에만:** 브리지는 `127.0.0.1:8766`에 바인드하고(`JEV_HOST`로 변경 가능) CORS 헤더를 보내지 않아 웹 페이지가 호출할 수 없으며, `/health`를 제외한 모든 엔드포인트가 베어러 키를 요구합니다. 기본 키는 `test-key-change-me`이고, `JEVSKI_API_KEY`로 바꿀 수 있습니다.

보안 문제를 찾으셨나요? 공개 이슈 대신 GitHub의 비공개 취약점 보고(**Security → Report a vulnerability**)를 사용해 주세요.

## 📊 Jevski 비교

| | Jevski | OpenAI Skydive |
|---|---|---|
| 오픈소스 | **예. MIT, 이 저장소** | 아니요 |
| 모델 | z.ai, Command Code, TypeSafe 또는 Jevski Cloud | OpenAI만 |
| 실행 환경 | Chrome 확장. Chrome이 도는 데스크톱 OS라면 무엇이든 | macOS 앱 |
| 가격 | 내 키면 무료. Jevski Cloud 구독은 선택 | ChatGPT Pro, 월 100달러부터 |

Jevski는 독립 프로젝트이며 OpenAI와 제휴나 승인 관계가 없습니다. 다른 제품 정보는 2026년 12월 기준입니다.

## ❓ 자주 묻는 질문

**OpenAI Skydive와 뭐가 다릅니까?**
Jevski는 Chrome 탭에 집중합니다. 사이드 패널에 작업을 입력하면 Jevski가 페이지의 링크, 버튼, 필드를 읽습니다. MCP 클라이언트를 연결할 수도 있습니다. Jevski는 MIT 라이선스 오픈소스입니다.

**Chrome 확장인가요, MCP 서버인가요?**
둘 다이고, 두뇌를 공유합니다. MV3 확장이 사이드 패널에서 브라우저 작업을 하고, `jev-mcp.js`는 의존성 없는 Node 브리지로 26개의 MCP 도구를 Claude Desktop, Cursor, Windsurf 등 MCP 클라이언트에 노출합니다. stdio 브리지는 포트 8766의 HTTP 서버를 대신 띄워 줍니다.

**API 키를 직접 준비해야 하나요?**
아니요. z.ai, Command Code, TypeSafe 키를 가져오거나 Jevski Cloud 키 하나만 쓰세요. 후자는 요청이 relay.jevski.com을 거쳐 가고 실제 프로바이더 키는 확장에 들어가지 않습니다.

**로그인과 캡차는 어떻게 처리하나요?**
멈춥니다. 자동 루프가 로그인 장벽이나 캡차를 만나면 당신이 끝내기를 기다립니다. 통과하면 새 스냅샷을 찍고 이어서 진행합니다. 캡차를 자동으로 풀지는 않습니다.

**자동 실행이 영원히 도는 일은 없나요?**
없습니다. 완료나 차단에서 멈추는 데 더해 루프에는 안전장치가 있습니다. 페이지 변화 없는 3연속 단계, 두 상태나 벗겨진 URL 사이의 진동, 반복되는 동일 동작, 최대 단계 수, 제한 페이지, 정지 버튼. 모든 단계가 로그에 남습니다.

**어떤 사이트를 다룰 수 있나요?**
Chrome에서 쓸 수 있는 페이지라면 무엇이든(`chrome://`과 웹 스토어의 제한 URL에는 안전장치 있음). Jevski는 하드코딩된 셀렉터 대신 안정적인 ID와 라벨로 요소를 읽고, 내장 플레이북이 흔한 흐름을 결정적으로, 즉 모델 호출 없이 처리합니다.

**무료인가요?**
확장과 브리지는 MIT 라이선스 오픈소스입니다. 직접 모드는 내 API 키로 동작합니다. 호스팅되는 Jevski Cloud 키가 유료 선택지입니다.

## 🤝 기여하기

- ⭐ **저장소에 스타를** 눌러 주세요. Jevski가 클릭 백 번을 아껴 줬다면, 다른 사람이 찾는 데도 도움이 됩니다
- 💬 **토론에 참여:** [GitHub Discussions](https://github.com/zaharenok/jevski/discussions)에서 아이디어, 질문, 자랑을
- 🐛 [이슈를 열 때는](https://github.com/zaharenok/jevski/issues)재현 절차와 Chrome 버전을 적어 주세요
- 🔀 **PR 환영합니다:** 순수 JavaScript, 빌드 없음. 먼저 테스트를 실행하세요:

```sh
node --test testing/*.test.js
```

사람과 코딩 에이전트를 위한 저장소 규칙은 [AGENTS.md](../AGENTS.md)에, "브라우저의 매 단계를 Jev 모델이 결정하게 하는" 휴대용 스킬은 [docs/agents/jev-decide.md](agents/jev-decide.md)에 있습니다.

## 📄 라이선스

[MIT](../LICENSE) © 2026 zaharenok

Jevski Cloud는 호스티드 서비스이며 이 저장소의 일부가 아닙니다.
