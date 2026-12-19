'use strict';
// v0.2.108 decision-space guards: KEYPRESS for keyboard-shaped goals, SCROLL
// suppression on the Google result-picking stage, label-aware repeated-action
// stop, key-name normalization.
const test = require('node:test');
const assert = require('node:assert/strict');
const G = require('../jev-guards.js');

test('shouldOfferKeypress: game-move and key-word goals pass', () => {
  assert.equal(G.shouldOfferKeypress('сделать 5 ходов в игре 2048', ''), true);
  assert.equal(G.shouldOfferKeypress('', 'сделать первый ход (стрелка/свайп), убедиться, что плитки сместились'), true);
  assert.equal(G.shouldOfferKeypress('нажми стрелку вниз', ''), true);
  assert.equal(G.shouldOfferKeypress('play 2048 and make 10 moves', ''), true);
  assert.equal(G.shouldOfferKeypress('закрой диалог клавишей Escape', ''), true);
  assert.equal(G.shouldOfferKeypress('найди игру 2048', ''), false, 'finding a game is not playing it');
  assert.equal(G.shouldOfferKeypress('открой youtube и найди музыку', ''), false);
  assert.equal(G.shouldOfferKeypress('', ''), false);
  assert.equal(G.shouldOfferKeypress(null, null), false);
});

test('shouldOfferScroll: suppressed on Google while picking results only', () => {
  const moreBelow = true;
  const google = 'https://www.google.com/search?q=2048';
  const game = 'https://play2048.co/';
  assert.equal(G.shouldOfferScroll({ url: google, subtask: 'выбрать в выдаче Google релевантный органический результат', moreBelow }), false);
  assert.equal(G.shouldOfferScroll({ url: google, subtask: 'pick the first organic search result', moreBelow }), false);
  assert.equal(G.shouldOfferScroll({ url: google, subtask: 'сделать первый ход в игре', moreBelow }), true, 'non-picking stage keeps scroll');
  assert.equal(G.shouldOfferScroll({ url: google, subtask: '', moreBelow }), true, 'no subtask keeps scroll');
  assert.equal(G.shouldOfferScroll({ url: game, subtask: 'выбрать результат', moreBelow }), true, 'non-google hosts keep scroll');
  assert.equal(G.shouldOfferScroll({ url: google, subtask: 'выбрать результат', moreBelow: false }), false, 'no fold — no scroll anyway');
  assert.equal(G.shouldOfferScroll({ url: 'not a url', subtask: '', moreBelow: true }), true, 'unparsable url falls open');
});

test('isRepeatedAction: identical op+node+label repeats stop; relabeled nodes and key series pass', () => {
  const a = { operation: 'CLICK', target: '21', executed: true, explanation: 'Operation: CLICK → Target: [21] "Об этом результате"' };
  const sameAgain = { operation: 'CLICK', target: '21', executed: false, explanation: 'Operation: CLICK → Target: [21] "Об этом результате"' };
  const relabeled = { operation: 'CLICK', target: '21', executed: false, explanation: 'Operation: CLICK → Target: [21] "Следующий элемент"' };
  assert.equal(G.isRepeatedAction(a, sameAgain), true, 'true identical repeat stops');
  assert.equal(G.isRepeatedAction(a, relabeled), false, 'reused node id with a new label is a different element');
  assert.equal(G.isRepeatedAction(null, sameAgain), false);
  assert.equal(G.isRepeatedAction({ ...a, executed: false }, sameAgain), false, 'unexecuted previous step cannot repeat');
  const scroll1 = { operation: 'SCROLL', target: null, executed: true, explanation: 'Scroll down' };
  const scroll2 = { operation: 'SCROLL', target: null, executed: false, explanation: 'Scroll down' };
  assert.equal(G.isRepeatedAction(scroll1, scroll2), false, 'scroll series exempt');
  const key1 = { operation: 'KEYPRESS', target: null, executed: true, explanation: 'Press ArrowUp on the page' };
  const key2 = { operation: 'KEYPRESS', target: null, executed: false, explanation: 'Press ArrowUp on the page' };
  assert.equal(G.isRepeatedAction(key1, key2), false, 'keypress series exempt (5 moves is the goal)');
});

test('normalizeKey: aliases and canonical names', () => {
  assert.equal(G.normalizeKey('ArrowUp'), 'ArrowUp');
  assert.equal(G.normalizeKey('arrowleft'), 'ArrowLeft');
  assert.equal(G.normalizeKey('down'), 'ArrowDown');
  assert.equal(G.normalizeKey('esc'), 'Escape');
  assert.equal(G.normalizeKey('ENTER'), 'Enter');
  assert.equal(G.normalizeKey(' F5 '), null, 'outside the offered set');
  assert.equal(G.normalizeKey(''), null);
  assert.equal(G.normalizeKey(undefined), null);
});

test('KEY_CHOICES covers the offered keys', () => {
  for (const key of Object.keys(G.KEY_CHOICES)) {
    assert.equal(G.normalizeKey(key), key, `${key} must normalize to itself`);
  }
});
