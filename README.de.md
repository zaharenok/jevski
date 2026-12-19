<div align="center">

<img src="docs/banner.svg" alt="jevski — der Open-Source-Browser-Agent für Chrome" width="880">

# jevski

**Der Open-Source-KI-Agent für Chrome. Geben Sie ihm eine Aufgabe und sehen Sie zu, wie der grüne Cursor sie erledigt.**

Ein Seitenpanel. Jede Website. Ihre Schlüssel oder unsere.

[Installation](#-installation) · [Was es kann](#-was-es-kann) · [Demo](#-in-aktion) · [MCP](#-mcp-bridge) · [Sicherheit](#-sicherheit-und-datenschutz)

[English](README.md) · [Русский](README.ru.md) · **Deutsch** · [中文](README.zh.md)

[![License: MIT](https://img.shields.io/badge/License-MIT-00330d?labelColor=0a0a0a&style=flat-square)](LICENSE)
[![MCP](https://img.shields.io/badge/MCP-26_tools-00330d?labelColor=0a0a0a&style=flat-square)](#-mcp-bridge)
[![Chrome](https://img.shields.io/badge/Chrome-extension-00330d?labelColor=0a0a0a&style=flat-square)](#-installation)
[![Node](https://img.shields.io/badge/node-18%2B-00330d?labelColor=0a0a0a&style=flat-square)](MCP_CONFIG.md)

</div>

---

## 🧠 Das Problem, das Jevski löst

Browser-Agenten verlangen von Ihnen, einer Blackbox zu vertrauen. Jevski ist genau andersherum gebaut:

| Ohne Jevski | Mit Jevski |
|---|---|
| Sie klicken auf jeder Website dieselben Filter, Formulare und Checkouts erneut durch | **Eine Aufgabe im Seitenpanel** — Jevski liest die Seite und erledigt Klicken, Tippen und Scrollen |
| Agenten, die aus Screenshots raten | **DOM-basiert** — Jevski liest echte Elemente, Beschriftungen und Links, und jeder Schritt steht im Protokoll |
| Sie fragen sich, worauf der Agent gerade geklickt hat | **Ein sichtbarer grüner Cursor** zeigt jeden Klick, Tastendruck und Scroll — stoppen Sie ihn jederzeit |
| Die Cloud eines einzigen Anbieters, das Modell eines einzigen Anbieters | **Ihre Schlüssel oder unsere** — z.ai, Command Code oder TypeSafe, oder ein einziger Jevski-Cloud-Schlüssel |
| Ein Werkzeug, das Sie nicht einsehen können | **MIT-lizenziert, null Abhängigkeiten** — der komplette Agent liegt in diesem Repository |

## ⚡ Was es kann

- **Auto-Modus** — Ziel vorgeben, und Jevski durchläuft Lesen → Entscheiden → Handeln → Prüfen, bis die Aufgabe erledigt ist.
- **Schritt-für-Schritt-Modus** — AUTO ausschalten und jede Aktion selbst freigeben.
- **Ein sichtbarer grüner Cursor** — erscheint auf der Seite und bewegt sich dorthin, wohin Jevski als Nächstes klickt oder tippt.
- **Pausiert bei Logins und Captchas** — Jevski wartet, bis Sie sich angemeldet oder das Captcha gelöst haben, und macht dann weiter. Captchas löst er nie.
- **Extrahiert Daten** — Namen, Preise und Links aus Listen, auch aus Einträgen, die erst beim Scrollen nachgeladen werden. Export als JSON.
- **18 eingebaute Skills** — Seiten- und Aufgabenwissen für Excalidraw, Google Search, Docs, Sheets und Maps, YouTube, Amazon, Booking, WordPress, ÖBB, dazu Zeichnen, Formulare, Recherche und Preisvergleich. Im SKILLS-Panel anheften oder deaktivieren.
- **26 MCP-Tools** — Chrome steuern aus Claude Desktop, Cursor, Windsurf, VS Code oder jedem beliebigen MCP-Client.
- **Nichts versteckt** — einfaches JavaScript, kein Build-Schritt, keine Telemetrie.

## 📦 Installation

**Über den Chrome Web Store** — demnächst verfügbar.

**Aus einer ZIP-Datei (30 Sekunden):**

1. Laden Sie die neueste `jevski-<version>.zip` von [Releases](https://github.com/zaharenok/jevski/releases/latest) herunter und entpacken Sie sie.
2. Öffnen Sie `chrome://extensions` und aktivieren Sie **Developer mode**.
3. Klicken Sie auf **Load unpacked** und wählen Sie den Ordner aus, der die `manifest.json` enthält.
4. Öffnen Sie das Jevski-Seitenpanel. Der Erststart-Leitfaden zeigt, wie Jevski funktioniert, wohin Seitendaten gehen und wie Sie ihn versorgen: mit eigenen Schlüsseln, einem Jevski-Schlüssel oder einem MCP-Client.

**Aus dem Quellcode:**

```sh
git clone https://github.com/zaharenok/jevski.git
cd jevski
```

Dann **Load unpacked** → den Ordner `jevski/` auswählen.

Die optionale MCP-Bridge braucht Node.js 18 oder neuer: `npx -y jevski-mcp`.

## ⏱ In Aktion

<img src="docs/demo.gif" alt="Jevski sammelt alle Artikeltitel aus einem News-Archiv ein: Das Seitenpanel zeigt die Aufgabe, während der grüne Cursor die Seite absucht" width="720">

<img src="docs/how-it-works.svg" alt="Die Jevski-Schleife: Seite lesen, nächste Aktion entscheiden, mit dem grünen Cursor handeln, prüfen, was sich geändert hat" width="880">

| Schritt | Was passiert |
|---|---|
| **01 Lesen** | Jevski findet die Links, Felder und Schaltflächen auf der Seite. |
| **02 Entscheiden** | Jevski wählt die nächste Aktion anhand Ihres Ziels. |
| **03 Handeln** | Der grüne Cursor zeigt Ihnen, wo Jevski klickt oder tippt. |
| **04 Prüfen** | Jevski prüft, was sich geändert hat, und stoppt, sobald die Aufgabe erledigt ist. |

Die Entscheidungen kommen von einem kleinen, schnellen Modell, das strukturierte Fragen beantwortet — *klicken, tippen, auswählen, scrollen, erledigt oder blockiert* —
zu echten Seitenelementen. Freitextantworten kommen von einem Chat-Modell. Keine Screenshots, kein Pixelraten.

## 🔌 MCP-Bridge

Geben Sie Ihrem KI-Client einen Browser, den er wirklich benutzen kann. Die Bridge läuft lokal und **ohne Laufzeitabhängigkeiten**.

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

Funktioniert mit Claude Desktop, Cursor, Windsurf, VS Code und jedem MCP-Client — siehe [MCP-Client einrichten](MCP_CONFIG.md).
Zwei Modi, eine Datei: `npx -y jevski-mcp` startet den HTTP-Server auf `:8766`; `--stdio` spricht MCP über stdin/stdout und bindet den Port für Sie.

### MCP-Tools (26)

| Tool | Beschreibung |
|------|-------------|
| `jev_list_tabs` | Alle offenen Chrome-Tabs auflisten |
| `jev_open_tab` | Eine URL in einem neuen Tab öffnen |
| `jev_switch_tab` | Zu einem Tab per ID wechseln |
| `jev_close_tab` | Einen Tab per ID schließen |
| `jev_unlock_tab` | Eine veraltete Tab-Sperre freigeben |
| `jev_get_snapshot` | DOM-Snapshot abrufen — interaktive Elemente mit Indizes, Rollen, Beschriftungen, `href`/`src` |
| `jev_execute` | Eine Aktion auf einem Tab ausführen: `click`, `fill`, `select` (benötigen einen Snapshot-Knoten) oder knotenloses `scroll`; außerdem `gesture`, `drag`, `slider`, `keys` |
| `jev_chat` | Ein Ziel an den Jevski-KI-Agenten senden (`auto: true` für die autonome Schleife, `async: true`, um sofort `{ jobId }` zurückzugeben) |
| `jev_job` | Status/Ergebnis eines asynchronen `jev_chat`-Laufs abfragen (`running`, `awaiting_auth`, `done`) |
| `jev_wait` | Auf die Bereitschaft der Seite warten (`load`, `selector` oder `text`) |
| `jev_find` | Elemente oder Text finden, die einer Teilzeichenfolge entsprechen (gibt `href`s zurück, ohne zu klicken) |
| `jev_status` | Selbstdiagnose der Erweiterung (Version, aktive Schlüssel/Anbieter als Wahrheitswerte, Tab-Sperre, laufende Sitzung) |
| `jev_scrape` | Strukturierte Daten per Aufgabe oder CSS-Selektoren extrahieren (z. B. alle YouTube-Kommentare sammeln); lädt nachgeladene Inhalte beim Scrollen mit |
| `jev_automate` | Eine mehrstufige Automatisierungssequenz ausführen (`open`, `snapshot`, `click`, `fill`, `select`, `scroll`, `chat`, `close`) |
| `jev_get_page_text` | Sichtbaren Text der aktuellen Seite abrufen (bis zu 6000 Zeichen) |
| `jev_get_elements` | Strukturierte Liste interaktiver Elemente mit Beschriftungen, Rollen und Kontext abrufen |
| `jev_find_element` | Das Element finden, das einer Absicht in natürlicher Sprache am besten entspricht |
| `jev_type_text` | Text in ein bestimmtes Element per Knoten-ID eingeben |
| `jev_click` | Ein Element per Knoten-ID anklicken |
| `jev_evaluate` | JavaScript auf der Seite ausführen und Ergebnis zurückgeben |
| `jev_wait_for` | Warten, bis ein Element erscheint, das einem CSS-Selektor entspricht (Legacy — bevorzugen Sie `jev_wait`) |
| `jev_multi_step` | Aktionen nacheinander auf einem Tab ausführen (`click`, `type`, `wait`, `scroll`, `open`, `evaluate`) |
| `jev_list_sessions` | Gespeicherte Automatisierungssitzungen auflisten |
| `jev_replay_session` | Eine gespeicherte Sitzung auf dem aktuellen Tab wiedergeben |
| `jev_delete_session` | Eine gespeicherte Sitzung löschen |
| `jev_segment_resolve` | Per Textsegment-Wahrscheinlichkeit auflösen, welches Element zu einem Ziel passt |

### Architektur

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

**Zwei Modi, eine Datei:**

| Modus | Befehl | Wer damit spricht |
|------|---------|-----------------|
| HTTP-Server | `npx -y jevski-mcp` (oder `node jev-mcp.js`) | Chrome-Erweiterung + HTTP/SSE-Clients auf `:8766` |
| MCP stdio | `npx -y jevski-mcp --stdio` (oder `node jev-mcp.js --stdio`) | Claude Desktop, Cursor usw. (stdin/stdout) |

Im `--stdio`-Modus bindet `jev-mcp.js` `:8766` automatisch, sodass ein vom Client gestarteter Prozess ohne weiteres Zutun in sich geschlossen ist. Besitzt bereits eine andere `jev-mcp.js`-Instanz (z. B. der Hintergrund-Daemon) `:8766`, leitet stdio Tool-Aufrufe per `POST /api/command` an sie weiter.

### HTTP-API

Alle Endpunkte außer `/health` verlangen `Authorization: Bearer <key>` oder `?key=<key>` (Standardschlüssel: `test-key-change-me`).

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

Beispiel:
```bash
curl -s http://localhost:8766/api/command \
  -H "Authorization: Bearer test-key-change-me" \
  -H "Content-Type: application/json" \
  -d '{"tool":"jev_list_tabs","args":{}}'
```

### SSE-Stream

Externe Agenten können den Live-Fortschritt abonnieren:
```bash
curl -N -H "Authorization: Bearer $API_KEY" http://localhost:8766/api/sse
# Events: {"type":"connected"}, {"id":N, "result":{"type":"step", ...}}, ...
```

### Umgebungsvariablen

| Variable | Standard | Beschreibung |
|----------|---------|-------------|
| `JEV_PORT` | `8766` | Port des HTTP-Servers |
| `JEV_HOST` | `127.0.0.1` | Bind-Adresse des HTTP-Servers. Mit `0.0.0.0` erreichen Sie die Bridge von anderen Rechnern in Ihrem Netzwerk — setzen Sie vorher ein starkes `JEVSKI_API_KEY`. |
| `JEVSKI_API_KEY` | `test-key-change-me` | API-Schlüssel für die HTTP-Endpunkte. Mehrere, kommagetrennte Schlüssel für die Rotation werden unterstützt. Erforderlich im Header `Authorization: Bearer <key>` oder als Query-Parameter `?key=<key>`. `/health` ist ausgenommen. |

### Fehlerbehebung

**„✗ Failed to fetch“ / `CONNECT ✗` neben `http://localhost:8766` im Seitenpanel** — auf Port 8766 lauscht nichts. Starten Sie die Bridge mit `npx -y jevski-mcp` (oder `./mcp.sh` aus einem Quellcode-Checkout; unter macOS installiert `npx -y jevski-mcp@latest --install-daemon` sie dauerhaft), und drücken Sie dann im Seitenpanel erneut CONNECT. Prüfen Sie mit `curl http://localhost:8766/health`.

**Die Bridge läuft, aber „Failed to fetch“ bleibt bestehen** — der Port muss übereinstimmen: Die Erweiterung ruft `http://localhost:8766` auf (fest kodiertes `MCP_URL` in `background.js`), die Bridge nimmt ihren Port aus `JEV_PORT`. Auch der Schlüssel muss übereinstimmen: `MCP_KEY` in `background.js` muss gleich `JEVSKI_API_KEY` sein (beide stehen standardmäßig auf `test-key-change-me`).

## 🔑 Jedes Modell

Jevski ist bis auf den Grund Open Source. Bringen Sie Ihre eigenen Schlüssel mit, oder lassen Sie sie Jevski Cloud verwalten.

| | Eigene Schlüssel | Jevski Cloud |
|---|---|---|
| Was Sie brauchen | Ein z.ai-Schlüssel + ein TypeSafe-Schlüssel, **oder** ein Command-Code-Schlüssel | Ein Jevski-Schlüssel |
| Wohin die Anfragen gehen | Direkt aus Ihrem Browser an den Anbieter | Über `relay.jevski.com` — Anbieter-Schlüssel gelangen nie in die Erweiterung |
| Was Sie zahlen | Den Anbieter, zu dessen Preisen | Ein Jevski-Abo |
| Die Erweiterung | Dieses Repository, MIT | Dieselbe Erweiterung, dasselbe Repository |

Der Kern ist mit eigenen Schlüsseln vollständig — nichts wird zurückgehalten. Jevski Cloud ist der bequeme Weg für alle, die keine
Anbieter-Schlüssel verwalten wollen, und so finanziert sich das Projekt. Jevski Cloud ist im Early Access:
[Tragen Sie sich in die Warteliste ein](https://jevski.com/early-access/).

## 🧩 Skills

Skills sind kleine, deklarative JSON-Dateien, die Jevski sagen, was eine Seite oder Aufgabe braucht. Keine Skripte, keine Downloads: Der Katalog
wird mit der Erweiterung ausgeliefert, und nur mitgelieferte Skills erreichen jemals das Modell.

| Typ | Skills |
|---|---|
| **Kern** | `mouse-control` · `keyboard` · `drag-drop` |
| **Aufgaben** | `drawing` · `form-filling` · `data-extraction` · `research` · `price-comparison` |
| **Seiten** | `amazon` · `booking` · `excalidraw` · `google-docs` · `google-maps` · `google-search` · `google-sheets` · `oebb` · `wordpress` · `youtube` |

Jeder Seiten-Skill liegt in [`skills/sites/<id>/`](skills/sites) neben einer lesbaren `SKILL.md`. Öffnen Sie das SKILLS-Panel im
Seitenpanel, um zu sehen, welche Skills auf der aktuellen Seite aktiv sind, sie anzuheften oder abzuschalten.

## 🛡 Sicherheit und Datenschutz

**Sie behalten die Kontrolle**

- **Jederzeit stoppen** — die Schaltfläche ■ STOP beendet den Lauf, und die Schleife stoppt auch von selbst: wenn die Aufgabe erledigt oder blockiert ist,
  nach drei Schritten ohne Seitenänderung, bei Zustandsschwanken, bei einer wiederholten identischen Aktion oder am Schrittlimit.
- **Gesperrte Seiten** — `chrome://`, der Chrome Web Store und andere interne URLs werden nie berührt.
- **Logins und Captchas bleiben bei Ihnen** — Jevski pausiert an Login-Hürden und Captcha-Abfragen und macht weiter, sobald Sie durch sind.
- **Jeder Schritt ist sichtbar** — der grüne Cursor zeigt, wo Jevski agiert; das Seitenpanel protokolliert jede Aktion.

**Was Ihren Browser verlässt**

| Was | Wohin | Wann |
|---|---|---|
| Seiten-URL, Titel, sichtbarer Text, Tag/Rolle/Beschriftung interaktiver Elemente (Links einschließlich ihrer URL) und Ihre Aufgabe | An den von Ihnen gewählten Anbieter — z.ai, Command Code, TypeSafe — oder `relay.jevski.com` | Bei jedem Entscheidungsschritt |

Das ist die komplette Liste. Keine Screenshots, keine Cookies, kein Browserverlauf — die Erweiterung fragt diese Berechtigungen nicht an
(`sidePanel`, `activeTab`, `storage`, `scripting`, `tabs`, `tabGroups`, `alarms`). Die Liste Ihrer offenen Tabs wird vom
Tab-Manager des Seitenpanels und von der lokalen MCP-Bridge verwendet. Es gibt keine Telemetrie und kein Tracking; Schlüssel und Sitzungsprotokolle bleiben in `chrome.storage.local`
auf Ihrem Rechner. Die Skill-Module stellen keine Netzwerkanfragen, und an das Modell werden ausschließlich mitgelieferte eingebaute Skills gesendet.

**MCP bleibt lokal** — die Bridge bindet an `127.0.0.1:8766` (mit `JEV_HOST` überschreibbar), sendet keine CORS-Header, sodass Webseiten sie nicht
aufrufen können, und jeder Endpunkt außer `/health` verlangt einen Bearer-Schlüssel. Der Standardschlüssel ist `test-key-change-me`; setzen Sie Ihren eigenen mit
`JEVSKI_API_KEY`.

Ein Sicherheitsproblem gefunden? Bitte nutzen Sie die private Schwachstellenmeldung von GitHub (**Security → Report a vulnerability**) statt
eines öffentlichen Issues.

## 📊 Jevski im Vergleich

| | Jevski | OpenAI Skydive |
|---|---|---|
| Open Source | **Ja — MIT, dieses Repository** | Nein |
| Modelle | z.ai, Command Code, TypeSafe oder Jevski Cloud | Nur OpenAI |
| Wo es läuft | Als Chrome-Erweiterung — jedes Desktop-Betriebssystem, auf dem Chrome läuft | macOS-App |
| Preis | Kostenlos mit eigenen Schlüsseln; optionales Jevski-Cloud-Abo | ChatGPT Pro, ab 100 $ pro Monat |

Jevski ist ein unabhängiges Projekt, das weder mit OpenAI verbunden ist noch von OpenAI unterstützt wird. Angaben zu anderen Produkten Stand Dezember 2026.

## ❓ FAQ

**Worin unterscheidet sich Jevski von OpenAI Skydive?**
Jevski konzentriert sich auf Chrome-Tabs. Sie tippen eine Aufgabe ins Seitenpanel, und Jevski liest die Links, Schaltflächen und Felder der Seite. Zusätzlich können Sie einen MCP-Client anbinden. Jevski ist Open Source unter der MIT-Lizenz.

**Chrome-Erweiterung oder MCP-Server?**
Beides — und beide teilen sich dasselbe Gehirn. Die MV3-Erweiterung erledigt die Browserarbeit aus ihrem Seitenpanel. `jev-mcp.js` ist eine Node-Bridge ohne Abhängigkeiten, die 26 MCP-Tools für Claude Desktop, Cursor, Windsurf oder jeden MCP-Client bereitstellt. Die stdio-Bridge startet den HTTP-Server für Sie auf Port 8766.

**Brauche ich eigene API-Schlüssel?**
Nein. Bringen Sie Schlüssel für z.ai, Command Code oder TypeSafe mit — oder nutzen Sie einen einzigen Jevski-Cloud-Schlüssel: Anfragen laufen dann über relay.jevski.com, und echte Anbieter-Schlüssel gelangen nie in die Erweiterung.

**Wie geht Jevski mit Logins und Captchas um?**
Jevski pausiert. Wenn die Auto-Schleife auf eine Login-Hürde oder eine Captcha-Abfrage stößt, wartet Jevski, bis Sie fertig sind. Danach nimmt Jevski einen frischen Snapshot und macht weiter. Captchas löst Jevski nicht automatisch.

**Kann ein Auto-Lauf endlos laufen?**
Nein. Jevski stoppt bei erledigt oder blockiert, und die Schleife hat Schutzmechanismen: drei aufeinanderfolgende Schritte ohne Seitenänderung, Schwanken zwischen zwei Zuständen oder nackten URLs, wiederholte identische Aktionen, eine maximale Schrittzahl, gesperrte Seiten und die Stopptaste. Jeder Schritt steht im Protokoll.

**Welche Seiten kann Jevski bedienen?**
Jede Seite, die Sie in Chrome benutzen können, mit Schutz für gesperrte chrome://- und Web-Store-URLs. Jevski liest Elemente anhand stabiler IDs und Beschriftungen statt fest kodierter Selektoren, und eingebaute Spielpläne machen häufige Abläufe deterministisch und ohne LLM.

**Ist Jevski kostenlos?**
Erweiterung und Bridge sind MIT-lizenziertes Open Source. Der direkte Modus funktioniert mit Ihren eigenen API-Schlüsseln. Der gehostete Jevski-Cloud-Schlüssel ist die kostenpflichtige Option.

## 🤝 Mitmachen

- ⭐ **Vergeben Sie einen Stern für dieses Repository**, wenn Jevski Ihnen hundert Klicks erspart hat — so finden es andere leichter
- 💬 **Machen Sie bei der Diskussion mit** — [GitHub Discussions](https://github.com/zaharenok/jevski/discussions) für Ideen, Fragen und Vorführungen
- 🐛 [Eröffnen Sie ein Issue](https://github.com/zaharenok/jevski/issues) mit den Schritten zum Reproduzieren und Ihrer Chrome-Version
- 🔀 **PRs willkommen** — einfaches JavaScript, kein Build-Schritt. Führen Sie vorher die Tests aus:

```sh
node --test testing/*.test.js
```

Die Konventionen des Repositorys für Menschen und Coding-Agenten stehen in [AGENTS.md](AGENTS.md); ein portabler Skill „das Jev-Modell entscheidet jeden
Browserschritt“ liegt in [docs/agents/jev-decide.md](docs/agents/jev-decide.md).

## 📄 Lizenz

[MIT](LICENSE) © 2026 zaharenok

Jevski Cloud ist ein gehosteter Dienst und nicht Teil dieses Repositorys.
