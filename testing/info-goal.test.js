'use strict';
// Fact-reading commands («открой google и проверь погоду в вене») are
// grammatically imperative but their deliverable is page text. They must take
// the answer-from-page finish path instead of dying on unverified.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const code = fs.readFileSync(require('node:path').join(__dirname, '..', 'src', 'background.js'), 'utf8');

const L = { addListener(){} };
const ctx = {
  console,
  setTimeout: () => 0, setInterval: () => 0, clearTimeout() {}, clearInterval() {},
  AbortSignal, // real host API — LLM fetches pass AbortSignal.timeout(...)
  crypto: { randomUUID: () => 'x' },
  importScripts() {},
  JevP12: { createSubmitGuard: () => ({ check: async () => ({ ok: true }) }) },
  chrome: {
    runtime: { onMessage: L, onInstalled: L, onStartup: L, getURL: p => p, id: 'test' },
    storage: { local: { get: async () => ({}), set: async () => {} } },
    tabs: { query: async () => [], onUpdated: L, onRemoved: L, onActivated: L, group: async () => {}, create: async () => ({}), update: async () => ({}) },
    scripting: { executeScript: async () => ({}) },
    alarms: { create() {}, onAlarm: L },
    sidePanel: { setOptions() {}, setPanelBehavior: () => ({ catch(){} }), open: async () => {} },
    action: { setBadgeText() {}, setBadgeBackgroundColor() {}, onClicked: L },
    tabGroups: { update: async () => {}, query: async () => [] },
    commands: { onCommand: L },
    webNavigation: { onCommitted: L },
    contextMenus: { create() {}, onClicked: L }
  },
  fetch: async () => ({ ok: true, status: 200, json: async () => ({}) })
};
vm.createContext(ctx);
// The pool module is normally importScripts'd — load it the same way (as a
// vm-context global) before background.js, mirroring the service worker.
vm.runInContext(fs.readFileSync(require('node:path').join(__dirname, '..', 'src', 'core', 'jev-run-pool.js'), 'utf8'), ctx);
vm.runInContext(code + '\n;globalThis.__x = { isQuestionGoal, isReadonlyInfoGoal };', ctx);
const { isQuestionGoal, isReadonlyInfoGoal } = ctx.__x;

test('fact-reading commands take the readonly-info path', () => {
  assert.equal(isReadonlyInfoGoal('открой google и проверь погоду в вене'), true, 'the user\'s actual failing goal');
  assert.equal(isReadonlyInfoGoal('проверь погоду'), true);
  assert.equal(isReadonlyInfoGoal('узнай температуру в вене'), true);
  assert.equal(isReadonlyInfoGoal('проверь курс доллара'), true);
  assert.equal(isReadonlyInfoGoal('посмотри прогноз погоды на завтра'), true);
  assert.equal(isReadonlyInfoGoal('weather in vienna'), true);
  assert.equal(isReadonlyInfoGoal('check the exchange rate usd eur'), true);
});

test('questions and action goals do NOT take the readonly-info path', () => {
  // question goals already have their own answer path
  assert.equal(isQuestionGoal('какая погода в вене'), true);
  assert.equal(isReadonlyInfoGoal('какая погода в вене'), false);
  assert.equal(isQuestionGoal('найди прогноз погоды'), true);

  assert.equal(isReadonlyInfoGoal('сделай 5 ходов в игре 2048'), false);
  assert.equal(isReadonlyInfoGoal('проверь форму заявки и отправь'), false);
  assert.equal(isReadonlyInfoGoal('открой youtube и подпишись на канал'), false);
  assert.equal(isReadonlyInfoGoal('заполни форму регистрации'), false);
  assert.equal(isReadonlyInfoGoal(''), false);
  assert.equal(isReadonlyInfoGoal(null), false);
});

test('«назови …» goals are questions — they must end with a text answer', () => {
  // the exact goal that ended a v0.3.3 Skool run with stop=oscillation and
  // ZERO answer: the regex had no «назови», so the finish gate skipped the
  // answer generation even though the task analysis classified it a question
  assert.equal(isQuestionGoal('открой раздел Discovery и назови первые 5 групп, которые видишь'), true);
  assert.equal(isQuestionGoal('назови столицы европы'), true);
  assert.equal(isQuestionGoal('name the first 5 groups'), true);
});

test('the auto-finish answer gate honors taskAnalysis.goal_type too', () => {
  // regex detection is a heuristic — the LLM task analysis classifies the goal;
  // the finish flow must accept 'question' from either source (manual chat
  // already did — v0.3.4 brings the auto finish to parity)
  assert.match(code, /const answerGoal = isQuestionGoal\(state\.goal\) \|\| isReadonlyInfoGoal\(state\.goal\)/);
  assert.match(code, /answerGoal && !state\.searchFailure/);
  assert.match(code, /state\.taskAnalysis\.goal_type === 'question'/);
});
