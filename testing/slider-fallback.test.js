const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');

const src = fs.readFileSync(require.resolve('../src/core/jev-gesture.js'), 'utf8');
const sandbox = {
  window: { innerWidth: 800, innerHeight: 600, addEventListener() {}, removeEventListener() {} },
  document: { addEventListener() {}, removeEventListener() {}, documentElement: { clientWidth: 800, clientHeight: 600 } },
  console: { log() {}, warn() {}, error() {} },
  performance: { now: () => 0 },
  module: { exports: {} }
};
sandbox.Event = function Event() {};
sandbox.KeyboardEvent = function KeyboardEvent() {};
vm.createContext(sandbox);
vm.runInContext(src, sandbox);
const slider = sandbox.module.exports;

test('normalizeSliderValue rounds to step from min', () => {
  // min=0, step=10 → 37 snaps to 40
  assert.equal(slider.normalizeSliderValue(37, 0, 100, 10), 40);
  // 35 is a tie between 30 and 40 — the HTML spec snaps ties upward
  assert.equal(slider.normalizeSliderValue(35, 0, 100, 10), 40);
  // non-zero min: min=5, step=5 → 12 snaps to 10
  assert.equal(slider.normalizeSliderValue(12, 5, 25, 5), 10);
  // decimal step rounding
  assert.equal(slider.normalizeSliderValue(0.34, 0, 1, 0.1), 0.3);
  // no step → passthrough
  assert.equal(slider.normalizeSliderValue(37, 0, 100, ''), 37);
});

test('normalizeSliderValue clamps to min/max', () => {
  assert.equal(slider.normalizeSliderValue(150, 0, 100, 10), 100);
  assert.equal(slider.normalizeSliderValue(-5, 0, 100, 10), 0);
  // clamp then step: min=0 step=7 max=10 → 100→ nearest step ≥ max is 105 → clamped to 10
  assert.equal(slider.normalizeSliderValue(100, 0, 10, 7), 10);
  // 50 snaps to 49 then clamps to max 10
  assert.equal(slider.normalizeSliderValue(50, 0, 10, 7), 10);
  // non-numeric input
  assert.equal(slider.normalizeSliderValue('abc', 0, 100, 1), null);
});

test('computeSliderTarget: expectValue > value > delta', () => {
  assert.equal(slider.computeSliderTarget({ expectValue: 42, value: '99', delta: 5 }, '0'), 42);
  assert.equal(slider.computeSliderTarget({ value: '99', delta: 5 }, '0'), 99);
  assert.equal(slider.computeSliderTarget({ delta: 5 }, '10'), 15);
  assert.equal(slider.computeSliderTarget({ delta: -20 }, '70'), 50);
  // delta without a numeric current value cannot resolve
  assert.equal(slider.computeSliderTarget({ delta: 5 }, undefined), null);
  // nothing specified
  assert.equal(slider.computeSliderTarget({}, '10'), null);
  // non-numeric expectValue
  assert.equal(slider.computeSliderTarget({ expectValue: 'abc' }, '0'), null);
  // string numbers accepted (snapshot values arrive as strings)
  assert.equal(slider.computeSliderTarget({ value: '42.5' }, '0'), 42.5);
});

test('valueMatchesTarget compares numerically when possible', () => {
  assert.equal(slider.valueMatchesTarget('42', 42), true);
  assert.equal(slider.valueMatchesTarget('42.0', 42), true);
  assert.equal(slider.valueMatchesTarget('43', 42), false);
  assert.equal(slider.valueMatchesTarget(undefined, 42), false);
  assert.equal(slider.valueMatchesTarget('abc', 42), false);
});

test('readSliderRange parses min/max/step attributes', () => {
  const vm = require('node:vm');
  const el = vm.runInNewContext('({tagName: "INPUT", type: "range", getAttribute(n){ return {min:"5", max:"25", step:"0.5"}[n]; }})');
  const r = slider.readSliderRange(el);
  assert.equal(r.min, '5');
  assert.equal(r.max, '25');
  assert.equal(r.step, '0.5');
  const r2 = slider.readSliderRange({ tagName: 'DIV', getAttribute: () => null });
  assert.equal(r2.min, null);
  assert.equal(r2.max, null);
  assert.equal(r2.step, null);
});
