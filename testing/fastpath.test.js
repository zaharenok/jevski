'use strict';
// Zero-LLM Fast-Path: matchFastCommand recognizes trivial single commands
// (switch/close tab, history, reload, edge scroll, arithmetic), never swallows
// compound goals, and the arithmetic parser rejects injection attempts.
// tryFastCommand wiring in background.js is asserted via source checks.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const FP = require('../src/core/jev-fastpath.js');

// ── switch_tab ──

test('switch_tab: RU/EN variants capture the query', () => {
  assert.deepEqual(FP.matchFastCommand('переключись на github'), { kind: 'switch_tab', query: 'github' });
  assert.deepEqual(FP.matchFastCommand('переключись на вкладку github'), { kind: 'switch_tab', query: 'github' });
  assert.deepEqual(FP.matchFastCommand('Переключись на вкладку YouTube!'), { kind: 'switch_tab', query: 'youtube' });
  assert.deepEqual(FP.matchFastCommand('открой вкладку почты'), { kind: 'switch_tab', query: 'почты' });
  assert.deepEqual(FP.matchFastCommand('открой таб gmail'), { kind: 'switch_tab', query: 'gmail' });
  assert.deepEqual(FP.matchFastCommand('switch to tab mail'), { kind: 'switch_tab', query: 'mail' });
  assert.deepEqual(FP.matchFastCommand('switch to the tab with gmail'), { kind: 'switch_tab', query: 'gmail' });
  assert.deepEqual(FP.matchFastCommand('переключиться на github.com'), { kind: 'switch_tab', query: 'github.com' });
});

test('switch_tab: no target or overlong tail falls through', () => {
  assert.equal(FP.matchFastCommand('переключись на'), null);
  assert.equal(FP.matchFastCommand('открой вкладку'), null, 'bare «открой вкладку» is a new-tab request, not a switch');
  assert.equal(FP.matchFastCommand('switch to tab'), null);
  assert.equal(FP.matchFastCommand('открой ютуб'), null, 'plain navigation keeps the nav pipeline');
  assert.equal(FP.matchFastCommand('открой https://example.com очень длинный хвост '.padEnd(120, 'х')), null, 'query cap 80 chars');
});

// ── close_tab ──

test('close_tab: exact phrases only', () => {
  assert.deepEqual(FP.matchFastCommand('закрой вкладку'), { kind: 'close_tab' });
  assert.deepEqual(FP.matchFastCommand('закрой эту вкладку'), { kind: 'close_tab' });
  assert.deepEqual(FP.matchFastCommand('Закрой текущую вкладку.'), { kind: 'close_tab' });
  assert.deepEqual(FP.matchFastCommand('закройте вкладку'), { kind: 'close_tab' });
  assert.deepEqual(FP.matchFastCommand('close this tab'), { kind: 'close_tab' });
  assert.deepEqual(FP.matchFastCommand('Close Tab!'), { kind: 'close_tab' });
  assert.equal(FP.matchFastCommand('закрой все вкладки'), null);
  assert.equal(FP.matchFastCommand('закрой вкладку с почтой'), null, 'qualified close is a real task for the pipeline');
  assert.equal(FP.matchFastCommand('закрой окно'), null);
});

// ── history / reload ──

test('history: back and forward', () => {
  assert.deepEqual(FP.matchFastCommand('назад'), { kind: 'history', dir: 'back' });
  assert.deepEqual(FP.matchFastCommand('иди назад'), { kind: 'history', dir: 'back' });
  assert.deepEqual(FP.matchFastCommand('вернись назад'), { kind: 'history', dir: 'back' });
  assert.deepEqual(FP.matchFastCommand('go back'), { kind: 'history', dir: 'back' });
  assert.deepEqual(FP.matchFastCommand('Back.'), { kind: 'history', dir: 'back' });
  assert.deepEqual(FP.matchFastCommand('вперёд'), { kind: 'history', dir: 'forward' });
  assert.deepEqual(FP.matchFastCommand('вперед'), { kind: 'history', dir: 'forward' });
  assert.deepEqual(FP.matchFastCommand('go forward'), { kind: 'history', dir: 'forward' });
  assert.equal(FP.matchFastCommand('вернись на шаг назад в истории'), null, 'any tail → normal flow');
});

test('reload: RU/EN variants', () => {
  assert.deepEqual(FP.matchFastCommand('обнови страницу'), { kind: 'reload' });
  assert.deepEqual(FP.matchFastCommand('обнови'), { kind: 'reload' });
  assert.deepEqual(FP.matchFastCommand('перезагрузи'), { kind: 'reload' });
  assert.deepEqual(FP.matchFastCommand('перезагрузи страницу?'), { kind: 'reload' });
  assert.deepEqual(FP.matchFastCommand('reload page'), { kind: 'reload' });
  assert.deepEqual(FP.matchFastCommand('refresh'), { kind: 'reload' });
  assert.equal(FP.matchFastCommand('перезагрузи компьютер'), null, 'not a page command → null');
});

// ── scroll_edge ──

test('scroll_edge: bottom and top phrases', () => {
  assert.deepEqual(FP.matchFastCommand('прокрути в самый низ'), { kind: 'scroll_edge', edge: 'bottom' });
  assert.deepEqual(FP.matchFastCommand('в самый низ'), { kind: 'scroll_edge', edge: 'bottom' });
  assert.deepEqual(FP.matchFastCommand('прокрути до конца страницы'), { kind: 'scroll_edge', edge: 'bottom' });
  assert.deepEqual(FP.matchFastCommand('scroll to the bottom'), { kind: 'scroll_edge', edge: 'bottom' });
  assert.deepEqual(FP.matchFastCommand('jump to bottom'), { kind: 'scroll_edge', edge: 'bottom' });
  assert.deepEqual(FP.matchFastCommand('наверх'), { kind: 'scroll_edge', edge: 'top' });
  assert.deepEqual(FP.matchFastCommand('в начало страницы'), { kind: 'scroll_edge', edge: 'top' });
  assert.deepEqual(FP.matchFastCommand('прокрути в самый верх'), { kind: 'scroll_edge', edge: 'top' });
  assert.deepEqual(FP.matchFastCommand('Scroll to top'), { kind: 'scroll_edge', edge: 'top' });
  assert.equal(FP.matchFastCommand('прокрути вниз'), null, 'plain small scroll stays with the decision pipeline');
  assert.equal(FP.matchFastCommand('прокрути вверх'), null, 'plain small scroll stays with the decision pipeline');
  assert.equal(FP.matchFastCommand('прокрути до третьей секции'), null);
});

// ── calc ──

test('calc: lead words and bare expressions', () => {
  assert.deepEqual(FP.matchFastCommand('сколько будет 12 * 24'), { kind: 'calc', expression: '12 * 24', value: 288 });
  assert.deepEqual(FP.matchFastCommand('посчитай 1500 / 12'), { kind: 'calc', expression: '1500 / 12', value: 125 });
  assert.deepEqual(FP.matchFastCommand('calculate 12 * 24'), { kind: 'calc', expression: '12 * 24', value: 288 });
  assert.deepEqual(FP.matchFastCommand('вычисли 2 + 2 * 2'), { kind: 'calc', expression: '2 + 2 * 2', value: 6 });
  assert.deepEqual(FP.matchFastCommand('сколько будет (2 + 3) * 4'), { kind: 'calc', expression: '(2 + 3) * 4', value: 20 });
  assert.deepEqual(FP.matchFastCommand('12 * 24'), { kind: 'calc', expression: '12 * 24', value: 288 });
  assert.deepEqual(FP.matchFastCommand('2+2'), { kind: 'calc', expression: '2+2', value: 4 });
  assert.deepEqual(FP.matchFastCommand('сколько будет 10 / 4'), { kind: 'calc', expression: '10 / 4', value: 2.5 });
  assert.deepEqual(FP.matchFastCommand('сколько будет 0.1 + 0.2'), { kind: 'calc', expression: '0.1 + 0.2', value: 0.3 }, 'float dust rounded');
  assert.deepEqual(FP.matchFastCommand('сколько будет -5 * 3'), { kind: 'calc', expression: '-5 * 3', value: -15 }, 'unary minus');
  assert.deepEqual(FP.matchFastCommand('what is 7 * 6'), { kind: 'calc', expression: '7 * 6', value: 42 });
});

test('calc: unparsable or dangerous expressions fall through', () => {
  assert.equal(FP.matchFastCommand('сколько будет 1500 / 0'), null, 'division by zero → LLM');
  assert.equal(FP.matchFastCommand('сколько время'), null);
  assert.equal(FP.matchFastCommand('сколько стоит iphone'), null);
  assert.equal(FP.matchFastCommand('посчитай 12 умножить на 24'), null, 'word operators → LLM');
  assert.equal(FP.matchFastCommand('12'), null, 'lone number is not a command');
  assert.equal(FP.matchFastCommand('12 *'), null);
  assert.equal(FP.matchFastCommand('(2+3'), null);
});

// ── compound goals must NOT be intercepted ──

test('compound tails return null so multi-step tasks keep the pipeline', () => {
  assert.equal(FP.matchFastCommand('закрой вкладку и найди там письмо'), null);
  assert.equal(FP.matchFastCommand('назад и потом обнови'), null);
  assert.equal(FP.matchFastCommand('обнови страницу и найди цену'), null);
  assert.equal(FP.matchFastCommand('переключись на gmail и открой первое письмо'), null);
  assert.equal(FP.matchFastCommand('переключись на вкладку github и открой README'), null);
  assert.equal(FP.matchFastCommand('switch to tab mail and open the first email'), null);
  assert.equal(FP.matchFastCommand('прокрути в самый низ и нажми кнопку'), null);
  assert.equal(FP.matchFastCommand('сколько будет 12 * 24 и найди продукт дешевле'), null);
  assert.equal(FP.matchFastCommand('12 * 24, потом открой калькулятор'), null);
  assert.equal(FP.matchFastCommand('обнови страницу, затем проверь статус'), null);
  assert.equal(FP.matchFastCommand('назад, а затем вперёд'), null);
  assert.equal(FP.matchFastCommand('reload the page after that check the title'), null);
  assert.equal(FP.matchFastCommand('close the tab or switch to another one'), null);
});

// ── arithmetic parser injection protection (no eval / Function anywhere) ──

test('calc parser: injection attempts are rejected, never evaluated', () => {
  const attacks = [
    '12; rm -rf /',
    'process.exit(1)',
    '1+1; fetch("http://evil")',
    'alert(1)',
    'constructor.constructor("return 1")()',
    '__proto__',
    'this.constructor',
    'require("fs")',
    'eval("1+1")',
    'Function("return 1")()',
    '1) drop table users; --',
    '12 * 24; import os',
    '${1+1}',
    '`ls`',
    '1 & 2 | cat /etc/passwd',
    '99999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999 * 2', // > MAX_EXPR_LEN
    '1.2.3',
    '1 2',
    '2 ** 64',
    '010 + 1e9',
    '= 12 * 24',
    '12 * 24 = 48 (подмена)'
  ];
  for (const a of attacks) {
    const goal = 'посчитай ' + a;
    const res = FP.matchFastCommand(goal);
    if (res && res.kind === 'calc') {
      // If the lead word is stripped and a pure fragment remains, the value
      // must still be a finite number computed by the safe parser only.
      assert.equal(typeof res.value, 'number');
      assert.ok(Number.isFinite(res.value), 'finite value for: ' + a);
    } else {
      assert.equal(res, null, 'attack must not match as calc: ' + a);
    }
    // Bare attack (no lead word) must never match at all.
    assert.equal(FP.matchFastCommand(a), null, 'bare attack rejected: ' + a);
  }
});

test('module source contains no eval / Function constructor', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'core', 'jev-fastpath.js'), 'utf8');
  assert.equal(/\beval\s*\(/.test(src), false);
  assert.equal(/new\s+Function/.test(src), false);
  assert.equal(/\bFunction\s*\(/.test(src), false);
});

// ── non-commands stay null (normal pipeline untouched) ──

test('regular goals are not intercepted', () => {
  assert.equal(FP.matchFastCommand('найди рецепт борща'), null);
  assert.equal(FP.matchFastCommand('открой youtube и найди музыку'), null);
  assert.equal(FP.matchFastCommand(''), null);
  assert.equal(FP.matchFastCommand(null), null);
  assert.equal(FP.matchFastCommand(undefined), null);
  assert.equal(FP.matchFastCommand(42), null);
  assert.equal(FP.matchFastCommand('напиши текстом привет на доске'), null);
});

// ── helpers + speed budget ──

test('normalizeGoal strips quotes, case and trailing punctuation', () => {
  assert.equal(FP.normalizeGoal('  «Привет, Мир!»  '), 'привет, мир');
  assert.equal(FP.normalizeGoal(null), '');
  assert.equal(FP.normalizeGoal('Back.'), 'back');
});

test('evalArithmetic is pure and safe', () => {
  assert.equal(FP.evalArithmetic('2 + 2 * 2'), 6);
  assert.equal(FP.evalArithmetic('10 / 4'), 2.5);
  assert.equal(FP.evalArithmetic('10 / 0'), null);
  assert.equal(FP.evalArithmetic('), drop'), null);
  assert.equal(FP.evalArithmetic(''), null);
  assert.equal(FP.evalArithmetic(null), null);
});

test('matchFastCommand meets the <50ms budget', () => {
  const goals = ['закрой вкладку', 'назад', 'сколько будет 12 * 24', 'переключись на github', 'найди рецепт борща'];
  const t0 = Date.now();
  for (let i = 0; i < 10000; i++) FP.matchFastCommand(goals[i % goals.length]);
  const perCallMs = (Date.now() - t0) / 10000;
  assert.ok(perCallMs < 50, 'per-call must be far below 50ms, got ' + perCallMs);
});

// ── background.js wiring (source-level contract) ──

test('background.js wires the fast path into both entry points', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'background.js'), 'utf8');
  assert.ok(/importScripts\([^)]*'core\/jev-fastpath\.js'/.test(src), 'module loaded via importScripts');
  assert.ok(/await tryFastCommand\(userMessage, activeTab\?\.id\)/.test(src), 'manual chat gate in handleChatMessage');
  assert.ok(/await tryFastCommand\(state\.goal, state\.tabId\)/.test(src), 'auto-loop gate in autoExecuteLoop');
  assert.ok(/const fastGate = JevFastPath\.matchFastCommand\(goal\)/.test(src), 'AUTO_EXECUTE_START skips the LLM classifier for fast commands');
  assert.equal(/\bnew\s+Function\b|\beval\s*\(/.test(src.match(/async function tryFastCommand[\s\S]{0,400}/)?.[0] || ''), false);
});
