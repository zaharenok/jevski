# Chrome Web Store listing — Jevski

Ready-to-paste copy for the Chrome Web Store developer dashboard, written with a human voice (no AI hype, no em-dash spam, concrete examples, honest limits) and tuned for organic CWS search around `AI browser agent`, `browser automation`, `Skydive alternative`, `Chrome side panel agent`, `MCP server for Chrome`, `Claude`, `Cursor`, and `автоматизация браузера`.

> **CWS policy note:** Competitor names ("Skydive", "OpenAI") are kept **out** of the Name and Short Description to avoid trademark rejection, and used once naturally in the Full Description as honest product context.

---

## Name (EN, 25/75)

```
Jevski — AI Browser Agent
```

## Short description (EN, 131/132)

```
AI browser agent in Chrome's side panel. Clicks, fills forms, scrapes data, draws, works with Claude & Cursor via MCP. Open source.
```

## Full description (EN)

```
Give Jevski a task in Chrome's side panel, switch back to your own tabs, and come back to a checked result.

If you have been looking for a Skydive-style browser agent that runs right inside your normal Chrome, with your open tabs and existing logins, that is what Jevski is built for. No separate browser to install. No desktop driver. No black-box screenshot guessing.

HOW IT ACTUALLY WORKS
Most browser agents take a screenshot and hope their click lands near a button. Jevski reads the real page structure (labels, fields, links, dialogs, Shadow DOM), picks an action, and checks whether the page actually changed afterward. When you are watching the tab, a small green cursor shows every move. You can hit Stop at any moment.

WHAT PEOPLE USE IT FOR
- Everyday web tasks: find the cheapest direct train on ÖBB, compare laptop prices across shops, check a status page, or pull ten article links and dates into clean JSON.
- Forms and filters: type into inputs, pick dropdowns, toggle checkboxes, and stop before payments, deletions, or sending an email so you approve the final click.
- Whiteboards and quick sketches: draw shapes, faces, and labels on Excalidraw or JS Paint directly from chat.
- Reading and answers: ask a question about the page you are on and get plain facts instead of raw markup.
- Voice mode: talk to the agent over WebRTC when you do not want to type.

BUILT FOR REAL BROWSING, NOT DEMOS
- Stays in its tab. The tab Jevski works in is marked green so you always know where it is operating.
- Pauses for logins and CAPTCHAs. Jevski never tries to bypass CAPTCHAs. It pauses, lets you sign in or solve the check, and picks up where it left off.
- Never touches chrome:// pages, the Chrome Web Store, or anything outside your browser.
- Honest about unfinished work. If a site blocks an action or a result cannot be verified, Jevski tells you what worked and where it stopped instead of claiming "Done".

USE YOUR OWN KEYS (OR OURS)
Connect z.ai, OpenCode Go, Command Code, or TypeSafe with your own API key, or use a Jevski key. Your keys stay stored locally in Chrome.

OPTIONAL MCP SERVER FOR CLAUDE, CURSOR & CODEX
Want your coding agent to drive a real Chrome browser? Run one command:
npx -y jevski-mcp

That gives Claude Desktop, Cursor, Windsurf, VS Code, or any MCP client 26 browser tools (list tabs, snapshot DOM, click, fill, select, scroll, drag, scrape, run full tasks). Works locally on localhost or across your own machines over Tailscale. You do not need MCP at all to use Jevski from the Chrome side panel.

OPEN SOURCE, ZERO MAGIC
Plain JavaScript, MIT license, no bundler, no hidden telemetry. Read every line at github.com/zaharenok/jevski.

Works in English, Russian, German, Chinese, and other languages. Just write in the language you prefer.
```

---

## Название (RU, 30/75)

```
Jevski — AI-агент для браузера
```

## Короткое описание (RU, 123/132)

```
AI-агент в боковой панели Chrome: кликает, заполняет формы, собирает данные, рисует. MCP для Claude и Cursor. Открытый код.
```

## Полное описание (RU)

```
Дай Jevski задачу в боковой панели Chrome, переключись на свои вкладки и вернись к проверенному результату.

Если ты искал открытый аналог Skydive, который работает прямо в твоём обычном Chrome, с твоими вкладками и открытыми сессиями, Jevski сделан ровно для этого. Не нужно ставить отдельный браузер, системный драйвер или давать доступ к рабочему столу.

КАК ЭТО РАБОТАЕТ
Большинство браузерных агентов делают скриншот и наугад тыкают в пиксели. Jevski читает реальную структуру страницы (кнопки, поля, ссылки, модальные окна, Shadow DOM), выполняет действие и проверяет, что на странице реально изменилось. Пока ты смотришь на вкладку, зелёный курсор показывает каждый шаг. Остановить агента можно в любой момент одной кнопкой.

ЧТО ОН ДЕЛАЕТ КАЖДЫЙ ДЕНЬ
- Повседневные задачи на сайтах: найти самый дешёвый прямой поезд на ÖBB, сравнить цены на ноутбуки, собрать заголовки, даты и ссылки статей в JSON.
- Формы и фильтры: заполнить поля, выбрать пункты из списков, отметить чекбоксы и обязательно остановиться перед оплатой, удалением или отправкой письма, чтобы ты подтвердил финальный шаг.
- Доски и наброски: нарисовать фигуры, лицо или подписи в Excalidraw и JS Paint прямо из чата.
- Ответы по странице: задай вопрос по открытому сайту и получи короткий ответ фактами, без лишней воды.
- Голосовой режим: можно диктовать задачи голосом через WebRTC.

СДЕЛАНО ДЛЯ РЕАЛЬНОЙ РАБОТЫ
- Не мешает в других вкладках. Вкладка, с которой работает Jevski, помечена зелёным, чтобы ты всегда видел границу его действий.
- Ставит паузу на логинах и CAPTCHA. Jevski не обходит капчи: он останавливается, ждёт, пока ты войдёшь или пройдёшь проверку, и спокойно продолжает дальше.
- Никогда не трогает системные страницы chrome://, магазин Chrome и рабочий стол.
- Не врёт про «готово». Если сайт заблокировал действие или результат не подтвердился, агент честно пишет, что успел сделать и почему остановился.

СВОИ КЛЮЧИ ИЛИ НАШИ
Подключай свои API-ключи z.ai, OpenCode Go, Command Code или TypeSafe, либо используй ключ Jevski. Ключи хранятся локально в Chrome.

MCP-СЕРВЕР ДЛЯ CLAUDE, CURSOR И CODEX (ПО ЖЕЛАНИЮ)
Хочешь дать своему AI-агенту управление настоящим Chrome? Одна команда:
npx -y jevski-mcp

Claude Desktop, Cursor, Windsurf, VS Code и любой MCP-клиент получают 26 инструментов: вкладки, снимок DOM, клик, ввод, выбор, скролл, перетаскивание, сбор данных и автономные задачи. Работает локально или между твоими машинами через Tailscale. Для обычной работы из боковой панели Chrome MCP вообще не нужен.

ОТКРЫТЫЙ КОД
Чистый JavaScript, лицензия MIT, без сборщиков и скрытой телеметрии. Весь код открыт на github.com/zaharenok/jevski.

Понимает русский, английский, немецкий, китайский и другие языки.
```

---

## SEO & CWS Checklist

- **Primary EN keywords covered naturally:** `AI browser agent`, `Chrome side panel`, `Skydive-style browser agent`, `browser automation`, `fill forms`, `scrape data`, `MCP server`, `Claude Desktop`, `Cursor`, `Codex`, `open source`.
- **Primary RU keywords covered naturally:** `AI-агент для браузера`, `аналог Skydive`, `автоматизация браузера`, `боковая панель Chrome`, `заполняет формы`, `собирает данные`, `MCP-сервер`, `Claude`, `Cursor`, `открытый код`.
- **Limits verified:**
  - Name EN: 25/75, RU: 30/75.
  - Short description EN: 131/132, RU: 123/132.
  - Full description EN: 2,793/16,000, RU: 2,708/16,000.
- **Store dashboard fields:**
  - Category: **Productivity → Workflow & Planning** (or **Tools**).
  - Languages: Primary **English**, add **Russian**.
  - Screenshots (1280×800): (1) Side panel running a task + green cursor on a real site; (2) Form fill + confirmation prompt; (3) JSON data extraction; (4) Excalidraw drawing; (5) MCP with Claude/Cursor.
  - Promo tile (440×280): `icons/logo-neon.jpg`.
