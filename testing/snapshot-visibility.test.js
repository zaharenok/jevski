'use strict';
// Regression tests for jev-snapshot.js visibility & action capture (v0.2.124):
// 1. cursor:pointer JS-bound buttons (e.g. Entry Ad modal <p>Close</p>) are captured.
// 2. Elements occluded by modals/overlays (elementFromPoint mismatch) are excluded.
// 3. Styled hidden checkbox/radio backed by a visible <label> is captured via its label.
// 4. Giant unlabeled cursor:pointer backdrops are ignored.
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');

function makeEl(opts) {
  const attrs = { ...(opts.attrs || {}) };
  const el = {
    tagName: (opts.tag || 'DIV').toUpperCase(),
    id: opts.id || '',
    type: opts.type || '',
    value: opts.value || '',
    checked: !!opts.checked,
    disabled: !!opts.disabled,
    readOnly: !!opts.readOnly,
    isConnected: true,
    isContentEditable: false,
    className: opts.className || '',
    href: opts.href || '',
    innerText: opts.text || '',
    childNodes: opts.text ? [{ nodeType: 3, textContent: opts.text }] : [],
    parentElement: opts.parent || null,
    labels: opts.labels || [],
    cursor: opts.cursor || 'auto',
    _visible: opts.visible !== false,
    _rect: opts.rect || { x: 10, y: 10, w: 100, h: 30 },
    _children: [],
    getAttribute(k) { return k in attrs ? attrs[k] : null; },
    hasAttribute(k) { return k in attrs; },
    checkVisibility() { return this._visible; },
    getBoundingClientRect() {
      const r = this._rect;
      return { x: r.x, y: r.y, left: r.x, top: r.y, width: r.w, height: r.h, right: r.x + r.w, bottom: r.y + r.h };
    },
    closest(sel) {
      let cur = this;
      while (cur) {
        if (cur.matches(sel)) return cur;
        cur = cur.parentElement;
      }
      return null;
    },
    matches(sel) {
      if (sel === ':disabled') return !!this.disabled;
      if (sel.includes('[aria-hidden="true"]') || sel.includes('[data-jev-internal]')) {
        return this.getAttribute('aria-hidden') === 'true' || this.hasAttribute('data-jev-internal');
      }
      if (sel.includes('[aria-disabled="true"]')) return this.getAttribute('aria-disabled') === 'true';
      if (sel === 'a, button, [role=button]') {
        return this.tagName === 'A' || this.tagName === 'BUTTON' || this.getAttribute('role') === 'button';
      }
      if (sel === 'thead') return this.tagName === 'THEAD';
      if (sel === 'label') return this.tagName === 'LABEL';
      // Main selector check
      if (sel.includes('a[href]')) {
        if (this.tagName === 'A' && this.hasAttribute('href')) return true;
        if (this.tagName === 'BUTTON' || this.tagName === 'SELECT' || this.tagName === 'TEXTAREA') return true;
        if (this.tagName === 'INPUT' && this.type !== 'hidden') return true;
        if (this.getAttribute('role') === 'button') return true;
        if (this.hasAttribute('onclick')) return true;
      }
      return false;
    },
    contains(other) {
      if (other === this) return true;
      let cur = other?.parentElement;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentElement;
      }
      return false;
    },
    querySelector() { return null; },
    querySelectorAll() { return []; }
  };
  return el;
}

function runSnapshotInSandbox(elements, elementAtPoint) {
  const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'core', 'jev-snapshot.js'), 'utf8');
  const body = makeEl({ tag: 'BODY', rect: { x: 0, y: 0, w: 1200, h: 800 } });
  const sandbox = {
    window: null,
    innerWidth: 1200,
    innerHeight: 800,
    scrollX: 0,
    scrollY: 0,
    location: { href: 'https://the-internet.herokuapp.com/entry_ad', hostname: 'the-internet.herokuapp.com', pathname: '/entry_ad' },
    performance: { timeOrigin: 1000 },
    NodeFilter: { SHOW_TEXT: 4 },
    getComputedStyle: el => ({ cursor: el.cursor || 'auto', display: 'block', visibility: 'visible', opacity: '1' }),
    requestAnimationFrame: () => {},
    matchMedia: () => ({ matches: true }),
    addEventListener: () => {},
    MutationObserver: class { observe() {} disconnect() {} },
    ResizeObserver: class { observe() {} disconnect() {} },
    document: {
      title: 'The Internet',
      body,
      documentElement: { scrollHeight: 800, appendChild() {} },
      querySelectorAll(sel) {
        if (sel === '*') return elements;
        if (sel === 'input,textarea,select') return elements.filter(e => ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.tagName));
        return [];
      },
      getElementById: () => null,
      createTreeWalker: () => ({ nextNode: () => null }),
      createRange: () => ({ selectNodeContents() {}, getBoundingClientRect: () => ({ width: 0, height: 0, top: 0, bottom: 0, left: 0, right: 0 }) }),
      elementFromPoint: (x, y) => elementAtPoint(x, y)
    },
    console: { log() {}, warn() {}, error() {} },
    WeakMap, Map, Set, URL, Math, Date, Object, Array, String, Number, Boolean, RegExp, JSON, Promise, setTimeout, clearTimeout
  };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(src, sandbox, { filename: 'jev-snapshot.js' });
  return sandbox.__jevSnapshot({ visual: false });
}

test('Entry Ad modal: cursor:pointer Close is captured; occluded background link is excluded', async () => {
  const modalFooter = makeEl({ tag: 'DIV', cursor: 'auto', rect: { x: 400, y: 400, w: 400, h: 50 } });
  const closeBtn = makeEl({ tag: 'P', text: 'Close', cursor: 'pointer', parent: modalFooter, rect: { x: 560, y: 410, w: 60, h: 24 } });
  const underlay = makeEl({ tag: 'DIV', cursor: 'auto', rect: { x: 0, y: 0, w: 1200, h: 800 } });
  const bgLink = makeEl({ tag: 'A', text: 'The Internet: home', href: 'https://the-internet.herokuapp.com/', attrs: { href: '/' }, rect: { x: 10, y: 10, w: 180, h: 40 } });

  const snap = await runSnapshotInSandbox([bgLink, underlay, modalFooter, closeBtn], (x, y) => {
    // At Close button center -> Close button is on top; everywhere else -> modal underlay covers page
    if (x >= 560 && x <= 620 && y >= 410 && y <= 434) return closeBtn;
    return underlay;
  });

  const labels = snap.actions.map(a => a.label);
  assert.ok(labels.includes('Close'), `expected modal Close button in actions, got: ${JSON.stringify(labels)}`);
  assert.ok(!labels.includes('The Internet: home'), `occluded background link must be excluded, got: ${JSON.stringify(labels)}`);
  const closeAction = snap.actions.find(a => a.label === 'Close');
  assert.equal(closeAction.role, 'button');
  assert.equal(closeAction.kind, 'click');
});

test('styled hidden checkbox falls back to its visible label', async () => {
  const label = makeEl({ tag: 'LABEL', text: 'Sports', visible: true, rect: { x: 100, y: 200, w: 80, h: 24 } });
  const input = makeEl({ tag: 'INPUT', type: 'checkbox', attrs: { type: 'checkbox' }, visible: false, labels: [label], rect: { x: 0, y: 0, w: 0, h: 0 } });

  const snap = await runSnapshotInSandbox([input, label], () => label);
  const sports = snap.actions.find(a => a.label === 'Sports');
  assert.ok(sports, `expected styled checkbox label in actions, got: ${JSON.stringify(snap.actions)}`);
  assert.equal(sports.role, 'checkbox');
  assert.equal(sports.kind, 'click');
});

test('giant unlabeled cursor:pointer backdrop is not captured as a button', async () => {
  const root = makeEl({ tag: 'DIV', cursor: 'auto', rect: { x: 0, y: 0, w: 1200, h: 800 } });
  const backdrop = makeEl({ tag: 'DIV', text: '', cursor: 'pointer', parent: root, rect: { x: 0, y: 0, w: 1180, h: 780 } });

  const snap = await runSnapshotInSandbox([root, backdrop], () => backdrop);
  assert.equal(snap.actions.length, 0);
});

test('executeAction click does not stall when tab is hidden and rAF is paused', async () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'core', 'jev-snapshot.js'), 'utf8');
  const dispatched = [];
  const btn = makeEl({ tag: 'BUTTON', text: 'Close', rect: { x: 500, y: 400, w: 80, h: 30 } });
  btn.dispatchEvent = ev => { dispatched.push(ev.type); return true; };
  const body = makeEl({ tag: 'BODY', rect: { x: 0, y: 0, w: 1200, h: 800 } });
  const sandbox = {
    window: null,
    innerWidth: 1200,
    innerHeight: 800,
    scrollX: 0,
    scrollY: 0,
    location: { href: 'https://the-internet.herokuapp.com/entry_ad', hostname: 'the-internet.herokuapp.com', pathname: '/entry_ad' },
    performance: { timeOrigin: 1000 },
    NodeFilter: { SHOW_TEXT: 4 },
    MouseEvent: class { constructor(type) { this.type = type; } },
    getComputedStyle: el => ({ cursor: el.cursor || 'auto', display: 'block', visibility: 'visible', opacity: '1' }),
    requestAnimationFrame: () => 1, // deliberately never invokes callback (background tab behavior)
    cancelAnimationFrame: () => {},
    matchMedia: () => ({ matches: false }), // reduced-motion OFF
    addEventListener: () => {},
    MutationObserver: class { observe() {} disconnect() {} },
    ResizeObserver: class { observe() {} disconnect() {} },
    document: {
      hidden: true,
      visibilityState: 'hidden',
      title: 'The Internet',
      body,
      documentElement: { scrollHeight: 800, appendChild() {} },
      querySelectorAll: sel => sel === '*' ? [btn] : [],
      getElementById: () => null,
      createTreeWalker: () => ({ nextNode: () => null }),
      createRange: () => ({ selectNodeContents() {}, getBoundingClientRect: () => ({ width: 0, height: 0, top: 0, bottom: 0, left: 0, right: 0 }) }),
      elementFromPoint: () => btn
    },
    console: { log() {}, warn() {}, error() {} },
    WeakMap, Map, Set, URL, Math, Date, Object, Array, String, Number, Boolean, RegExp, JSON, Promise, setTimeout, clearTimeout
  };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(src, sandbox, { filename: 'jev-snapshot.js' });
  const snap = await sandbox.__jevSnapshot({ visual: false });
  const t0 = Date.now();
  const res = await sandbox.__jevExecuteAction({ kind: 'click', node: snap.actions[0].node });
  const elapsed = Date.now() - t0;
  assert.equal(res.success, true);
  assert.deepEqual(dispatched, ['mousedown', 'mouseup', 'click']);
  assert.ok(elapsed < 500, `expected instant click in hidden tab, took ${elapsed}ms`);
});

// ── v0.2.127 FIX-04: range/date/color inputs become visible ──

test('FIX-04: input[type=range] captured as slider; date as textbox; color as button', async () => {
  const range = makeEl({ tag: 'INPUT', type: 'range', attrs: { type: 'range' }, value: '35', rect: { x: 100, y: 100, w: 200, h: 30 } });
  const date = makeEl({ tag: 'INPUT', type: 'date', attrs: { type: 'date' }, rect: { x: 100, y: 200, w: 150, h: 30 } });
  const color = makeEl({ tag: 'INPUT', type: 'color', attrs: { type: 'color' }, rect: { x: 100, y: 300, w: 40, h: 30 } });
  const at = (x, y) => {
    for (const el of [range, date, color]) {
      const r = el._rect;
      if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) return el;
    }
    return null;
  };

  const snap = await runSnapshotInSandbox([range, date, color], at);
  const slider = snap.actions.find(a => a.role === 'slider');
  assert.ok(slider, `expected range input as slider action, got: ${JSON.stringify(snap.actions)}`);
  assert.equal(slider.kind, 'click');
  assert.equal(slider.value, '35');

  const dateFill = snap.actions.find(a => a.role === 'textbox' && a.kind === 'fill');
  assert.ok(dateFill, 'expected date input as fillable textbox');

  assert.ok(snap.actions.some(a => a.role === 'button'), 'expected color input captured as button');
});

// ── v0.2.127 FIX-05: drag sources & drop targets become visible ──

test('FIX-05: cursor:move drag source and #droppable target are captured with flags', async () => {
  const drag = makeEl({ tag: 'DIV', text: 'Drag me', cursor: 'move', rect: { x: 100, y: 100, w: 200, h: 50 } });
  const drop = makeEl({ tag: 'DIV', text: 'Drop here', id: 'droppable', rect: { x: 100, y: 300, w: 300, h: 150 } });
  const at = (x, y) => (y < 200 ? drag : drop);

  const snap = await runSnapshotInSandbox([drag, drop], at);
  const d = snap.actions.find(a => a.label === 'Drag me');
  assert.ok(d, `expected "Drag me" in actions, got: ${JSON.stringify(snap.actions)}`);
  assert.equal(d.draggable, true);
  assert.equal(d.role, 'button');
  const t = snap.actions.find(a => a.label === 'Drop here');
  assert.ok(t, `expected "Drop here" in actions, got: ${JSON.stringify(snap.actions)}`);
  assert.equal(t.droppable, true);
  assert.equal(t.role, 'button');
});

test('FIX-05: draggable=true attribute and ui-draggable class are captured', async () => {
  const html5 = makeEl({ tag: 'DIV', text: 'HTML5 drag', attrs: { draggable: 'true' }, rect: { x: 50, y: 50, w: 120, h: 40 } });
  const jq = makeEl({ tag: 'DIV', text: 'UI drag', className: 'ui-draggable ui-widget-content', rect: { x: 50, y: 150, w: 120, h: 40 } });
  const at = (x, y) => (y < 100 ? html5 : jq);

  const snap = await runSnapshotInSandbox([html5, jq], at);
  assert.ok(snap.actions.find(a => a.label === 'HTML5 drag' && a.draggable === true),
    `expected draggable=true div captured, got: ${JSON.stringify(snap.actions)}`);
  assert.ok(snap.actions.find(a => a.label === 'UI drag' && a.draggable === true),
    `expected ui-draggable div captured, got: ${JSON.stringify(snap.actions)}`);
});

test('FIX-05: empty unlabeled drop zone is not captured as a fake button', async () => {
  const drag = makeEl({ tag: 'DIV', text: 'Drag me', cursor: 'move', rect: { x: 100, y: 100, w: 200, h: 50 } });
  const emptyDrop = makeEl({ tag: 'DIV', text: '', id: 'droppable', rect: { x: 100, y: 300, w: 300, h: 150 } });
  const at = (x, y) => (y < 200 ? drag : emptyDrop);

  const snap = await runSnapshotInSandbox([drag, emptyDrop], at);
  assert.equal(snap.actions.length, 1);
  assert.equal(snap.actions[0].label, 'Drag me');
});
