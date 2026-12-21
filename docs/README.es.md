<div align="center">

<img src="banner.svg" alt="jevski: el agente de navegador open source para Chrome" width="880">

# jevski

**La alternativa a Skydive para controlar tu navegador: open source y sin cadenas.**

Dentro de Chrome, en macOS, Windows y Linux (funciona en la UE, el Reino Unido y el resto del mundo). Lectura del DOM primero, anclaje visual 2x2, voz, Ollama o tu propia clave, y 27 herramientas MCP.

[Instalación](#-instalación) · [Funciones](#-funciones) · [Demo](#-míralo-en-acción) · [MCP](#-puente-mcp) · [Seguridad](#-seguridad-y-privacidad)

[English](../README.md) · **Español** · [Русский](README.ru.md) · [Deutsch](README.de.md) · [中文](README.zh.md) · [Français](README.fr.md) · [日本語](README.ja.md) · [Português](README.pt-BR.md) · [한국어](README.ko.md)

[![License: MIT](https://img.shields.io/badge/License-MIT-00330d?labelColor=0a0a0a&style=flat-square)](../LICENSE)
[![MCP](https://img.shields.io/badge/MCP-27_tools-00330d?labelColor=0a0a0a&style=flat-square)](#-puente-mcp)
[![Chrome](https://img.shields.io/badge/Chrome-extension-00330d?labelColor=0a0a0a&style=flat-square)](#-instalación)
[![Node](https://img.shields.io/badge/node-18%2B-00330d?labelColor=0a0a0a&style=flat-square)](MCP_CONFIG.md)

</div>

---

## 🧠 Qué hace Jevski de forma diferente

| Sin Jevski | Con Jevski |
|---|---|
| Vuelves a pulsar los mismos filtros, formularios y pagos en cada sitio | Da una tarea en el panel lateral de Chrome y deja que Jevski se encargue de pulsar, escribir y hacer scroll |
| Agentes que adivinan píxeles desde el video del escritorio | Lee primero elementos, etiquetas y enlaces reales del DOM, y recurre al anclaje visual 2x2 solo en canvas o iconos |
| No sabes qué pulsó el agente | Un cursor verde visible marca cada clic, tecla y scroll; pulsa Escape dos veces en cualquier momento para detenerlo |
| La nube de un solo proveedor, un solo modelo, solo macOS o bloqueado por región | Trae tu propia clave (z.ai, OpenCode Go, Command Code, TypeSafe), ejecuta en local con Ollama o usa una clave de Jevski |
| Binario cerrado con permisos de administrador sobre todo el sistema | Extensión Chrome MV3 con licencia MIT, cero dependencias y sin acceso fuera de tu navegador |

## ⚡ Funciones

- **Modo automático:** das un objetivo y Jevski repite el ciclo de leer, decidir, actuar y comprobar hasta completar la tarea, verificando que la página cambió antes de darla por terminada.
- **Modo Guía (Dry-Run):** señala el siguiente elemento en verde sin pulsarlo, para que conserves el control en pestañas delicadas.
- **Interruptor de emergencia Esc x2:** pulsa Escape dos veces, en la página o en el panel lateral, y todo se detiene al instante.
- **Flujos guardados a 1 clic:** guarda cualquier ejecución completada como un chip de acceso directo y relánzala por nombre o por voz.
- **Se pausa ante logins y captchas:** espera a que inicies sesión o pases la verificación y continúa después. Nunca intenta saltarse un captcha.
- **Extracción de datos:** saca nombres, precios y enlaces de listas (también de páginas con carga diferida) y exporta JSON limpio.
- **18 habilidades integradas:** conocimiento de sitios para Excalidraw, Google Search, Docs, Sheets, Maps, YouTube, Amazon, Booking, WordPress y ÖBB, más dibujo, formularios, investigación y comparación de precios.
- **27 herramientas MCP:** maneja tu Chrome con la sesión abierta desde Claude Desktop, Claude Code, Cursor, Windsurf, VS Code o Codex (`npx -y jevski-mcp`).
- **JavaScript puro:** sin proceso de build, sin bundler, sin telemetría.

## 📦 Instalación

**Desde la Chrome Web Store (recomendado):**
[Instala Jevski desde la Chrome Web Store](https://chromewebstore.google.com/detail/jevski/hddikpbagbnnfkkhhiebejbkfoocgpej)

**Desde un ZIP (instalación manual / desarrollador):**

1. Descarga `jevski-<version>.zip` desde [Releases](https://github.com/zaharenok/jevski/releases/latest) y descomprímelo.
2. Abre `chrome://extensions` y activa el **modo de desarrollador**.
3. Pulsa **Load unpacked** y selecciona la carpeta que contiene `manifest.json`.
4. Abre el panel lateral de Jevski. La guía de primer uso te acompaña para conectar tu propia clave, Ollama, una clave de Jevski o un cliente MCP.

**Desde el código fuente:**

```sh
git clone https://github.com/zaharenok/jevski.git
cd jevski
```

Luego **Load unpacked** → selecciona la carpeta `jevski/`.

El puente MCP opcional necesita Node.js 18 o superior: `npx -y jevski-mcp`.

## ⏱ Míralo en acción

<img src="demo.gif" alt="Jevski recoge todos los títulos de artículos de un archivo de noticias: el panel lateral muestra la tarea mientras el cursor verde recorre la página" width="720">

<img src="how-it-works.svg" alt="El ciclo de Jevski: leer la página, decidir la siguiente acción, actuar con el cursor verde, comprobar qué cambió" width="880">

| Paso | Qué ocurre |
|---|---|
| **01 Leer** | Jevski encuentra los enlaces, campos y botones de la página. |
| **02 Decidir** | Elige la siguiente acción según tu objetivo. |
| **03 Actuar** | El cursor verde te muestra dónde hace clic o escribe. |
| **04 Comprobar** | Comprueba qué cambió y se detiene cuando la tarea está completa. |

Las decisiones las toma un modelo pequeño y rápido que responde preguntas estructuradas (pulsar, escribir, seleccionar, hacer scroll, terminar o bloqueado) sobre los elementos reales de la página. Las respuestas en texto libre vienen de un modelo de chat. Sin capturas de pantalla, sin adivinar píxeles.

## 🔌 Puente MCP

Dale a tu cliente de IA un navegador que de verdad puede usar. El puente corre en tu máquina con **cero dependencias en tiempo de ejecución**.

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

Funciona con Claude Desktop, Cursor, Windsurf, VS Code y cualquier cliente MCP; la configuración está en [MCP_CONFIG.md](MCP_CONFIG.md).
Dos modos, un solo archivo: `npx -y jevski-mcp` arranca el servidor HTTP en el puerto 8766; `--stdio` habla MCP por stdin/stdout y además reserva el puerto por ti.

### Herramientas MCP (26)

| Herramienta | Descripción |
|------|-------------|
| `jev_list_tabs` | Lista todas las pestañas abiertas de Chrome |
| `jev_open_tab` | Abre una URL en una pestaña nueva |
| `jev_switch_tab` | Cambia el foco a una pestaña por ID |
| `jev_close_tab` | Cierra una pestaña por ID |
| `jev_unlock_tab` | Libera un bloqueo de pestaña que quedó colgado |
| `jev_get_snapshot` | Obtiene una instantánea del DOM: elementos interactivos con índices, roles, etiquetas y `href`/`src` |
| `jev_execute` | Ejecuta una acción en una pestaña: `click`, `fill`, `select` (necesitan un nodo de la instantánea) o `scroll` sin nodo; también `gesture`, `drag`, `slider`, `keys` |
| `jev_chat` | Envía un objetivo al agente de IA de Jevski (`auto: true` para el bucle autónomo, `async: true` para recibir `{ jobId }` al momento) |
| `jev_job` | Consulta el estado o resultado de una ejecución asíncrona de `jev_chat` (`running`, `awaiting_auth`, `done`) |
| `jev_wait` | Espera a que la página esté lista (`load`, `selector` o `text`) |
| `jev_find` | Busca elementos o texto que coincidan con una subcadena (devuelve los `href` sin hacer clic) |
| `jev_status` | Autodiagnóstico de la extensión (versión, claves/proveedor activos, bloqueo de pestaña, sesión en curso) |
| `jev_scrape` | Extrae datos estructurados por tarea o selectores CSS (p. ej., recoger todos los comentarios de un video de YouTube); carga contenido diferido haciendo scroll |
| `jev_automate` | Ejecuta una secuencia de automatización de varios pasos (`open`, `snapshot`, `click`, `fill`, `select`, `scroll`, `chat`, `close`) |
| `jev_get_page_text` | Devuelve el texto visible de la página actual (hasta 6000 caracteres) |
| `jev_get_elements` | Devuelve la lista estructurada de elementos interactivos con etiquetas, roles y contexto |
| `jev_find_element` | Encuentra el elemento que mejor coincide con una intención en lenguaje natural |
| `jev_type_text` | Escribe texto en un elemento concreto por ID de nodo |
| `jev_click` | Hace clic en un elemento por ID de nodo |
| `jev_evaluate` | Ejecuta JavaScript en la página y devuelve el resultado |
| `jev_wait_for` | Espera a que aparezca un elemento que coincida con un selector CSS (antiguo; mejor usa `jev_wait`) |
| `jev_multi_step` | Ejecuta acciones en secuencia sobre una pestaña (`click`, `type`, `wait`, `scroll`, `open`, `evaluate`) |
| `jev_list_sessions` | Lista las sesiones de automatización guardadas |
| `jev_replay_session` | Reproduce una sesión guardada en la pestaña actual |
| `jev_delete_session` | Borra una sesión guardada |
| `jev_segment_resolve` | Resuelve qué elemento coincide con un objetivo por probabilidad de segmentos de texto |

### Arquitectura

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

**Dos modos, un solo archivo:**

| Modo | Comando | Quién le habla |
|------|---------|----------------|
| Servidor HTTP | `npx -y jevski-mcp` (o `node jev-mcp.js`) | La extensión de Chrome + clientes HTTP/SSE en `:8766` |
| MCP stdio | `npx -y jevski-mcp --stdio` (o `node jev-mcp.js --stdio`) | Claude Desktop, Cursor, etc. (stdin/stdout) |

En modo `--stdio`, `jev-mcp.js` reserva `:8766` automáticamente, así que el proceso que arranca el cliente basta por sí solo. Si otro `jev-mcp.js` (el daemon en segundo plano, por ejemplo) ya ocupa `:8766`, stdio reenvía las llamadas a herramientas vía `POST /api/command`.

### API HTTP

Todos los endpoints, salvo `/health`, requieren `Authorization: Bearer <clave>` o `?key=<clave>` (clave por defecto: `test-key-change-me`).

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

Ejemplo:

```bash
curl -s http://localhost:8766/api/command \
  -H "Authorization: Bearer test-key-change-me" \
  -H "Content-Type: application/json" \
  -d '{"tool":"jev_list_tabs","args":{}}'
```

### Flujo SSE

Los agentes externos pueden suscribirse al progreso en vivo:

```bash
curl -N -H "Authorization: Bearer $API_KEY" http://localhost:8766/api/sse
# Events: {"type":"connected"}, {"id":N, "result":{"type":"step", ...}}, ...
```

### Variables de entorno

| Variable | Valor por defecto | Descripción |
|----------|-------------------|-------------|
| `JEV_PORT` | `8766` | Puerto del servidor HTTP |
| `JEV_HOST` | `127.0.0.1` | Dirección de escucha del servidor HTTP. Usa `0.0.0.0` para llegar al puente desde otras máquinas de tu red, pero antes pon una `JEVSKI_API_KEY` robusta. |
| `JEVSKI_API_KEY` | `test-key-change-me` | Clave(s) de API para los endpoints HTTP. Acepta varias claves separadas por comas para rotarlas. Va en la cabecera `Authorization: Bearer <clave>` o en el parámetro `?key=<clave>`. `/health` queda exento. |

### Solución de problemas

**«✗ Failed to fetch» / `CONNECT ✗` junto a `http://localhost:8766` en el panel lateral:** no hay nada escuchando en el puerto 8766. Arranca el puente con `npx -y jevski-mcp` (o `./mcp.sh` desde una copia del código fuente; en macOS, `npx -y jevski-mcp@latest --install-daemon` lo deja instalado de forma permanente) y vuelve a pulsar CONNECT en el panel. Compruébalo con `curl http://localhost:8766/health`.

**El puente corre pero «Failed to fetch» sigue:** el puerto tiene que coincidir. La extensión llama a `http://localhost:8766` (`MCP_URL` fijo en `background.js`) y el puente toma su puerto de `JEV_PORT`. La clave también debe coincidir: `MCP_KEY` en `background.js` es igual a `JEVSKI_API_KEY` (las dos valen `test-key-change-me` por defecto).

## 🔑 Usa el modelo que quieras

Jevski es open source de principio a fin. Trae tus propias claves o deja que Jevski Cloud las lleve por ti.

| | Trae tus propias claves | Jevski Cloud |
|---|---|---|
| Qué necesitas | Una clave de z.ai + una de TypeSafe, **o** una sola clave de Command Code | Una clave de Jevski |
| A dónde van las peticiones | Directo de tu navegador al proveedor | Vía `relay.jevski.com`: las claves de los proveedores nunca entran en la extensión |
| Qué pagas | Al proveedor, a sus precios | Una suscripción de Jevski |
| La extensión | Este repositorio, MIT | La misma extensión, el mismo repositorio |

Con tus propias claves, el núcleo está completo: no te quitan nada. Jevski Cloud es la vía fácil para quien prefiere no gestionar claves de proveedores, y es como el proyecto se sostiene. Jevski Cloud está en acceso anticipado:
[apúntate a la lista de espera](https://jevski.com/early-access/).

## 🧩 Habilidades

Las habilidades son archivos JSON pequeños y declarativos que le dicen a Jevski qué necesita un sitio o una tarea. Sin scripts ni descargas: el catálogo viaja con la extensión y solo las habilidades incluidas llegan al modelo.

| Tipo | Habilidades |
|---|---|
| **Básicas** | `mouse-control` · `keyboard` · `drag-drop` |
| **Tareas** | `drawing` · `form-filling` · `data-extraction` · `research` · `price-comparison` |
| **Sitios** | `amazon` · `booking` · `excalidraw` · `google-docs` · `google-maps` · `google-search` · `google-sheets` · `oebb` · `wordpress` · `youtube` |

Cada habilidad de sitio vive en [`skills/sites/<id>/`](../skills/sites) junto a un `SKILL.md` legible. Abre el panel SKILLS en el panel lateral para ver qué habilidades están activas en la página actual, fijarlas o apagarlas.

## 🛡 Seguridad y privacidad

**Tú mantienes el control**

- **Detén en cualquier momento:** el botón ■ STOP corta la ejecución, y el bucle también se detiene solo: cuando la tarea termina o se bloquea, tras tres pasos sin cambio de página, ante una oscilación de estado, una acción idéntica repetida o al llegar al límite de pasos.
- **Páginas restringidas:** `chrome://`, la Chrome Web Store y otras URLs internas nunca se tocan.
- **Logins y captchas son tuyos:** Jevski se pausa ante pantallas de inicio de sesión y captchas, y sigue cuando tú ya pasaste.
- **Cada paso es visible:** el cursor verde muestra dónde actúa; el panel lateral imprime cada acción.

**Lo que sale de tu navegador**

| Qué | Dónde | Cuándo |
|---|---|---|
| URL de la página, título, texto visible, etiqueta/rol de los elementos interactivos (los enlaces incluyen su URL) y tu tarea | El proveedor que elijas: z.ai, Command Code, TypeSafe, o `relay.jevski.com` | En cada paso de decisión |

Esa es toda la lista. Sin capturas de pantalla, sin cookies, sin historial de navegación: la extensión no pide esos permisos (`sidePanel`, `activeTab`, `storage`, `scripting`, `tabs`, `tabGroups`, `alarms`). La lista de pestañas abiertas la usan el gestor de pestañas del panel y el puente MCP local. No hay telemetría ni analítica; las claves y los registros de sesión quedan en `chrome.storage.local`, en tu máquina. Los módulos de habilidades no hacen peticiones de red, y solo las habilidades integradas se envían al modelo.

**El MCP se queda en local:** el puente se une a `127.0.0.1:8766` (se puede cambiar con `JEV_HOST`), no envía cabeceras CORS, así que las páginas web no pueden llamarlo, y todos los endpoints salvo `/health` exigen una clave bearer. La clave por defecto es `test-key-change-me`; pon la tuya con `JEVSKI_API_KEY`.

¿Encontraste un problema de seguridad? Usa los reportes privados de vulnerabilidades de GitHub (**Security → Report a vulnerability**) en lugar de un issue público.

## 📊 Jevski frente a otros

| | Jevski | OpenAI Skydive |
|---|---|---|
| Open source | **Sí: MIT, este repositorio** | No |
| Modelos | z.ai, Command Code, TypeSafe o Jevski Cloud | Solo OpenAI |
| Dónde corre | Una extensión de Chrome, en cualquier sistema de escritorio que ejecute Chrome | App de macOS |
| Precio | Gratis con tus propias claves; suscripción opcional a Jevski Cloud | ChatGPT Pro, desde 100 USD al mes |

Jevski es un proyecto independiente, sin relación ni respaldo de OpenAI. Los datos de otros productos son a diciembre de 2026.

## ❓ Preguntas frecuentes

**¿En qué se diferencia Jevski de OpenAI Skydive?**
Jevski se centra en las pestañas de Chrome. Escribes una tarea en el panel lateral y Jevski lee los enlaces, botones y campos de la página. También puedes conectar un cliente MCP. Jevski es open source, con licencia MIT.

**¿Extensión de Chrome o servidor MCP?**
Las dos cosas, y comparten el mismo cerebro. La extensión MV3 hace el trabajo del navegador desde su panel lateral. `jev-mcp.js` es un puente de Node sin dependencias que expone 26 herramientas MCP a Claude Desktop, Cursor, Windsurf o cualquier cliente MCP. El puente stdio te arranca el servidor HTTP en el puerto 8766.

**¿Necesito mis propias claves de API?**
No. Trae claves de z.ai, Command Code o TypeSafe, o usa una sola clave de Jevski Cloud: las peticiones pasan por relay.jevski.com y las claves reales de los proveedores nunca entran en la extensión.

**¿Cómo maneja inicios de sesión y captchas?**
Se pausa. Cuando el bucle automático se topa con un inicio de sesión o un captcha, espera a que termines. Cuando ya pasaste, toma una instantánea nueva y continúa. No resuelve captchas por su cuenta.

**¿Puede una ejecución automática quedarse corriendo para siempre?**
No. Se detiene al terminar o bloquearse, y el bucle tiene protecciones: tres pasos seguidos sin cambio de página, oscilación entre dos estados o URLs, acciones idénticas repetidas, un límite de pasos, páginas restringidas y el botón de parada. Cada paso queda en el registro.

**¿Qué sitios puede manejar?**
Cualquier página que puedas usar en Chrome, con protecciones para las URLs restringidas `chrome://` y la Chrome Web Store. Jevski lee elementos por IDs y etiquetas estables en lugar de selectores fijos, y los playbooks integrados dejan los flujos comunes deterministas y sin llamadas al modelo.

**¿Es gratis?**
La extensión y el puente son open source con licencia MIT. El modo directo funciona con tus propias claves de API. La clave alojada de Jevski Cloud es la opción de pago.

## 🤝 Contribuir

- ⭐ **Dale una estrella al repositorio** si Jevski te ahorró un centenar de clics: ayuda a que más gente lo encuentre
- 💬 **Únete a la conversación** en [GitHub Discussions](https://github.com/zaharenok/jevski/discussions) para ideas, dudas y a ver qué ha hecho
- 🐛 [Abre un issue](https://github.com/zaharenok/jevski/issues) con los pasos para reproducirlo y tu versión de Chrome
- 🔀 **Se aceptan PRs:** JavaScript puro, sin proceso de build. Antes, corre los tests:

```sh
node --test testing/*.test.js
```

Las convenciones del repositorio para personas y agentes de código están en [AGENTS.md](../AGENTS.md); la habilidad portable «deja que el modelo Jev decida cada paso del navegador» está en [docs/agents/jev-decide.md](agents/jev-decide.md).

## 📄 Licencia

[MIT](../LICENSE) © 2026 zaharenok

Jevski Cloud es un servicio alojado y no forma parte de este repositorio.
