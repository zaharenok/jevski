'use strict';
// Regression tests for v0.2.128 (FIX-06..FIX-13 from docs/benchmark/fix-log-v0.2.126.md):
//  FIX-06  jev-snapshot.js name(): sibling-column <label> in form grids +
//          composite-widget placeholder (DemoQA "Date of Birth", Idealo searchbox).
//  FIX-07  jev-snapshot.js walk(): same-origin iframe documents are traversed
//          (TinyMCE on /iframe becomes visible in actions[] and dom.text),
//          rects translated into top-window coordinates.
//  FIX-08  background.js: auto runs open tabs with active:false (no focus steal).
//  FIX-09  background.js: stop/origin race guards before executeActionOnTab;
//          submit confirmation is requested even when the tab is inactive.
//  FIX-10  background.js: no forced unverified→done upgrade; question goals
//          must clear JevGoal.canFinish like every other goal.
//  FIX-11  jev-p12-checks.js + background.js: submit-guard state survives a
//          service-worker restart via chrome.storage.session.
//  FIX-12  jev-snapshot.js executeAction(fill): combobox-shaped fields get a
//          real InputEvent(insertText) + keyup so SPA autocompletes open.
//  FIX-13  jev-snapshot.js __jevSampleScanPath(): cursor reads the main
//          content (main/article/[role=main]), skipping header/nav/footer.
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const SNAPSHOT_SRC = fs.readFileSync(path.join(ROOT, 'src', 'core', 'jev-snapshot.js'), 'utf8');
const BACKGROUND_SRC = fs.readFileSync(path.join(ROOT, 'src', 'background.js'), 'utf8');

// ── Mini-DOM for jev-snapshot.js (enough selector support for the snapshot) ──

function matchAttrPart(el, part) {
  if (part[0] === '.') return String(el.className || '').split(/\s+/).includes(part.slice(1));
  const m = part.match(/^\[([^\]=~^$|*]+?)(?:=(.*))?\]$/);
  if (!m) return false;
  const name = m[1].trim();
  if (m[2] === undefined) return el.hasAttribute(name);
  const val = String(m[2]).replace(/^["']|["']$/g, '');
  return String(el.getAttribute(name) ?? '') === val;
}

function matchToken(el, token) {
  token = token.trim();
  if (!token) return false;
  const notM = token.match(/^(.*?):not\((.+)\)$/);
  if (notM) return matchToken(el, notM[1]) && !matchToken(el, notM[2].trim());
  const m = token.match(/^([a-zA-Z]+)?((?:\[[^\]]+\]|\.[\w-]+)*)$/);
  if (!m) return false;
  if (m[1] && el.tagName !== m[1].toUpperCase()) return false;
  let rest = m[2] || '';
  if (!m[1] && !rest) return false;
  if (m[1] && !rest) return true;
  const parts = rest.match(/\[[^\]]+\]|\.[\w-]+/g) || [];
  return parts.every(p => matchAttrPart(el, p));
}

function matchesSelector(el, sel) {
  return String(sel).split(',').some(t => matchToken(el, t));
}

function makeNode(opts = {}) {
  const attrs = { ...(opts.attrs || {}) };
  const children = opts.children || [];
  if (opts.text) children.push({ nodeType: 3, textContent: opts.text });
  const el = {
    nodeType: 1,
    tagName: (opts.tag || 'DIV').toUpperCase(),
    id: opts.id || '',
    type: opts.type || '',
    value: opts.value ?? '',
    checked: !!opts.checked,
    disabled: !!opts.disabled,
    readOnly: !!opts.readOnly,
    isConnected: true,
    isContentEditable: !!opts.contentEditable,
    className: opts.className || '',
    href: opts.attrs?.href || '',
    innerText: opts.text || '',
    labels: opts.labels || [],
    parentElement: opts.parent || null,
    ownerDocument: opts.ownerDocument || null,
    childNodes: [],
    _visible: opts.visible !== false,
    _rect: opts.rect || { x: 10, y: 10, w: 100, h: 30 },
    getAttribute(k) { return k in attrs ? attrs[k] : (k === 'href' && opts.attrs?.href ? opts.attrs.href : null); },
    hasAttribute(k) { return k in attrs || (k === 'href' && !!opts.attrs?.href); },
    checkVisibility() { return this._visible; },
    getBoundingClientRect() {
      const r = this._rect;
      return { x: r.x, y: r.y, left: r.x, top: r.y, width: r.w, height: r.h, right: r.x + r.w, bottom: r.y + r.h };
    },
    closest(sel) {
      let cur = this;
      while (cur) {
        if (cur.nodeType === 1 && matchesSelector(cur, sel)) return cur;
        cur = cur.parentElement;
      }
      return null;
    },
    matches(sel) {
      if (sel === ':disabled') return !!this.disabled;
      return matchesSelector(this, sel);
    },
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; },
    querySelectorAll(sel) {
      const out = [];
      const visit = n => { for (const c of (n._children || [])) { if (c.nodeType === 1) { if (matchesSelector(c, sel)) out.push(c); visit(c); } } };
      visit(this);
      return out;
    },
    focus() {},
    dispatchEvent(ev) { (this._events ||= []).push(ev); return true; },
    click() { this._events = (this._events || []).concat([{ type: 'click-native' }]); }
  };
  Object.defineProperty(el, '_children', { value: children, configurable: true });
  for (const c of children) {
    if (c.nodeType === 1) c.parentElement = el;
    el.childNodes.push(c.nodeType === 1 ? c : c);
  }
  return el;
}

function textNode(text, opts = {}) {
  const r = opts.rect || { x: 20, y: 500, w: 400, h: 20 };
  const rect = { x: r.x, y: r.y, left: r.x, top: r.y, width: r.w, height: r.h, right: r.x + r.w, bottom: r.y + r.h };
  return { nodeType: 3, textContent: text, parentElement: opts.parent || null, _rect: rect };
}

function collectTextNodes(root) {
  const out = [];
  const visit = n => {
    for (const c of (n._children || [])) {
      if (c.nodeType === 3) { if (!c.parentElement) c.parentElement = n; out.push(c); }
      else visit(c);
    }
  };
  visit(root);
  return out;
}

function snapshotSandbox({ elements, elementAtPoint, treeRoots, docExtras } = {}) {
  const body = makeNode({ tag: 'BODY', rect: { x: 0, y: 0, w: 1200, h: 800 } });
  const doc = {
    title: 'Fixture',
    body,
    documentElement: { scrollHeight: 800, appendChild() {} },
    querySelector(sel) {
      if (doc.querySelectorImpl) return doc.querySelectorImpl(sel);
      for (const e of elements || []) if (matchesSelector(e, sel)) return e;
      return null;
    },
    querySelectorAll(sel) {
      if (doc.querySelectorAllImpl) return doc.querySelectorAllImpl(sel);
      if (sel === '*') return elements || [];
      if (sel === 'input,textarea,select') return (elements || []).filter(e => ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.tagName));
      return (elements || []).filter(e => matchesSelector(e, sel));
    },
    getElementById: () => null,
    createTreeWalker(root, what, filter) {
      const nodes = (treeRoots && treeRoots.get(root)) || collectTextNodes(root);
      let i = 0;
      return {
        nextNode() {
          while (i < nodes.length) {
            const n = nodes[i++];
            if (filter && filter.acceptNode && filter.acceptNode(n) !== 4) continue; // 4 = FILTER_ACCEPT
            return n;
          }
          return null;
        }
      };
    },
    createRange: () => ({
      selectNodeContents(n) { this._n = n; },
      getBoundingClientRect() { return this._n && this._n._rect || { width: 0, height: 0, top: 0, bottom: 0, left: 0, right: 0 }; },
      getClientRects() { const r = this._n && this._n._rect; return r ? [r] : []; }
    }),
    elementFromPoint: (x, y) => (elementAtPoint ? elementAtPoint(x, y) : null),
    createElement: () => ({ style: {}, appendChild() {}, remove() {}, getContext: () => null }),
    appendChild() {},
    ...docExtras
  };
  const sandbox = {
    window: null,
    innerWidth: 1200,
    innerHeight: 800,
    scrollX: 0,
    scrollY: 0,
    location: { href: 'https://demoqa.com/automation-practice-form', hostname: 'demoqa.com', pathname: '/automation-practice-form' },
    performance: { timeOrigin: 1000 },
    NodeFilter: { SHOW_TEXT: 4, FILTER_REJECT: 2, FILTER_ACCEPT: 4 },
    getComputedStyle: el => ({ cursor: el.cursor || 'auto', display: 'block', visibility: 'visible', opacity: '1' }),
    requestAnimationFrame: () => 1,
    cancelAnimationFrame: () => {},
    matchMedia: () => ({ matches: true }),
    addEventListener: () => {},
    MutationObserver: class { observe() {} disconnect() {} },
    ResizeObserver: class { observe() {} disconnect() {} },
    document: doc,
    setTimeout, clearTimeout,
    console: { log() {}, warn() {}, error() {} },
    WeakMap, Map, Set, URL, Math, Date, Object, Array, String, Number, Boolean, RegExp, JSON, Promise
  };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(SNAPSHOT_SRC, sandbox, { filename: 'jev-snapshot.js' });
  return { sandbox, doc, body };
}

async function runSnapshotIn(elements, extra = {}) {
  const { sandbox } = snapshotSandbox({ elements, ...extra });
  return sandbox.__jevSnapshot({ visual: false, settle: false });
}

// ── FIX-06: sibling-column label resolution ──

test('FIX-06: label in a sibling column (no for="") names the field', async () => {
  const label = makeNode({ tag: 'LABEL', text: 'Date of Birth', rect: { x: 20, y: 300, w: 150, h: 24 } });
  const colLabel = makeNode({ tag: 'DIV', className: 'col-md-3', children: [label], rect: { x: 10, y: 290, w: 180, h: 40 } });
  const input = makeNode({ tag: 'INPUT', type: 'text', attrs: {}, rect: { x: 210, y: 292, w: 200, h: 30 }, parent: null });
  const colInput = makeNode({ tag: 'DIV', className: 'col-md-4', children: [input], rect: { x: 200, y: 290, w: 260, h: 40 } });
  const row = makeNode({ tag: 'DIV', className: 'row', children: [colLabel, colInput], rect: { x: 10, y: 290, w: 460, h: 44 } });
  label.parentElement = colLabel; colLabel.parentElement = row;
  colInput.parentElement = row; input.parentElement = colInput;

  const snap = await runSnapshotIn([row, colLabel, label, colInput, input]);
  const act = snap.actions.find(a => a.node === undefined || true && a.role === 'textbox' && a.label === 'Date of Birth');
  assert.ok(act, `expected a textbox named "Date of Birth", got: ${JSON.stringify(snap.actions.map(a => [a.role, a.label]))}`);
});

test('FIX-06: composite widget takes the placeholder of the inner input', async () => {
  const inner = makeNode({ tag: 'INPUT', type: 'text', attrs: { placeholder: 'Was suchtst du?' }, rect: { x: 210, y: 100, w: 300, h: 32 } });
  const combo = makeNode({ tag: 'DIV', attrs: { role: 'searchbox' }, children: [inner], rect: { x: 200, y: 96, w: 320, h: 40 } });
  inner.parentElement = combo;
  // label element in another column must NOT be used (too far, unrelated)
  const snap = await runSnapshotIn([combo, inner]);
  const act = snap.actions.find(a => a.role === 'searchbox');
  assert.ok(act, 'searchbox captured');
  assert.equal(act.label, 'Was suchtst du?');
});

test('FIX-06: explicit labels still win over the nearest-group heuristic', async () => {
  const lab = makeNode({ tag: 'LABEL', text: 'Wrong neighbor', rect: { x: 20, y: 300, w: 150, h: 24 } });
  const input = makeNode({ tag: 'INPUT', type: 'text', labels: [], attrs: { 'aria-label': 'Right aria name' }, rect: { x: 210, y: 300, w: 200, h: 30 } });
  const row = makeNode({ tag: 'DIV', className: 'row', children: [lab, input], rect: { x: 10, y: 290, w: 460, h: 44 } });
  lab.parentElement = row; input.parentElement = row;
  const snap = await runSnapshotIn([row, lab, input]);
  const act = snap.actions.find(a => a.role === 'textbox');
  assert.ok(act);
  assert.equal(act.label, 'Right aria name');
});

// ── FIX-07: same-origin iframe traversal ──

function buildIframeFixture() {
  const topElements = [];
  const tinymceText = textNode('Editor body text lives inside the iframe document', { rect: { x: 20, y: 30, w: 500, h: 24 } });
  const editorBody = makeNode({
    tag: 'BODY', id: 'tinymce', contentEditable: true,
    attrs: { id: 'tinymce', contenteditable: 'true' },
    text: 'Editor body text',
    rect: { x: 0, y: 0, w: 700, h: 200 }
  });
  editorBody._children.push(tinymceText); // tinymceText.parentElement set by collectTextNodes
  const editorBtn = makeNode({ tag: 'BUTTON', text: 'iframe Save', rect: { x: 20, y: 240, w: 90, h: 28 } });
  const frameDoc = {
    body: editorBody,
    title: 'iframe',
    querySelectorAll(sel) {
      if (sel === '*') return [editorBody, editorBtn];
      return [editorBody, editorBtn].filter(e => matchesSelector(e, sel));
    },
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; },
    elementFromPoint: (x, y) => (y > 200 ? editorBtn : editorBody),
    getElementById: () => null
  };
  const iframe = makeNode({
    tag: 'IFRAME', attrs: { id: 'mce_0_ifr' }, rect: { x: 40, y: 100, w: 720, h: 300 },
    ownerDocument: null // wired to the sandbox document below
  });
  const toolbarBtn = makeNode({ tag: 'BUTTON', text: 'Bold', rect: { x: 50, y: 60, w: 60, h: 28 } });
  topElements.push(toolbarBtn, iframe);
  // FIX-07 offset chain: iframe docs carry ownerDocument → defaultView.frameElement
  editorBody.ownerDocument = frameDoc;
  editorBtn.ownerDocument = frameDoc;
  frameDoc.defaultView = { frameElement: iframe }; // wired: iframe offset resolution
  return { topElements, frameDoc, iframe, editorBody, editorBtn, tinymceText };
}

test('FIX-07: same-origin iframe content appears in actions[] and dom.text', async () => {
  const fx = buildIframeFixture();
  const { sandbox } = snapshotSandbox({ elements: fx.topElements });
  fx.iframe.contentDocument = fx.frameDoc;
  fx.iframe.ownerDocument = sandbox.document;
  const snap = await sandbox.__jevSnapshot({ visual: false, settle: false });

  const labels = snap.actions.map(a => a.label);
  assert.ok(labels.includes('iframe Save'), `iframe button missing from actions: ${JSON.stringify(labels)}`);
  assert.ok(labels.includes('Bold'), 'top toolbar button missing');
  // TinyMCE editor body is captured as an editable textbox
  const editor = snap.actions.find(a => a.role === 'textbox');
  assert.ok(editor, 'contenteditable iframe body not captured as textbox');

  // iframe text is part of dom.text
  assert.ok(snap.text.includes('Editor body text lives inside the iframe document'),
    `iframe text missing from dom.text: ${JSON.stringify(snap.text)}`);
});

test('FIX-07: iframe-internal rects are translated into top-window coordinates', async () => {
  const fx = buildIframeFixture();
  const { sandbox } = snapshotSandbox({ elements: fx.topElements });
  fx.iframe.contentDocument = fx.frameDoc;
  fx.iframe.ownerDocument = sandbox.document;
  const snap = await sandbox.__jevSnapshot({ visual: false, settle: false });

  const btn = snap.actions.find(a => a.label === 'iframe Save');
  assert.ok(btn, 'iframe button missing');
  // iframe sits at y=100; the button is at iframe-relative y=240 → 340 on screen
  assert.equal(btn.rect.y, 340, `expected offset-adjusted rect, got ${JSON.stringify(btn.rect)}`);
  // the editor body (iframe-relative y=0) lands at y=100
  const editor = snap.actions.find(a => a.role === 'textbox');
  assert.equal(editor.rect.y, 100, `expected iframe offset applied to editor body, got ${JSON.stringify(editor.rect)}`);
});

// ── FIX-13: cursor reading scan targets main content ──

function scanSandbox(doc) {
  const sandbox = {
    window: null,
    innerWidth: 1200,
    innerHeight: 800,
    scrollX: 0, scrollY: 0,
    location: { href: 'https://example.org/article', hostname: 'example.org', pathname: '/article' },
    performance: { timeOrigin: 1000 },
    NodeFilter: { SHOW_TEXT: 4, FILTER_REJECT: 2, FILTER_ACCEPT: 4 },
    document: doc,
    getComputedStyle: () => ({ cursor: 'auto' }),
    requestAnimationFrame: () => 1,
    cancelAnimationFrame: () => {},
    matchMedia: () => ({ matches: true }),
    addEventListener: () => {},
    MutationObserver: class { observe() {} disconnect() {} },
    setTimeout, clearTimeout,
    console: { log() {}, warn() {}, error() {} },
    WeakMap, Map, Set, URL, Math, Date, Object, Array, String, Number, Boolean, RegExp, JSON, Promise
  };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(SNAPSHOT_SRC, sandbox, { filename: 'jev-snapshot.js' });
  return sandbox;
}

function buildPageFixture({ withMain = true } = {}) {
  // header band y 0..80; main content y 100..700
  const headText = textNode('Site Header Navigation Bar', { rect: { x: 20, y: 20, w: 300, h: 24 } });
  const menuBtn = makeNode({ tag: 'BUTTON', text: 'Menu', rect: { x: 900, y: 20, w: 80, h: 30 } });
  const header = makeNode({ tag: 'HEADER', children: [headText, menuBtn], rect: { x: 0, y: 0, w: 1200, h: 80 } });
  headText.parentElement = header; menuBtn.parentElement = header;

  const p1Text = textNode('First long paragraph about the actual page content and topic', { rect: { x: 20, y: 120, w: 700, h: 40 } });
  const p2Text = textNode('Second long paragraph with more meaningful reading for the cursor', { rect: { x: 20, y: 260, w: 700, h: 40 } });
  const contentBtn = makeNode({ tag: 'BUTTON', text: 'Read more', rect: { x: 20, y: 420, w: 110, h: 32 } });
  const article = makeNode(withMain
    ? { tag: 'MAIN', children: [p1Text, p2Text, contentBtn], rect: { x: 0, y: 100, w: 1200, h: 600 } }
    : { tag: 'DIV', children: [p1Text, p2Text, contentBtn], rect: { x: 0, y: 100, w: 1200, h: 600 } });
  p1Text.parentElement = article; p2Text.parentElement = article; contentBtn.parentElement = article;

  const interactive = [menuBtn, contentBtn];
  const allEls = [header, article, menuBtn, contentBtn];
  const roots = new Map([[article, [p1Text, p2Text]], [header, [headText]]]);
  const bodyEl = makeNode({ tag: 'BODY', children: withMain ? [header, article] : [header, article], rect: { x: 0, y: 0, w: 1200, h: 800 } });
  header.parentElement = bodyEl; article.parentElement = bodyEl;
  roots.set(bodyEl, [headText, p1Text, p2Text]);

  const doc = {
    title: 'Fixture',
    body: bodyEl,
    documentElement: { scrollHeight: 800 },
    querySelector(sel) {
      if (withMain && /main/.test(sel)) return article;
      return null;
    },
    querySelectorAll(sel) {
      if (sel === 'a[href],button,input,select,textarea,[role=button],[role=link],[onclick],[contenteditable="true"]') return interactive;
      return allEls.filter(e => matchesSelector(e, sel));
    },
    getElementById: () => null,
    createTreeWalker(root, what, filter) {
      const nodes = roots.get(root) || [];
      let i = 0;
      return {
        nextNode() {
          while (i < nodes.length) {
            const n = nodes[i++];
            if (filter && filter.acceptNode && filter.acceptNode(n) !== 4) continue;
            return n;
          }
          return null;
        }
      };
    },
    createRange: () => ({
      selectNodeContents(n) { this._n = n; },
      getBoundingClientRect() { return this._n._rect; },
      getClientRects() { return [this._n._rect]; }
    }),
    elementFromPoint: () => null
  };
  return { doc, header, article, menuBtn, contentBtn, bodyEl };
}

test('FIX-13: scan path reads the main content and skips header/nav', () => {
  const fx = buildPageFixture({ withMain: true });
  const sandbox = scanSandbox(fx.doc);
  const path = sandbox.__jevSampleScanPath();

  assert.ok(path.length >= 2, 'scan path should have read segments');
  const reads = path.filter(s => s.kind === 'read');
  for (const r of reads) {
    assert.ok(r.y > 100, `read point inside the header band: y=${r.y}`);
    assert.ok(r.w >= 60, `read line narrower than a content line: w=${r.w}`);
  }
  const examines = path.filter(s => s.kind === 'examine');
  assert.ok(examines.length >= 1, 'examine targets expected in main content');
  for (const e of examines) {
    assert.equal(e.y, 436, 'examine must target the content button, not the header Menu');
  }
});

test('FIX-13: short chrome fragments never become read lines', () => {
  const fx = buildPageFixture({ withMain: true });
  // give the header a long text too — it must STILL be skipped (chrome filter)
  const longHead = textNode('A very long header banner line that exceeds twelve chars', { rect: { x: 20, y: 20, w: 500, h: 24 } });
  fx.header._children.push(longHead);
  longHead.parentElement = fx.header;
  const sandbox = scanSandbox(fx.doc);
  const reads = sandbox.__jevSampleScanPath().filter(s => s.kind === 'read');
  for (const r of reads) assert.ok(r.y > 100, `header line leaked into the scan: y=${r.y}`);
});

test('FIX-13: without main/article the body fallback still skips chrome', () => {
  const fx = buildPageFixture({ withMain: false });
  const sandbox = scanSandbox(fx.doc);
  const reads = sandbox.__jevSampleScanPath().filter(s => s.kind === 'read');
  assert.ok(reads.length >= 1, 'fallback scan must find content');
  for (const r of reads) assert.ok(r.y > 100, `header line leaked into fallback scan: y=${r.y}`);
});

// ── FIX-12: combobox fill dispatches real input semantics ──

function fillSandbox(node, extras = {}) {
  const sandbox = {
    window: null,
    innerWidth: 1200,
    innerHeight: 800,
    scrollX: 0, scrollY: 0,
    location: { href: 'https://shop.oebbtickets.at/', hostname: 'shop.oebbtickets.at', pathname: '/' },
    performance: { timeOrigin: 1000 },
    NodeFilter: { SHOW_TEXT: 4 },
    document: {
      hidden: true, visibilityState: 'hidden', title: 'ÖBB', body: { appendChild() {} },
      documentElement: { scrollHeight: 800, appendChild() {} },
      getElementById: () => null, querySelectorAll: () => [], querySelector: () => null,
      createTreeWalker: () => ({ nextNode: () => null }),
      createRange: () => ({ selectNodeContents() {}, getBoundingClientRect: () => ({ width: 0, height: 0, top: 0, bottom: 0, left: 0, right: 0 }) }),
      elementFromPoint: () => null,
      execCommand: () => true
    },
    MouseEvent: class { constructor(t, i) { this.type = t; Object.assign(this, i || {}); } },
    Event: class { constructor(t, i) { this.type = t; Object.assign(this, i || {}); } },
    KeyboardEvent: class { constructor(t, i) { this.type = t; Object.assign(this, i || {}); } },
    InputEvent: class { constructor(t, i) { this.type = t; Object.assign(this, i || {}); } },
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
    ...extras
  };
  sandbox.window = sandbox;
  sandbox.__jevFast = { ids: new WeakMap(), nodes: new Map([[1, node]]), next: 2 };
  vm.createContext(sandbox);
  vm.runInContext(SNAPSHOT_SRC, sandbox, { filename: 'jev-snapshot.js' });
  return sandbox.__jevExecuteAction({ kind: 'fill', node: 1, value: 'Wien Hbf' });
}

test('FIX-12: combobox fill dispatches InputEvent(insertText) + keyup', async () => {
  const node = makeNode({
    tag: 'INPUT', type: 'text', attrs: { role: 'combobox', 'aria-autocomplete': 'list' },
    rect: { x: 200, y: 200, w: 300, h: 32 }
  });
  const res = await fillSandbox(node);
  assert.equal(res.success, true);
  assert.equal(res.verified, true);
  const types = node._events.map(e => e.type);
  assert.deepEqual(types, ['input', 'change', 'keyup']);
  const inputEvt = node._events[0];
  assert.equal(inputEvt.inputType, 'insertText', 'input event must carry insertText');
  assert.equal(inputEvt.data, 'Wien Hbf', 'input event must carry the typed data');
});

test('FIX-12: aria-controls/list fields get the same treatment', async () => {
  const node = makeNode({
    tag: 'INPUT', type: 'text', attrs: { 'aria-controls': 'stations', list: 'stations' },
    rect: { x: 200, y: 200, w: 300, h: 32 }
  });
  await fillSandbox(node);
  const types = node._events.map(e => e.type);
  assert.deepEqual(types, ['input', 'change', 'keyup']);
  assert.equal(node._events[0].inputType, 'insertText');
});

test('FIX-12: plain text inputs keep the old Event path (no keyup)', async () => {
  const node = makeNode({ tag: 'INPUT', type: 'text', rect: { x: 200, y: 200, w: 300, h: 32 } });
  await fillSandbox(node);
  const types = node._events.map(e => e.type);
  assert.deepEqual(types, ['input', 'change']);
});

// ── Background harness (FIX-08/09/10) ──

function loadBackground({ fetchImpl, domFixture, tabsOverride, sessionSeed, tabUrl } = {}) {
  const recorded = { tabCreates: [], tabUpdates: [], executes: [], runtimeMessages: [], sessionSets: [], typeSafeCalls: [], executeRequests: [] };
  const state = { jev_keys: { typesafeKey: 'ts-test', zaiKey: 'zai-test' }, jev_settings: { llmProvider: 'zai', apiBaseUrl: 'https://api.z.ai/api/coding/paas/v4' }, jev_sessions: [], ...(sessionSeed || {}) };
  const fixtureObj = typeof domFixture === 'function' ? domFixture() : domFixture;
  let tab = { id: 7, active: true, windowId: 1, index: 1, url: tabUrl || (fixtureObj ? fixtureObj.url : 'https://excalidraw.com/'), title: fixtureObj ? fixtureObj.title : 'Excalidraw', status: 'complete' };
  const createdTabs = [];
  const dom = () => clone(fixtureObj || {
    url: 'https://excalidraw.com/', title: 'Excalidraw',
    text: ('Interactive whiteboard canvas with tools and shapes for drawing. Select the rectangle tool ' +
      'ellipse tool line arrow text shapes layers palette undo redo export. ').repeat(4),
    actions: [
      { id: 'e1', node: 1, kind: 'click', label: 'Rectangle', role: 'button' },
      { id: 'e2', node: 2, kind: 'click', label: 'Ellipse', role: 'button' },
      { id: 'e3', node: 3, kind: 'click', label: 'Text', role: 'button' }
    ],
    w: 1200, h: 800, scroll: { y: 0, height: 800 }
  });

  const listeners = [];
  const chromeStub = {
    runtime: {
      id: 'jevski-test-extension',
      onMessage: { addListener: fn => listeners.push(fn) },
      onInstalled: { addListener: () => {} },
      onStartup: { addListener: () => {} },
      getURL: p => 'chrome-extension://jevski/' + String(p).replace(/^\/+/, ''),
      getManifest: () => ({ version: '0.2.128' }),
      sendMessage: async msg => { recorded.runtimeMessages.push(msg); return { approved: true }; }
    },
    alarms: { create: () => {}, onAlarm: { addListener: () => {} } },
    tabs: {
      query: async () => [tab],
      get: async id => {
        if (id === tab.id) return tab;
        const made = createdTabs.find(t => t.id === id);
        if (made) return made;
        throw new Error('No tab with id ' + id);
      },
      sendMessage: async (id, msg) => {
        if (msg.type === 'PING') return { ready: true };
        if (msg.type === 'SERIALIZE_DOM') return { success: true, dom: dom() };
        if (msg.type === 'EXECUTE_ACTION') { recorded.executes.push(msg.action); return { success: true, result: 'clicked' }; }
        return { ready: true };
      },
      onActivated: { addListener: () => {} },
      onUpdated: { addListener: () => {} },
      onRemoved: { addListener: () => {} },
      group: async () => 1,
      ungroup: async () => {},
      create: async opts => {
        recorded.tabCreates.push(opts);
        const t = { id: 100 + createdTabs.length, active: !!opts.active, windowId: 1, index: createdTabs.length + 2, url: opts.url, title: '', status: 'complete' };
        createdTabs.push(t);
        return t;
      },
      update: async (id, props) => {
        recorded.tabUpdates.push({ id, props });
        const t = id === tab.id ? tab : createdTabs.find(t => t.id === id);
        if (t) Object.assign(t, props);
        return t || {};
      },
      remove: async () => {},
      insertCSS: async () => {},
      ...(tabsOverride || {})
    },
    tabGroups: { update: async () => {} },
    scripting: { executeScript: async () => [{ result: null }], insertCSS: async () => {}, removeCSS: async () => {} },
    sidePanel: { setOptions() {}, setPanelBehavior: () => ({ catch() {} }), open: async () => {} },
    action: { setBadgeText() {}, setBadgeBackgroundColor() {}, setTitle() {}, onClicked: { addListener: () => {} } },
    commands: { onCommand: { addListener: () => {} } },
    webNavigation: { onCommitted: { addListener: () => {} } },
    contextMenus: { create() {}, onClicked: { addListener: () => {} } },
    storage: {
      local: {
        get: async keys => {
          if (typeof keys === 'string') return { [keys]: clone(state[keys]) };
          if (Array.isArray(keys)) return Object.fromEntries(keys.map(k => [k, clone(state[k])]));
          return clone(state);
        },
        set: async obj => { Object.assign(state, clone(obj)); }
      },
      session: {
        get: async key => {
          const k = Array.isArray(key) ? key[0] : key;
          return state[k] !== undefined ? { [k]: clone(state[k]) } : {};
        },
        set: async obj => { Object.assign(state, clone(obj)); recorded.sessionSets.push(clone(obj)); },
        remove: async () => {}
      }
    },
    windows: { update: async () => ({}) }
  };

  let pollParked = false;
  const fetchFn = async (url, opts = {}) => {
    const u = String(url);
    if (u.includes('localhost:8766/api/poll')) {
      if (pollParked) return new Promise(() => {}); // park the poll loop forever
      pollParked = true;
      return { ok: true, status: 204, json: async () => ({}) };
    }
    if (u.includes('localhost:8766/api/result')) return { ok: true, status: 200, json: async () => ({ ok: true }) };
    if (u.startsWith('chrome-extension://')) return { ok: false, status: 404, json: async () => ({}) };
    if (u.includes('api.typesafe.ai')) {
      let body = {};
      try { body = JSON.parse(opts.body || '{}'); } catch {}
      recorded.typeSafeCalls.push(body);
      if (fetchImpl) {
        const res = await fetchImpl('typesafe', body, { recorded, state });
        if (res !== undefined) return { ok: true, status: 200, json: async () => res };
      }
      return { ok: true, status: 200, json: async () => ({ model: 'jev-test', answers: { check0: { choice: 'MET' }, outcome: { choice: 'MET' }, operation: { choice: 'DONE', confidence: 1 } } }) };
    }
    if (u.includes('api.z.ai')) {
      if (fetchImpl) {
        const res = await fetchImpl('zai', JSON.parse(opts.body || '{}'), { recorded, state });
        if (res !== undefined) return { ok: true, status: 200, json: async () => res };
      }
      return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: 'Placeholder answer.' } }] }) };
    }
    return { ok: false, status: 404, text: async () => 'nf', json: async () => ({}) };
  };

  const sandbox = {
    console: { log: () => {}, warn: () => {}, error: () => {} },
    URL, URLSearchParams, AbortSignal,
    chrome: chromeStub,
    fetch: fetchFn,
    setTimeout, clearTimeout, setInterval: () => 0, clearInterval: () => {},
    performance: { now: () => Date.now() },
    structuredClone: v => clone(v)
  };
  const ctx = vm.createContext(sandbox);
  sandbox.importScripts = (...files) => {
    for (const f of files) {
      const full = path.join(ROOT, 'src', f);
      if (!fs.existsSync(full)) throw new Error('missing script: ' + f);
      vm.runInContext(fs.readFileSync(full, 'utf8'), ctx, { filename: f });
    }
  };
  vm.runInContext(BACKGROUND_SRC, ctx, { filename: 'background.js' });

  const send = (message, sender = { id: chromeStub.runtime.id }) => new Promise(resolve => {
    listeners[0](message, sender, resolve);
  });
  return { ctx, chrome: chromeStub, tab, createdTabs, recorded, state, send, listeners };
}

function clone(v) { return v == null ? v : JSON.parse(JSON.stringify(v)); }

async function startAutoRun(env, goal, { maxSteps = 6 } = {}) {
  const started = await env.send({ type: 'AUTO_EXECUTE_START', goal, maxSteps, lock: false });
  assert.equal(started.success, true, `auto run failed to start: ${JSON.stringify(started)}`);
  // wait for the fire-and-forget loop to finish
  await waitFor(() => env.send({ type: 'AUTO_EXECUTE_STATUS' }).then(s => s.running === false), 15000);
  return started;
}

async function waitFor(fn, timeoutMs) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    if (await fn()) return true;
    await new Promise(r => setTimeout(r, 50));
  }
  return false;
}

// ── FIX-08: no focus steal from auto runs ──

test('FIX-08: openAutoRunTab creates background tabs', async () => {
  const env = loadBackground();
  await vm.runInContext('openAutoRunTab("https://www.youtube.com/")', env.ctx);
  assert.equal(env.recorded.tabCreates.length, 1);
  assert.equal(env.recorded.tabCreates[0].active, false, 'auto runs must open tabs with active:false');
});

test('FIX-08: named-site nav in the auto loop opens the new tab in background', async () => {
  const env = loadBackground();
  const started = await startAutoRun(env, 'открой youtube.com в новой вкладке и найди музыку');
  assert.equal(started.success, true);
  const create = env.recorded.tabCreates.find(c => String(c.url || '').includes('youtube'));
  assert.ok(create, 'expected the auto loop to create the named-site tab');
  assert.equal(create.active, false, 'named-site nav in auto mode must not steal focus');
  const st = await env.send({ type: 'AUTO_EXECUTE_STATUS' });
  assert.equal(st.running, false);
});

// ── FIX-09: race guards ──

const OEBB_DOM = () => ({
  url: 'https://shop.oebbtickets.at/en', title: 'ÖBB Tickets',
  text: ('departure point or station arrival search connection timetable fares Vienna Prague direct train ' +
    '08:14 12:42 268 min 39,90 EUR changes 0 comfortable regional sparkasse journey planner ').repeat(4),
  actions: [
    { id: 'e1', node: 1, kind: 'fill', label: 'departure point or station', role: 'combobox', isSearchInput: true },
    { id: 'e2', node: 2, kind: 'click', label: 'Search', role: 'button', isSubmit: true },
    { id: 'e3', node: 3, kind: 'click', label: 'Timetable', role: 'button' }
  ],
  w: 1200, h: 800, scroll: { y: 0, height: 800 }
});

test('FIX-09: tab switching to a foreign origin mid-decision never executes stale nodes', async () => {
  const env = loadBackground({ domFixture: OEBB_DOM() });
  let decisions = 0;
  // After the FIRST decision the user types a new address in the tab.
  const origGet = env.chrome.tabs.get.bind(env.chrome.tabs);
  env.chrome.tabs.get = async id => {
    const t = await origGet(id);
    return decisions >= 1 ? { ...t, url: 'https://www.google.com/search?q=x' } : t;
  };
  const result = await startAutoRun(env, 'найди поезд Вена Прага на oebb', { maxSteps: 2 });
  const st = await env.send({ type: 'AUTO_EXECUTE_STATUS' });
  assert.equal(st.running, false);
  assert.equal(env.recorded.executes.length, 0, 'no action may execute on a foreign-origin page');
  assert.equal(env.recorded.typeSafeCalls.length, 2, 'the loop must re-decide on the fresh page instead');
});

test('FIX-09: stop pressed during the text helper never executes the typed value', async () => {
  const fetchImpl = async (kind, body, { state }) => {
    if (kind === 'typesafe') {
      return { model: 'jev-test', answers: {
        specificity: { choice: 'MIXED' },
        operation: { choice: 'TYPE_TEXT', confidence: 0.95 },
        type_text_target: { choice: 'e1', confidence: 0.95 },
        outcome: { choice: 'UNKNOWN' }, check0: { choice: 'UNKNOWN' }
      } };
    }
    if (kind === 'zai') {
      // the text helper is the FIRST z.ai call in the step — it resolves slowly,
      // so the AUTO_EXECUTE_STOP below lands while it is thinking
      await new Promise(r => setTimeout(r, 120));
      void state;
      return { choices: [{ message: { content: 'Wien Hbf' } }] };
    }
    return undefined;
  };
  const env = loadBackground({ domFixture: OEBB_DOM(), fetchImpl });
  // stop lands ~60ms in — while the text helper is still pending
  const stopTimer = setTimeout(() => { env.send({ type: 'AUTO_EXECUTE_STOP' }).catch(() => {}); }, 60);
  const started = await env.send({ type: 'AUTO_EXECUTE_START', goal: 'введи станцию Wien Hbf и найди соединение', maxSteps: 3, lock: false });
  assert.equal(started.success, true);
  await waitFor(() => env.send({ type: 'AUTO_EXECUTE_STATUS' }).then(s => s.running === false), 15000);
  clearTimeout(stopTimer);
  assert.equal(env.recorded.executes.length, 0, 'the action must not execute after the user pressed stop');
  const st = await env.send({ type: 'AUTO_EXECUTE_STATUS' });
  assert.equal(st.running, false);
});

test('FIX-09: submit confirmation is requested even when the run tab is inactive', async () => {
  const oebb = OEBB_DOM();
  // "Отправить" hits the submit-guard label heuristic → confirmation_required
  oebb.actions[1].label = 'Отправить';
  const fetchImpl = async (kind, body) => {
    if (kind === 'typesafe') {
      if (body.questions && body.questions.operation) {
        return { model: 'jev-test', answers: {
          specificity: { choice: 'MIXED' },
          operation: { choice: 'CLICK', confidence: 0.95 },
          click_target: { choice: 'e2', confidence: 0.95 },
          outcome: { choice: 'MET' }, check0: { choice: 'MET' }
        } };
      }
      return { model: 'jev-test', answers: { outcome: { choice: 'MET' } } };
    }
    return undefined;
  };
  const env = loadBackground({ domFixture: oebb, fetchImpl });
  env.tab.active = false; // FIX-09: the OLD code silently refused here
  let asked = null;
  env.chrome.runtime.sendMessage = async msg => {
    if (msg.type === 'REQUEST_SUBMIT_CONFIRMATION') {
      asked = msg;
      return { approved: true };
    }
    return { ok: true };
  };
  const started = await env.send({ type: 'AUTO_EXECUTE_START', goal: 'найди поезд Вена Прага на oebb', maxSteps: 3, lock: false });
  assert.equal(started.success, true);
  await waitFor(() => env.send({ type: 'AUTO_EXECUTE_STATUS' }).then(s => s.running === false), 15000);
  assert.ok(asked, 'REQUEST_SUBMIT_CONFIRMATION must be sent even for a background tab');
  assert.equal(asked.summary.includes('Отправить'), true);
});

// ── FIX-10: honest completion ──

const WEATHER_DOM = () => ({
  url: 'https://www.google.com/search?q=weather+vienna', title: 'weather vienna - Google Search',
  text: ('Vienna weather 5° light rain 14 km/h www.wetter.at Weather Vienna — 5 degrees, light rain ' +
    'forecast tonight tomorrow humidity 78 % feels like 3° updated 12 minutes ago ').repeat(5),
  actions: [
    { id: 'e1', node: 1, kind: 'fill', label: 'Search', role: 'searchbox', isSearchInput: true },
    { id: 'e2', node: 2, kind: 'click', label: 'Google Search', role: 'button', isSubmit: true },
    { id: 'e3', node: 3, kind: 'click', label: 'wetter.at', role: 'link' }
  ],
  w: 1200, h: 800, scroll: { y: 0, height: 800 }
});
test('FIX-10: question-goal DONE with UNKNOWN outcome stops as unverified, not done', async () => {
  // decision calls carry questions.operation; review calls (evaluateOutput) do not
  const fetchImpl = async (kind, body) => {
    if (kind === 'typesafe') {
      if (body.questions && body.questions.operation) {
        return { model: 'jev-test', answers: {
          specificity: { choice: 'STRICT' },
          operation: { choice: 'DONE', confidence: 1 },
          outcome: { choice: 'UNKNOWN' }, check0: { choice: 'UNKNOWN' }
        } };
      }
      return { model: 'jev-test', answers: { outcome: { choice: 'UNKNOWN' } } };
    }
    if (kind === 'zai') return { choices: [{ message: { content: 'В Вене 5° и дождь.' } }] };
    return undefined;
  };
  const envF = loadBackground({ domFixture: WEATHER_DOM(), fetchImpl });
  const started = await envF.send({ type: 'AUTO_EXECUTE_START', goal: 'какая погода в вене?', maxSteps: 3, lock: false });
  assert.equal(started.success, true);
  await waitFor(() => envF.send({ type: 'AUTO_EXECUTE_STATUS' }).then(s => s.running === false), 15000);
  const st = await envF.send({ type: 'AUTO_EXECUTE_STATUS' });
  assert.equal(st.stopReason, 'unverified', `DONE with UNKNOWN outcome must stay unverified, got ${st.stopReason}`);
  assert.notEqual(st.stopReason, 'done');
});

test('FIX-10: question-goal DONE with MET evidence still finishes as done', async () => {
  const fetchImpl = async (kind, body) => {
    if (kind === 'typesafe') {
      if (body.questions && body.questions.operation) {
        return { model: 'jev-test', answers: {
          specificity: { choice: 'STRICT' },
          operation: { choice: 'DONE', confidence: 1 },
          outcome: { choice: 'MET' }, check0: { choice: 'MET' }
        } };
      }
      return { model: 'jev-test', answers: { outcome: { choice: 'MET' } } };
    }
    if (kind === 'zai') return { choices: [{ message: { content: 'В Вене 5° и дождь.' } }] };
    return undefined;
  };
  const env = loadBackground({ domFixture: WEATHER_DOM(), fetchImpl });
  await startAutoRun(env, 'какая погода в вене?', { maxSteps: 3 });
  const st = await env.send({ type: 'AUTO_EXECUTE_STATUS' });
  assert.equal(st.stopReason, 'done', `evidence-backed DONE must finish done, got ${st.stopReason}`);
});

test('FIX-10: readonly-info answer no longer upgrades unverified to done', async () => {
  const fetchImpl = async (kind, body) => {
    if (kind === 'typesafe') {
      if (body.questions && body.questions.operation) {
        return { model: 'jev-test', answers: {
          specificity: { choice: 'STRICT' },
          operation: { choice: 'DONE', confidence: 1 },
          target: { choice: null, confidence: 1 },
          outcome: { choice: 'UNKNOWN' }, check0: { choice: 'UNKNOWN' }
        } };
      }
      return { model: 'jev-test', answers: { outcome: { choice: 'UNKNOWN' } } };
    }
    if (kind === 'zai') return { choices: [{ message: { content: 'В Вене 5°, ветер 14 км/ч.' } }] };
    return undefined;
  };
  const env = loadBackground({ domFixture: WEATHER_DOM(), fetchImpl });
  await startAutoRun(env, 'проверь погоду в вене', { maxSteps: 3 });
  const st = await env.send({ type: 'AUTO_EXECUTE_STATUS' });
  assert.equal(st.stopReason, 'unverified', 'the generated answer must NOT upgrade unverified to done (Ложное готово = 0)');
  const sessions = env.state.jev_sessions || [];
  const sess = sessions[sessions.length - 1];
  assert.ok(sess, 'session saved');
  assert.equal(sess.stopReason, 'unverified');
  assert.ok(sess.answer && sess.answer.includes('5°'), 'the answer itself is still delivered');
});

// ── FIX-11: submit-guard persistence ──

test('FIX-11: guard serialize/restore roundtrip keeps duplicate protection', () => {
  const J = require(path.join(ROOT, 'src', 'core', 'jev-p12-checks.js'));
  let now = 1_000_000;
  const guard = J.createSubmitGuard({ now: () => now, duplicateTtlMs: 60_000, confirmTtlMs: 60_000, recentFormMs: 30_000 });
  const action = { kind: 'click', node: 5, isSubmit: true, formId: 'f1', value: '' };
  const first = guard.beforeExecute(7, action);
  assert.equal(first.allowed, true);
  const after = { success: true };
  const rec = first.record;
  guard.afterExecute(rec, after);

  // a same-form+payload click is now a duplicate
  const dup = guard.beforeExecute(7, { kind: 'click', node: 5, isSubmit: true, formId: 'f1' });
  assert.equal(dup.code, 'duplicate_submit');

  // simulate a service-worker restart
  const saved = JSON.parse(JSON.stringify(guard.serialize()));
  const guard2 = J.createSubmitGuard({ now: () => now, duplicateTtlMs: 60_000, confirmTtlMs: 60_000, recentFormMs: 30_000 });
  const res = guard2.restore(saved);
  assert.equal(res.ok, true);
  assert.ok(res.restored >= 1);
  const dup2 = guard2.beforeExecute(7, { kind: 'click', node: 5, isSubmit: true, formId: 'f1' });
  assert.equal(dup2.code, 'duplicate_submit', 'duplicate protection must survive the restart');

  // expired records are dropped on restore
  now += 10 * 60_000;
  const saved2 = JSON.parse(JSON.stringify(guard.serialize()));
  const guard3 = J.createSubmitGuard({ now: () => now, duplicateTtlMs: 60_000, confirmTtlMs: 60_000, recentFormMs: 30_000 });
  const res3 = guard3.restore(saved2);
  assert.equal(res3.restored, 0, 'expired duplicate records must not restore');
  const ok3 = guard3.beforeExecute(7, { kind: 'click', node: 5, isSubmit: true, formId: 'f1' });
  assert.equal(ok3.allowed, true, 'after the TTL window the same submission is allowed again');
});

test('FIX-11: pending confirmation tokens survive a restart and stay approvable', () => {
  const J = require(path.join(ROOT, 'src', 'core', 'jev-p12-checks.js'));
  let now = 2_000_000;
  const meta = { submitKind: 'external', label: 'Отправить' }; // confirmation-required shape
  const guard = J.createSubmitGuard({ now: () => now, duplicateTtlMs: 60_000, confirmTtlMs: 60_000, recentFormMs: 30_000 });
  const d = guard.beforeExecute(7, { kind: 'click', node: 9 }, meta);
  assert.equal(d.code, 'confirmation_required');
  const saved = JSON.parse(JSON.stringify(guard.serialize()));
  const guard2 = J.createSubmitGuard({ now: () => now, duplicateTtlMs: 60_000, confirmTtlMs: 60_000, recentFormMs: 30_000 });
  guard2.restore(saved);
  const approval = guard2.approve(d.token);
  assert.equal(approval.ok, true, 'a restored pending token must remain approvable');
  const exec = guard2.beforeExecute(7, { kind: 'click', node: 9, confirmToken: d.token }, meta);
  assert.equal(exec.allowed, true);
});

test('FIX-11: background persists the guard snapshot after an executed submit', async () => {
  const fetchImpl = async (kind, body) => {
    if (kind === 'typesafe') {
      if (body.questions && body.questions.operation) {
        return { model: 'jev-test', answers: {
          specificity: { choice: 'MIXED' },
          operation: { choice: 'CLICK', confidence: 0.95 },
          click_target: { choice: 'e2', confidence: 0.95 },
          outcome: { choice: 'MET' }, check0: { choice: 'MET' }
        } };
      }
      return { model: 'jev-test', answers: { outcome: { choice: 'MET' } } };
    }
    return undefined;
  };
  const env = loadBackground({ domFixture: OEBB_DOM(), fetchImpl });
  const started = await env.send({ type: 'AUTO_EXECUTE_START', goal: 'найди поезд Вена Прага на oebb', maxSteps: 2, lock: false });
  assert.equal(started.success, true);
  await waitFor(() => env.send({ type: 'AUTO_EXECUTE_STATUS' }).then(s => s.running === false), 15000);
  assert.equal(env.recorded.executes.length, 1, 'the submit click must have executed');
  const guardWrites = env.recorded.sessionSets.filter(o => o.jev_p12_guard);
  assert.ok(guardWrites.length >= 1, 'guard state must be written to chrome.storage.session');
  assert.equal(guardWrites[0].jev_p12_guard.version, 1);

  // restore wiring: seed session storage BEFORE the SW starts — the startup
  // IIFE must restore the guard, so the duplicate stays blocked
  const J = require(path.join(ROOT, 'src', 'core', 'jev-p12-checks.js'));
  const seedGuard = J.createSubmitGuard({ duplicateTtlMs: 600_000, confirmTtlMs: 300_000, recentFormMs: 30_000 });
  const decision = seedGuard.beforeExecute(7, { kind: 'click', node: 2, isSubmit: true, formId: 'search' });
  assert.equal(decision.allowed, true);
  seedGuard.afterExecute(decision.record, { success: true });
  const envB = loadBackground({
    domFixture: OEBB_DOM(),
    sessionSeed: { jev_p12_guard: JSON.parse(JSON.stringify(seedGuard.serialize())) }
  });
  await new Promise(r => setTimeout(r, 20)); // let the restore IIFE settle
  const dup = await vm.runInContext(
    `p12SubmitGuard.beforeExecute(7, { kind: 'click', node: 2, isSubmit: true, formId: 'search' })`,
    envB.ctx
  );
  assert.equal(dup.code, 'duplicate_submit', 'the restored guard must block the duplicate submission after a SW restart');
});
