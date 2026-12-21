<div align="center">

<img src="banner.svg" alt="jevski: Chrome 用のオープンソース・ブラウザエージェント" width="880">

# jevski

**ブラウザを自在に操る、オープンソースの Skydive 代替。**

macOS、Windows、Linux の Chrome の中で動きます(EU・英国を含め世界中で利用可能)。DOM を優先する速さ、2x2 のビジュアルグラウンディング、音声操作、Ollama や BYOK、そして 27 個の MCP ツール。

[インストール](#-インストール) · [主な機能](#-主な機能) · [デモ](#-動作デモ) · [MCP](#-mcp-ブリッジ) · [安全性](#-安全性とプライバシー)

[English](../README.md) · [Русский](README.ru.md) · [Deutsch](README.de.md) · [中文](README.zh.md) · [Español](README.es.md) · [Français](README.fr.md) · **日本語** · [Português](README.pt-BR.md) · [한국어](README.ko.md)

[![License: MIT](https://img.shields.io/badge/License-MIT-00330d?labelColor=0a0a0a&style=flat-square)](../LICENSE)
[![MCP](https://img.shields.io/badge/MCP-27_tools-00330d?labelColor=0a0a0a&style=flat-square)](#-mcp-ブリッジ)
[![Chrome](https://img.shields.io/badge/Chrome-extension-00330d?labelColor=0a0a0a&style=flat-square)](#-インストール)
[![Node](https://img.shields.io/badge/node-18%2B-00330d?labelColor=0a0a0a&style=flat-square)](MCP_CONFIG.md)

</div>

---

## 🧠 Jevski が違うところ

| Jevski なし | Jevski あり |
|---|---|
| 同じサイトで毎回、同じフィルターやフォーム、購入操作をやり直す | Chrome のサイドパネルにタスクを 1 つ渡せば、クリックも入力もスクロールも Jevski に任せられる |
| デスクトップ映像のピクセルを推測するエージェント | 本物の DOM 要素・ラベル・リンクをまず読み、canvas やアイコンのときだけ 2x2 のビジュアルグラウンディングに頼る |
| エージェントが何をクリックしたか分からない | 緑のカーソルがクリック・入力・スクロールのすべてを可視化。Esc を 2 回押せばどこからでも停止できる |
| 特定ベンダーのクラウド、特定のモデル、macOS 限定や地域制限 | 自分のキーを持込可(z.ai、OpenCode Go、Command Code、TypeSafe)。Ollama でローカル実行も、Jevski キーも選べる |
| OS 全体に管理者権限を要求するクローズドなバイナリ | MIT ライセンスの Chrome 拡張(MV3)。依存ゼロで、ブラウザの外には何も触らない |

## ⚡ 主な機能

- **オートモード:** 目標を渡すと、読む → 決める → 動く → 確認のサイクルをタスク完了まで回し、ページが変わったことを確認してから「完了」を報告します。
- **ガイド(Dry-Run)モード:** 次の要素をクリックせずに緑で示します。大事なタブでも常に自分がコントロールできます。
- **Esc x2 の緊急停止:** ページでもサイドパネルでも、Esc を 2 回押せば即座に停止します。
- **1 クリックで保存したワークフロー:** 完了した実行はショートカットチップとして保存し、名前や音声で再実行できます。
- **ログインと CAPTCHA で一時停止:** ログインや認証をあなたが終えるのを待ってから再開します。CAPTCHA の突破は一切試みません。
- **データ抽出:** リストから名前・価格・リンクを取得(遅延読み込みのページも対応)し、きれいな JSON で書き出します。
- **18 個の内蔵スキル:** Excalidraw、Google 検索、Docs、Sheets、Maps、YouTube、Amazon、Booking、WordPress、ÖBB 向けのサイト知識に加え、お絵かき、フォーム入力、リサーチ、価格比較を内蔵。
- **27 個の MCP ツール:** ログイン済みの Chrome を Claude Desktop、Claude Code、Cursor、Windsurf、VS Code、Codex から動かせます(`npx -y jevski-mcp`)。
- **素の JavaScript:** ビルド不要、バンドラ不要、テレメトリなし。

## 📦 インストール

**Chrome ウェブストアから(推奨):**
[Chrome ウェブストアから Jevski をインストール](https://chromewebstore.google.com/detail/jevski/hddikpbagbnnfkkhhiebejbkfoocgpej)

**ZIP から(手動・開発者向け):**

1. [Releases](https://github.com/zaharenok/jevski/releases/latest) から `jevski-<version>.zip` をダウンロードして展開します。
2. `chrome://extensions` を開き、**デベロッパーモード**を有効にします。
3. **Load unpacked** をクリックし、`manifest.json` があるフォルダを選択します。
4. Jevski のサイドパネルを開きます。初回ガイドが、自分のキー・Ollama・Jevski キー・MCP クライアントの接続手順を案内します。

**ソースから:**

```sh
git clone https://github.com/zaharenok/jevski.git
cd jevski
```

その後 **Load unpacked** → `jevski/` フォルダを選択します。

オプションの MCP ブリッジには Node.js 18 以上が必要です: `npx -y jevski-mcp`。

## ⏱ 動作デモ

<img src="demo.gif" alt="Jevski がニュースアーカイブから記事タイトルを収集する様子:サイドパネルにタスクが表示され、緑のカーソルがページを走査します" width="720">

<img src="how-it-works.svg" alt="Jevski のループ:ページを読み、次の操作を決め、緑のカーソルで実行し、変化を確認する" width="880">

| ステップ | 何が起きるか |
|---|---|
| **01 読む** | Jevski がページ上のリンク・フィールド・ボタンを見つけます。 |
| **02 決める** | 目標に基づいて次の操作を選びます。 |
| **03 動く** | 緑のカーソルが、どこをクリックし、どこに入力するかを示します。 |
| **04 確認する** | 何が変わったかを確認し、タスク完了で止まります。 |

判断は、小さくて速いモデルがページの実要素の上で構造化された質問(クリック、入力、選択、スクロール、完了、ブロック)に答える形で行われます。自由文の回答はチャットモデルが担当します。スクリーンショットは使わず、ピクセルの推測もしません。

## 🔌 MCP ブリッジ

AI クライアントに、実際に使えるブラウザを渡しましょう。ブリッジはローカルで動き、**実行時依存はゼロ**です。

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

Claude Desktop、Cursor、Windsurf、VS Code など任意の MCP クライアントで動きます。設定は [MCP_CONFIG.md](MCP_CONFIG.md) を見てください。
1 つのファイルに 2 つのモード: `npx -y jevski-mcp` で HTTP サーバーがポート 8766 で起動し、`--stdio` だと stdin/stdout で MCP を話し、ポートも自動で確保します。

### MCP ツール(26)

| ツール | 説明 |
|------|-------------|
| `jev_list_tabs` | 開いている Chrome のタブを一覧表示 |
| `jev_open_tab` | URL を新しいタブで開く |
| `jev_switch_tab` | ID を指定してタブにフォーカスを移す |
| `jev_close_tab` | ID を指定してタブを閉じる |
| `jev_unlock_tab` | 残ったタブロックを解放する |
| `jev_get_snapshot` | DOM スナップショットを取得(インタラクティブ要素のインデックス、ロール、ラベル、`href`/`src` 付き) |
| `jev_execute` | タブに対して操作を実行: `click`、`fill`、`select`(スナップショットのノードが必要)、ノード不要の `scroll`。ほかに `gesture`、`drag`、`slider`、`keys` |
| `jev_chat` | Jevski の AI エージェントに目標を送る(`auto: true` で自動ループ、`async: true` で即座に `{ jobId }` を返す) |
| `jev_job` | 非同期 `jev_chat` 実行の状態・結果をポーリング(`running`、`awaiting_auth`、`done`) |
| `jev_wait` | ページの準備完了を待つ(`load`、`selector`、`text`) |
| `jev_find` | 部分文字列に一致する要素やテキストを検索(クリックせずに `href` を返す) |
| `jev_status` | 拡張機能の自己診断(バージョン、有効なキー/プロバイダ、タブロック、実行中セッション) |
| `jev_scrape` | タスクや CSS セレクタで構造化データを抽出(例: YouTube のコメント全収集)。スクロールで遅延コンテンツも読み込む |
| `jev_automate` | 複数ステップの自動化シーケンスを実行(`open`、`snapshot`、`click`、`fill`、`select`、`scroll`、`chat`、`close`) |
| `jev_get_page_text` | 現在のページの表示テキストを取得(最大 6000 文字) |
| `jev_get_elements` | インタラクティブ要素のラベル・ロール・文脈を構造化して取得 |
| `jev_find_element` | 自然言語の意図に最も合う要素を見つける |
| `jev_type_text` | ノード ID を指定してテキストを入力 |
| `jev_click` | ノード ID を指定してクリック |
| `jev_evaluate` | ページ上で JavaScript を実行し結果を返す |
| `jev_wait_for` | CSS セレクタに一致する要素が出現するのを待つ(旧方式。`jev_wait` 推奨) |
| `jev_multi_step` | 1 つのタブに操作を順に実行(`click`、`type`、`wait`、`scroll`、`open`、`evaluate`) |
| `jev_list_sessions` | 保存済み自動化セッションを一覧表示 |
| `jev_replay_session` | 保存済みセッションを現在のタブで再生 |
| `jev_delete_session` | 保存済みセッションを削除 |
| `jev_segment_resolve` | テキストセグメントの確率で、目標に合う要素を特定 |

### アーキテクチャ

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

**1 つのファイルに 2 つのモード:**

| モード | コマンド | 誰が接続するか |
|------|---------|----------------|
| HTTP サーバー | `npx -y jevski-mcp`(または `node jev-mcp.js`) | Chrome 拡張 + `:8766` の HTTP/SSE クライアント |
| MCP stdio | `npx -y jevski-mcp --stdio`(または `node jev-mcp.js --stdio`) | Claude Desktop、Cursor など(stdin/stdout) |

`--stdio` モードでは `jev-mcp.js` が自動で `:8766` を確保するので、クライアントが起動したプロセス単体で完結します。別の `jev-mcp.js`(バックグラウンドのデーモンなど)がすでに `:8766` を持っている場合は、stdio はツール呼び出しを `POST /api/command` で転送します。

### HTTP API

`/health` 以外のすべてのエンドポイントは `Authorization: Bearer <キー>` か `?key=<キー>` を要求します(既定のキー: `test-key-change-me`)。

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

例:

```bash
curl -s http://localhost:8766/api/command \
  -H "Authorization: Bearer test-key-change-me" \
  -H "Content-Type: application/json" \
  -d '{"tool":"jev_list_tabs","args":{}}'
```

### SSE ストリーム

外部エージェントは進行状況をライブで購読できます:

```bash
curl -N -H "Authorization: Bearer $API_KEY" http://localhost:8766/api/sse
# Events: {"type":"connected"}, {"id":N, "result":{"type":"step", ...}}, ...
```

### 環境変数

| 変数 | 既定値 | 説明 |
|----------|---------|-------------|
| `JEV_PORT` | `8766` | HTTP サーバーのポート |
| `JEV_HOST` | `127.0.0.1` | HTTP サーバーのバインドアドレス。ネットワーク上の他マシンからブリッジに届かせたい場合は `0.0.0.0` を使います。その前に強固な `JEVSKI_API_KEY` を設定してください。 |
| `JEVSKI_API_KEY` | `test-key-change-me` | HTTP エンドポイントの API キー。カンマ区切りで複数キーを指定でき、ローテーションに使えます。`Authorization: Bearer <キー>` ヘッダーか `?key=<キー>` クエリで渡します。`/health` は除外。 |

### トラブルシューティング

**サイドパネルの `http://localhost:8766` の横に「✗ Failed to fetch」や `CONNECT ✗` が出る:** ポート 8766 で何も待ち受けていません。`npx -y jevski-mcp` でブリッジを起動してください(ソースからは `./mcp.sh`。macOS では `npx -y jevski-mcp@latest --install-daemon` で永続的にインストールできます)。その後、サイドパネルで CONNECT をもう一度押します。`curl http://localhost:8766/health` で確認できます。

**ブリッジは動いているのに「Failed to fetch」が消えない:** ポートを合わせる必要があります。拡張機能は `http://localhost:8766` を呼び(`background.js` に固定の `MCP_URL`)、ブリッジのポートは `JEV_PORT` から取ります。キーも一致が必要です: `background.js` の `MCP_KEY` と `JEVSKI_API_KEY` は等しくしてください(既定はどちらも `test-key-change-me`)。

## 🔑 どのモデルでも使える

Jevski はどこまでもオープンソースです。自分のキーを持ち込むことも、Jevski Cloud に預けることもできます。

| | 自分のキー | Jevski Cloud |
|---|---|---|
| 必要なもの | z.ai キー + TypeSafe キー、**または** Command Code キー 1 本 | Jevski キー 1 本 |
| リクエストの行き先 | ブラウザからプロバイダへ直行 | `relay.jevski.com` 経由。プロバイダのキーが拡張に入ることはありません |
| 支払い先 | プロバイダの価格でプロバイダに | Jevski のサブスクリプション |
| 拡張機能 | このリポジトリ、MIT | 同じ拡張、同じリポジトリ |

自分のキーがあればコアは完全で、隠された機能はありません。Jevski Cloud はプロバイダのキー管理をしたくない人向けの簡単な道で、プロジェクトの運営費にもなります。Jevski Cloud はアーリーアクセス中:
[ウェイトリストに登録](https://jevski.com/early-access/)。

## 🧩 スキル

スキルは、サイトやタスクに何が必要かを Jevski に伝える小さな宣言的 JSON ファイルです。スクリプトもダウンロードもなし。カタログは拡張に同梱され、モデルに届くのは同梱スキルだけです。

| 種類 | スキル |
|---|---|
| **コア** | `mouse-control` · `keyboard` · `drag-drop` |
| **タスク** | `drawing` · `form-filling` · `data-extraction` · `research` · `price-comparison` |
| **サイト** | `amazon` · `booking` · `excalidraw` · `google-docs` · `google-maps` · `google-search` · `google-sheets` · `oebb` · `wordpress` · `youtube` |

各サイトスキルは読める `SKILL.md` と一緒に [`skills/sites/<id>/`](../skills/sites) にあります。サイドパネルの SKILLS パネルを開くと、現在のページで有効なスキルが見え、ピン留めやオフもできます。

## 🛡 安全性とプライバシー

**操作権はあなたの手元に**

- **いつでも停止:** ■ STOP ボタンで実行を終了でき、ループ自身も止まります。タスクの完了やブロック、ページ変化のない 3 ステップ連続、状態の振動、同一操作の反復、ステップ上限で止まります。
- **制限ページ:** `chrome://`、Chrome ウェブストアなど内部 URL には一切触れません。
- **ログインも CAPTCHA もあなたのもの:** Jevski はログイン画面や CAPTCHA で一時停止し、あなたが通過したら再開します。
- **全ステップが見える:** 緑のカーソルが動作位置を示し、サイドパネルがすべての操作を出力します。

**ブラウザから出ていくもの**

| 何を | どこへ | いつ |
|---|---|---|
| ページ URL、タイトル、表示テキスト、インタラクティブ要素のタグ/ロール/ラベル(リンクは URL 込み)、そしてあなたのタスク | 選んだプロバイダ: z.ai、Command Code、TypeSafe、または `relay.jevski.com` | 判断ステップごと |

これが全リストです。スクリーンショットも Cookie も閲覧履歴も送りません。拡張がその権限を要求しないからです(`sidePanel`、`activeTab`、`storage`、`scripting`、`tabs`、`tabGroups`、`alarms`)。開いているタブの一覧は、サイドパネルのタブマネージャとローカルの MCP ブリッジが使います。テレメトリもアナリティクスもなく、キーとセッションログは手元の `chrome.storage.local` に留まります。スキルモジュールはネットワーク要求をせず、モデルに送られるのは同梱の内蔵スキルだけです。

**MCP はローカルに留まる:** ブリッジは `127.0.0.1:8766` で待ち受け(`JEV_HOST` で変更可)、CORS ヘッダーを送らないので Web ページからは呼べず、`/health` 以外の全エンドポイントがベアラーキーを要求します。既定のキーは `test-key-change-me` で、`JEVSKI_API_KEY` で自分のキーに変えられます。

脆弱性を見つけたら、公開 issue ではなく GitHub の非公開脆弱性報告(**Security → Report a vulnerability**)を使ってください。

## 📊 他ツールとの比較

| | Jevski | OpenAI Skydive |
|---|---|---|
| オープンソース | **はい。MIT、このリポジトリ** | いいえ |
| モデル | z.ai、Command Code、TypeSafe、または Jevski Cloud | OpenAI のみ |
| 動く場所 | Chrome 拡張。Chrome が動くデスクトップ OS なら何でも | macOS アプリ |
| 価格 | 自分のキーなら無料。Jevski Cloud サブスクは任意 | ChatGPT Pro、月 100 ドルから |

Jevski は独立したプロジェクトで、OpenAI と提携や承認の関係はありません。他製品の情報は 2026 年 12 月時点のものです。

## ❓ FAQ

**OpenAI Skydive とは何が違いますか?**
Jevski は Chrome のタブに特化しています。サイドパネルにタスクを入力すると、Jevski がページのリンク・ボタン・フィールドを読みます。MCP クライアントの接続もできます。MIT ライセンスのオープンソースです。

**Chrome 拡張? MCP サーバー?**
両方で、頭脳は共有です。MV3 拡張がサイドパネルからブラウザ作業を行い、`jev-mcp.js` は依存ゼロの Node ブリッジとして 26 個の MCP ツールを Claude Desktop、Cursor、Windsurf などの MCP クライアントに公開します。stdio ブリッジはポート 8766 の HTTP サーバーを自動で起動します。

**自分の API キーが必要?**
いいえ。z.ai、Command Code、TypeSafe のキーを持ち込むことも、Jevski Cloud のキー 1 本に絞ることもできます。後者はリクエストが relay.jevski.com 経由になり、プロバイダの実キーは拡張に入りません。

**ログインや CAPTCHA はどう扱う?**
一時停止します。オートループがログイン壁や CAPTCHA に当たると、あなたが終えるのを待ち、通過したら新しいスナップショットを取って再開します。CAPTCHA を自動で解くことはしません。

**オート実行が永遠に回り続けることは?**
ありません。完了かブロックで止まるのに加え、ループにはガードがあります: ページ変化のない 3 ステップ連続、2 状態や素 URL 間の振動、同一操作の反復、最大ステップ数、制限ページ、停止ボタン。全ステップがログに出ます。

**どのサイトを操れる?**
Chrome で使えるページなら何でもです(`chrome://` やウェブストアの制限 URL にはガードあり)。Jevski は固定セレクタではなく安定した ID とラベルで要素を読み、内蔵プレイブックがよくあるフローを決定的に、つまりモデル呼び出しなしで処理します。

**無料?**
拡張とブリッジは MIT のオープンソースです。ダイレクトモードは自分の API キーで動きます。ホストされた Jevski Cloud キーが有料の選択肢です。

## 🤝 開発に参加

- ⭐ **リポジトリにスターを**。Jevski が 100 クリック節約してくれたら、他の人が見つけやすくもなります
- 💬 **議論に参加:** [GitHub Discussions](https://github.com/zaharenok/jevski/discussions) でアイデア、質問、実演を
- 🐛 [Issue を立てる](https://github.com/zaharenok/jevski/issues)ときは再現手順と Chrome のバージョンを添えて
- 🔀 **PR 歓迎:** 素の JavaScript、ビルドなし。まずテストを実行してください:

```sh
node --test testing/*.test.js
```

リポジトリの規約(人間とコーディングエージェント両方向け)は [AGENTS.md](../AGENTS.md) に。「ブラウザの各ステップを Jev モデルに決めさせる」持ち運び可能なスキルは [docs/agents/jev-decide.md](agents/jev-decide.md) にあります。

## 📄 ライセンス

[MIT](../LICENSE) © 2026 zaharenok

Jevski Cloud はホスト型サービスで、このリポジトリの一部ではありません。
