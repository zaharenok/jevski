'use strict';
// 1-Click Saved Workflows (★ SAVE): pure store logic (jev-workflows.js) plus
// source-level wiring contracts for background.js (message routes + zero-LLM
// expansion in both entry points), sidepanel.js (chips + save button) and the
// welcome-screen markup.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const WF = require('../src/core/jev-workflows.js');

const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

// ── normalizeWorkflow ──

test('normalizeWorkflow: trims name, derives fallback name from goal', () => {
  const wf = WF.normalizeWorkflow({ name: '  Morning News  ', goal: '  open reuters and summarize the top 5 stories  ' });
  assert.equal(wf.name, 'Morning News');
  assert.equal(wf.goal, 'open reuters and summarize the top 5 stories');
  assert.ok(wf.id.startsWith('morning-news-'), 'id = slug + timestamp');
  assert.ok(Number.isFinite(wf.updatedAt) && wf.updatedAt > 0);
  assert.deepEqual(wf.steps, []);
});

test('normalizeWorkflow: no name → name derived from the goal', () => {
  const wf = WF.normalizeWorkflow({ goal: 'Check the weather in Vienna' });
  assert.ok(wf.name.length > 0);
  assert.ok(wf.name.length <= 48);
  assert.match(wf.name, /Check the weather/);
});

test('normalizeWorkflow: empty/missing goal → null', () => {
  assert.equal(WF.normalizeWorkflow({ name: 'x', goal: '   ' }), null);
  assert.equal(WF.normalizeWorkflow({ name: 'x' }), null);
  assert.equal(WF.normalizeWorkflow(null), null);
  assert.equal(WF.normalizeWorkflow(undefined), null);
  assert.equal(WF.normalizeWorkflow('run news'), null);
});

test('normalizeWorkflow: caps name at 48 and goal at 500 chars', () => {
  const wf = WF.normalizeWorkflow({ name: 'n'.repeat(80), goal: 'g'.repeat(600) });
  assert.equal(wf.name.length, 48);
  assert.equal(wf.goal.length, 500);
});

test('normalizeWorkflow: keeps provided id/updatedAt, optional startUrl, caps steps at 12', () => {
  const wf = WF.normalizeWorkflow({
    id: 'custom-id',
    updatedAt: 12345,
    goal: 'buy milk',
    startUrl: ' https://example.com/shop ',
    steps: Array.from({ length: 20 }, (_, i) => ({ operation: i % 2 ? 'CLICK' : 'TYPE_TEXT', label: `step ${i}` }))
  });
  assert.equal(wf.id, 'custom-id');
  assert.equal(wf.updatedAt, 12345);
  assert.equal(wf.startUrl, 'https://example.com/shop');
  assert.equal(wf.steps.length, 12);
  assert.equal(wf.steps[0], 'TYPE_TEXT: step 0');
  assert.equal(wf.steps[1], 'CLICK: step 1');
});

test('normalizeWorkflow: compact string steps pass through, empties drop', () => {
  const wf = WF.normalizeWorkflow({ goal: 'g', steps: ['click search box', { op: 'TYPE_TEXT', target: 'q' }, '   ', 42] });
  assert.deepEqual(wf.steps, ['click search box', 'TYPE_TEXT: q']);
});

// ── upsertWorkflow ──

test('upsertWorkflow: inserts and keeps newest first', () => {
  let list = [];
  list = WF.upsertWorkflow(list, WF.normalizeWorkflow({ name: 'A', goal: 'ga' }));
  list = WF.upsertWorkflow(list, WF.normalizeWorkflow({ name: 'B', goal: 'gb' }));
  assert.deepEqual(list.map(w => w.name), ['B', 'A']);
});

test('upsertWorkflow: dedup by case-insensitive name updates in place (moves to front)', () => {
  let list = [];
  list = WF.upsertWorkflow(list, WF.normalizeWorkflow({ name: 'Morning News', goal: 'old goal' }));
  list = WF.upsertWorkflow(list, WF.normalizeWorkflow({ name: 'Other', goal: 'other goal' }));
  list = WF.upsertWorkflow(list, WF.normalizeWorkflow({ name: 'MORNING NEWS', goal: 'new goal' }));
  assert.equal(list.length, 2);
  assert.equal(list[0].name, 'MORNING NEWS');
  assert.equal(list[0].goal, 'new goal');
  assert.deepEqual(list.map(w => w.name), ['MORNING NEWS', 'Other']);
});

test('upsertWorkflow: matching id wins over a different name', () => {
  let list = WF.upsertWorkflow([], WF.normalizeWorkflow({ name: 'News', goal: 'old' }));
  list = WF.upsertWorkflow(list, { ...WF.normalizeWorkflow({ name: 'Renamed', goal: 'new' }), id: list[0].id });
  assert.equal(list.length, 1);
  assert.equal(list[0].name, 'Renamed');
  assert.equal(list[0].goal, 'new');
});

test('upsertWorkflow: caps the list at MAX_WORKFLOWS (20), newest survive', () => {
  let list = [];
  for (let i = 0; i < 25; i++) {
    list = WF.upsertWorkflow(list, WF.normalizeWorkflow({ name: `wf-${i}`, goal: `goal ${i}` }));
  }
  assert.equal(list.length, WF.MAX_WORKFLOWS);
  assert.equal(list[0].name, 'wf-24');
  assert.equal(list[19].name, 'wf-5');
  assert.ok(!list.some(w => w.name === 'wf-0'), 'oldest entries dropped');
});

test('upsertWorkflow: pure — input list untouched, junk items ignored', () => {
  const src = WF.upsertWorkflow([], WF.normalizeWorkflow({ name: 'Keep', goal: 'k' }));
  const copy = src.slice();
  WF.upsertWorkflow(src, WF.normalizeWorkflow({ name: 'New', goal: 'n' }));
  assert.deepEqual(src, copy, 'source list unchanged');
  assert.deepEqual(WF.upsertWorkflow(src, null), src.slice(0, WF.MAX_WORKFLOWS));
  assert.deepEqual(WF.upsertWorkflow(src, { goal: 'no id' }).length, 1, 'item without id is dropped');
  assert.deepEqual(WF.upsertWorkflow(null, WF.normalizeWorkflow({ name: 'x', goal: 'g' })).length, 1);
});

// ── removeWorkflow ──

test('removeWorkflow: by id and by case-insensitive name', () => {
  let list = WF.upsertWorkflow([], WF.normalizeWorkflow({ name: 'Morning News', goal: 'g1' }));
  list = WF.upsertWorkflow(list, WF.normalizeWorkflow({ name: 'Deals', goal: 'g2' }));
  list = WF.removeWorkflow(list, 'deals');
  assert.deepEqual(list.map(w => w.name), ['Morning News']);
  list = WF.removeWorkflow(list, list[0].id);
  assert.deepEqual(list, []);
});

test('removeWorkflow: unknown key or empty key → unchanged copy', () => {
  const list = WF.upsertWorkflow([], WF.normalizeWorkflow({ name: 'News', goal: 'g' }));
  assert.deepEqual(WF.removeWorkflow(list, 'nope'), list);
  assert.deepEqual(WF.removeWorkflow(list, ''), list);
  assert.deepEqual(WF.removeWorkflow(list, null), list);
  assert.deepEqual(WF.removeWorkflow(null, 'x'), []);
});

// ── matchWorkflowByGoal ──

test('matchWorkflowByGoal: "run <name>" matches case-insensitively', () => {
  const list = WF.upsertWorkflow([], WF.normalizeWorkflow({ name: 'Morning News', goal: 'open reuters, summarize' }));
  const wf = WF.matchWorkflowByGoal(list, 'run morning news');
  assert.ok(wf, 'workflow matched');
  assert.equal(wf.goal, 'open reuters, summarize');
  assert.equal(WF.matchWorkflowByGoal(list, 'RUN MORNING NEWS').name, 'Morning News');
});

test('matchWorkflowByGoal: "workflow <name>" and trailing punctuation', () => {
  const list = WF.upsertWorkflow([], WF.normalizeWorkflow({ name: 'Deals', goal: 'scrape deals' }));
  assert.equal(WF.matchWorkflowByGoal(list, 'workflow Deals!').goal, 'scrape deals');
  assert.equal(WF.matchWorkflowByGoal(list, 'Workflow deals.').goal, 'scrape deals');
});

test('matchWorkflowByGoal: exact workflow name (voice/text) matches', () => {
  const list = WF.upsertWorkflow([], WF.normalizeWorkflow({ name: 'Morning News', goal: 'g' }));
  assert.equal(WF.matchWorkflowByGoal(list, 'morning news').goal, 'g');
  assert.equal(WF.matchWorkflowByGoal(list, '  MORNING NEWS.  ').goal, 'g');
});

test('matchWorkflowByGoal: non-match and junk → null (live goals fall through)', () => {
  const list = WF.upsertWorkflow([], WF.normalizeWorkflow({ name: 'Morning News', goal: 'g' }));
  assert.equal(WF.matchWorkflowByGoal(list, 'run something else'), null, 'different name');
  assert.equal(WF.matchWorkflowByGoal(list, 'run'), null, 'bare trigger');
  assert.equal(WF.matchWorkflowByGoal(list, 'open reuters and summarize the news'), null, 'plain goal');
  assert.equal(WF.matchWorkflowByGoal(list, ''), null);
  assert.equal(WF.matchWorkflowByGoal(list, null), null);
  assert.equal(WF.matchWorkflowByGoal([], 'run morning news'), null);
  assert.equal(WF.matchWorkflowByGoal(null, 'run morning news'), null);
});

// ── constants / UMD contract ──

test('module contract: MAX_WORKFLOWS=20, STORAGE_KEY=jev_workflows, UMD export', () => {
  assert.equal(WF.MAX_WORKFLOWS, 20);
  assert.equal(WF.STORAGE_KEY, 'jev_workflows');
  const src = read('src/core/jev-workflows.js');
  assert.match(src, /importScripts/ && /module\.exports = root\.JevWorkflows/);
});

// ── background.js wiring (source-level contract) ──

test('background.js wires storage, message routes and both entry points', () => {
  const src = read('src/background.js');
  assert.ok(/importScripts\([^)]*'core\/jev-workflows\.js'/.test(src), 'module loaded via importScripts');
  assert.ok(/async function loadWorkflows\(\)/.test(src), 'storage loader present');
  assert.ok(/async function saveWorkflows\(/.test(src), 'storage saver present');
  assert.ok(/case 'GET_WORKFLOWS':/.test(src), 'GET_WORKFLOWS route');
  assert.ok(/case 'SAVE_WORKFLOW':/.test(src), 'SAVE_WORKFLOW route');
  assert.ok(/case 'DELETE_WORKFLOW':/.test(src), 'DELETE_WORKFLOW route');
  assert.match(src, /JevWorkflows\.normalizeWorkflow\(message\.workflow\)/, 'SAVE normalizes input');
  assert.match(src, /JevWorkflows\.upsertWorkflow\(await loadWorkflows\(\), wf\)/, 'SAVE upserts + persists');
  assert.match(src, /JevWorkflows\.removeWorkflow\(before, message\.id \|\| message\.name\)/, 'DELETE removes + persists');
  // zero-LLM expansion in BOTH chat entry points
  const manual = src.match(/async function handleChatMessage[\s\S]{0,2500}/)?.[0] || '';
  assert.match(manual, /JevWorkflows\.matchWorkflowByGoal\(await loadWorkflows\(\), userMessage\)/, 'manual chat expands saved workflows');
  assert.match(manual, /userMessage = wf\.goal/, 'manual chat replaces the goal');
  const autoStart = src.match(/case 'AUTO_EXECUTE_START':[\s\S]{0,3500}/)?.[0] || '';
  assert.match(autoStart, /JevWorkflows\.matchWorkflowByGoal\(await loadWorkflows\(\), goal\)/, 'auto start expands saved workflows');
  assert.match(autoStart, /goal = wf\.goal/, 'auto start replaces the goal');
  assert.match(autoStart, /navigatedUrl = normalizeUrl\(wf\.startUrl\)/, 'auto start opens startUrl (visible tab unless background requested or runs busy)');
  assert.equal((src.match(/const fastGate = JevFastPath\.matchFastCommand\(goal\)/g) || []).length, 1, 'single fastGate after the workflow block');
});

// ── sidepanel.js + markup wiring (source-level contract) ──

test('sidepanel.js wires the ★ SAVE button, chips and all three routes', () => {
  const src = read('src/sidepanel.js');
  assert.ok(/let lastCompletedGoal = ''/.test(src), 'completed-goal anchor state');
  assert.match(src, /lastCompletedGoal = pendingWorkflowGoal \|\| text/, 'anchored per send (chips pre-set the stored goal)');
  assert.match(src, /className = 'btn-save-workflow'/, '★ SAVE button on result blocks');
  assert.match(src, /window\.prompt\('Workflow name:', defaultName\)/, 'English save prompt with a default name');
  assert.match(src, /type: 'SAVE_WORKFLOW', workflow:/, 'SAVE_WORKFLOW sent');
  assert.match(src, /type: 'GET_WORKFLOWS'/, 'GET_WORKFLOWS sent');
  assert.match(src, /type: 'DELETE_WORKFLOW', id: wf\.id, name: wf\.name/, 'DELETE_WORKFLOW sent');
  assert.match(src, /saveBtn\.textContent = '★ SAVED'/, 'button flips to ★ SAVED');
  assert.match(src, /function refreshWorkflowChips\(\)/, 'chips refresh');
  assert.match(src, /function renderWorkflowChips\(\)/, 'chips render');
  assert.match(src, /refreshWorkflowChips\(\);\n\n    \/\/ Load tabs/, 'chips hydrate during init');
  assert.match(src, /userInput\.value = `run \$\{wf\.name\}`/, 'chip click populates and runs immediately');
});

test('welcome markup carries the workflow chip container; style.css keeps the neon theme', () => {
  const html = read('src/sidepanel.html');
  const welcomePos = html.indexOf('<div id="welcome">');
  const inputPos = html.indexOf('<!-- Input Area');
  const segment = html.slice(welcomePos, inputPos);
  assert.match(segment, /id="workflow-chips"/, 'workflow-chips lives inside #welcome');
  const css = read('src/style.css');
  assert.match(css, /\.btn-save-workflow/);
  assert.match(css, /\.workflow-chip-run/);
  assert.match(css, /\.workflow-chip-del/);
  assert.match(css, /#workflow-chips/);
});
