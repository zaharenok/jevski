'use strict';
// Regression tests for jev-snapshot.js executeAction effect reporting
// (v0.2.127, FIX-01/02/03 from docs/benchmark/fix-log-v0.2.126.md):
// 1. FIX-01: click finishes with native activation (node.click()) so
//    <label>, checkbox, radio, <a href> and submit default behavior runs.
// 2. FIX-02: fill on <input>/<textarea> goes through the prototype value
//    setter so React/controlled inputs keep the value.
// 3. FIX-03: executeAction reports the actual effect —
//    fill → {actualValue, verified}; checkbox/radio → {beforeChecked,
//    afterChecked}; select → {actualValue}.
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'src', 'core', 'jev-snapshot.js'), 'utf8');

function makeNode(opts = {}) {
  const el = {
    tagName: (opts.tag || 'DIV').toUpperCase(),
    type: opts.type || '',
    value: opts.value ?? '',
    checked: !!opts.checked,
    isConnected: true,
    isContentEditable: false,
    disabled: false,
    readOnly: false,
    className: opts.className || '',
    getBoundingClientRect() {
      const r = opts.rect || { x: 10, y: 10, w: 100, h: 30 };
      return { x: r.x, y: r.y, left: r.x, top: r.y, width: r.w, height: r.h, right: r.x + r.w, bottom: r.y + r.h };
    },
    focus() { this._focused = true; },
    dispatchEvent(ev) { (this._events ||= []).push(ev.type); return true; }
  };
  if (opts.extra) Object.assign(el, opts.extra);
  return el;
}

async function runExecuteAction(node, action, sandboxExtras = {}) {
  const sandbox = {
    window: null,
    innerWidth: 1200,
    innerHeight: 800,
    scrollX: 0,
    scrollY: 0,
    location: { href: 'https://demoqa.com/automation-practice-form', hostname: 'demoqa.com', pathname: '/automation-practice-form' },
    performance: { timeOrigin: 1000 },
    NodeFilter: { SHOW_TEXT: 4 },
    document: {
      hidden: true,
      visibilityState: 'hidden',
      title: 'DemoQA',
      body: { appendChild() {} },
      documentElement: { scrollHeight: 800, appendChild() {} },
      getElementById: () => null,
      querySelectorAll: () => [],
      createTreeWalker: () => ({ nextNode: () => null }),
      createRange: () => ({ selectNodeContents() {}, getBoundingClientRect: () => ({ width: 0, height: 0, top: 0, bottom: 0, left: 0, right: 0 }) }),
      elementFromPoint: () => null
    },
    MouseEvent: class { constructor(type, init) { this.type = type; Object.assign(this, init || {}); } },
    Event: class { constructor(type, init) { this.type = type; Object.assign(this, init || {}); } },
    KeyboardEvent: class { constructor(type, init) { this.type = type; Object.assign(this, init || {}); } },
    getComputedStyle: () => ({ cursor: 'auto', display: 'block', visibility: 'visible', opacity: '1' }),
    requestAnimationFrame: () => 1,
    cancelAnimationFrame: () => {},
    matchMedia: () => ({ matches: true }),
    addEventListener: () => {},
    MutationObserver: class { observe() {} disconnect() {} },
    ResizeObserver: class { observe() {} disconnect() {} },
    setTimeout, clearTimeout,
    console: { log() {}, warn() {}, error() {} },
    WeakMap, Map, Set, URL, Math, Date, Object, Array, String, Number, Boolean, RegExp, JSON, Promise,
    ...sandboxExtras
  };
  sandbox.window = sandbox;
  sandbox.__jevFast = { ids: new WeakMap(), nodes: new Map([[1, node]]), next: 2 };
  vm.createContext(sandbox);
  vm.runInContext(SRC, sandbox, { filename: 'jev-snapshot.js' });
  return sandbox.__jevExecuteAction(action);
}

// ── FIX-01: native activation ──

test('FIX-01: click finishes with native node.click() activation', async () => {
  const input = makeNode({ tag: 'INPUT', type: 'checkbox' });
  const label = makeNode({ tag: 'LABEL', extra: {
    // native activation behavior: <label> forwards the click to its control
    click() { input.checked = true; this._events = (this._events || []).concat('click-native'); }
  } });
  const res = await runExecuteAction(label, { kind: 'click', node: 1 });
  assert.equal(res.success, true);
  assert.equal(res.result, 'clicked'); // native path taken
  assert.equal(input.checked, true);   // activation forwarded to the control
  assert.deepEqual(label._events, ['mousedown', 'mouseup', 'click-native']);
});

test('FIX-01: click falls back to MouseEvent when node.click is missing', async () => {
  const btn = makeNode({ tag: 'BUTTON' });
  const res = await runExecuteAction(btn, { kind: 'click', node: 1 });
  assert.equal(res.success, true);
  assert.equal(res.result, 'clicked-synthetic');
  assert.deepEqual(btn._events, ['mousedown', 'mouseup', 'click']);
});

// ── FIX-03: checkbox/radio effect verification ──

test('FIX-03: checkbox click reports beforeChecked/afterChecked/verified', async () => {
  const cb = makeNode({ tag: 'INPUT', type: 'checkbox', extra: {
    click() { this.checked = !this.checked; this._events.push('click'); }
  } });
  const res = await runExecuteAction(cb, { kind: 'click', node: 1 });
  assert.equal(res.success, true);
  assert.equal(res.beforeChecked, false);
  assert.equal(res.afterChecked, true);
  assert.equal(res.verified, true);
});

test('FIX-03: swallowed toggle (e.g. preventDefault) is reported with verified=false', async () => {
  const cb = makeNode({ tag: 'INPUT', type: 'checkbox', checked: true, extra: {
    click() { /* handler prevents the default toggle */ }
  } });
  const res = await runExecuteAction(cb, { kind: 'click', node: 1 });
  assert.equal(res.success, true);
  assert.equal(res.beforeChecked, true);
  assert.equal(res.afterChecked, true);
  assert.equal(res.verified, false);
});

test('FIX-03: non-toggle elements carry no verification fields', async () => {
  const btn = makeNode({ tag: 'BUTTON', extra: { click() { this._events.push('click'); } } });
  const res = await runExecuteAction(btn, { kind: 'click', node: 1 });
  assert.equal(res.success, true);
  assert.equal(res.beforeChecked, undefined);
  assert.equal(res.afterChecked, undefined);
  assert.equal(res.verified, undefined);
});

// ── FIX-02: React-safe fill ──

test('FIX-02: fill uses the HTMLInputElement prototype setter (React value tracker)', async () => {
  const inputProto = {};
  Object.defineProperty(inputProto, 'value', {
    set(v) { this._nativeValue = v; this._setterCalled = true; },
    get() { return this._nativeValue ?? ''; },
    configurable: true, enumerable: true
  });
  const node = Object.create(inputProto);
  Object.assign(node, {
    tagName: 'INPUT', type: 'text', isConnected: true, isContentEditable: false,
    focus() {},
    dispatchEvent(ev) { (this._events ||= []).push(ev.type); return true; }
  });
  const res = await runExecuteAction(node, { kind: 'fill', node: 1, value: 'Ivan' }, {
    HTMLInputElement: { prototype: inputProto }
  });
  assert.equal(res.success, true);
  assert.equal(node._setterCalled, true); // prototype setter ran — React tracker sees it
  assert.equal(res.actualValue, 'Ivan');
  assert.equal(res.verified, true);
  assert.deepEqual(node._events, ['input', 'change']);
});

test('FIX-02: fill falls back to direct assignment without native classes', async () => {
  const node = makeNode({ tag: 'INPUT', type: 'text' });
  const res = await runExecuteAction(node, { kind: 'fill', node: 1, value: 'Ivan' });
  assert.equal(res.success, true);
  assert.equal(res.actualValue, 'Ivan');
  assert.equal(res.verified, true);
});

// ── FIX-03: fill effect verification ──

test('FIX-03: rolled-back fill is reported with verified=false', async () => {
  const node = makeNode({ tag: 'INPUT', type: 'text' });
  Object.defineProperty(node, 'value', { set() { /* React reverts immediately */ }, get() { return ''; }, configurable: true });
  const res = await runExecuteAction(node, { kind: 'fill', node: 1, value: 'Ivan' });
  assert.equal(res.success, true);
  assert.equal(res.actualValue, '');
  assert.equal(res.verified, false);
});

// ── FIX-03: select effect verification ──

test('FIX-03: select reports actualValue and verified', async () => {
  const sel = makeNode({ tag: 'SELECT' });
  const res = await runExecuteAction(sel, { kind: 'select', node: 1, value: '3' });
  assert.equal(res.success, true);
  assert.equal(res.actualValue, '3');
  assert.equal(res.verified, true);
});

test('FIX-03: select that silently keeps its old value reports verified=false', async () => {
  const sel = makeNode({ tag: 'SELECT' });
  Object.defineProperty(sel, 'value', { set() { /* option not in list — browser keeps old value */ }, get() { return '1'; }, configurable: true });
  const res = await runExecuteAction(sel, { kind: 'select', node: 1, value: '3' });
  assert.equal(res.success, true);
  assert.equal(res.actualValue, '1');
  assert.equal(res.verified, false);
});
