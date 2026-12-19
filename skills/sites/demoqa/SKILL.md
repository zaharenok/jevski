---
name: demoqa
description: Учебный полигон DemoQA — droppable, slider, sortable и Practice Form для проверки жестов и форм Jevski на реальном сайте.
---

# DemoQA

Навык описывает demoqa.com — витрину интерактивных элементов (сайт-полигон для P1.1/P1.2 проверок).

## Когда применять

Когда задача явно указывает на DemoQA или нужна проверка жестов (перетаскивание, ползунок) и форм на реальном сайте без последствий.

## Ключевые секции

- Главная — карточки разделов: Elements (Text Box, Buttons), Forms (Practice Form), Interactions (Droppable, Slider, Resizable, Sortable).
- Droppable: перетащить чип «Drag me» в коробку «Drop here»; коробка желтеет и показывает «Dropped» — после отпускания проверять этот текст.
- Slider: ручка — нативный input[type=range]; после движения сверять отображаемое числовое значение с запрошенным (value-after-release).
- Practice Form: обычные поля с лейблами; после отправки открывается модалка со сводкой — сверять значения внутри модалки, затем закрыть её.
- Sortable: сетка коробок, порядок меняется перетаскиванием; после drag проверять новый порядок, а не факт движения.

## Ограничения

- Проверки: value-committed, field-values, form-result, region-changed.
- Требует скиллы drag-drop, keyboard, mouse-control.
