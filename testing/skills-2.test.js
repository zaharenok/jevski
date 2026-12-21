'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const JevSkillStore = require('../src/skills/jev-skill-store.js');
const { SkillStoreError } = JevSkillStore;

const DAY_MS = 24 * 60 * 60 * 1000;

// Minimal IndexedDB emulation (no dependencies): async open/upgrade,
// transactions with copy-on-write staging, FIFO requests, auto-commit,
// structured-clone reads/writes. Neighboring skill modules are not needed by
// the store; records below follow the documented contract directly.
function createFakeIndexedDB() {
  const databases = new Map();

  function newRequest() {
    return { result: undefined, error: null, onsuccess: null, onerror: null };
  }
  function clone(value) {
    return value === undefined ? undefined : structuredClone(value);
  }
  function compareKeys(a, b) {
    if (a < b) return -1;
    if (a > b) return 1;
    return 0;
  }

  class FakeTransaction {
    constructor(record, storeNames, mode) {
      this._record = record;
      this._mode = mode;
      this._staged = new Map(storeNames.map(name => [name, new Map()]));
      this._pending = 0;
      this._finished = false;
      this._commitTimer = null;
      this.error = null;
      this.oncomplete = null;
      this.onerror = null;
      this.onabort = null;
      this._scheduleCommit();
    }
    _scheduleCommit() {
      if (this._finished) return;
      if (this._commitTimer !== null) clearTimeout(this._commitTimer);
      this._commitTimer = setTimeout(() => {
        this._commitTimer = null;
        this._commit();
      }, 0);
    }
    _commit() {
      if (this._finished) return;
      if (this._pending > 0) {
        this._scheduleCommit();
        return;
      }
      for (const [storeName, changes] of this._staged) {
        const backing = this._record.stores.get(storeName);
        for (const [key, change] of changes) {
          if (change.type === 'put') backing.set(key, change.value);
          else backing.delete(key);
        }
      }
      this._finished = true;
      const event = { target: this };
      queueMicrotask(() => {
        if (typeof this.oncomplete === 'function') this.oncomplete(event);
      });
    }
    abort() {
      if (this._finished) return;
      this._finished = true;
      if (this._commitTimer !== null) {
        clearTimeout(this._commitTimer);
        this._commitTimer = null;
      }
      this._staged.clear();
      const event = { target: this };
      queueMicrotask(() => {
        if (typeof this.onabort === 'function') this.onabort(event);
      });
    }
    _abortWithError(error) {
      if (this._finished) return;
      this._finished = true;
      this.error = error;
      if (this._commitTimer !== null) {
        clearTimeout(this._commitTimer);
        this._commitTimer = null;
      }
      this._staged.clear();
      const event = { target: this };
      queueMicrotask(() => {
        if (typeof this.onerror === 'function') this.onerror(event);
        if (typeof this.onabort === 'function') this.onabort(event);
      });
    }
    _read(storeName, key) {
      const staged = this._staged.get(storeName);
      if (staged.has(key)) {
        const change = staged.get(key);
        return change.type === 'put' ? change.value : undefined;
      }
      return this._record.stores.get(storeName).get(key);
    }
    _keys(storeName) {
      const backing = this._record.stores.get(storeName);
      const keys = new Set(backing.keys());
      for (const [key, change] of this._staged.get(storeName)) {
        if (change.type === 'put') keys.add(key);
        else keys.delete(key);
      }
      return [...keys].sort(compareKeys);
    }
    _queue(operation, ignoreResult) {
      if (this._finished) throw new Error('transaction is not active');
      const req = newRequest();
      this._pending++;
      if (this._commitTimer !== null) {
        clearTimeout(this._commitTimer);
        this._commitTimer = null;
      }
      queueMicrotask(() => {
        if (this._finished) {
          this._pending--;
          return;
        }
        try {
          const value = operation();
          if (!ignoreResult) req.result = value;
          this._pending--;
          if (typeof req.onsuccess === 'function') req.onsuccess({ target: req });
        } catch (err) {
          req.error = err;
          this._pending--;
          if (typeof req.onerror === 'function') req.onerror({ target: req });
          this._abortWithError(err);
          return;
        }
        this._scheduleCommit();
      });
      return req;
    }
    objectStore(name) {
      if (!this._staged.has(name)) throw new Error(`object store not in transaction: ${name}`);
      const tx = this;
      return {
        get(key) {
          return tx._queue(() => {
            const value = tx._read(name, key);
            return value === undefined ? undefined : clone(value);
          });
        },
        getAll() {
          return tx._queue(() => tx._keys(name).map(key => clone(tx._read(name, key))));
        },
        getAllKeys() {
          return tx._queue(() => tx._keys(name).slice());
        },
        put(value, key) {
          const stored = clone(value);
          return tx._queue(() => {
            tx._staged.get(name).set(key, { type: 'put', value: stored });
            return key;
          });
        },
        delete(key) {
          return tx._queue(() => {
            tx._staged.get(name).set(key, { type: 'delete' });
          }, true);
        }
      };
    }
  }

  class FakeDatabase {
    constructor(record) {
      this._record = record;
      this.closed = false;
      this.onversionchange = null;
    }
    get version() {
      return this._record.version;
    }
    get objectStoreNames() {
      const names = [...this._record.stores.keys()];
      return {
        contains: name => names.includes(name),
        length: names.length,
        item: index => (index >= 0 && index < names.length ? names[index] : null),
        [Symbol.iterator]: () => names[Symbol.iterator]()
      };
    }
    createObjectStore(name) {
      if (this._record.stores.has(name)) throw new Error(`object store exists: ${name}`);
      this._record.stores.set(name, new Map());
      return { name };
    }
    transaction(names, mode = 'readonly') {
      if (this.closed) throw new Error('database is closed');
      const list = Array.isArray(names) ? names.slice() : [names];
      for (const name of list) {
        if (!this._record.stores.has(name)) throw new Error(`object store missing: ${name}`);
      }
      if (mode !== 'readonly' && mode !== 'readwrite') throw new Error('invalid mode');
      return new FakeTransaction(this._record, list, mode);
    }
    close() {
      this.closed = true;
    }
  }

  function open(name, version) {
    const req = newRequest();
    const requested = version === undefined ? 1 : version;
    setTimeout(() => {
      let record = databases.get(name);
      const oldVersion = record ? record.version : 0;
      if (!record) {
        record = { version: 0, stores: new Map() };
        databases.set(name, record);
      }
      if (requested < oldVersion) {
        const err = new Error('VersionError');
        err.name = 'VersionError';
        req.error = err;
        if (typeof req.onerror === 'function') req.onerror({ target: req });
        return;
      }
      if (requested > oldVersion) record.version = requested;
      const db = new FakeDatabase(record);
      req.result = db;
      try {
        if (requested > oldVersion && typeof req.onupgradeneeded === 'function') {
          req.onupgradeneeded({ target: req, oldVersion, newVersion: requested });
        }
        if (typeof req.onsuccess === 'function') req.onsuccess({ target: req });
      } catch (err) {
        req.error = err;
        if (typeof req.onerror === 'function') req.onerror({ target: req });
      }
    }, 0);
    return req;
  }

  function deleteDatabase(name) {
    const req = newRequest();
    setTimeout(() => {
      databases.delete(name);
      if (typeof req.onsuccess === 'function') req.onsuccess({ target: req });
    }, 0);
    return req;
  }

  return { open, deleteDatabase, _databases: databases };
}

let dbCounter = 0;
function freshDbName(prefix = 'skills-test') {
  dbCounter += 1;
  return `${prefix}-${dbCounter}`;
}

function makeSkill(overrides = {}) {
  return {
    schemaVersion: 1,
    id: 'excalidraw',
    version: '1.0.0',
    name: 'Excalidraw',
    type: 'site',
    domains: ['excalidraw.com'],
    paths: ['/'],
    keywords: ['рисуй', 'лицо', 'draw'],
    requires: ['drawing'],
    hints: ['Выбрать интерактивный холст и измерить его после выбора инструмента.'],
    selectors: { canvas: 'canvas.interactive' },
    checks: ['canvas-visible', 'region-changed'],
    ...overrides
  };
}

function makeRecord(skillOverrides = {}, recordOverrides = {}) {
  return {
    skill: makeSkill(skillOverrides),
    source: 'community',
    status: 'draft',
    enabled: false,
    pinned: false,
    updatedAt: 1000,
    lastUsedAt: 0,
    successes: 0,
    failures: 0,
    checksum: '',
    license: '',
    sourceUrl: '',
    ...recordOverrides
  };
}

function makeStore(t, options = {}) {
  const idb = createFakeIndexedDB();
  const store = new JevSkillStore({ indexedDB: idb, dbName: freshDbName(), ...options });
  t.after(() => store.close());
  return { idb, store };
}

function byteLength(value) {
  return Buffer.byteLength(JSON.stringify(value), 'utf8');
}

test('store roundtrip, cloning isolation and sorted list', async t => {
  const { store } = makeStore(t);
  assert.deepEqual(await store.list(), []);
  assert.equal(await store.get('excalidraw'), null);

  const record = makeRecord();
  const returned = await store.put(record);
  assert.deepEqual(returned, record);
  assert.notEqual(returned, record);

  // Mutating the returned record must not touch stored data.
  returned.skill.name = 'Changed';
  returned.successes = 9;
  assert.deepEqual(await store.get('excalidraw'), record);

  const second = makeRecord({ id: 'drawing', type: 'task', domains: [], paths: [] });
  await store.put(second);
  const listed = await store.list();
  assert.deepEqual(listed.map(r => r.skill.id), ['drawing', 'excalidraw']);
  assert.deepEqual(listed[1], record);
  assert.equal((await store.get('drawing')).skill.id, 'drawing');
});

test('reopen keeps records and version history', async () => {
  const idb = createFakeIndexedDB();
  const dbName = freshDbName('persist');
  const first = new JevSkillStore({ indexedDB: idb, dbName });
  const v1 = makeRecord({ name: 'A' }, { updatedAt: 100 });
  const v2 = makeRecord({ version: '1.1.0', name: 'B' }, { updatedAt: 200 });
  const v3 = makeRecord({ version: '1.2.0', name: 'C' }, { updatedAt: 300 });
  await first.put(v1);
  await first.put(v2);
  await first.put(v3);
  first.close();

  const second = new JevSkillStore({ indexedDB: idb, dbName });
  assert.equal((await second.get('excalidraw')).skill.version, '1.2.0');
  const rolled = await second.rollback('excalidraw');
  assert.equal(rolled.skill.version, '1.1.0');
  assert.deepEqual(rolled, v2);
  second.close();

  const third = new JevSkillStore({ indexedDB: idb, dbName });
  assert.equal((await third.get('excalidraw')).skill.version, '1.1.0');
  assert.equal((await third.rollback('excalidraw')).skill.version, '1.0.0');
  await assert.rejects(third.rollback('excalidraw'), { code: 'NO_PREVIOUS_VERSION' });
  third.close();
});

test('record validation rejects malformed or unsafe input without writes', async t => {
  const { store } = makeStore(t);
  const base = makeRecord();

  const cases = [
    null,
    [],
    { ...base, skill: null },
    { ...base, skill: makeSkill({ id: 'Excalidraw' }) },
    { ...base, skill: makeSkill({ id: 'bad_id' }) },
    { ...base, skill: makeSkill({ version: '1.0' }) },
    { ...base, skill: makeSkill({ type: 'unknown' }) },
    { ...base, source: 'remote' },
    { ...base, status: 'active' },
    { ...base, enabled: 'yes' },
    { ...base, pinned: 1 },
    { ...base, updatedAt: -1 },
    { ...base, lastUsedAt: Infinity },
    { ...base, successes: 1.5 },
    { ...base, failures: -2 },
    { ...base, checksum: 5 },
    { ...base, license: null },
    { ...base, sourceUrl: {} },
    { ...base, skill: makeSkill({ hints: [() => {}] }) },
    { ...base, skill: makeSkill({ selectors: { canvas: undefined } }) },
    (() => {
      const cyclic = makeSkill();
      cyclic.self = cyclic;
      return { ...base, skill: cyclic };
    })(),
    (() => {
      const withGetter = { ...base, skill: makeSkill() };
      Object.defineProperty(withGetter, 'license', {
        enumerable: true,
        get() { throw new Error('getter must not run'); }
      });
      return withGetter;
    })()
  ];

  for (const bad of cases) {
    await assert.rejects(store.put(bad), err => err instanceof SkillStoreError && err.code === 'INVALID_RECORD');
  }
  assert.deepEqual(await store.list(), []);

  await assert.rejects(store.get('Bad/Id'), { code: 'INVALID_ID' });
  await assert.rejects(store.remove('Bad/Id'), { code: 'INVALID_ID' });
  await assert.rejects(store.rollback('Bad/Id'), { code: 'INVALID_ID' });
});

test('missing IndexedDB yields a clear async error', async () => {
  const store = new JevSkillStore({ indexedDB: null, dbName: 'none' });
  for (const call of [
    () => store.list(),
    () => store.get('excalidraw'),
    () => store.put(makeRecord()),
    () => store.remove('excalidraw'),
    () => store.rollback('excalidraw'),
    () => store.prune(1000),
    () => store.export()
  ]) {
    await assert.rejects(call(), { code: 'NO_INDEXED_DB' });
  }
});

test('version history: same version updates metadata, rollback is linear undo', async t => {
  const { store } = makeStore(t, { now: () => 5000 });
  const v1 = makeRecord({ version: '1.0.0', name: 'V1' }, { updatedAt: 100, successes: 2 });
  await store.put(v1);

  const v1Meta = { ...v1, enabled: true, pinned: true, updatedAt: 150, successes: 3 };
  await store.put(v1Meta);
  await assert.rejects(store.rollback('excalidraw'), { code: 'NO_PREVIOUS_VERSION' });

  const v2 = makeRecord({ version: '1.1.0', name: 'V2' }, { updatedAt: 200 });
  const v3 = makeRecord({ version: '1.2.0', name: 'V3' }, { updatedAt: 300 });
  await store.put(v2);
  await store.put(v3);

  assert.deepEqual(await store.get('excalidraw'), v3);
  let snapshot = await store.export();
  assert.deepEqual(snapshot.versions.excalidraw, [v1Meta, v2]);

  const back1 = await store.rollback('excalidraw');
  assert.deepEqual(back1, v2);
  assert.deepEqual(await store.get('excalidraw'), v2);
  snapshot = await store.export();
  assert.deepEqual(snapshot.versions.excalidraw, [v1Meta]);

  const back2 = await store.rollback('excalidraw');
  assert.deepEqual(back2, v1Meta);
  snapshot = await store.export();
  assert.equal(Object.prototype.hasOwnProperty.call(snapshot.versions, 'excalidraw'), false);
  await assert.rejects(store.rollback('excalidraw'), { code: 'NO_PREVIOUS_VERSION' });
  assert.deepEqual(await store.get('excalidraw'), v1Meta);

  // A new version after rollback archives the restored current version.
  const v4 = makeRecord({ version: '2.0.0', name: 'V4' }, { updatedAt: 400 });
  await store.put(v4);
  assert.deepEqual((await store.export()).versions.excalidraw, [v1Meta]);
  assert.deepEqual(await store.rollback('excalidraw'), v1Meta);

  await assert.rejects(store.rollback('missing-skill'), { code: 'NOT_FOUND' });
});

test('remove deletes record and version history', async t => {
  const { store } = makeStore(t, { now: () => 1000 });
  const v1 = makeRecord({ version: '1.0.0' });
  const v2 = makeRecord({ version: '1.1.0' });
  await store.put(v1);
  await store.put(v2);

  assert.equal(await store.remove('excalidraw'), true);
  assert.equal(await store.get('excalidraw'), null);
  assert.deepEqual(await store.list(), []);
  await assert.rejects(store.rollback('excalidraw'), { code: 'NOT_FOUND' });
  assert.deepEqual(await store.export(), {
    schemaVersion: 1,
    exportedAt: 1000,
    records: [],
    versions: {}
  });
  assert.equal(await store.remove('excalidraw'), false);

  // Fresh record after removal starts without resurrected history.
  await store.put(v2);
  await assert.rejects(store.rollback('excalidraw'), { code: 'NO_PREVIOUS_VERSION' });
});

test('quota counts UTF-8 JSON bytes, rejects atomically and respects history', async t => {
  const base = makeRecord(
    { name: 'Рисование лица', hints: ['Короткая подсказка для холста'] },
    { updatedAt: 1000 }
  );
  const baseBytes = byteLength(base);
  assert.ok(baseBytes > JSON.stringify(base).length, 'fixture must contain multi-byte Cyrillic');
  const smaller = makeRecord({ name: 'Лицо', hints: ['x'] }, { updatedAt: 1000 });
  assert.ok(byteLength(smaller) < baseBytes);

  const { store: exact } = makeStore(t, { quotaBytes: baseBytes });
  await exact.put(base);
  assert.deepEqual(await exact.get('excalidraw'), base);
  await assert.rejects(
    exact.put({ ...base, skill: { ...base.skill, name: 'Рисование лица и очков' } }),
    err => err instanceof SkillStoreError && err.code === 'QUOTA_EXCEEDED' && err.name === 'QuotaExceededError'
  );
  assert.deepEqual(await exact.get('excalidraw'), base);

  // Replacing the same id counts the new record instead of adding sizes.
  await exact.put(smaller);
  assert.deepEqual(await exact.get('excalidraw'), smaller);
  await exact.put(base);
  assert.deepEqual(await exact.get('excalidraw'), base);

  const { store: tiny } = makeStore(t, { quotaBytes: baseBytes - 1 });
  await assert.rejects(tiny.put(base), { code: 'QUOTA_EXCEEDED' });
  assert.deepEqual(await tiny.list(), []);

  // Metadata update is re-measured against the quota.
  const { store: meta } = makeStore(t, { quotaBytes: baseBytes - 1 });
  await meta.put(smaller);
  assert.deepEqual(await meta.get('excalidraw'), smaller);
  await assert.rejects(meta.put(base), { code: 'QUOTA_EXCEEDED' });
  assert.deepEqual(await meta.get('excalidraw'), smaller);

  // Version archive consumes quota too; failure leaves the current record intact.
  const v1 = makeRecord({ version: '1.0.0', name: 'A' }, { updatedAt: 1000 });
  const v2 = makeRecord({ version: '2.0.0', name: 'B' }, { updatedAt: 2000 });
  const archiveBytes = byteLength(v2) + byteLength([v1]);
  assert.ok(archiveBytes > byteLength(v1));
  const { store: versioned } = makeStore(t, { quotaBytes: archiveBytes - 1 });
  await versioned.put(v1);
  await assert.rejects(versioned.put(v2), { code: 'QUOTA_EXCEEDED' });
  assert.deepEqual(await versioned.get('excalidraw'), v1);
  assert.deepEqual((await versioned.export()).versions, {});

  // Freeing space allows the previously rejected version.
  assert.equal(await versioned.remove('excalidraw'), true);
  await versioned.put(v2);
  assert.deepEqual(await versioned.get('excalidraw'), v2);

  // Defaults follow the plan.
  assert.equal(JevSkillStore.DEFAULT_QUOTA_BYTES, 50 * 1024 * 1024);
  assert.equal(JevSkillStore.DEFAULT_COMMUNITY_TTL_MS, 90 * DAY_MS);
});

test('prune removes only stale unpinned community records with history', async t => {
  const now = 2_000_000_000_000;
  const ttl = JevSkillStore.DEFAULT_COMMUNITY_TTL_MS;
  const { store } = makeStore(t, { now: () => now, quotaBytes: 50 * 1024 * 1024 });

  const stale = makeRecord({ id: 'stale-community' }, { updatedAt: now - ttl - 5000, lastUsedAt: now - ttl });
  const staleV1 = makeRecord({ id: 'stale-community', version: '0.9.0' }, { updatedAt: now - ttl - 9000, lastUsedAt: now - ttl });
  await store.put(staleV1);
  await store.put(stale);

  const neverUsed = makeRecord({ id: 'never-used', version: '1.0.0' }, { updatedAt: now - ttl - 1, lastUsedAt: 0 });
  const fresh = makeRecord({ id: 'fresh', version: '1.0.0' }, { updatedAt: now - ttl + 1, lastUsedAt: now - ttl + 1 });
  const freshNeverUsed = makeRecord({ id: 'fresh-never-used', version: '1.0.0' }, { updatedAt: now - ttl + 1, lastUsedAt: 0 });
  const pinned = makeRecord({ id: 'pinned' }, { pinned: true, updatedAt: now - ttl - 10, lastUsedAt: now - ttl - 10 });
  const personal = makeRecord({ id: 'personal-skill' }, { source: 'personal', updatedAt: now - ttl - 10, lastUsedAt: now - ttl - 10 });
  const learned = makeRecord({ id: 'learned-skill' }, { source: 'learned', updatedAt: now - ttl - 10, lastUsedAt: now - ttl - 10 });
  const builtin = makeRecord({ id: 'builtin-skill' }, { source: 'builtin', updatedAt: now - ttl - 10, lastUsedAt: now - ttl - 10 });
  for (const record of [neverUsed, fresh, freshNeverUsed, pinned, personal, learned, builtin]) {
    await store.put(record);
  }

  const result = await store.prune(now);
  assert.deepEqual(result.removedIds, ['never-used', 'stale-community']);
  const expectedFreed = byteLength(stale) + byteLength([staleV1]) + byteLength(neverUsed);
  assert.equal(result.freedBytes, expectedFreed);

  assert.equal(await store.get('stale-community'), null);
  assert.equal(await store.get('never-used'), null);
  for (const id of ['fresh', 'fresh-never-used', 'pinned', 'personal-skill', 'learned-skill', 'builtin-skill']) {
    assert.notEqual(await store.get(id), null, `${id} must survive prune`);
  }
  const snapshot = await store.export();
  assert.equal(Object.prototype.hasOwnProperty.call(snapshot.versions, 'stale-community'), false);

  // Second prune is a no-op; one ms later the fresh boundary records expire.
  assert.deepEqual(await store.prune(now), { removedIds: [], freedBytes: 0 });
  assert.deepEqual(await store.prune(now + 1), {
    removedIds: ['fresh', 'fresh-never-used'],
    freedBytes: byteLength(fresh) + byteLength(freshNeverUsed)
  });

  await assert.rejects(store.prune(NaN), { code: 'INVALID_TIMESTAMP' });
  await assert.rejects(store.prune(-1), { code: 'INVALID_TIMESTAMP' });
});

test('prune default clock and custom TTL', async t => {
  let clock = 10_000;
  const { store } = makeStore(t, { now: () => clock, communityTtlMs: 1000 });
  await store.put(makeRecord({ id: 'c1' }, { updatedAt: 10_000, lastUsedAt: 0 }));
  clock = 10_999;
  assert.deepEqual(await store.prune(), { removedIds: [], freedBytes: 0 });
  clock = 11_000;
  const result = await store.prune();
  assert.deepEqual(result.removedIds, ['c1']);
});

test('export returns an isolated JSON snapshot', async t => {
  const { store } = makeStore(t, { now: () => 7777 });
  const v1 = makeRecord({ version: '1.0.0' }, { updatedAt: 100 });
  const v2 = makeRecord({ version: '1.1.0' }, { updatedAt: 200 });
  await store.put(v1);
  await store.put(v2);
  const snapshot = await store.export();
  assert.equal(snapshot.schemaVersion, 1);
  assert.equal(snapshot.exportedAt, 7777);
  assert.deepEqual(snapshot.records, [v2]);
  assert.deepEqual(snapshot.versions, { excalidraw: [v1] });
  assert.ok(JSON.stringify(snapshot).includes('"excalidraw"'));

  snapshot.records[0].skill.name = 'Mutated';
  snapshot.versions.excalidraw[0].skill.name = 'Mutated';
  assert.equal((await store.get('excalidraw')).skill.name, 'Excalidraw');
  assert.deepEqual((await store.export()).versions.excalidraw[0], v1);
});

test('invalid constructor options and forced IndexedDB open failure', async () => {
  assert.throws(() => new JevSkillStore({ quotaBytes: -1 }), { code: 'INVALID_OPTIONS' });
  assert.throws(() => new JevSkillStore({ communityTtlMs: NaN }), { code: 'INVALID_OPTIONS' });
  assert.throws(() => new JevSkillStore({ indexedDB: {}, dbName: 'x' }), { code: 'INVALID_OPTIONS' });

  const failing = {
    open(name) {
      const req = { result: undefined, error: new Error('open boom'), onupgradeneeded: null, onsuccess: null, onerror: null };
      queueMicrotask(() => { if (req.onerror) req.onerror({ target: req }); });
      return req;
    }
  };
  const store = new JevSkillStore({ indexedDB: failing, dbName: 'broken' });
  await assert.rejects(store.list(), /open boom/);
  // A failed open does not poison the store for a later successful open.
  const retry = new JevSkillStore({ indexedDB: createFakeIndexedDB(), dbName: freshDbName() });
  assert.deepEqual(await retry.list(), []);
  retry.close();
});

test('learned recovery survives pruning and rolls back to the original disabled record', async t => {
  const { store } = makeStore(t);
  const learning = require('../src/skills/jev-skill-learning.js');
  const core = require('../src/skills/jev-skills.js');
  const event = {domain:'excalidraw.com', taskId:'drawing', checks:['region-changed'],
    verified:true, outcome:'success', now:1000};
  const draft = learning.propose(event);
  const old = learning.update(draft, {...event, outcome:'mismatch', now:2000});
  await store.put(old);
  const recovered = learning.update(await store.get(old.skill.id), {...event, now:3000});
  assert.equal(core.validate(recovered.skill).ok, true);
  await store.put(recovered);
  await store.prune(3001 + JevSkillStore.DEFAULT_COMMUNITY_TTL_MS);
  assert.deepEqual(await store.get(old.skill.id), recovered);
  await store.rollback(old.skill.id);
  assert.deepEqual(await store.get(old.skill.id), old);
});
