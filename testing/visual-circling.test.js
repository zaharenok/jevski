'use strict';
// VIS-01..VIS-03 — visual circling package:
// 1. point-in-polygon / region filtering (lasso geometry, snapshot actions).
// 2. SVG handdrawn outline generation (deterministic, in-bounds, draw-in CSS).
// 3. Hint/overlay invariants: pointer-events:none + data-jev-internal + inert
//    for hints; pointer-events:auto only while the lasso overlay is active.
// 4. «обведи/highlight/circle …» routing: intent detection, target phrase,
//    deterministic element pick over snapshot actions.
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');

const V = require('../src/core/jev-visual.js');

// ── 1. Region geometry (VIS-03) ─────────────────────────────────────────

const SQUARE = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 100 }];

test('pointInPolygon: inside/outside/edge for a square', () => {
  assert.equal(V.pointInPolygon({ x: 50, y: 50 }, SQUARE), true, 'center inside');
  assert.equal(V.pointInPolygon({ x: 1, y: 99 }, SQUARE), true, 'corner area inside');
  assert.equal(V.pointInPolygon({ x: 150, y: 50 }, SQUARE), false, 'right outside');
  assert.equal(V.pointInPolygon({ x: -1, y: 50 }, SQUARE), false, 'left outside');
  assert.equal(V.pointInPolygon({ x: 50, y: 101 }, SQUARE), false, 'below outside');
});

test('pointInPolygon: concave lasso shape (user-drawn outline)', () => {
  // A C-shaped lasso: point in the notch is outside, point in the hook inside.
  const cShape = [
    { x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 30 },
    { x: 40, y: 30 }, { x: 40, y: 70 }, { x: 100, y: 70 },
    { x: 100, y: 100 }, { x: 0, y: 100 }
  ];
  assert.equal(V.pointInPolygon({ x: 20, y: 50 }, cShape), true, 'left bar inside');
  assert.equal(V.pointInPolygon({ x: 70, y: 50 }, cShape), false, 'notch outside');
  assert.equal(V.pointInPolygon({ x: 70, y: 15 }, cShape), true, 'top hook inside');
  assert.equal(V.pointInPolygon({ x: 70, y: 85 }, cShape), true, 'bottom hook inside');
});

test('pointInPolygon: degenerate input is safely false', () => {
  assert.equal(V.pointInPolygon({ x: 5, y: 5 }, []), false);
  assert.equal(V.pointInPolygon({ x: 5, y: 5 }, [{ x: 0, y: 0 }, { x: 10, y: 0 }]), false, '<3 vertices');
  assert.equal(V.pointInPolygon(null, SQUARE), false);
  assert.equal(V.pointInPolygon({ x: NaN, y: 5 }, SQUARE), false);
});

test('rectIntersectsPolygon: vertex inside, edge crossing, full overlap', () => {
  // Rect fully inside
  assert.equal(V.rectIntersectsPolygon({ x: 40, y: 40, w: 10, h: 10 }, SQUARE), true);
  // Rect corner inside (partially circled widget)
  assert.equal(V.rectIntersectsPolygon({ x: 90, y: 90, w: 40, h: 40 }, SQUARE), true);
  // Rect far away
  assert.equal(V.rectIntersectsPolygon({ x: 200, y: 200, w: 10, h: 10 }, SQUARE), false);
  // Polygon edge slices through the rect without any vertex inside either shape
  const sliver = [{ x: -50, y: 50 }, { x: 150, y: 50 }, { x: 150, y: 60 }, { x: -50, y: 60 }];
  assert.equal(V.rectIntersectsPolygon({ x: 10, y: 40, w: 20, h: 20 }, sliver), true, 'wide polygon edge crosses the rect');
});

test('regionElements keeps actions whose center is circled or rect touched', () => {
  const actions = [
    { node: 1, kind: 'click', label: 'Inside', rect: { x: 20, y: 20, w: 30, h: 20 } },
    { node: 2, kind: 'click', label: 'Outside', rect: { x: 300, y: 300, w: 50, h: 20 } },
    { node: 3, kind: 'fill', label: 'Touched', rect: { x: 90, y: 90, w: 60, h: 30 } },
    { node: 4, kind: 'click', label: 'No rect' },
    { node: 5, kind: 'click', label: 'Empty rect', rect: { x: 0, y: 0, w: 0, h: 0 } },
    { node: 1, kind: 'click', label: 'Inside dup', rect: { x: 20, y: 20, w: 30, h: 20 } }
  ];
  const kept = V.regionElements(SQUARE, actions);
  const nodes = kept.map(a => a.node);
  assert.deepEqual(nodes, [1, 3], 'center-inside + rect-intersection, deduped, invalid dropped');
});

test('polygonBBox computes the lasso bounding box', () => {
  const bbox = V.polygonBBox([{ x: 10, y: 20 }, { x: 60, y: 5 }, { x: 40, y: 80 }]);
  assert.deepEqual(bbox, { x: 10, y: 5, w: 50, h: 75 });
  assert.equal(V.polygonBBox([]), null);
});

test('regionContextLines formats a compact context block', () => {
  const region = {
    bbox: { x: 10.4, y: 5, w: 200.7, h: 100 },
    elements: [{ tag: 'button', label: 'Войти' }, { tag: 'a', label: 'Регистрация' }],
    text: '  Введите   логин и пароль  '
  };
  const line = V.regionContextLines(region);
  assert.match(line, /bbox \(10, 5, 201x100\)/);
  assert.match(line, /elements: button "Войти", a "Регистрация"/);
  assert.match(line, /text: "Введите логин и пароль"/);
  assert.equal(V.regionContextLines(null), '');
  assert.equal(V.regionContextLines({}), '');
});

test('regionChipLabel reports element and character counts', () => {
  assert.equal(V.regionChipLabel({ elements: [1, 2, 3], text: 'abcde' }), 'Область (3 эл., 5 симв.)');
  assert.equal(V.regionChipLabel(null), 'Область (0 эл., 0 симв.)');
});

// ── 2. Handdrawn outline (VIS-02) ────────────────────────────────────────

test('handdrawnOutline rect: closed smooth path, positive length, in-bounds', () => {
  const out = V.handdrawnOutline({ x: 100, y: 200, width: 120, height: 40 }, { seed: 3 });
  assert.match(out.d, /^M /, 'path starts with a move');
  assert.ok(out.length > 2 * (120 + 14) + 2 * (40 + 14) * 0.8, 'length covers the perimeter');
  for (const p of out.points) {
    assert.ok(p.x > 100 - 20 && p.x < 220 + 20, `x ${p.x} hugs the rect ±pad/jitter`);
    assert.ok(p.y > 200 - 20 && p.y < 240 + 20, `y ${p.y} hugs the rect ±pad/jitter`);
  }
});

test('handdrawnOutline ellipse: points stay near the oval band', () => {
  const rect = { x: 50, y: 50, w: 200, h: 60 };
  const out = V.handdrawnOutline(rect, { ellipse: true, seed: 11 });
  const cx = 150, cy = 80;
  const rx = 100 + 7 + 2, ry = 30 + 7 + 2;
  for (const p of out.points) {
    const dx = Math.abs(p.x - cx), dy = Math.abs(p.y - cy);
    assert.ok(dx <= rx * 1.15 + 2, `x ${p.x} within the oval band`);
    assert.ok(dy <= ry * 1.15 + 2, `y ${p.y} within the oval band`);
  }
  assert.match(out.d, /^M /);
});

test('handdrawnOutline: deterministic per seed, distinct across seeds', () => {
  const a1 = V.handdrawnOutline({ x: 0, y: 0, w: 100, h: 40 }, { seed: 5 });
  const a2 = V.handdrawnOutline({ x: 0, y: 0, w: 100, h: 40 }, { seed: 5 });
  const b = V.handdrawnOutline({ x: 0, y: 0, w: 100, h: 40 }, { seed: 6 });
  assert.equal(a1.d, a2.d, 'same seed → identical path');
  assert.notEqual(a1.d, b.d, 'different seed → organic wobble differs');
});

test('smoothPathD: quadratic chain and overshoot', () => {
  const d = V.smoothPathD([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }]);
  assert.match(d, /^M 0.0 0.0/);
  assert.match(d, /Q /, 'smoothed with quadratic segments');
  assert.match(d, /L /, 'ends with a line to the overshoot point');
});

// ── 3. Overlay invariants (VIS-02/VIS-03) ───────────────────────────────

const gestureSrc = fs.readFileSync(require.resolve('../src/core/jev-gesture.js'), 'utf8');

test('hint host keeps the snapshot-safe invariants', () => {
  assert.match(gestureSrc, /host\.setAttribute\('data-jev-internal', 'hint'\)/, 'hint host excluded from snapshots');
  assert.match(gestureSrc, /try \{ host\.inert = true; \} catch/, 'hint host is inert');
  assert.match(gestureSrc, /\.jev-hint-root \{[^}]*pointer-events: none/, 'hint root never takes the pointer');
  assert.match(gestureSrc, /pointer-events:none!important/, 'hint host CSS forces pointer-events:none');
  // Draw-in animation + reduced-motion instant paint (VIS-02)
  assert.match(gestureSrc, /jev-draw 450ms ease-out forwards/, 'stroke draws in ~450ms');
  assert.match(gestureSrc, /@media \(prefers-reduced-motion: reduce\) \{\s*\.jev-hand-path \{ animation: none/, 'reduced motion paints instantly');
  assert.match(gestureSrc, /stroke-dashoffset: var\(--jev-dlen/, 'dashoffset draw-in via --jev-dlen');
});

test('region overlay: crosshair while active, pointer released on finish, snapshot-excluded', () => {
  assert.match(gestureSrc, /host\.setAttribute\('data-jev-internal', 'region'\)/, 'region host excluded from snapshots');
  assert.match(gestureSrc, /\.jev-region-root \{[^}]*cursor: crosshair/, 'crosshair cursor while drawing');
  assert.match(gestureSrc, /\.jev-region-root\.done \{ pointer-events: none/, 'overlay releases the pointer after pointerup');
  assert.match(gestureSrc, /REGION_MIN_BBOX = 12/, 'tiny drags never produce a region');
  assert.match(gestureSrc, /e\.key === 'Escape'/, 'Escape cancels');
  assert.match(gestureSrc, /'contextmenu', onCancel/, 'right click cancels');
  assert.match(gestureSrc, /try \{ session\.host\.inert = true; \} catch/, 'inert restored during the fade');
});

test('jev-gesture test API exposes region helpers via vm harness', () => {
  const sandbox = {
    window: { innerWidth: 800, innerHeight: 600, addEventListener() {}, removeEventListener() {}, __JEV_TEST__: true },
    document: { addEventListener() {}, removeEventListener() {}, documentElement: { clientWidth: 800, clientHeight: 600 } },
    console: { log() {}, warn() {}, error() {} },
    performance: { now: () => 0 },
    module: { exports: {} }
  };
  sandbox.Event = function Event() {};
  sandbox.KeyboardEvent = function KeyboardEvent() {};
  vm.createContext(sandbox);
  vm.runInContext(gestureSrc, sandbox);
  const exported = sandbox.module.exports;
  // Node export surface (slider + VIS helpers)
  assert.equal(typeof exported.fallbackHanddrawnOutline, 'function');
  assert.equal(typeof exported.regionPointInPoly, 'function');
  assert.equal(exported.REGION_HOST_ID, '__jev-region-host');
  const out = exported.fallbackHanddrawnOutline({ x: 10, y: 10, width: 100, height: 30 });
  assert.match(out.d, /^M /);
  assert.ok(out.length > 0);
  assert.equal(exported.regionPointInPoly({ x: 5, y: 5 }, [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }]), true);
  // Browser test surface
  const api = sandbox.window.__jevVisualTestApi;
  assert.ok(api, '__jevVisualTestApi registered');
  assert.equal(api.REGION_HOST_ID, '__jev-region-host');
  assert.equal(typeof api.regionPolygonBBox, 'function');
  assert.equal(typeof api.regionCollectElements, 'function');
  assert.equal(typeof api.regionCollectText, 'function');
  // Region overlay public surface
  assert.ok(sandbox.window.__jevRegionSelect, '__jevRegionSelect registered');
  assert.equal(sandbox.window.__jevRegionSelect.HOST_ID, '__jev-region-host');
  assert.equal(sandbox.window.__jevRegionSelect.isActive(), false);
});

// ── 4. «обведи …» routing (VIS-01) ──────────────────────────────────────

test('highlightIntent: circling verbs in Russian and English', () => {
  const ru = V.highlightIntent('обведи кнопку Войти');
  assert.ok(ru, 'обведи matches');
  assert.equal(ru.phrase, 'кнопку войти');
  assert.equal(ru.arrow, false);

  assert.ok(V.highlightIntent('Обведи поле email'), 'capitalized + field');
  assert.ok(V.highlightIntent('окружи рамкой логотип'), 'окружи + рамкой');
  assert.ok(V.highlightIntent('обведи, пожалуйста, чекбокс «Согласен»'), 'politeness stripped');

  const en = V.highlightIntent('highlight the login button');
  assert.ok(en, 'highlight matches');
  assert.equal(en.phrase, 'the login button');

  const circle = V.highlightIntent('circle the submit button');
  assert.ok(circle, 'circle matches');
  assert.equal(circle.phrase, 'the submit button');
});

test('highlightIntent: arrow phrasing sets arrow mode', () => {
  const a = V.highlightIntent('покажи стрелкой кнопку Войти');
  assert.ok(a, 'покажи стрелкой matches');
  assert.equal(a.arrow, true);
  const b = V.highlightIntent('обведи иконку профиля');
  assert.equal(b.arrow, false, 'plain circling has no arrow');
});

test('highlightIntent: bare показать only with a concrete UI noun', () => {
  assert.ok(V.highlightIntent('покажи кнопку Войти'), 'UI noun → highlight');
  assert.equal(V.highlightIntent('покажи цены'), null, 'research question stays a question');
  assert.equal(V.highlightIntent('покажи как это работает'), null, 'guide phrasing stays with JevTask.control');
  assert.equal(V.highlightIntent('где кнопка входа?'), null, 'anchored — questions never hijack');
  assert.equal(V.highlightIntent('найди игру 2048'), null, 'other verbs untouched');
  assert.equal(V.highlightIntent(''), null);
});

test('highlightTargetPhrase strips the verb from every phrasing', () => {
  assert.equal(V.highlightTargetPhrase('обведи кнопку Войти'), 'кнопку войти');
  assert.equal(V.highlightTargetPhrase('highlight the login button'), 'the login button');
  assert.equal(V.highlightTargetPhrase('circle the submit button.'), 'the submit button');
});

test('pickHighlightCandidate: deterministic match over snapshot actions', () => {
  const actions = [
    { node: 4, kind: 'click', label: 'Регистрация', rect: { x: 0, y: 0, w: 100, h: 30 } },
    { node: 7, kind: 'click', label: 'Войти', rect: { x: 120, y: 0, w: 80, h: 30 } },
    { node: 9, kind: 'fill', label: 'Email', rect: { x: 0, y: 40, w: 200, h: 30 } }
  ];
  const pick = V.pickHighlightCandidate('кнопку войти', actions, {});
  assert.ok(pick, 'found a candidate');
  assert.equal(pick.node, 7);
  assert.deepEqual(pick.rect, { x: 120, y: 0, width: 80, height: 30 });
  // Context segment (guard[13]) can rescue labels that miss the token.
  const pick2 = V.pickHighlightCandidate('строку email', actions, { 9: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 'Enter your Email address here'] });
  assert.ok(pick2 && pick2.node === 9, 'guard context scores too');
});

test('pickHighlightCandidate: no match → null, ties broken deterministically', () => {
  const actions = [
    { node: 4, kind: 'click', label: 'Регистрация', rect: { x: 0, y: 0, w: 100, h: 30 } }
  ];
  assert.equal(V.pickHighlightCandidate('кнопку войти', actions, {}), null, 'zero-hit candidate rejected');
  assert.equal(V.pickHighlightCandidate('кнопку', [], {}), null, 'empty actions');
  assert.equal(V.pickHighlightCandidate('кнопку', null, {}), null, 'null actions');
  const dup = [
    { node: 5, kind: 'click', label: 'Войти', rect: { x: 0, y: 0, w: 40, h: 30 } },
    { node: 6, kind: 'click', label: 'Войти', rect: { x: 0, y: 40, w: 40, h: 30 } }
  ];
  const tie = V.pickHighlightCandidate('кнопку войти', dup, {});
  assert.equal(tie.node, 5, 'equal score → larger area wins; equal area → lower node id');
});

test('highlight routing is wired into handleChatMessage before the click pipeline', () => {
  const bg = fs.readFileSync(require.resolve('../src/background.js'), 'utf8');
  assert.match(bg, /const assisted = await runTaskControl\(activeTab\.id,userMessage\);\s*\n\s*if \(assisted\) return assisted;\s*\n\s*\/\/ VIS-01[\s\S]*?const highlighted = await runHighlightCommand\(activeTab\.id, userMessage, history\);\s*\n\s*if \(highlighted\) return highlighted;/,
    'highlight command handled right after the guide task, before TypeSafe');
  assert.match(bg, /if \(!JevVisual\.highlightIntent\(goal\)\) return null;/, 'non-highlight goals pass through untouched');
  assert.match(bg, /files: \['src\/core\/jev-visual\.js', 'src\/core\/jev-snapshot\.js', 'src\/core\/jev-gesture\.js'\]/, 'MAIN world gets jev-visual.js');
  assert.match(bg, /case 'START_REGION_SELECT':/, 'region-select route registered');
  assert.match(bg, /selectedRegion: \(msgRegion && typeof msgRegion === 'object'\) \? msgRegion : null/, 'auto loop carries the region');
});

test('region messages are relayed through content.js', () => {
  const content = fs.readFileSync(require.resolve('../src/content.js'), 'utf8');
  assert.match(content, /message\.type === 'REGION_SELECT'/);
  assert.match(content, /JEV_REGION_SELECT.*150000/s, 'long relay timeout for user interaction');
  assert.match(content, /message\.type === 'REGION_CANCEL'/);
  const bg = fs.readFileSync(require.resolve('../src/background.js'), 'utf8');
  assert.match(bg, /src\/core\/jev-visual\.js/, 'visual helpers injected into the MAIN world via chrome.scripting');
});

// ── End-to-end routing over the real background.js (vm harness) ─────────

const path = require('node:path');
const ROOT = path.join(__dirname, '..');

function loadBackground(extra = {}) {
  const code = fs.readFileSync(path.join(ROOT, 'src', 'background.js'), 'utf8');
  const L = { addListener() {} };
  const sent = []; // every chrome.tabs.sendMessage payload
  const ctx = {
    console,
    setTimeout: () => 0, setInterval: () => 0, clearTimeout() {}, clearInterval() {},
    AbortSignal, crypto: { randomUUID: () => 'x' },
    importScripts(...files) {
      for (const f of files) {
        vm.runInContext(fs.readFileSync(path.join(ROOT, 'src', f), 'utf8'), ctx, { filename: f });
      }
    },
    chrome: {
      runtime: { onMessage: L, onInstalled: L, onStartup: L, getURL: p => p, id: 'test', sendMessage: async () => null },
      storage: { local: { get: async () => ({}), set: async () => {} } },
      tabs: {
        get: async () => ({ id: 1, url: 'https://example.com/' }), // NOTE: no `.active` — VIS-01 dropped that gate
        query: async () => [{ id: 1, url: 'https://example.com/' }],
        sendMessage: async (tabId, msg) => {
          sent.push(msg);
          if (msg.type === 'PING') return { success: true, ready: true };
          if (msg.type === 'SERIALIZE_DOM') return { success: true, dom: ctx.__dom };
          if (msg.type === 'EXECUTE_ACTION') return { success: true };
          return { success: true };
        },
        onUpdated: L, onRemoved: L, onActivated: L,
        group: async () => 42, ungroup: async () => {},
        create: async () => ({ id: 2 }), update: async () => ({})
      },
      scripting: { executeScript: async () => ({}), insertCSS: async () => ({}), removeCSS: async () => ({}) },
      alarms: { create() {}, onAlarm: L },
      sidePanel: { setOptions() {}, setPanelBehavior: () => ({ catch() {} }), open: async () => {} },
      action: { setBadgeText() {}, setBadgeBackgroundColor() {}, onClicked: L },
      tabGroups: { update: async () => ({}), query: async () => [] },
      commands: { onCommand: L },
      webNavigation: { onCommitted: L },
      contextMenus: { create() {}, onClicked: L }
    },
    fetch: async () => ({ ok: true, status: 200, json: async () => ({}) }),
    ...extra
  };
  vm.createContext(ctx);
  ctx.__dom = {
    url: 'https://example.com/', title: 'Example', text: 'Войти в аккаунт',
    actions: [
      { node: 5, id: 'e5', kind: 'click', label: 'Войти', rect: { x: 10, y: 10, w: 80, h: 24 } },
      { node: 6, id: 'e6', kind: 'click', label: 'Регистрация', rect: { x: 100, y: 10, w: 110, h: 24 } }
    ],
    guards: {}
  };
  vm.runInContext(code + '\n;globalThis.__x = { runHighlightCommand, buildTypesafeRequest, JevVisual, JevP12 };', ctx);
  return { ctx, sent, x: ctx.__x };
}

test('vm harness: «обведи кнопку Войти» circles the element — no click', async () => {
  const { sent, x } = loadBackground();
  const res = await x.runHighlightCommand(1, 'обведи кнопку Войти');
  assert.ok(res, 'highlight command handled (not passed to the click pipeline)');
  assert.equal(res.success, true);
  assert.match(res.content, /Обвёл/);
  assert.match(res.content, /Войти/);
  assert.match(res.content, /Клик не выполнялся/, 'explicitly click-free');
  // Exactly one page action went out — the hint, hand-drawn, 12s, no click.
  const actions = sent.filter(m => m.type === 'EXECUTE_ACTION');
  assert.equal(actions.length, 1, 'only the hint action was executed');
  const a = actions[0].action;
  assert.equal(a.kind, 'hint');
  assert.equal(a.frame, true);
  assert.equal(a.style, 'handdrawn');
  assert.equal(a.circle, true, 'plain circling draws the oval');
  assert.equal(a.arrow, false);
  assert.equal(a.durationMs, 12000);
  assert.deepEqual(JSON.parse(JSON.stringify(a.target)), { x: 10, y: 10, width: 80, height: 24 });
});

test('vm harness: restricted page gets a polite refusal, nothing injected', async () => {
  const { sent, ctx, x } = loadBackground();
  ctx.chrome.tabs.get = async () => ({ id: 1, url: 'chrome://settings/' });
  const res = await x.runHighlightCommand(1, 'обведи кнопку Сохранить');
  assert.ok(res);
  assert.equal(res.success, false);
  assert.match(res.content, /служебных страницах/);
  assert.equal(sent.length, 0, 'no DOM traffic on a restricted page');
});

test('vm harness: local and document schemes are restricted (no file:// reads via the agent)', () => {
  const { ctx } = loadBackground();
  for (const url of ['file:///etc/passwd', 'ftp://intranet/x', 'data:text/html,<script>', 'javascript:alert(1)', 'view-source:https://x']) {
    assert.equal(ctx.isRestrictedUrl(url), true, url + ' must be refused');
  }
  assert.equal(ctx.isRestrictedUrl('https://example.com/'), false, 'normal https keeps working');
});

test('vm harness: non-highlight goal passes through untouched', async () => {
  const { sent, x } = loadBackground();
  const res = await x.runHighlightCommand(1, 'нажми кнопку Войти');
  assert.equal(res, null, 'click goals keep the normal pipeline');
  assert.equal(sent.length, 0);
});

test('vm harness: buildTypesafeRequest ships selected_region + rules hint', () => {
  const { x } = loadBackground();
  const dom = {
    url: 'https://example.com/', title: 'Example', text: 'hello world',
    actions: [{ node: 1, id: 'e1', kind: 'click', label: 'A', rect: { x: 0, y: 0, w: 5, h: 5 } }],
    guards: {}
  };
  const region = { bbox: { x: 1, y: 2, w: 30, h: 40 }, elements: [{ tag: 'button', label: 'A' }], text: 'hi there' };
  const req = x.buildTypesafeRequest(dom, 'нажми A', [], null, null, null, { selectedRegion: region });
  assert.ok(req.state.selected_region, 'structured region state present');
  assert.deepEqual(JSON.parse(JSON.stringify(req.state.selected_region.bbox)), { x: 1, y: 2, w: 30, h: 40 });
  assert.match(req.state.selected_region.elements[0], /button "A"/);
  assert.equal(req.state.selected_region.text, 'hi there');
  assert.match(req.questions.operation.instructions.rules, /circled a region/);
  const bare = x.buildTypesafeRequest(dom, 'нажми A', [], null, null, null, {});
  assert.equal(bare.state.selected_region, undefined, 'no region → no state, no rules line');
  assert.doesNotMatch(bare.questions.operation.instructions.rules, /circled a region/);
});
