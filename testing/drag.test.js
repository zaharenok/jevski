'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');

// jev-gesture.js is a MAIN-world IIFE; load it in a vm with a minimal window
// stub and read the pure drag/selection helpers exposed for tests.
function loadGestureModule() {
  const win = { innerWidth: 1000, innerHeight: 800 };
  const ctx = vm.createContext({ window: win, console });
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'src', 'core', 'jev-gesture.js'), 'utf8'), ctx, {
    filename: 'jev-gesture.js'
  });
  return win;
}

const win = loadGestureModule();
const D = win.__jevDragInternals;
assert.ok(D, '__jevDragInternals exposed');

// Objects created inside the vm realm have a different Object prototype —
// round-trip through JSON so deepEqual compares plain values.
const plain = o => JSON.parse(JSON.stringify(o));

test('dragoverPathPoints interpolates a straight path, excludes start, includes end', () => {
  const pts = D.dragoverPathPoints({ x: 0, y: 0 }, { x: 100, y: 0 });
  assert.equal(pts[0].x > 0, true, 'start point excluded');
  const last = pts[pts.length - 1];
  assert.deepEqual(plain(last), { x: 100, y: 0 }, 'end point included exactly');
  for (const p of pts) {
    assert.equal(p.y, 0);
    assert.ok(p.x > 0 && p.x <= 100);
  }
  // Monotonically advancing along the path.
  for (let i = 1; i < pts.length; i++) assert.ok(pts[i].x > pts[i - 1].x);
});

test('dragoverPathPoints returns at least one point even for zero-length drags', () => {
  const pts = D.dragoverPathPoints({ x: 42, y: 17 }, { x: 42, y: 17 });
  assert.deepEqual(plain(pts), [{ x: 42, y: 17 }]);
});

test('dragoverPathPoints handles diagonal paths and step size', () => {
  const pts = D.dragoverPathPoints({ x: 0, y: 0 }, { x: 300, y: 400 }, 50);
  // Distance 500, step 50 → 10 segments.
  assert.equal(pts.length, 10);
  assert.deepEqual(plain(pts[pts.length - 1]), { x: 300, y: 400 });
  // Each step advances ~50px.
  const d = Math.hypot(pts[0].x, pts[0].y);
  assert.ok(Math.abs(d - 50) < 1e-6, `first step ~50px, got ${d}`);
});

test('dragoverPathPoints clamps to at most 256 points', () => {
  const pts = D.dragoverPathPoints({ x: 0, y: 0 }, { x: 100000, y: 0 }, 1);
  assert.equal(pts.length, 256);
});

test('shouldUseHtml5DnD: auto decides by draggable descriptor, modes override', () => {
  assert.equal(D.shouldUseHtml5DnD({ draggable: true }, 'auto'), true);
  assert.equal(D.shouldUseHtml5DnD({ draggable: false }, 'auto'), false);
  assert.equal(D.shouldUseHtml5DnD(null, 'auto'), false);
  assert.equal(D.shouldUseHtml5DnD(undefined, 'auto'), false);
  assert.equal(D.shouldUseHtml5DnD({ draggable: false }, 'html5'), true, 'html5 mode forces DnD');
  assert.equal(D.shouldUseHtml5DnD({ draggable: true }, 'mouse'), false, 'mouse mode forces gesture pipeline');
});

test('normalizeDragPoints validates from/to and copies points', () => {
  assert.ok(D.normalizeDragPoints({}).error, 'missing points rejected');
  assert.ok(D.normalizeDragPoints({ from: { x: 1, y: 2 } }).error, 'missing to rejected');
  assert.ok(D.normalizeDragPoints({ from: { x: NaN, y: 2 }, to: { x: 3, y: 4 } }).error, 'NaN rejected');
  const ok = D.normalizeDragPoints({ from: { x: 1, y: 2 }, to: { x: 3, y: 4 } });
  assert.equal(ok.error, undefined);
  assert.deepEqual(plain(ok), { from: { x: 1, y: 2 }, to: { x: 3, y: 4 } });
  // Returned points are copies (no aliasing of the action object).
  ok.from.x = 999;
  assert.equal(D.normalizeDragPoints({ from: { x: 1, y: 2 }, to: { x: 3, y: 4 } }).from.x, 1);
});

test('rectPathPoints sweeps press → horizontal corner → release', () => {
  const pts = D.rectPathPoints({ x: 10, y: 20 }, { x: 110, y: 220 });
  assert.deepEqual(plain(pts), [
    { x: 10, y: 20 },   // press
    { x: 110, y: 20 },  // horizontal corner
    { x: 110, y: 220 }  // release
  ]);
});

test('elementDragDescriptor reads draggable closest-ancestor and tag', () => {
  // Not a real DOM in the vm — guard against non-element inputs. The returned
  // descriptor from the vm realm has its own prototype; compare fields.
  assert.deepEqual(plain(D.elementDragDescriptor(null)), { draggable: false, tag: null });
  const fake = { nodeType: 3 };
  assert.deepEqual(plain(D.elementDragDescriptor(fake)), { draggable: false, tag: null });
});
