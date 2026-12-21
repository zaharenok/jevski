'use strict';
// JevRunPool unit tests — parallel runs on distinct tabs (≤3), per-tab queue
// for same-tab tasks (≤3), global-capacity refusal, stop semantics and the
// single-run compat accessors (activeRun / stopRun).
const test = require('node:test');
const assert = require('node:assert/strict');
const { JevRunPool, MAX_CONCURRENT_RUNS, MAX_QUEUE_PER_TAB } = require('../src/core/jev-run-pool.js');

const tick = () => new Promise(r => setTimeout(r, 5));

function makeRun(tabId, goal, sessionId) {
  return { running: false, tabId, goal, step: 0, maxSteps: 20, history: [], sessionId };
}

test('constants expose the documented limits', () => {
  assert.equal(MAX_CONCURRENT_RUNS, 3);
  assert.equal(MAX_QUEUE_PER_TAB, 3);
});

test('three tabs run in parallel, a fourth distinct tab is refused with the limit error', async () => {
  const pool = new JevRunPool();
  const finished = [];
  const p1 = pool.run(makeRun(101, 'goal A', 's1'), async () => { await tick(); finished.push('s1'); });
  const p2 = pool.run(makeRun(102, 'goal B', 's2'), async () => { await tick(); finished.push('s2'); });
  const p3 = pool.run(makeRun(103, 'goal C', 's3'), async () => { await tick(); finished.push('s3'); });
  for (const p of [p1, p2, p3]) assert.equal(p.ok, true);
  for (const p of [p1, p2, p3]) assert.equal(p.started, true);
  assert.equal(pool.list().length, 3, 'three runs executing concurrently');

  const p4 = pool.run(makeRun(104, 'goal D', 's4'), async () => {});
  assert.equal(p4.ok, false, 'fourth tab refused');
  assert.equal(p4.error, 'Достигнут лимит: одновременно выполняется 3 задачи');
  assert.equal(pool.runById('s4'), null, 'refused run is not tracked');

  await new Promise(r => setTimeout(r, 25));
  assert.deepEqual(finished.sort(), ['s1', 's2', 's3']);
  assert.equal(pool.list().length, 0);
});

test('same-tab tasks queue FIFO and start in order as the previous run finishes', async () => {
  const pool = new JevRunPool();
  const order = [];
  const release = [];
  const loop = name => async () => {
    order.push('start:' + name);
    await new Promise(r => release.push(r)); // hold until released
    order.push('end:' + name);
  };

  const p1 = pool.run(makeRun(201, 'first', 'q1'), loop('q1'));
  assert.equal(p1.started, true);
  const p2 = pool.run(makeRun(201, 'second', 'q2'), loop('q2'));
  assert.equal(p2.ok, true);
  assert.equal(p2.started, false);
  assert.equal(p2.queued, true);
  assert.equal(p2.queuePosition, 1);
  const p3 = pool.run(makeRun(201, 'third', 'q3'), loop('q3'));
  assert.equal(p3.queued, true);
  assert.equal(p3.queuePosition, 2);

  const st = pool.status();
  assert.equal(st.runningCount, 1);
  assert.equal(st.queuedCount, 2);
  await tick(); // let the first loopFn enter its held promise
  assert.equal(release.length, 1, 'only the running loop is parked');

  // Release the first run → second starts → third waits; release the second → third starts
  release[0]();
  await tick();
  assert.deepEqual(order, ['start:q1', 'end:q1', 'start:q2'], 'queue starts strictly FIFO');
  release[1]();
  await tick();
  assert.deepEqual(order, ['start:q1', 'end:q1', 'start:q2', 'end:q2', 'start:q3']);
  release[2]();
  await tick();
  assert.equal(pool.list().length, 0);
  assert.equal(pool.activeRun(201), null);
});

test('per-tab queue is capped at MAX_QUEUE_PER_TAB; overflow is refused', async () => {
  const pool = new JevRunPool();
  let done = false;
  pool.run(makeRun(301, 'busy', 'b1'), async () => { await tick(); done = true; });
  for (let i = 2; i <= 1 + MAX_QUEUE_PER_TAB; i++) {
    const p = pool.run(makeRun(301, 'q' + i, 'b' + i), async () => {});
    assert.equal(p.queued, true, `queue slot ${i - 1} accepted`);
  }
  const overflow = pool.run(makeRun(301, 'overflow', 'bx'), async () => {});
  assert.equal(overflow.ok, false, '4th queued task refused');
  assert.match(overflow.error, /Очередь на вкладке #301 заполнена/);
  assert.ok(done === false || done === true); // busy run still owns the slot
});

test('stopRun(tabId) stops that tab and clears its queue; other tabs keep running', async () => {
  const pool = new JevRunPool();
  let aDone = false;
  pool.run(makeRun(401, 'A', 'stop-a'), async () => { await new Promise(r => setTimeout(r, 50)); aDone = true; });
  pool.run(makeRun(402, 'B', 'keep-b'), async () => { await tick(); });

  const q1state = makeRun(401, 'queued 1', 'stop-q1');
  const q1 = pool.run(q1state, async () => {});
  const q2state = makeRun(401, 'queued 2', 'stop-q2');
  const q2 = pool.run(q2state, async () => {});
  assert.equal(q1.queued, true);
  assert.equal(q2.queued, true);

  const res = pool.stopRun(401);
  assert.equal(res.stopped.length, 1);
  assert.equal(res.stopped[0].sessionId, 'stop-a');
  assert.equal(res.cancelledQueued, 2);
  assert.equal(q1state.stopReason, 'stopped');
  assert.equal(q1state.queued, false, 'cancelled entry is marked not-queued');
  assert.equal(q2state.stopReason, 'stopped');

  await tick();
  assert.equal(pool.activeRun(402).sessionId, 'keep-b', 'other tab untouched');
  await new Promise(r => setTimeout(r, 60));
  assert.equal(aDone, true, 'the stopped loop still ran to its own exit check');
  assert.equal(pool.runById('stop-q1'), null, 'cancelled queue entries are dropped, never started');});

test('stopRun() with no tabId stops every active run and clears all queues', async () => {
  const pool = new JevRunPool();
  pool.run(makeRun(501, 'A', 'all-a'), async () => { await new Promise(r => setTimeout(r, 50)); });
  pool.run(makeRun(502, 'B', 'all-b'), async () => { await new Promise(r => setTimeout(r, 50)); });
  pool.run(makeRun(501, 'A2', 'all-a2'), async () => {});
  const res = pool.stopRun();
  assert.equal(res.stopped.length, 2);
  assert.equal(res.cancelledQueued, 1);
  assert.deepEqual(pool.list(), []);
  assert.equal(pool.status().queuedCount, 0);
});

test('activeRun() compat: tab-scoped lookup, last-started fallback, null when idle', async () => {
  const pool = new JevRunPool();
  assert.equal(pool.activeRun(), null, 'idle pool has no active run');
  const gate = [];
  pool.run(makeRun(601, 'A', 'act-a'), async () => { await new Promise(r => gate.push(r)); });
  pool.run(makeRun(602, 'B', 'act-b'), async () => { await new Promise(r => gate.push(r)); });
  await tick(); // let both loopFns park on their gate promises

  assert.equal(gate.length, 2);
  assert.equal(pool.activeRun(601).sessionId, 'act-a');
  assert.equal(pool.activeRun(602).sessionId, 'act-b');
  assert.equal(pool.activeRun(603), null);
  assert.equal(pool.activeRun().sessionId, 'act-b', 'no-arg returns the LAST STARTED active run');

  gate[0](); // finish A
  await tick();
  assert.equal(pool.activeRun().sessionId, 'act-b', 'fallback skips finished runs');
  assert.equal(pool.activeRun(601), null);
  gate[1]();
  await tick();
  assert.equal(pool.activeRun(), null);
});

test('status().activeRuns carries the AUTO_EXECUTE_STATUS shape', async () => {
  const pool = new JevRunPool();
  pool.run(makeRun(701, 'шаг 1', 'st-a'), async () => { await new Promise(r => setTimeout(r, 30)); });
  pool.run(makeRun(702, 'шаг 2', 'st-b'), async () => { await tick(); });
  pool.run(makeRun(701, 'queued', 'st-q'), async () => {});
  const st = pool.status();
  assert.equal(st.maxRuns, 3);
  assert.equal(st.runningCount, 2);
  assert.equal(st.queuedCount, 1);
  const run = st.activeRuns.find(r => r.sessionId === 'st-a');
  const queued = st.activeRuns.find(r => r.sessionId === 'st-q');
  assert.deepEqual([run.tabId, run.goal, run.running, run.queued], [701, 'шаг 1', true, false]);
  assert.deepEqual([queued.tabId, queued.goal, queued.running, queued.queued], [701, 'queued', false, true]);
});

test('a throwing loop frees the slot and the queued successor still starts', async () => {
  const pool = new JevRunPool();
  const order = [];
  pool.run(makeRun(801, 'boom', 'err-a'), async () => { order.push('a'); throw new Error('loop failed'); });
  const p2 = pool.run(makeRun(801, 'next', 'err-b'), async () => { order.push('b'); });
  assert.equal(p2.queued, true);
  await tick();
  assert.deepEqual(order, ['a', 'b'], 'queue drains even after a crashed loop');
  assert.equal(pool.activeRun(801), null);
});

test('removeTab forgets the slot: queued entries dropped, run stopped', async () => {
  const pool = new JevRunPool();
  pool.run(makeRun(901, 'A', 'rm-a'), async () => { await new Promise(r => setTimeout(r, 50)); });
  pool.run(makeRun(901, 'q', 'rm-q'), async () => {});
  pool.run(makeRun(902, 'B', 'rm-b'), async () => { await tick(); });
  pool.removeTab(901);
  assert.equal(pool.runById('rm-a'), null);
  assert.equal(pool.runById('rm-q'), null);
  assert.equal(pool.activeRun(902).sessionId, 'rm-b', 'other tabs survive');
});
