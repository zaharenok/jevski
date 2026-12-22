'use strict';
// v0.2.107 drawing fixes: composite goals («открой excalidraw и нарисуй …»)
// keep only the drawing part in the scene task, and JevScene.coerce repairs
// common model JSON deviations before geometry validation.
const test = require('node:test');
const assert = require('node:assert/strict');
globalThis.JevDrawingPlan = require('../src/core/drawing-plan.js');
globalThis.JevTask = require('../src/core/jev-task.js');
const JevScene = require('../src/core/jev-scene.js');

test('parse strips the navigation clause from composite drawing goals', () => {
  const parsed = JevScene.parse('открой excalidraw и нарисуй деревцо');
  assert.ok(parsed, 'scene detected');
  assert.equal(parsed.kind, 'scene');
  assert.equal(parsed.rawText, 'нарисуй деревцо');

  const parsed2 = JevScene.parse('открой jspaint.app и потом нарисуй домик');
  assert.ok(parsed2, 'scene detected with .app domain + потом');
  assert.equal(parsed2.rawText, 'нарисуй домик');

  const plain = JevScene.parse('нарисуй домик');
  assert.ok(plain);
  assert.equal(plain.rawText, 'нарисуй домик', 'plain goals unchanged');

  // nav verbs must not eat the subject when there is no clause split
  const single = JevScene.parse('открой excalidraw');
  assert.equal(single, null, 'nav-only goal is not a drawing');
});

test('parse tolerates the common «нариуй» typo (v0.3.10)', () => {
  // The user's actual goal from the excalidraw bug log — a typo must not
  // drop a drawing run into the generic decision loop (it died on vision).
  const typo = JevScene.parse('а нариуй ка девушку');
  assert.ok(typo, 'typo draw verb detected');
  assert.equal(typo.kind, 'scene');
  assert.equal(typo.rawText, 'а нариуй ка девушку', 'raw text kept for the scene model');

  assert.ok(JevScene.parse('нариуй котика'), 'bare typo verb');
  assert.ok(JevScene.parse('нарисуй домик'), 'regular verb still matches via нари[йс]');
});

test('parse does not fire on нари- words that are not drawing intents', () => {
  assert.equal(JevScene.parse('нарицательная стоимость акций'), null, 'нарицательн… is economics, not drawing');
  assert.equal(JevScene.parse('сколько будет 1500 / 0'), null, 'arithmetic stays arithmetic');
});

test('coerce unwraps nested scene containers', () => {
  const scene = JevScene.coerce({
    explanation: 'дерево',
    scene: { steps: [{ tool: 'draw', label: 'ствол', color: '#8b4513', points: [[50, 80], [50, 60], [50, 40], [50, 30]] }] }
  });
  assert.ok(scene);
  assert.deepEqual(Object.keys(scene), ['steps']);
  assert.equal(scene.steps.length, 1);
});

test('coerce fixes tool synonyms, named colors and {x,y} points', () => {
  const scene = JevScene.coerce({
    steps: [
      { type: 'rect', label: 'дом', color: 'красный', points: [{ x: 10, y: 10 }, { x: 40, y: 10 }, { x: 40, y: 40 }, { x: 10, y: 40 }] },
      { tool: 'circle', label: 'солнце', color: '#ff0', points: [[80, 15]] },
      { tool: 'polyline', label: 'трава', color: 'green', points: [[5, 90], [50, 92], [95, 90]] }
    ]
  });
  assert.ok(scene);
  const [house, sun, grass] = scene.steps;
  assert.equal(house.tool, 'rectangle');
  assert.equal(house.color, '#e03131'); // красный → COLORS hex
  assert.deepEqual(house.points, [[10, 10], [40, 40]]); // bbox corners
  assert.equal(sun.tool, 'ellipse');
  assert.equal(sun.color, '#ffff00'); // #ff0 → #ffff00
  assert.equal(grass.tool, 'line'); // 3-point polyline → line
  assert.deepEqual(grass.points, [[5, 90], [95, 90]]);
});

test('coerce clamps out-of-range coordinates and drops invalid strokes', () => {
  const scene = JevScene.coerce({
    steps: [
      { tool: 'draw', label: 'x', color: '#000000', points: [[-20, 300], [50, 50], [150, 40], [60, 60]] },
      { tool: 'ellipse', label: 'bad', color: 'нецвет', points: [] },
      { tool: 'магия', label: 'bad', color: '#000000', points: [[1, 1], [2, 2]] },
      'garbage',
      null
    ]
  });
  assert.ok(scene);
  assert.equal(scene.steps.length, 1);
  const [only] = scene.steps;
  assert.equal(only.tool, 'draw');
  for (const [x, y] of only.points) {
    assert.ok(x >= 0 && x <= 100 && y >= 0 && y <= 100, 'clamped to 0..100');
  }
});

test('coerce enforces limits: ≤16 strokes, ≤512 points', () => {
  const step = { tool: 'draw', label: 's', color: '#111111', points: Array.from({ length: 100 }, (_, i) => [i % 100, (i * 7) % 100]) };
  const scene = JevScene.coerce({ steps: Array.from({ length: 20 }, () => ({ ...step, points: [...step.points] })) });
  assert.ok(scene);
  assert.ok(scene.steps.length <= 16);
  const total = scene.steps.reduce((n, s) => n + s.points.length, 0);
  assert.ok(total <= 512);
});

test('coerced output passes JevScene.compile', () => {
  const scene = JevScene.coerce({
    steps: [
      { tool: 'rect', label: 'крона', color: 'зеленый', points: [{ x: 30, y: 10 }, { x: 70, y: 10 }, { x: 70, y: 45 }, { x: 30, y: 45 }] },
      { tool: 'rect', label: 'ствол', color: '#8b4513', points: [{ x: 46, y: 45 }, { x: 54, y: 80 }] }
    ]
  });
  assert.ok(scene);
  const res = JevScene.compile(scene, { x: 0, y: 0, width: 600, height: 600 }, 'board');
  assert.equal(res.ok, true, JSON.stringify(res).slice(0, 200));
});

test('parse detects clear-the-board intent and strips it from the scene task', () => {
  // the user's actual flow: delete the old art, then draw
  const p = JevScene.parse('удали рисунок и нарисуй цветок');
  assert.ok(p, 'scene detected');
  assert.equal(p.kind, 'scene');
  assert.equal(p.clearBoard, true);
  assert.equal(p.rawText, 'нарисуй цветок');

  // nav + clear + draw in one sentence, comma-separated
  const nav = JevScene.parse('открой excalidraw, удали рисунок и нарисуй цветок');
  assert.ok(nav);
  assert.equal(nav.clearBoard, true);
  assert.equal(nav.rawText, 'нарисуй цветок');

  // reversed order: draw first, delete clause at the end
  const rev = JevScene.parse('нарисуй цветок и удали рисунок');
  assert.ok(rev);
  assert.equal(rev.clearBoard, true);
  assert.equal(rev.rawText, 'нарисуй цветок');

  // clear-only task on a board
  const only = JevScene.parse('очисти холст');
  assert.ok(only);
  assert.equal(only.kind, 'clear');

  // non-drawing objects never hijack the flow
  assert.equal(JevScene.parse('удали строку в таблице'), null);
  assert.equal(JevScene.parse('удали сообщение из чата'), null);

  // negated clear never counts
  const neg = JevScene.parse('не удали рисунок, дорисуй цветок');
  assert.ok(neg);
  assert.ok(!neg.clearBoard, 'negated clear ignored');
  assert.equal(neg.rawText, 'не удали рисунок, дорисуй цветок');
});

test('parse never hijacks board-text goals (they belong to the text flow)', () => {
  for (const g of ['напиши текстом привет Олегу!', 'добавь текст Важное объявление', 'напиши «привет»', 'напечатай текст готово']) {
    assert.equal(JevScene.parse(g), null, JSON.stringify(g) + ' must go to the board-text flow');
  }
  // drawing goals still parse
  assert.ok(JevScene.parse('нарисуй домик'));
});

test('coerce returns null for junk input', () => {
  assert.equal(JevScene.coerce(null), null);
  assert.equal(JevScene.coerce('дерево'), null);
  assert.equal(JevScene.coerce({ steps: [] }), null);
  assert.equal(JevScene.coerce({ steps: [{ tool: 'draw', points: 'nope' }] }), null);
  assert.equal(JevScene.coerce({ foo: 1 }), null);
});
