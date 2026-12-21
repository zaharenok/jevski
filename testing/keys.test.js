'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');

// Load the whole MAIN-world IIFE with a minimal window stub. The module only
// touches `window` and `console` at load time; __JEV_TEST__ unlocks the pure
// parsing helpers as window.__jevKeysTestApi.
function loadGestureModule() {
  const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'core', 'jev-gesture.js'), 'utf8');
  const window = { __JEV_TEST__: true };
  const sandbox = { window, console: { log() {}, warn() {}, error() {} } };
  window.window = window;
  vm.createContext(sandbox);
  vm.runInContext(src, sandbox, { filename: 'jev-gesture.js' });
  return window.__jevKeysTestApi;
}

const K = loadGestureModule();

test('resolveKeyDef: named keys, aliases and shapes', () => {
  assert.deepEqual({ ...K.resolveKeyDef('enter') }, { key: 'Enter', code: 'Enter', keyCode: 13, printable: false });
  assert.equal(K.resolveKeyDef('esc').key, 'Escape');
  assert.equal(K.resolveKeyDef('ArrowUp').keyCode, 38);
  assert.equal(K.resolveKeyDef('up').key, 'ArrowUp');
  assert.equal(K.resolveKeyDef('Tab').keyCode, 9);
  assert.equal(K.resolveKeyDef('Shift').modifier, 'shiftKey');
  assert.equal(K.resolveKeyDef('ctrl').modifier, 'ctrlKey');
  assert.equal(K.resolveKeyDef('cmd').modifier, 'metaKey');
  assert.equal(K.resolveKeyDef('a').keyCode, 65);
  assert.equal(K.resolveKeyDef('A').keyCode, 65);
  assert.equal(K.resolveKeyDef('5').keyCode, 53);
  assert.equal(K.resolveKeyDef('KeyA').keyCode, 65);
  assert.equal(K.resolveKeyDef('Digit5').keyCode, 53);
  assert.equal(K.resolveKeyDef('F5').keyCode, 116);
  assert.equal(K.resolveKeyDef('/').code, 'Slash');
  assert.equal(K.resolveKeyDef(' ').keyCode, 32);
});

test('resolveKeyDef: invalid input throws', () => {
  assert.throws(() => K.resolveKeyDef('NotAKey'), /Unknown key/);
  assert.throws(() => K.resolveKeyDef('F13'), /Unknown key/);
  assert.throws(() => K.resolveKeyDef(''), /Empty key name/);
  assert.throws(() => K.resolveKeyDef(42), /Invalid key/);
  assert.throws(() => K.resolveKeyDef('ctrl+shift'), /Unknown key/); // whole chord is not a single key
});

test('parseChordItem: ctrl+shift+Tab resolves modifiers first, main last', () => {
  const chord = K.parseChordItem('ctrl+shift+Tab');
  assert.equal(chord.length, 3);
  assert.equal(chord[0].modifier, 'ctrlKey');
  assert.equal(chord[1].modifier, 'shiftKey');
  assert.equal(chord[2].key, 'Tab');
  assert.ok(!chord[2].modifier);
  // Array form behaves identically
  assert.deepEqual(K.parseChordItem(['ctrl', 'shift', 'Tab']).map(d => d.keyCode), [17, 16, 9]);
});

test('parseChordItem: main key before a modifier is rejected', () => {
  assert.throws(() => K.parseChordItem('a+ctrl'), /Only modifiers may precede/);
  assert.throws(() => K.parseChordItem('Tab+shift'), /Only modifiers may precede/);
});

test('parseChordItem: modifier-only chords are kept (hold/release semantics)', () => {
  // Deliberate feature: modifier hold/release via executeKeys, so an
  // all-modifier chord must parse (dispatchChordUi handles the no-main case).
  const chord = K.parseChordItem('ctrl+shift');
  assert.equal(chord.length, 2);
  assert.ok(chord.every(d => d.modifier));
});

test('parseChordItem: unknown key inside a chord reports that key', () => {
  assert.throws(() => K.parseChordItem('ctrl+Foo'), /Unknown key: Foo/);
});

test('parseChordItem: empty and malformed input', () => {
  assert.throws(() => K.parseChordItem(''), /Empty key/);
  assert.throws(() => K.parseChordItem('   '), /Empty key/);
  assert.throws(() => K.parseChordItem('+'), /Empty key chord/);
  assert.throws(() => K.parseChordItem(null), /Invalid key spec/);
  assert.throws(() => K.parseChordItem('a+b+c+d+e+f+g'), /Too many keys in chord/);
});

test('normalizeKeyAction: sequence with gapMs yields one chord per item', () => {
  const chords = K.normalizeKeyAction({ sequence: ['a', 'ArrowDown', 'ctrl+Enter'], gapMs: 120 });
  assert.equal(chords.length, 3);
  assert.equal(chords[0][0].key, 'a');
  assert.equal(chords[1][0].key, 'ArrowDown');
  assert.equal(chords[2].length, 2);
  assert.equal(chords[2][0].modifier, 'ctrlKey');
  assert.equal(chords[2][1].key, 'Enter');
});

test('normalizeKeyAction: every input shape maps to chords', () => {
  assert.equal(K.normalizeKeyAction({ combo: 'ctrl+a' }).length, 1);
  assert.equal(K.normalizeKeyAction({ key: 'Escape' })[0][0].key, 'Escape');
  assert.equal(K.normalizeKeyAction({ modifiers: ['ctrl', 'shift'], key: 'Tab' })[0].length, 3);
  assert.equal(K.normalizeKeyAction({ keys: 'a' }).length, 1);
  assert.equal(K.normalizeKeyAction({ keys: ['a', 'b'] }).length, 2); // sequence
  assert.equal(K.normalizeKeyAction({ keys: ['ctrl', 'a'] }).length, 1); // chord
  assert.throws(() => K.normalizeKeyAction({}), /requires key, keys, combo or sequence/);
  assert.throws(() => K.normalizeKeyAction({ sequence: [] }), /non-empty array/);
  assert.throws(() => K.normalizeKeyAction({ modifiers: ['ctrl'] }), /modifiers require key/);
  assert.throws(() => K.normalizeKeyAction({ keys: [] }), /must not be empty/);
});

test('hint host safety: grep-proof — pointer-events none, inert, data-jev-internal', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'core', 'jev-gesture.js'), 'utf8');
  assert.ok(/data-jev-internal/.test(src), 'host must carry data-jev-internal');
  assert.ok(/pointer-events:\s*none\s*!important/.test(src), 'host css must be pointer-events:none');
  assert.ok(/host\.inert\s*=\s*true/.test(src), 'host must be inert');
  // Every shadow-internal class is pointer-events:none in the stylesheet.
  for (const cls of ['jev-hint-root', 'jev-frame', 'jev-arrow', 'jev-bubble']) {
    const re = new RegExp(`\\.${cls}\\s*\\{[^}]*pointer-events:\\s*none`);
    assert.ok(re.test(src), `.${cls} must be pointer-events:none`);
  }
});

test('snapshot serializer skips [data-jev-internal]: grep-proof', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'core', 'jev-snapshot.js'), 'utf8');
  assert.ok(/closest\('\[aria-hidden="true"\],\[inert\],\[data-jev-internal\]'\)/.test(src),
    'visible() must exclude [data-jev-internal] (actions + text walker)');
  assert.ok(/el\.closest\('\[data-jev-internal\]'\)\)\s*continue/.test(src),
    'action walk must skip internal elements');
  assert.ok(/closest\('script,style,noscript,template,\[data-jev-internal\]'\)/.test(src),
    'text walker must exclude internal elements');
});
