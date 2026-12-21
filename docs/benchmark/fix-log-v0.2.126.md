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

- [ ] **FIX-06: Резолв лейблов из соседнего `<label>` в форм-сетках (Bootstrap/React-Select).**
  - **Симптом:** на DemoQA Form (№ 30) поля `Date of Birth`, `Subjects`, `State` приходят с пустыми ролями `label="textbox"` / `label="combobox"`, потому что `<label>` лежит в соседней колонке `.col-md-3` без `for=""`.
  - **Файл:** `name(e)` в [jev-snapshot.js:126-149](../../jev-snapshot.js).

- [ ] **FIX-07: Обход доступных same-origin `iframe` в `walk()`.**
  - **Симптом:** [jev-snapshot.js:190-191](../../jev-snapshot.js) обходит `shadowRoot`, но пропускает `iframe.contentDocument`. **Подтверждено вживую** на [The Internet /iframe](https://the-internet.herokuapp.com/iframe): `body#tinymce` внутри `<iframe>` полностью отсутствует в `actions[]` и `dom.text`.
  - **Проверка:** юнит-тест + живой прогон The Internet `/iframe`.

- [ ] **FIX-12: Раскрытие SPA/Angular autocomplete-выпадашек при `fill` на `role="combobox"` (ÖBB № 23).**
  - **Симптом:** на ÖBB `fill("Wien Hbf")` записывает текст в поле, но выпадающий список станций не раскрывается без `keydown`/`keyup` (или клика/фокуса до ввода).
  - **Решение:** для `role="combobox"` при `fill` дополнительно диспатчить `InputEvent('input', { inputType: 'insertText', data })` и `KeyboardEvent('keyup')` после установки значения.

### P2 — Инварианты контроля и «Ложное готово = 0» в `background.js` (Vision п. 2, 4, 5, 6)

- [ ] **FIX-08: Убрать непрошеный перехват фокуса (`active: true`) в авто-цикле.**
  - **Места:** [background.js:3049](../../background.js), [background.js:3347](../../background.js), [background.js:3251](../../background.js), [background.js:4942](../../background.js), [background.js:5138](../../background.js).
  - **Решение:** в фоновых авто-прогонах открывать новые вкладки с `active: false` (если пользователь явно не просил переключиться); если действие реально требует фокус — запрашивать его явно.

- [ ] **FIX-09: Защита окна гонки перед `executeActionOnTab` и `confirmation_required` в фоне.**
  - **Места:** [background.js:5730-5748](../../background.js) (нет `if (!state.running) break;` после LLM-вызова), [background.js:1866](../../background.js) (`tab?.active && ...` молча отменяет подтверждение в фоне вместо явного запроса пользователю), [background.js:1917](../../background.js) (проверка совпадения URL/origin вкладки со снимком перед действием).

- [ ] **FIX-10: Убрать принудительный апгрейд `unverified → done` и подключить `JevGoal.canFinish` для вопросительных целей.**
  - **Места:** [background.js:5907-5918](../../background.js) (нарушает «Ложное готово = 0»), [background.js:5593](../../background.js) (`!isQuestionGoal(state.goal)` пропускает ÖBB № 23 и Idealo № 25).

- [ ] **FIX-11: Сохранять `p12SubmitGuard` в `chrome.storage.session` (чтобы защита от повторной отправки не сбрасывалась при перезапуске SW).**
  - **Место:** [background.js:13](../../background.js).

- [ ] **FIX-13: Скан чтения курсора (`__jevSampleScanPath`) должен читать основной контент страницы, а не гулять по верхнему меню.**
  - **Симптом:** в [jev-snapshot.js:560-600](../../jev-snapshot.js) `TreeWalker` берёт первые 8 текстовых узлов от `document.body` (и первые 2 кнопки) — это всегда шапка/верхнее меню, до контента курсор вообще не доходит.
  - **Решение:** выбирать корень сканирования `document.querySelector('main, article, [role="main"]') || document.body`, отбрасывать узлы внутри `header, nav, [role="navigation"], [role="banner"], footer, aside, [data-jev-internal]`, требовать осмысленные строки текста (`r.width >= 60`, длина текста `>= 12`), и аналогично для `examines` выбирать элементы из основного контента (fallback на всё видимое, если контента нет).

---

## 3. Что уже закрыто в этой сессии

- `v0.2.123` (`bc72671`): обработка `401/402/403/429` квот/лимитов без спама в `chrome://extensions` и без ретраев + Tailscale MCP Bridge.
- `v0.2.124` (`433fef5`): `cursor: pointer` кнопки, фильтрация перекрытых модалками элементов (`elementFromPoint`), фикс мёртвого кода стилизованных чекбоксов/радио.
- `v0.2.125` (`18d9956`): убрана `Uncaught (in promise) No tab with id` на закрытых вкладках (`safeSetBadge` + `tabs.onRemoved`).
- `v0.2.126` (`d77015e`): убрано зависание `executeAction` в фоновых/перекрытых вкладках (пропуск/cap `800ms` для rAF-анимации в `flashTarget`).
