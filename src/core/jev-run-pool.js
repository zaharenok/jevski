'use strict';
// Parallel auto-run pool: up to MAX_CONCURRENT_RUNS simultaneous auto runs on
// DISTINCT tabs, per-tab FIFO queue (capped) for same-tab tasks, clear refusal
// when the global tab capacity is exhausted. Pure state manager — no chrome.*,
// no timers, no I/O: the caller owns loop execution (the pool only tracks the
// lifecycle and starts queued entries when a run's promise settles), which
// keeps it trivially unit-testable in node.
//
// Single-run compatibility contract (background.js):
//   activeRun(tabId?) — the run for that tab, or the LAST STARTED still-running
//     run when no tabId is given (same object the old `autoExecuteState`
//     variable pointed at while a run was active);
//   stopRun(tabId?)   — stop that tab's run (or every active run) and drop the
//     queued entries (that tab's, or all queues when no tabId is given).
(function(root) {
  const MAX_CONCURRENT_RUNS = 3;
  const MAX_QUEUE_PER_TAB = 3;

  class JevRunPool {
    constructor(opts = {}) {
      this.maxRuns = opts.maxRuns || MAX_CONCURRENT_RUNS;
      this.maxQueue = opts.maxQueue || MAX_QUEUE_PER_TAB;
      this.limitError = opts.limitError ||
        `Достигнут лимит: одновременно выполняется ${this.maxRuns} задачи`;
      this.slots = new Map(); // tabId -> { tabId, run, queue: [{runState, loopFn}] }
      this.order = [];        // sessionIds in start order — "last active" lookups
    }

    static create(opts) { return new JevRunPool(opts); }

    _slot(tabId) {
      let slot = this.slots.get(tabId);
      if (!slot) { slot = { tabId, run: null, queue: [] }; this.slots.set(tabId, slot); }
      return slot;
    }

    _runningElsewhere(tabId) {
      let n = 0;
      for (const slot of this.slots.values()) {
        if (slot.tabId !== tabId && slot.run && slot.run.running) n++;
      }
      return n;
    }

    _start(slot, runState, loopFn) {
      slot.run = runState;
      runState.running = true;
      runState.queued = false;
      runState.poolStartedAt = Date.now();
      if (runState.sessionId) {
        this.order.push(runState.sessionId);
        if (this.order.length > 24) this.order = this.order.slice(-24); // ring — "last active" needs recent only
      }
      const self = this;
      Promise.resolve().then(loopFn)
        .catch(err => { runState.lastPoolError = (err && err.message) || String(err); })
        .finally(() => self._finish(slot, runState));
      return { ok: true, started: true, queued: false, sessionId: runState.sessionId, tabId: slot.tabId };
    }

    _finish(slot, finishedRun) {
      if (slot.run === finishedRun) slot.run = null;
      finishedRun.queued = false;
      const next = slot.queue.shift();
      if (!next) {
        if (!slot.run) this.slots.delete(slot.tabId);
        return;
      }
      // Admission control guarantees ≤ maxRuns distinct tabs are ever running,
      // so a finishing run always frees capacity for its own tab's queue — the
      // re-check below is pure defense against future admission changes.
      if (this._runningElsewhere(slot.tabId) >= this.maxRuns) {
        slot.queue.unshift(next);
        return;
      }
      this._start(slot, next.runState, next.loopFn);
    }

    // Admit a run. `loopFn` wraps the actual autoExecuteLoop call; the pool
    // starts it immediately when the tab is free, otherwise queues the entry
    // (same tab) or refuses (global capacity). Never throws.
    run(runState, loopFn) {
      if (!runState || typeof loopFn !== 'function') {
        return { ok: false, error: 'runState and loopFn are required' };
      }
      const tabId = runState.tabId;
      const slot = this._slot(tabId);
      if (slot.run && slot.run.running) {
        if (slot.queue.length >= this.maxQueue) {
          this._gc();
          return { ok: false, queued: true,
            error: `Очередь на вкладке #${tabId} заполнена (${this.maxQueue})` };
        }
        runState.running = false;
        runState.queued = true;
        slot.queue.push({ runState, loopFn });
        return { ok: true, started: false, queued: true, queuePosition: slot.queue.length,
          sessionId: runState.sessionId, tabId };
      }
      if (this._runningElsewhere(tabId) >= this.maxRuns) {
        this._gc();
        return { ok: false, error: this.limitError };
      }
      return this._start(slot, runState, loopFn);
    }

    // The run for a specific tab (running only — queued entries are not runs
    // yet), or the last started still-running run when tabId is omitted.
    activeRun(tabId) {
      if (tabId != null) {
        const slot = this.slots.get(tabId);
        return slot && slot.run && slot.run.running ? slot.run : null;
      }
      for (let i = this.order.length - 1; i >= 0; i--) {
        const run = this.runById(this.order[i]);
        if (run && run.running) return run;
      }
      return null;
    }

    // Find a run by sessionId — running OR queued (jev_job / completion waits).
    runById(sessionId) {
      if (sessionId == null) return null;
      for (const slot of this.slots.values()) {
        if (slot.run && slot.run.sessionId === sessionId) return slot.run;
        const q = slot.queue.find(e => e.runState.sessionId === sessionId);
        if (q) return q.runState;
      }
      return null;
    }

    // All actively executing run states, in slot (admission) order.
    list() {
      const out = [];
      for (const slot of this.slots.values()) {
        if (slot.run && slot.run.running) out.push(slot.run);
      }
      return out;
    }

    // Stop one tab's run (tabId given) or every active run, and drop the
    // matching queued entries. Stopped runs keep their loopFn promise alive —
    // the loop observes running=false on its next step and exits; _finish then
    // reaps the slot (queue already emptied here).
    stopRun(tabId) {
      const stopped = [];
      let cancelledQueued = 0;
      const targets = tabId != null
        ? [this.slots.get(tabId)].filter(Boolean)
        : [...this.slots.values()];
      for (const slot of targets) {
        if (slot.run && slot.run.running) {
          slot.run.running = false;
          slot.run.stopReason = slot.run.stopReason || 'stopped';
          stopped.push(slot.run);
        }
        cancelledQueued += slot.queue.length;
        for (const entry of slot.queue) {
          entry.runState.queued = false;
          entry.runState.running = false;
          entry.runState.stopReason = 'stopped';
        }
        slot.queue = [];
      }
      this._gc();
      return { stopped, cancelledQueued };
    }

    // Tab closed: stop, drop queue, forget the slot immediately (the orphaned
    // loopFn promise settles soon and its _finish finds an empty detached slot).
    removeTab(tabId) {
      this.stopRun(tabId);
      this.slots.delete(tabId);
      this._gc();
    }

    // Snapshot for AUTO_EXECUTE_STATUS / jev_status: one entry per running run
    // (running:true) followed by queued entries (queued:true) per tab.
    status() {
      const activeRuns = [];
      for (const slot of this.slots.values()) {
        if (slot.run && slot.run.running) {
          activeRuns.push({ tabId: slot.tabId, goal: slot.run.goal || '',
            step: slot.run.step || 0, maxSteps: slot.run.maxSteps || 20,
            sessionId: slot.run.sessionId || null, running: true, queued: false });
        }
        for (const entry of slot.queue) {
          activeRuns.push({ tabId: slot.tabId, goal: entry.runState.goal || '',
            step: 0, maxSteps: entry.runState.maxSteps || 20,
            sessionId: entry.runState.sessionId || null, running: false, queued: true });
        }
      }
      return {
        activeRuns,
        runningCount: activeRuns.filter(r => r.running).length,
        queuedCount: activeRuns.filter(r => r.queued).length,
        maxRuns: this.maxRuns,
        maxQueue: this.maxQueue
      };
    }

    _gc() {
      for (const [tabId, slot] of this.slots) {
        const alive = (slot.run && slot.run.running) || slot.queue.length > 0;
        if (!alive) this.slots.delete(tabId);
      }
      if (this.order.length) {
        const known = new Set();
        for (const slot of this.slots.values()) {
          if (slot.run && slot.run.sessionId) known.add(slot.run.sessionId);
          for (const e of slot.queue) if (e.runState.sessionId) known.add(e.runState.sessionId);
        }
        this.order = this.order.filter(id => known.has(id));
      }
    }
  }

  root.JevRunPool = JevRunPool;
  root.JEV_RUN_POOL_LIMITS = { MAX_CONCURRENT_RUNS, MAX_QUEUE_PER_TAB };
  if (typeof module !== 'undefined') {
    module.exports = { JevRunPool, MAX_CONCURRENT_RUNS, MAX_QUEUE_PER_TAB };
  }
})(globalThis);
