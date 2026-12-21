'use strict';
// Gesture engine regression tests:
// 1. runGesture resamples the polyline to ≤8px arcs and dispatches EVERY
//    sampled pointermove in order — a lagging rAF frame bursts points, it
//    never skips them (Excalidraw no longer draws 3x3 px stubs).
// 2. kind:'gestures' runs a whole multi-stroke scene in one execute call
//    (sequential strokes, pauseMs between them, completed count). The
//    single before/after screenshot pair lives in the background layer.
// 3. The batch stops immediately on window.__jevCancelGesture() — mid
//    stroke and between strokes.
// 4. __jevGestureCursorEnd no longer starts the idle reading scan.
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'src', 'core', 'jev-snapshot.js'), 'utf8');

const STEP_PX = 8;           // must match __jevGESTURE_SAMPLE_STEP_PX
const EPS = 0.51;            // float slack for the ≤8px gap assertion

// ── fake clock + rAF pump ────────────────────────────────────────────────

function makeClock() {
  return { t: 0, now() { return this.t; }, advance(ms) { this.t += ms; } };
}

function makeRaf() {
  const pending = new Map();
  let nextId = 0;
  return {
    raf(cb) { pending.set(++nextId, cb); return nextId; },
    caf(id) { pending.delete(id); },
    flush() { const list = [...pending.values()]; pending.clear(); return list; },
  };
}

function makeTarget() {
  const events = [];
  return {
    events,
    dispatchEvent(e) { events.push({ type: e.type, x: e.clientX, y: e.clientY }); return true; },
  };
}

function makeSandbox() {
  const clock = makeClock();
  const raf = makeRaf();
  const target = makeTarget();
  const sandbox = {
    window: null,
    innerWidth: 1200,
    innerHeight: 800,
    scrollX: 0,
    scrollY: 0,
    performance: { timeOrigin: 0, now: () => clock.t },
    requestAnimationFrame: raf.raf,
    cancelAnimationFrame: raf.caf,
    NodeFilter: { SHOW_TEXT: 4 },
    document: {
      hidden: true,
      visibilityState: 'hidden',
      title: 'Canvas',
      body: { appendChild() {} },
      documentElement: { scrollHeight: 800, appendChild() {} },
      getElementById: () => null,
      querySelectorAll: () => [],
      querySelector: () => null,
      createTreeWalker: () => ({ nextNode: () => null }),
      createRange: () => ({ selectNodeContents() {}, getClientRects: () => [], getBoundingClientRect: () => ({ width: 0, height: 0, left: 0, top: 0, right: 0, bottom: 0 }) }),
      elementFromPoint: () => target,
      addEventListener() {},
    },
    PointerEvent: class { constructor(type, init) { this.type = type; Object.assign(this, init || {}); } },
    MouseEvent: class { constructor(type, init) { this.type = type; Object.assign(this, init || {}); } },
    Event: class { constructor(type, init) { this.type = type; Object.assign(this, init || {}); } },
    getComputedStyle: () => ({ cursor: 'auto', display: 'block', visibility: 'visible', opacity: '1' }),
    matchMedia: () => ({ matches: true }), // prefers-reduced-motion: skip cursor cosmetics
    addEventListener: () => {},
    MutationObserver: class { observe() {} disconnect() {} },
    ResizeObserver: class { observe() {} disconnect() {} },
    setTimeout, clearTimeout,
    console: { log() {}, warn() {}, error() {} },
  };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(SRC, sandbox, { filename: 'jev-snapshot.js' });
  return { sandbox, clock, raf, target };
}

// Drive a gesture promise by advancing the fake clock one (lagging) frame at
// a time. frameMs is the simulated interval between rAF callbacks.
async function pump(promise, clock, raf, frameMs, { maxFrames = 5000, onFrame } = {}) {
  let done = false;
  let failure = null;
  promise.then(() => { done = true; }, err => { failure = err; done = true; });
  for (let i = 0; !done && i < maxFrames; i++) {
    clock.advance(frameMs);
    for (const cb of raf.flush()) cb(clock.t);
    if (onFrame) onFrame(i);
    await new Promise(r => setImmediate(r)); // fully drain the microtask chain
  }
  if (failure) throw failure;
  assert.ok(done, 'gesture promise did not settle within ' + maxFrames + ' frames');
  return promise;
}

const moves = events => events.filter(e => e.type === 'pointermove');
const downs = events => events.filter(e => e.type === 'pointerdown');
const ups = events => events.filter(e => e.type === 'pointerup');

// ── 1. dense interpolation despite frame lag ─────────────────────────────

test('runGesture dispatches every sampled point in order when frames lag', async () => {
  const { sandbox, clock, raf, target } = makeSandbox();
  // 200px stroke, 100ms duration: 8px sampling → ≥25 moves. 25ms frames mean
  // each rAF jumps 25% of the path — the old code skipped the in-between.
  const p = sandbox.__jevExecuteAction({ kind: 'gesture', points: [{ x: 100, y: 100 }, { x: 300, y: 100 }], durationMs: 100 });
  const res = await pump(p, clock, raf, 25);
  assert.equal(res.success, true);
  const ev = target.events;
  assert.equal(ev[0].type, 'pointerdown');
  assert.equal(ev[ev.length - 1].type, 'mouseup'); // mouse pair trails the pointer pair
  assert.equal(ev[ev.length - 2].type, 'pointerup');
  const mv = moves(ev);
  assert.ok(mv.length >= 25, 'expected ≥25 dense moves, got ' + mv.length);
  for (let i = 1; i < mv.length; i++) {
    assert.ok(mv[i].x > mv[i - 1].x, 'moves must advance strictly in order');
    assert.ok(mv[i].x - mv[i - 1].x <= STEP_PX + EPS, 'gap between moves must be ≤8px, got ' + (mv[i].x - mv[i - 1].x));
  }
  assert.equal(mv[0].x, 100, 'first move at the stroke start');
  assert.equal(mv[mv.length - 1].x, 300, 'final point dispatched exactly');
});

test('a single giant frame (progress 0→1) still bursts the full stroke', async () => {
  const { sandbox, clock, raf, target } = makeSandbox();
  const p = sandbox.__jevExecuteAction({ kind: 'gesture', points: [{ x: 100, y: 100 }, { x: 300, y: 100 }], durationMs: 100 });
  const res = await pump(p, clock, raf, 10000); // one frame covers everything
  assert.equal(res.success, true);
  const mv = moves(target.events);
  assert.ok(mv.length >= 25, 'no point may be skipped, got ' + mv.length);
  for (let i = 1; i < mv.length; i++) {
    assert.ok(mv[i].x > mv[i - 1].x, 'burst still in order');
    assert.ok(mv[i].x - mv[i - 1].x <= STEP_PX + EPS);
  }
  assert.equal(mv[mv.length - 1].x, 300);
});

test('durationMs:0 emits the dense path synchronously', async () => {
  const { sandbox, target } = makeSandbox();
  const res = await sandbox.__jevExecuteAction({ kind: 'gesture', points: [{ x: 50, y: 50 }, { x: 130, y: 50 }], durationMs: 0 });
  assert.equal(res.success, true);
  const mv = moves(target.events);
  assert.ok(mv.length >= 11, '80px stroke → ≥11 sampled moves, got ' + mv.length);
  for (let i = 1; i < mv.length; i++) assert.ok(mv[i].x - mv[i - 1].x <= STEP_PX + EPS);
  assert.equal(ups(target.events).length, 1);
});

// ── samplePolyline unit checks (exposed for tests) ───────────────────────

test('samplePolyline: ≤8px gaps, vertices kept, long strokes capped at 240', () => {
  const { sandbox } = makeSandbox();
  const sample = sandbox.window.__jevSamplePolyline;
  assert.equal(typeof sample, 'function', 'samplePolyline exposed for tests');

  // 100px line → 12 interpolated + first point + last vertex = 14
  const small = sample([{ x: 0, y: 0 }, { x: 100, y: 0 }]);
  assert.equal(small.length, 14);
  assert.equal(small[0].x, 0);
  assert.equal(small[small.length - 1].x, 100);
  for (let i = 1; i < small.length; i++) assert.ok(small[i].x - small[i - 1].x <= STEP_PX + EPS);

  // corners are never dropped: an L-shape keeps (100,0) exactly
  const corner = sample([{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }]);
  assert.ok(corner.some(p => p.x === 100 && p.y === 0), 'original vertex preserved');

  // cap: a 5000px stroke must not explode past 240 points, tail kept
  const long = sample([{ x: 0, y: 0 }, { x: 5000, y: 0 }]);
  assert.ok(long.length <= 240, 'long stroke capped at 240, got ' + long.length);
  assert.equal(long[long.length - 1].x, 5000, 'last point always kept');
  for (let i = 1; i < long.length; i++) assert.ok(long[i].x > long[i - 1].x, 'thinning stays ordered');
});

// ── 2. batch: 3 strokes in one call ─────────────────────────────────────

test('kind:"gestures" runs 3 strokes sequentially in one call', async () => {
  const { sandbox, clock, raf, target } = makeSandbox();
  const stroke = (x, y) => ({ points: [{ x, y }, { x: x + 80, y }], durationMs: 50, pauseMs: 5 });
  const res = await pump(
    sandbox.__jevExecuteAction({ kind: 'gestures', strokes: [stroke(100, 100), stroke(100, 200), stroke(100, 300)] }),
    clock, raf, 25);
  assert.equal(res.success, true, 'batch success: ' + (res.error || ''));
  assert.equal(res.completed, 3);
  assert.equal(downs(target.events).length, 3);
  assert.equal(ups(target.events).length, 3);

  // strict down → moves… → up cadence, no interleaving between strokes
  let phase = 'idle', strokeCount = 0, moveCount = 0;
  for (const e of target.events) {
    if (e.type === 'pointerdown') {
      assert.equal(phase, 'idle', 'pointerdown only between completed strokes');
      phase = 'drawing'; moveCount = 0;
    } else if (e.type === 'pointermove') {
      assert.equal(phase, 'drawing', 'move only inside a stroke');
      moveCount++;
    } else if (e.type === 'pointerup') {
      assert.equal(phase, 'drawing');
      assert.ok(moveCount >= 2, 'every stroke carries its dense moves');
      phase = 'idle'; strokeCount++;
    }
  }
  assert.equal(strokeCount, 3);
});

test('batch default pause is applied when pauseMs is omitted', async () => {
  const { sandbox, target } = makeSandbox();
  const t0 = Date.now();
  const res = await sandbox.__jevExecuteAction({
    kind: 'gestures',
    strokes: [
      { points: [{ x: 10, y: 10 }, { x: 90, y: 10 }], durationMs: 0 },
      { points: [{ x: 10, y: 50 }, { x: 90, y: 50 }], durationMs: 0 },
    ],
  });
  const elapsed = Date.now() - t0;
  assert.equal(res.success, true);
  assert.equal(res.completed, 2);
  assert.ok(elapsed >= 35, 'default 40ms pause between strokes (got ' + elapsed + 'ms)');
});

// ── 3. cancellation ──────────────────────────────────────────────────────

test('cancel mid-stroke stops the whole batch immediately', async () => {
  const { sandbox, clock, raf, target } = makeSandbox();
  const strokes = [0, 1, 2].map(i => ({
    points: [{ x: 100, y: 100 + i * 50 }, { x: 400, y: 100 + i * 50 }],
    durationMs: 200, pauseMs: 10, // 8 pump frames per stroke
  }));
  const p = sandbox.__jevExecuteAction({ kind: 'gestures', strokes });
  const res = await pump(p, clock, raf, 25, {
    onFrame: i => { if (i === 6) sandbox.window.__jevCancelGesture(); }, // mid stroke 1
  });
  assert.equal(res.success, false);
  assert.equal(res.cancelled, true);
  assert.equal(res.completed, 0, 'no stroke finished');
  assert.equal(downs(target.events).length, 1, 'strokes 2-3 never started');
  assert.equal(ups(target.events).length, 1, 'button released on cancel');
});

test('cancel between strokes lands on the batch placeholder', async () => {
  const { sandbox, target } = makeSandbox();
  const instant = y => ({ points: [{ x: 10, y }, { x: 90, y }], durationMs: 0, pauseMs: 4000 });
  const t0 = Date.now();
  const p = sandbox.__jevExecuteAction({ kind: 'gestures', strokes: [instant(10), instant(100), instant(200)] });
  // cancel ~20ms in — stroke 1 is done, the run is sleeping between strokes
  const cancelTimer = setInterval(() => sandbox.window.__jevCancelGesture(), 5);
  setTimeout(() => clearInterval(cancelTimer), 60);
  const res = await p;
  assert.ok(Date.now() - t0 < 3000, 'cancel aborted the long pause instead of waiting it out');
  assert.equal(res.success, false);
  assert.equal(res.cancelled, true);
  assert.equal(res.completed, 1, 'stroke 1 completed before the cancel');
  assert.equal(downs(target.events).length, 1);
});

test('batch rejects an empty or oversized stroke list', async () => {
  const { sandbox } = makeSandbox();
  const empty = await sandbox.__jevExecuteAction({ kind: 'gestures', strokes: [] });
  assert.equal(empty.success, false);
  assert.match(empty.error, /strokes/);
  const flood = await sandbox.__jevExecuteAction({
    kind: 'gestures',
    strokes: Array.from({ length: 41 }, () => ({ points: [{ x: 1, y: 1 }, { x: 2, y: 2 }] })),
  });
  assert.equal(flood.success, false);
  assert.match(flood.error, /too many strokes/);
});

// ── 4. cursor must not wander after drawing ─────────────────────────────

test('__jevGestureCursorEnd no longer starts the idle scan', () => {
  const fn = SRC.match(/function __jevGestureCursorEnd\(p\) \{[\s\S]*?\n  \}/);
  assert.ok(fn, '__jevGestureCursorEnd found in jev-snapshot.js');
  assert.ok(!fn[0].includes('__jevStartScan'), 'cursor end must not start the reading scan');
});

test('runGesture is driven by samplePolyline (dense dispatch wired in)', () => {
  assert.match(SRC, /const sampled = samplePolyline\(pts\);/, 'runGesture resamples before dispatch');
  assert.match(SRC, /window\.__jevSamplePolyline = samplePolyline;/, 'samplePolyline exposed for tests');
});
