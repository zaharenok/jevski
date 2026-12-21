'use strict';
// L2 Quadtree Visual Grounding (jev-quadtree.js):
// 1. subdivideBox — 2×2 / 3×3 sector geometry, reading order, centers, coverage.
// 2. parseSectorChoice — clean digits, noisy prose, JSON, fences, 0/none/out-of-range.
// 3. locateTargetInImage — 2-level & 3-level convergence, DPR mapping, early
//    abort on "not visible", trace shape, input validation (all via injected
//    askSector/renderCrop — no images, no network).
// 4. cropAndOverlayGrid — browser-only guard in Node.
// 5. jev-mcp.js TOOLS wiring + background.js wiring (source checks).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const Q = require('../src/core/jev-quadtree.js');

// ── 1. subdivideBox ──────────────────────────────────────────────────────

test('subdivideBox: 2×2 exact cells in reading order TL,TR,BL,BR', () => {
  const cells = Q.subdivideBox({ x: 0, y: 0, w: 100, h: 100 }, 2);
  assert.equal(cells.length, 4);
  assert.deepEqual(cells.map(c => c.id), [1, 2, 3, 4]);
  assert.deepEqual(cells[0], { id: 1, x: 0, y: 0, w: 50, h: 50, cx: 25, cy: 25 }, 'TL');
  assert.deepEqual(cells[1], { id: 2, x: 50, y: 0, w: 50, h: 50, cx: 75, cy: 25 }, 'TR');
  assert.deepEqual(cells[2], { id: 3, x: 0, y: 50, w: 50, h: 50, cx: 25, cy: 75 }, 'BL');
  assert.deepEqual(cells[3], { id: 4, x: 50, y: 50, w: 50, h: 50, cx: 75, cy: 75 }, 'BR');
});

test('subdivideBox: 2×2 respects the box origin', () => {
  const cells = Q.subdivideBox({ x: 10, y: 20, w: 100, h: 60 }, 2);
  assert.deepEqual(cells[0], { id: 1, x: 10, y: 20, w: 50, h: 30, cx: 35, cy: 35 });
  assert.deepEqual(cells[3], { id: 4, x: 60, y: 50, w: 50, h: 30, cx: 85, cy: 65 });
});

test('subdivideBox: 3×3 ids 1..9 left→right, top→bottom', () => {
  const cells = Q.subdivideBox({ x: 0, y: 0, w: 300, h: 300 }, 3);
  assert.equal(cells.length, 9);
  assert.deepEqual(cells.map(c => c.id), [1, 2, 3, 4, 5, 6, 7, 8, 9]);
  assert.deepEqual([cells[0].x, cells[0].y], [0, 0], 'cell 1 top-left');
  assert.deepEqual([cells[2].x, cells[2].y], [200, 0], 'cell 3 top-right');
  assert.deepEqual([cells[4].x, cells[4].y], [100, 100], 'cell 5 center');
  assert.deepEqual([cells[8].x, cells[8].y], [200, 200], 'cell 9 bottom-right');
  for (const c of cells) {
    assert.equal(c.w, 100);
    assert.equal(c.h, 100);
  }
});

test('subdivideBox: cells tile the box with no overlap', () => {
  for (const grid of [2, 3]) {
    const cells = Q.subdivideBox({ x: 0, y: 0, w: 300, h: 200 }, grid);
    let area = 0;
    for (const c of cells) {
      area += c.w * c.h;
      assert.ok(c.x >= 0 && c.y >= 0, 'in bounds');
      assert.ok(c.x + c.w <= 300 + 1e-9 && c.y + c.h <= 200 + 1e-9, 'within box');
      for (const d of cells) {
        if (d === c) continue;
        const overlap = c.x < d.x + d.w - 1e-9 && d.x < c.x + c.w - 1e-9 &&
          c.y < d.y + d.h - 1e-9 && d.y < c.y + c.h - 1e-9;
        assert.equal(overlap, false, `cells ${c.id} and ${d.id} overlap`);
      }
    }
    assert.ok(Math.abs(area - 300 * 200) < 1e-6, 'total area preserved');
  }
});

test('subdivideBox: invalid input → empty array', () => {
  assert.deepEqual(Q.subdivideBox(null, 2), []);
  assert.deepEqual(Q.subdivideBox(undefined, 2), []);
  assert.deepEqual(Q.subdivideBox({ x: 0, y: 0, w: 0, h: 100 }, 2), []);
  assert.deepEqual(Q.subdivideBox({ x: NaN, y: 0, w: 100, h: 100 }, 2), []);
});

// grid=0 coerces to the default 2, so a valid box returns 4 cells.
test('subdivideBox: bad grid falls back to 2×2', () => {
  assert.equal(Q.subdivideBox({ x: 0, y: 0, w: 100, h: 100 }, 0).length, 4);
  assert.equal(Q.subdivideBox({ x: 0, y: 0, w: 100, h: 100 }).length, 4, 'default grid = 2');
});

// ── 2. parseSectorChoice ────────────────────────────────────────────────

test('parseSectorChoice: clean digits', () => {
  assert.deepEqual(Q.parseSectorChoice('2'), { found: true, sector: 2 });
  assert.deepEqual(Q.parseSectorChoice('1'), { found: true, sector: 1 });
  assert.deepEqual(Q.parseSectorChoice('4'), { found: true, sector: 4 });
  assert.deepEqual(Q.parseSectorChoice(' 3 \n'), { found: true, sector: 3 });
});

test('parseSectorChoice: noisy prose and decorations', () => {
  assert.deepEqual(Q.parseSectorChoice('Sector 2'), { found: true, sector: 2 });
  assert.deepEqual(Q.parseSectorChoice('[2]'), { found: true, sector: 2 });
  assert.deepEqual(Q.parseSectorChoice('(3)'), { found: true, sector: 3 });
  assert.deepEqual(Q.parseSectorChoice('#4'), { found: true, sector: 4 });
  assert.deepEqual(Q.parseSectorChoice('The icon is in sector 3.'), { found: true, sector: 3 });
  assert.deepEqual(Q.parseSectorChoice('```2```'), { found: true, sector: 2 });
  assert.deepEqual(Q.parseSectorChoice('```\n4\n```'), { found: true, sector: 4 });
  assert.deepEqual(Q.parseSectorChoice('At 512, 384 — that is sector 2.'), { found: true, sector: 2 }, 'coordinate noise skipped');
});

test('parseSectorChoice: JSON replies', () => {
  assert.deepEqual(Q.parseSectorChoice('{"sector": 2}'), { found: true, sector: 2 });
  assert.deepEqual(Q.parseSectorChoice('{"answer": 3}'), { found: true, sector: 3 });
  assert.deepEqual(Q.parseSectorChoice('{"choice": "4"}'), { found: true, sector: 4 });
  assert.deepEqual(Q.parseSectorChoice('```json\n{"sector": 1}\n```'), { found: true, sector: 1 });
});

test('parseSectorChoice: 0 / none / empty → not found', () => {
  assert.deepEqual(Q.parseSectorChoice('0'), { found: false, sector: 0 });
  assert.deepEqual(Q.parseSectorChoice('{"sector": 0}'), { found: false, sector: 0 });
  assert.deepEqual(Q.parseSectorChoice('none'), { found: false, sector: 0 });
  assert.deepEqual(Q.parseSectorChoice('Not visible'), { found: false, sector: 0 });
  assert.deepEqual(Q.parseSectorChoice(''), { found: false, sector: 0 });
  assert.deepEqual(Q.parseSectorChoice(null), { found: false, sector: 0 });
  assert.deepEqual(Q.parseSectorChoice(undefined), { found: false, sector: 0 });
  assert.deepEqual(Q.parseSectorChoice('I cannot see it anywhere'), { found: false, sector: 0 });
});

test('parseSectorChoice: out of range → not found', () => {
  assert.deepEqual(Q.parseSectorChoice('5'), { found: false, sector: 0 }, '5 > maxId 4');
  assert.deepEqual(Q.parseSectorChoice('9'), { found: false, sector: 0 });
  assert.deepEqual(Q.parseSectorChoice('12'), { found: false, sector: 0 });
  assert.deepEqual(Q.parseSectorChoice('{"sector": 7}'), { found: false, sector: 0 }, '7 > 4');
});

test('parseSectorChoice: maxId 9 for 3×3 grids', () => {
  assert.deepEqual(Q.parseSectorChoice('7', 9), { found: true, sector: 7 });
  assert.deepEqual(Q.parseSectorChoice('9', 9), { found: true, sector: 9 });
  assert.deepEqual(Q.parseSectorChoice('10', 9), { found: false, sector: 0 });
});

// ── 3. boxCenter / buildQuadtreePrompt ──────────────────────────────────

test('boxCenter: rounds to integer pixels', () => {
  assert.deepEqual(Q.boxCenter({ x: 0, y: 0, w: 100, h: 100 }), { x: 50, y: 50 });
  assert.deepEqual(Q.boxCenter({ x: 10, y: 20, w: 51, h: 51 }), { x: 36, y: 46 }, '10+25.5 → 36');
  assert.deepEqual(Q.boxCenter({ x: 0, y: 0, w: 75, h: 75 }), { x: 38, y: 38 }, '37.5 rounds up');
});

test('buildQuadtreePrompt: short, digit-only contract', () => {
  const p = Q.buildQuadtreePrompt('red close button', 1, 2);
  assert.ok(p.includes('red close button'), 'target present');
  assert.ok(/1-4/.test(p), 'digit range present');
  assert.ok(p.includes('0'), 'zero escape present');
  assert.ok(/only/i.test(p), 'digit-only instruction');
  assert.ok(p.split(/\s+/).length < 60, 'ultra-short');
  const p9 = Q.buildQuadtreePrompt('the blue star', 2, 3);
  assert.ok(/1-9/.test(p9), '3×3 range');
});

// ── 4. locateTargetInImage ──────────────────────────────────────────────

// Scripted sector answers per level; counts calls for assertions.
function scriptedAsk(answers) {
  const calls = [];
  return {
    calls,
    askSector: async (_dataUrl, _prompt, level) => {
      calls.push(level);
      const a = answers.shift();
      if (a === undefined) throw new Error('askSector called more times than scripted');
      return a;
    }
  };
}

test('locateTargetInImage: full 2-level convergence', async () => {
  const { calls, askSector } = scriptedAsk(['2', '3']);
  const crops = [];
  const t0 = Date.now();
  const res = await Q.locateTargetInImage({
    imageWidth: 1000,
    imageHeight: 800,
    target: 'red close button',
    depth: 2,
    finalGrid: 2,
    askSector,
    renderCrop: async (box, grid, level) => { crops.push({ box: { ...box }, grid, level }); return 'data:image/jpeg;base64,mock'; }
  });
  assert.equal(res.found, true);
  // L1: full → sector 2 = TR quadrant; L2: of TR → sector 3 = BL sub-cell.
  assert.deepEqual(res.box, { x: 500, y: 200, w: 250, h: 200 });
  assert.deepEqual([res.x, res.y], [625, 300]);
  assert.deepEqual(crops, [
    { box: { x: 0, y: 0, w: 1000, h: 800 }, grid: 2, level: 1 },
    { box: { x: 500, y: 0, w: 500, h: 400 }, grid: 2, level: 2 }
  ]);
  assert.deepEqual(calls, [1, 2]);
  assert.equal(res.levelsRun, 2);
  assert.equal(res.trace.length, 2);
  assert.deepEqual(res.trace.map(t => t.sector), [2, 3]);
  assert.deepEqual(res.trace.map(t => t.raw), ['2', '3']);
  assert.equal(typeof res.ms, 'number');
  assert.ok(res.ms >= 0 && res.ms <= Date.now() - t0 + 5);
});

test('locateTargetInImage: 3-level with finalGrid 3', async () => {
  const { askSector } = scriptedAsk(['4', '1', '9']);
  const res = await Q.locateTargetInImage({
    imageWidth: 900,
    imageHeight: 900,
    target: 'blue star icon',
    depth: 3,
    finalGrid: 3,
    askSector,
    renderCrop: async () => 'data:image/jpeg;base64,mock'
  });
  assert.equal(res.found, true);
  // L1 grid2 '4' → BR {450,450,450,450}; L2 grid2 '1' → TL {450,450,225,225};
  // L3 grid3 '9' → bottom-right ninth {600,600,75,75}.
  assert.deepEqual(res.box, { x: 600, y: 600, w: 75, h: 75 });
  assert.deepEqual([res.x, res.y], [638, 638], 'Math.round(637.5) = 638');
  assert.equal(res.levelsRun, 3);
  assert.deepEqual(res.trace.map(t => t.grid), [2, 2, 3], 'final level uses finalGrid');
});

test('locateTargetInImage: depth 1 uses finalGrid directly', async () => {
  const { askSector } = scriptedAsk(['5']);
  const res = await Q.locateTargetInImage({
    imageWidth: 300, imageHeight: 300,
    target: 'chart spike', depth: 1, finalGrid: 3,
    askSector, renderCrop: async () => 'x'
  });
  assert.equal(res.found, true);
  // 3×3 cell 5 = center {100,100,100,100}, center (150,150).
  assert.deepEqual(res.box, { x: 100, y: 100, w: 100, h: 100 });
  assert.deepEqual([res.x, res.y], [150, 150]);
  assert.deepEqual(res.trace.map(t => t.grid), [3]);
});

test('locateTargetInImage: dpr 2 maps results back to CSS pixels', async () => {
  const { askSector } = scriptedAsk(['2', '3']);
  const res = await Q.locateTargetInImage({
    imageWidth: 1000, imageHeight: 800,
    target: 'red close button',
    depth: 2, finalGrid: 2,
    dpr: 2,
    askSector, renderCrop: async () => 'x'
  });
  assert.equal(res.found, true);
  assert.deepEqual([res.x, res.y], [312.5, 150], 'image px / dpr');
  assert.deepEqual(res.box, { x: 250, y: 100, w: 125, h: 100 });
  assert.deepEqual(res.boxImage, { x: 500, y: 200, w: 250, h: 200 }, 'raw image box preserved');
});

test('locateTargetInImage: sector 0 aborts early with found:false', async () => {
  const { calls, askSector } = scriptedAsk(['0']);
  const res = await Q.locateTargetInImage({
    imageWidth: 1000, imageHeight: 800,
    target: 'red close button',
    depth: 3, finalGrid: 2,
    askSector, renderCrop: async () => 'x'
  });
  assert.equal(res.found, false);
  assert.equal(res.levelsRun, 1, 'stopped after the first level');
  assert.deepEqual(calls, [1], 'askSector called exactly once');
  assert.equal(res.trace.length, 1);
  assert.deepEqual(res.trace[0], {
    level: 1, grid: 2,
    box: { x: 0, y: 0, w: 1000, h: 800 },
    raw: '0', sector: 0, found: false,
    prompt: res.trace[0].prompt
  });
  assert.ok(res.trace[0].prompt.includes('red close button'));
});

test('locateTargetInImage: "none" reply aborts, noisy mid-run replies still converge', async () => {
  const noneRes = await Q.locateTargetInImage({
    imageWidth: 1000, imageHeight: 800,
    target: 'red close button', depth: 2, finalGrid: 2,
    askSector: async () => 'none',
    renderCrop: async () => 'x'
  });
  assert.equal(noneRes.found, false);
  assert.equal(noneRes.levelsRun, 1);

  const { askSector } = scriptedAsk(['Sector 1', '```json\n{"sector": 4}\n```']);
  const okRes = await Q.locateTargetInImage({
    imageWidth: 800, imageHeight: 600,
    target: 'yellow dot', depth: 2, finalGrid: 2,
    askSector, renderCrop: async () => 'x'
  });
  assert.equal(okRes.found, true);
  // L1 'Sector 1' → TL {0,0,400,300}; L2 '4' → BR {200,150,200,150}.
  assert.deepEqual(okRes.box, { x: 200, y: 150, w: 200, h: 150 });
  assert.deepEqual(okRes.trace.map(t => t.sector), [1, 4]);
});

test('locateTargetInImage: depth is clamped to 1..3, finalGrid coerced to 2|3', async () => {
  const { askSector } = scriptedAsk(['1', '1', '1']);
  const res = await Q.locateTargetInImage({
    imageWidth: 400, imageHeight: 400,
    target: 'target', depth: 7, finalGrid: 9, // 9 → coerced to 2
    askSector, renderCrop: async () => 'x'
  });
  assert.equal(res.levelsRun, 3, 'depth clamped to 3');
  assert.deepEqual(res.trace.map(t => t.grid), [2, 2, 2], 'finalGrid 9 coerced to 2');
  // All-'1' (TL) narrowing: 400→200→100→50 → final box {0,0,50,50} → center (25,25).
  assert.deepEqual([res.x, res.y], [25, 25]);
});

test('locateTargetInImage: input validation throws TypeError', async () => {
  const ask = async () => '1';
  const crop = async () => 'x';
  await assert.rejects(
    () => Q.locateTargetInImage({ imageWidth: 0, imageHeight: 100, target: 'x', askSector: ask, renderCrop: crop }),
    TypeError
  );
  await assert.rejects(
    () => Q.locateTargetInImage({ imageWidth: 100, imageHeight: 100, target: '', askSector: ask, renderCrop: crop }),
    TypeError
  );
  await assert.rejects(
    () => Q.locateTargetInImage({ imageWidth: 100, imageHeight: 100, target: 'x', renderCrop: crop }),
    TypeError
  );
  await assert.rejects(
    () => Q.locateTargetInImage({ imageWidth: 100, imageHeight: 100, target: 'x', askSector: ask }),
    TypeError
  );
});

test('locateTargetInImage: full convergence runs in <5ms', async () => {
  const { askSector } = scriptedAsk(['2', '3']);
  const res = await Q.locateTargetInImage({
    imageWidth: 1920, imageHeight: 1080,
    target: 'play button', depth: 2, finalGrid: 2,
    askSector, renderCrop: async () => 'x'
  });
  assert.equal(res.found, true);
  assert.ok(res.ms < 5, `injected loop must be near-instant, got ${res.ms}ms`);
});

// ── 5. cropAndOverlayGrid: browser-only guard ───────────────────────────

test('cropAndOverlayGrid: throws a clear error in Node (no OffscreenCanvas)', async () => {
  if (typeof OffscreenCanvas === 'function') return; // browser-like Node — skip
  await assert.rejects(
    () => Q.cropAndOverlayGrid({}, { x: 0, y: 0, w: 10, h: 10 }, 2),
    /OffscreenCanvas/
  );
});

// ── 6. MCP + background wiring ──────────────────────────────────────────

// jev-mcp.js starts a server when required — extract the TOOLS array literal
// from the source and evaluate it standalone instead.
function loadMcpTools() {
  const src = fs.readFileSync(path.join(__dirname, '..', 'mcp', 'jev-mcp.js'), 'utf8');
  const m = src.match(/const TOOLS = \[([\s\S]*?)\n\];/);
  assert.ok(m, 'TOOLS array found in jev-mcp.js');
  return new Function(`return [${m[1]}];`)();
}

test('jev-mcp.js TOOLS includes jev_visual_locate with a valid schema', () => {
  const tools = loadMcpTools();
  const tool = tools.find(t => t.name === 'jev_visual_locate');
  assert.ok(tool, 'jev_visual_locate present in TOOLS');
  assert.ok(tool.description.length > 40, 'descriptive');
  assert.ok(/quadtree|sector/i.test(tool.description), 'describes the sector-narrowing strategy');
  const schema = tool.inputSchema;
  assert.equal(schema.type, 'object');
  assert.deepEqual(schema.required, ['target']);
  assert.equal(typeof schema.properties.target, 'object');
  assert.equal(schema.properties.target.type, 'string');
  assert.equal(schema.properties.depth.minimum, 1);
  assert.equal(schema.properties.depth.maximum, 3);
  assert.deepEqual(schema.properties.finalGrid.enum, [2, 3]);
  assert.equal(schema.properties.click.type, 'boolean');
  assert.equal(schema.properties.tabId.type, 'number');
  // Every tool entry is well-formed (name + description + inputSchema).
  for (const t of tools) {
    assert.ok(t.name && t.description && t.inputSchema, `tool ${t.name} well-formed`);
  }
  const names = tools.map(t => t.name);
  assert.equal(new Set(names).size, names.length, 'no duplicate tool names');
});

test('background.js wiring: importScripts, message + MCP cases, function present', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'background.js'), 'utf8');
  assert.ok(/importScripts\([^)]*'core\/jev-quadtree\.js'/.test(src), 'jev-quadtree.js loaded via importScripts');
  assert.ok(src.includes('async function visualLocateOnTab'), 'visualLocateOnTab defined');
  assert.ok(src.includes('async function coordinateClickOnTab'), 'coordinateClickOnTab defined');
  assert.ok(src.includes("case 'VISUAL_LOCATE'"), 'runtime message case present');
  assert.ok(src.includes("case 'jev_visual_locate'"), 'MCP handler case present');
  assert.ok(src.includes('JevQuadtree.locateTargetInImage'), 'orchestrator invoked');
  assert.ok(src.includes('JevQuadtree.cropAndOverlayGrid'), 'grid renderer invoked');
});

test('jev-mcp.js: command timeout for jev_visual_locate raised', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'mcp', 'jev-mcp.js'), 'utf8');
  assert.ok(/jev_visual_locate[^}]*return 90000/.test(src), '90s timeout for ≤3 vision round-trips');
});

test('isVisionUnsupportedError: detects text-only model rejections', () => {
  assert.equal(Q.isVisionUnsupportedError('HTTP 400: Model glm-5.3-flash does not support image input'), true);
  assert.equal(Q.isVisionUnsupportedError('image_url is not supported by this model'), true);
  assert.equal(Q.isVisionUnsupportedError('Invalid request: content must be a string'), true);
  assert.equal(Q.isVisionUnsupportedError(new Error('This is not a vision model')), true);
  assert.equal(Q.isVisionUnsupportedError('Rate limit exceeded 429'), false);
  assert.equal(Q.isVisionUnsupportedError('Network timeout'), false);
});

test('isKnownVisionModel: classifies vision vs text-only vs unknown', () => {
  assert.equal(Q.isKnownVisionModel('glm-4.6v'), true);
  assert.equal(Q.isKnownVisionModel('gpt-4o-mini'), true);
  assert.equal(Q.isKnownVisionModel('claude-sonnet-4'), true);
  assert.equal(Q.isKnownVisionModel('gemini-2.5-flash'), true);
  assert.equal(Q.isKnownVisionModel('glm-5.3-flash'), false);
  assert.equal(Q.isKnownVisionModel('deepseek-chat'), false);
  assert.equal(Q.isKnownVisionModel('my-custom-local-model'), null);
});

test('formatVisionUnsupportedNotice: clear English notice naming the model', () => {
  const msg = Q.formatVisionUnsupportedNotice('glm-5.3-flash');
  assert.ok(msg.includes('glm-5.3-flash'));
  assert.ok(msg.includes('Settings → AI'));
});
