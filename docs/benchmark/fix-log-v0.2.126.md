# Jevski — Fix Log и Baseline ревизии (`v0.2.126`)

Основано на [VISION.md](../../VISION.md), [50 браузерных заданиях](browser-benchmark.md) и живых прогонах через `jevski` MCP (Chrome на macOS, фоновые вкладки `active: false`, без ручных правок).

## 1. Исходный Baseline (живые тесты на `v0.2.126`)

| № | Сценарий | Площадка | Статус | Класс причины | Первый шаг расхождения |
|---:|---|---|---|---|---|
| 48 | Закрыть модалку и прочитать заголовок | [Entry Ad](https://the-internet.herokuapp.com/entry_ad) | **PASS** ✅ | — | Починено в `v0.2.124` (`cursor: pointer` + `elementFromPoint`) и `v0.2.126` (фоновый `flashTarget`). |
| 41 | Обвести кнопку Submit без отправки | [Selenium Web Form](https://www.selenium.dev/selenium/web/web-form.html) | **PASS** ✅ | — | `hint` обвёл `Submit`, форма не отправлена, `[data-jev-internal]` не утёк в снимок. (Попутно: `input[type=range]` и `input[type=color]` не попали в `actions[]`.) |
| 28 | Прочитать заголовки и ссылки статей | [ORF](https://orf.at/) | **PASS (снимок)** ✅ | — | 34 действия, заголовки и `href` видны в фоне без блокировки. (Полная экстракция 10 статей + дат — отдельный прогон.) |
| 30 | Заполнить форму (текст, radio, checkbox, дата, select) | [DemoQA Form](https://demoqa.com/automation-practice-form) | **FAIL** ❌ | **Восприятие и исполнение** | `fill("Ivan")` и `click` на `Male` / `Sports` вернули `{success: true}`, но после переснятия снимка `First Name == ""`, `Male.checked == false`, `Sports.checked == false` (**ложный успех шага**). |
| 31 | Перетащить объект в область приёма | [DemoQA Droppable](https://demoqa.com/droppable) | **FAIL** ❌ | **Восприятие и исполнение** | Ни `Drag me` (`#draggable`, `cursor: move`), ни `Drop here` (`#droppable`) вообще не попали в `actions[]`. |
| 32 | Установить ползунок на 73 | [DemoQA Slider](https://demoqa.com/slider) | **FAIL** ❌ | **Восприятие и исполнение** | `<input type="range">` отсутствует в `actions[]`; без узла `kind: 'slider'` возвращает `Slider control not found`. |
| 23 | Поиск поезда Вена — Прага (cookie + поле Откуда) | [ÖBB](https://shop.oebbtickets.at/) | **PASS (вход + ввод)** ✅ | Мелкий нюанс | Cookie закрыт (`Reject non-technical cookies`), `departure point or station` принял `"Wien Hbf"` в фоне. Нюанс: подсказки автодополнения станций не раскрылись без keyboard-событий (`FIX-12`). |
| 25 | Закрыть Shadow-DOM cookie и открыть поиск | [Idealo Austria](https://www.idealo.at/) | **PASS (cookie + поиск)** ✅ | Мелкий нюанс | Usercentrics в Shadow DOM изолирован идеально (только 6 кнопок баннера, фон скрыт `isOccluded`); `Ablehnen` закрыл баннер и открыл `searchbox` + `Suchen`. Нюанс: `label="searchbox"` вместо placeholder (`FIX-06`). |
| 1/8 | Снимок холста и инструментов | [Excalidraw](https://excalidraw.com/) | **PASS (снимок)** ✅ | — | 42 действия видны в фоне (палитра цветов, шрифты, слои, тулбар `V R D O A L P T N E`). Полный E2E «лицо → очки» — после подключения LLM-ключей. |
| — | Редактор внутри same-origin `iframe` | [The Internet /iframe](https://the-internet.herokuapp.com/iframe) | **FAIL** ❌ | **Восприятие** | Внешний тулбар TinyMCE виден (18 действий), но сам редактор `body#tinymce` внутри `<iframe>` полностью невидим (ни текста, ни `textbox`). Подтверждает `FIX-07`. |

### Метрики Vision на текущем срезе (10 живых проверок механики на `v0.2.126`)
- **Прошли:** `6 / 10` — № 48, № 41, № 28 (снимок), № 23 (cookie + ввод), № 25 (Shadow-DOM cookie + поиск), № 1/8 (снимок).
- **Упали:** `4 / 10` — № 30 (починено в `v0.2.127` `FIX-01..03`), № 31 (починено в `v0.2.127` `FIX-05`), № 32 (починено в `v0.2.127` `FIX-04`), `/iframe` (ожидает `FIX-07`).
- **Ложное «готово» / ложный успех шага:** обнаружено в № 30 → закрыто в `v0.2.127` (`FIX-01..03`).
- **Потеря контроля:** `0` во всех 10 прогонах (фоновые вкладки, закрытие без `No tab with id`).

---

## 2. Приоритетный Fix Log (готово к исполнению)

Порядок строго по `VISION.md`: сначала **ложный успех / потеря контроля** (P0), затем **слепота восприятия** (P1), затем **аудит инвариантов цикла решений** (P2).

### P0 — Ложный успех шага и сломанная активация элементов (`jev-snapshot.js`)

- [x] **FIX-01: `executeAction` (`click`) должен вызывать нативную активацию (`node.click()`), а не только синтетический `MouseEvent`.** ✅ `v0.2.127`
  - **Симптом:** на DemoQA Form (№ 30) клики по `<label>` / `radio` (`Male`) и `checkbox` (`Sports`) возвращают `{success: true}`, но `checked` остаётся `false`; на Entry Ad (№ 48) клик по `<a href>` не вызывает дефолтную навигацию.
  - **Причина:** [jev-snapshot.js:1340-1342](../../jev-snapshot.js) диспатчит `new MouseEvent('click', {bubbles:true})` без `node.click()` — браузер не запускает default activation behavior.
  - **Решение:** диспатчить `mousedown` → `mouseup` → `node.click()` (если `typeof node.click === 'function'`, иначе fallback на `MouseEvent('click')`).
  - **Проверка:** юнит-тест + живой прогон DemoQA Form (`Male` и `Sports` становятся `checked === "true"`).

- [x] **FIX-02: `executeAction` (`fill`) на React / контролируемых полях должен использовать нативный setter прототипа + проверять итоговое значение.** ✅ `v0.2.127`
  - **Симптом:** на DemoQA Form (№ 30) `fill(node=10, "Ivan")` возвращает `{success: true, result: "filled"}`, но React сразу откатывает `First Name` обратно в `""`.
  - **Причина:** [jev-snapshot.js:1354](../../jev-snapshot.js) делает прямое `node.value = ...`, что ломает React value tracker.
  - **Решение:** использовать `Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(node, val)` (и `HTMLTextAreaElement.prototype` для `TEXTAREA`), затем `new Event('input', {bubbles:true})` + `new Event('change', {bubbles:true})`. Возвращать фактическое `actualValue: node.value` (и `verified: node.value === expected`), чтобы шаг не врал про успех.
  - **Проверка:** юнит-тест + живой прогон DemoQA Form (`First Name === "Ivan"`).

- [x] **FIX-03: Проверка эффекта шага прямо в `executeAction` (Vision п. 3).** ✅ `v0.2.127`
  - **Симптом:** `executeAction` всегда возвращает `{success: true}` после `dispatchEvent`, даже если состояние контрола не изменилось.
  - **Решение:** для `fill` возвращать `{verified, actualValue}`, для `checkbox`/`radio` — `{beforeChecked, afterChecked}`, для `select` — `{actualValue}`. В `autoExecuteLoop` не засчитывать шаг как успешный, если `verified === false`.

### P1 — Восприятие элементов в `jev-snapshot.js` (Vision п. 1)

- [x] **FIX-04: Добавить `input[type=range] → 'slider'`, `input[type=date|datetime-local|time|month|week] → 'textbox'`, `input[type=color] → 'button'` в `role(e)`.** ✅ `v0.2.127`
  - **Симптом:** DemoQA Slider (№ 32) и Selenium Web Form (`Example range`, `Color picker`) не видят ползунок вообще — `role(e)` возвращает `null`.
  - **Файл:** [jev-snapshot.js:163-177](../../jev-snapshot.js).
  - **Проверка:** юнит-тест + живой прогон DemoQA Slider (№ 32: установить `73` и подтвердить значение `73`).

- [x] **FIX-05: Видеть перетаскиваемые элементы (`cursor: move` / `cursor: grab` / `[draggable="true"]` / `.ui-draggable`) и зоны сброса (`#droppable` / `[aria-dropeffect]` / `.ui-droppable`) в `runSnapshot()`.** ✅ `v0.2.127`
  - **Симптом:** на DemoQA Droppable (№ 31) `Drag me` и `Drop here` отсутствуют в `actions[]`.
  - **Файл:** [jev-snapshot.js:195-245](../../jev-snapshot.js).
  - **Проверка:** юнит-тест + живой прогон DemoQA Droppable (№ 31: `drag` `fromNode → toNode` → появление `Dropped!`).

- [x] **FIX-06: Резолв лейблов из соседнего `<label>` в форм-сетках (Bootstrap/React-Select).** ✅ `v0.2.128`
  - **Симптом:** на DemoQA Form (№ 30) поля `Date of Birth`, `Subjects`, `State` приходят с пустыми ролями `label="textbox"` / `label="combobox"`, потому что `<label>` лежит в соседней колонке `.col-md-3` без `for=""`.
  - **Файл:** `name(e)` в [jev-snapshot.js](../../jev-snapshot.js).
  - **Решение:** `nearestGroupLabel()` — подъём до 4 уровней вверх (не пересекая `<form>`), ближайший видимый `<label>` по геометрическому расстоянию; плюс `placeholder` внутреннего `input` для композитных виджетов (React-Select `role="searchbox"`, Idealo № 25).
  - **Проверка:** юнит-тесты (`testing/fix-log-128.test.js`).

- [x] **FIX-07: Обход доступных same-origin `iframe` в `walk()`.** ✅ `v0.2.128`
  - **Симптом:** [jev-snapshot.js] обходил `shadowRoot`, но пропускал `iframe.contentDocument`. **Подтверждено вживую** на [The Internet /iframe](https://the-internet.herokuapp.com/iframe): `body#tinymce` внутри `<iframe>` полностью отсутствовал в `actions[]` и `dom.text`.
  - **Решение:** `walk()` обходит `contentDocument` same-origin фреймов (внутри `try/catch` на cross-origin `SecurityError`), координаты `rect` корректируются на offset `iframe.getBoundingClientRect()` (`frameOffsetOf`), `isOccluded` спускается внутрь фрейма как в shadow root, текст видимых same-origin фреймов включается в `dom.text`.
  - **Проверка:** юнит-тесты + живой прогон The Internet `/iframe`.

- [x] **FIX-12: Раскрытие SPA/Angular autocomplete-выпадашек при `fill` на `role="combobox"` (ÖBB № 23).** ✅ `v0.2.128`
  - **Симптом:** на ÖBB `fill("Wien Hbf")` записывал текст в поле, но выпадающий список станций не раскрывался без `keydown`/`keyup` (или клика/фокуса до ввода).
  - **Решение:** для `role="combobox"` / `aria-autocomplete` / `aria-controls` / `list` при `fill` дополнительно диспатчатся `InputEvent('input', {inputType:'insertText', data})` и `KeyboardEvent('keyup')` после установки значения; обычные текстовые поля сохраняют прежний путь (`Event('input')`).

### P2 — Инварианты контроля и «Ложное готово = 0» в `background.js` (Vision п. 2, 4, 5, 6)

- [x] **FIX-08: Убрать непрошеный перехват фокуса (`active: true`) в авто-цикле.** ✅ `v0.2.128`
  - **Решение:** `openAutoRunTab(url)` — все вкладки, открываемые фоновыми авто-прогонами (named-site nav в `autoExecuteLoop`, nav в `AUTO_EXECUTE_START`, вкладки экстракции в `handleExtractRequest`, `open`-шаги MCP `jev_automate`), создаются с `active: false`. Ручной чат («открой …») сохраняет явную активацию — команда пришла от пользователя; редирект на доску рисования тоже остаётся: `captureVisibleTab`-верификация жестов функционально требует видимую вкладку.

- [x] **FIX-09: Защита окна гонки перед `executeActionOnTab` и `confirmation_required` в фоне.** ✅ `v0.2.128`
  - **Решение:** после `resolveElementByText` и `callZaiTextHelper` добавлен `if (!state.running) break;` (стоп пользователя больше не проходит сквозь LLM-вызовы); перед исполнением действия вкладка проверяется на restricted/существование и сверяется origin вкладки со `dom.url` снимка — смена origin во время решения (пользователь набрал другой адрес, отложенный редирект) отправляет цикл на переснятие, а не клик по устаревшим node id. `confirmation_required` теперь запрашивает `REQUEST_SUBMIT_CONFIRMATION` ВСЕГДА (диалог живёт в сайд-панели, не во вкладке) — фоновая вкладка больше не получает молчащий отказ; требование `current?.active` снято (согласие = одобрение в панели + неизменившийся URL).

- [x] **FIX-10: Убрать принудительный апгрейд `unverified → done` и подключить `JevGoal.canFinish` для вопросительных целей.** ✅ `v0.2.128`
  - **Решение:** апгрейд `unverified → done` после генерации ответа удалён («Ложное готово = 0» из `VISION.md` — ответ доставляется, но честный `unverified` остаётся в stopReason); гейт `JevGoal.canFinish` больше не пропускает вопросительные цели (ÖBB № 23, Idealo № 25) — при наличии `assessment` DONE должен подтвердить условия как любая другая цель.

- [x] **FIX-11: Сохранять `p12SubmitGuard` в `chrome.storage.session` (чтобы защита от повторной отправки не сбрасывалась при перезапуске SW).** ✅ `v0.2.128`
  - **Решение:** `serialize()`/`restore()` в `jev-p12-checks.js` (ключи map восстанавливаются, просроченные по TTL записи отбрасываются, in-flight записи получили TTL `duplicateTtlMs` вместо вечной жизни); `background.js` при старте восстанавливает снапшот из `chrome.storage.session` и персистит после каждой мутации (`beforeExecute`/`approve`/`refuse`/`afterExecute`). Без `storage.session` (старый Chrome) — деградация в память.

- [x] **FIX-13: Скан чтения курсора (`__jevSampleScanPath`) должен читать основной контент страницы, а не гулять по верхнему меню.** ✅ `v0.2.128`
  - **Решение:** корень сканирования — `document.querySelector('main, article, [role="main"]') || document.body` (fallback на body, если контент пуст); тексты внутри `header, nav, [role="navigation"], [role="banner"], footer, aside, [data-jev-internal]` отбрасываются фильтром TreeWalker; осмысленные строки — `r.width >= 60` и текст `>= 12` символов; `examines` берут интерактивные элементы из основного контента с fallback на всё видимое.

---

## 3. Что уже закрыто в этой сессии

- `v0.2.123` (`bc72671`): обработка `401/402/403/429` квот/лимитов без спама в `chrome://extensions` и без ретраев + Tailscale MCP Bridge.
- `v0.2.124` (`433fef5`): `cursor: pointer` кнопки, фильтрация перекрытых модалками элементов (`elementFromPoint`), фикс мёртвого кода стилизованных чекбоксов/радио.
- `v0.2.125` (`18d9956`): убрана `Uncaught (in promise) No tab with id` на закрытых вкладках (`safeSetBadge` + `tabs.onRemoved`).
- `v0.2.126` (`d77015e`): убрано зависание `executeAction` в фоновых/перекрытых вкладках (пропуск/cap `800ms` для rAF-анимации в `flashTarget`).
