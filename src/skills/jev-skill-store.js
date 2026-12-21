/**
 * Jevski Skills — IndexedDB store (P0, contract v0.2.85)
 *
 * Persists skill Records with version history, quota accounting, stale
 * community cleanup and rollback. Built-in records are loaded separately by
 * the caller (this module never seeds them).
 *
 * Standalone module: plain browser JS (MV3 service worker + IndexedDB), no
 * build step, no dependencies. Uses global `JevSkillStore` in the browser and
 * CommonJS in Node tests (the class itself is also exported as a property for
 * destructuring).
 *
 * Public API (all methods except constructor/close are async):
 *   list()        -> Record[] sorted by skill.id
 *   get(id)       -> Record | null
 *   put(record)   -> Record (validates, archives previous version when
 *                    skill.version changes, enforces quota)
 *   remove(id)    -> boolean (also deletes version history)
 *   rollback(id)  -> Record (restores the last archived version; linear undo)
 *   prune(now)    -> {removedIds, freedBytes} (unpinned community records
 *                    unused for >= 90 days; pinned/personal/learned/builtin are
 *                    never auto-removed)
 *   export()      -> {schemaVersion, exportedAt, records, versions}
 *
 * Storage layout (IndexedDB database `jevski-skills`, version 1):
 *   records  object store keyed by skill.id -> current Record
 *   versions object store keyed by skill.id -> archived Record snapshots
 *
 * Quota is measured as UTF-8 bytes of JSON for all current records plus all
 * archived version arrays (default 50 MB). IndexedDB structural overhead is
 * not counted.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) {
    root.JevSkillStore = api;
    root.JevSkillStoreError = api.SkillStoreError;
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof self !== 'undefined' ? self : null), function () {
  'use strict';

  const SCHEMA_VERSION = 1;
  const DB_VERSION = 1;
  const RECORDS_STORE = 'records';
  const VERSIONS_STORE = 'versions';
  const SOURCES = Object.freeze(['builtin', 'community', 'learned', 'personal']);
  const STATUSES = Object.freeze(['draft', 'learned', 'verified', 'outdated', 'broken']);
  const TYPES = Object.freeze(['core', 'task', 'site', 'personal']);
  const DEFAULT_QUOTA_BYTES = 50 * 1024 * 1024;
  const DEFAULT_COMMUNITY_TTL_MS = 90 * 24 * 60 * 60 * 1000;
  const ID_RE = /^[a-z0-9-]+$/;
  const VERSION_RE = /^\d+\.\d+\.\d+$/;
  const MAX_JSON_DEPTH = 32;

  class SkillStoreError extends Error {
    constructor(code, message) {
      super(message || code);
      this.name = code === 'QUOTA_EXCEEDED' ? 'QuotaExceededError' : 'SkillStoreError';
      this.code = code;
    }
  }

  function invalid(message) {
    return new SkillStoreError('INVALID_RECORD', message);
  }

  /**
   * Deep-copies a value into plain JSON data, rejecting accessors, functions,
   * symbols, bigints, non-finite numbers, non-plain prototypes, cycles and
   * excessive nesting. Never runs user code (getters/toJSON are not invoked).
   */
  function toPlain(value, path, seen, depth) {
    if (depth > MAX_JSON_DEPTH) throw invalid(`${path} is too deeply nested`);
    if (value === null) return null;
    const t = typeof value;
    if (t === 'string' || t === 'boolean') return value;
    if (t === 'number') {
      if (!Number.isFinite(value)) throw invalid(`${path} must be a finite number`);
      return value;
    }
    if (t !== 'object') throw invalid(`${path} must be plain JSON data`);
    if (seen.has(value)) throw invalid(`${path} is circular`);
    seen.add(value);
    try {
      if (Array.isArray(value)) {
        const out = new Array(value.length);
        for (let i = 0; i < value.length; i++) {
          const desc = Object.getOwnPropertyDescriptor(value, i);
          if (!desc || !('value' in desc)) throw invalid(`${path}[${i}] must be plain JSON data`);
          out[i] = toPlain(desc.value, `${path}[${i}]`, seen, depth + 1);
        }
        return out;
      }
      const proto = Object.getPrototypeOf(value);
      if (proto !== Object.prototype && proto !== null) {
        throw invalid(`${path} must be a plain object`);
      }
      const out = {};
      for (const key of Object.keys(value)) {
        const desc = Object.getOwnPropertyDescriptor(value, key);
        if (!desc || !('value' in desc)) {
          throw invalid(`${path}.${key} must be plain JSON data`);
        }
        out[key] = toPlain(desc.value, `${path}.${key}`, seen, depth + 1);
      }
      return out;
    } finally {
      seen.delete(value);
    }
  }

  function utf8Length(str) {
    let bytes = 0;
    for (let i = 0; i < str.length; i++) {
      const code = str.charCodeAt(i);
      if (code < 0x80) bytes += 1;
      else if (code < 0x800) bytes += 2;
      else if (code >= 0xd800 && code <= 0xdbff && i + 1 < str.length) {
        const next = str.charCodeAt(i + 1);
        if (next >= 0xdc00 && next <= 0xdfff) {
          bytes += 4;
          i++;
        } else {
          bytes += 3;
        }
      } else bytes += 3;
    }
    return bytes;
  }

  function validateId(id) {
    if (typeof id !== 'string' || !ID_RE.test(id)) {
      throw new SkillStoreError('INVALID_ID', 'Skill id must match ^[a-z0-9-]+$');
    }
  }

  function prepareRecord(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      throw invalid('record must be an object');
    }
    const record = toPlain(raw, 'record', new Set(), 0);
    const errors = [];
    const skill = record.skill;
    if (!skill || typeof skill !== 'object' || Array.isArray(skill)) {
      errors.push('skill must be an object');
    } else {
      if (typeof skill.id !== 'string' || !ID_RE.test(skill.id)) {
        errors.push('skill.id must match ^[a-z0-9-]+$');
      }
      if (typeof skill.version !== 'string' || !VERSION_RE.test(skill.version)) {
        errors.push('skill.version must be X.Y.Z');
      }
      if (!TYPES.includes(skill.type)) {
        errors.push(`skill.type must be one of: ${TYPES.join(', ')}`);
      }
    }
    if (!SOURCES.includes(record.source)) {
      errors.push(`source must be one of: ${SOURCES.join(', ')}`);
    }
    if (!STATUSES.includes(record.status)) {
      errors.push(`status must be one of: ${STATUSES.join(', ')}`);
    }
    if (typeof record.enabled !== 'boolean') errors.push('enabled must be a boolean');
    if (typeof record.pinned !== 'boolean') errors.push('pinned must be a boolean');
    for (const field of ['updatedAt', 'lastUsedAt']) {
      if (!Number.isFinite(record[field]) || record[field] < 0) {
        errors.push(`${field} must be a non-negative finite Unix ms number`);
      }
    }
    for (const field of ['successes', 'failures']) {
      if (!Number.isSafeInteger(record[field]) || record[field] < 0) {
        errors.push(`${field} must be a non-negative integer`);
      }
    }
    for (const field of ['checksum', 'license', 'sourceUrl']) {
      if (typeof record[field] !== 'string') errors.push(`${field} must be a string`);
    }
    if (errors.length) throw new SkillStoreError('INVALID_RECORD', errors.join('; '));

    const json = JSON.stringify(record);
    return { record, id: record.skill.id, bytes: utf8Length(json) };
  }

  function jsonBytes(value) {
    return utf8Length(JSON.stringify(value));
  }

  function compareStrings(a, b) {
    if (a < b) return -1;
    if (a > b) return 1;
    return 0;
  }

  function sortRecords(records) {
    return records.slice().sort((a, b) => {
      const ai = a && a.skill && typeof a.skill.id === 'string' ? a.skill.id : '';
      const bi = b && b.skill && typeof b.skill.id === 'string' ? b.skill.id : '';
      return compareStrings(ai, bi);
    });
  }

  function requestPromise(req) {
    return new Promise((resolve, reject) => {
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error('IndexedDB request failed'));
    });
  }

  function runTransaction(db, storeNames, mode, executor) {
    let tx;
    try {
      tx = db.transaction(storeNames, mode);
    } catch (err) {
      return Promise.reject(err);
    }
    let resolveDone;
    let rejectDone;
    const done = new Promise((resolve, reject) => {
      resolveDone = resolve;
      rejectDone = reject;
    });
    done.catch(() => {}); // avoid unhandled rejection when executor rejects first
    tx.oncomplete = () => resolveDone();
    tx.onerror = () => rejectDone(tx.error || new Error('IndexedDB transaction failed'));
    tx.onabort = () => rejectDone(tx.error || new Error('IndexedDB transaction aborted'));

    return Promise.resolve()
      .then(() => executor(tx))
      .then(async result => {
        await done;
        return result;
      }, err => {
        try { tx.abort(); } catch (_) { /* transaction may have already finished */ }
        throw err;
      });
  }

  class JevSkillStore {
    constructor(options = {}) {
      const opts = options && typeof options === 'object' ? options : {};
      const explicitIdb = Object.prototype.hasOwnProperty.call(opts, 'indexedDB');
      const idb = explicitIdb
        ? opts.indexedDB
        : (typeof indexedDB !== 'undefined' ? indexedDB : null);
      if (idb && (typeof idb.open !== 'function')) {
        throw new SkillStoreError('INVALID_OPTIONS', 'indexedDB must expose open()');
      }
      this._indexedDB = idb || null;
      this._dbName = typeof opts.dbName === 'string' && opts.dbName ? opts.dbName : 'jevski-skills';
      const quota = opts.quotaBytes === undefined ? DEFAULT_QUOTA_BYTES : opts.quotaBytes;
      if (!Number.isFinite(quota) || quota < 0) {
        throw new SkillStoreError('INVALID_OPTIONS', 'quotaBytes must be a non-negative finite number');
      }
      this._quotaBytes = quota;
      const ttl = opts.communityTtlMs === undefined ? DEFAULT_COMMUNITY_TTL_MS : opts.communityTtlMs;
      if (!Number.isFinite(ttl) || ttl < 0) {
        throw new SkillStoreError('INVALID_OPTIONS', 'communityTtlMs must be a non-negative finite number');
      }
      this._communityTtlMs = ttl;
      this._now = typeof opts.now === 'function' ? opts.now : () => Date.now();
      this._dbPromise = null;
    }

    static async open(options = {}) {
      const store = new JevSkillStore(options);
      await store._open();
      return store;
    }

    close() {
      const pending = this._dbPromise;
      this._dbPromise = null;
      if (pending) {
        pending.then(db => {
          try { db.close(); } catch (_) { /* already closed */ }
        }, () => {});
      }
    }

    _open() {
      if (!this._indexedDB) {
        return Promise.reject(new SkillStoreError('NO_INDEXED_DB', 'IndexedDB is not available'));
      }
      if (this._dbPromise) return this._dbPromise;
      const promise = new Promise((resolve, reject) => {
        let req;
        try {
          req = this._indexedDB.open(this._dbName, DB_VERSION);
        } catch (err) {
          reject(err);
          return;
        }
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(RECORDS_STORE)) db.createObjectStore(RECORDS_STORE);
          if (!db.objectStoreNames.contains(VERSIONS_STORE)) db.createObjectStore(VERSIONS_STORE);
        };
        req.onsuccess = () => {
          const db = req.result;
          db.onversionchange = () => {
            try { db.close(); } catch (_) { /* ignore */ }
            if (this._dbPromise === promise) this._dbPromise = null;
          };
          resolve(db);
        };
        req.onerror = () => reject(req.error || new Error('IndexedDB open failed'));
      });
      this._dbPromise = promise;
      promise.catch(() => {
        if (this._dbPromise === promise) this._dbPromise = null;
      });
      return promise;
    }

    async _db() {
      return this._open();
    }

    async list() {
      const db = await this._db();
      const records = await runTransaction(db, [RECORDS_STORE], 'readonly', tx =>
        requestPromise(tx.objectStore(RECORDS_STORE).getAll())
      );
      return sortRecords(records || []);
    }

    async get(id) {
      validateId(id);
      const db = await this._db();
      const record = await runTransaction(db, [RECORDS_STORE], 'readonly', tx =>
        requestPromise(tx.objectStore(RECORDS_STORE).get(id))
      );
      return record === undefined ? null : record;
    }

    async put(raw) {
      const prepared = prepareRecord(raw);
      const id = prepared.id;
      const db = await this._db();
      return runTransaction(db, [RECORDS_STORE, VERSIONS_STORE], 'readwrite', async tx => {
        const records = tx.objectStore(RECORDS_STORE);
        const versions = tx.objectStore(VERSIONS_STORE);
        const [existing, storedHistory, allRecords, allVersions] = await Promise.all([
          requestPromise(records.get(id)),
          requestPromise(versions.get(id)),
          requestPromise(records.getAll()),
          requestPromise(versions.getAll())
        ]);

        const history = Array.isArray(storedHistory) ? storedHistory.slice() : [];
        let archive = false;
        if (existing && existing.skill && typeof existing.skill.version === 'string' &&
            existing.skill.version !== prepared.record.skill.version) {
          history.push(existing);
          archive = true;
        }

        let otherRecordsBytes = 0;
        for (const record of (allRecords || [])) {
          if (record && record.skill && record.skill.id === id) continue;
          otherRecordsBytes += jsonBytes(record);
        }
        let historiesBytes = 0;
        for (const entries of (allVersions || [])) historiesBytes += jsonBytes(entries);
        const oldHistoryBytes = storedHistory === undefined ? 0 : jsonBytes(storedHistory);
        const nextHistoryBytes = archive ? jsonBytes(history) : oldHistoryBytes;

        const totalAfter = otherRecordsBytes + prepared.bytes + historiesBytes - oldHistoryBytes + nextHistoryBytes;
        if (totalAfter > this._quotaBytes) {
          throw new SkillStoreError(
            'QUOTA_EXCEEDED',
            `Store quota exceeded: ${totalAfter} > ${this._quotaBytes} bytes`
          );
        }

        await requestPromise(records.put(prepared.record, id));
        if (archive) await requestPromise(versions.put(history, id));
        return prepared.record;
      });
    }

    async remove(id) {
      validateId(id);
      const db = await this._db();
      return runTransaction(db, [RECORDS_STORE, VERSIONS_STORE], 'readwrite', async tx => {
        const records = tx.objectStore(RECORDS_STORE);
        const versions = tx.objectStore(VERSIONS_STORE);
        const [existing] = await Promise.all([
          requestPromise(records.get(id)),
          requestPromise(records.delete(id)),
          requestPromise(versions.delete(id))
        ]);
        return existing !== undefined;
      });
    }

    async rollback(id) {
      validateId(id);
      const db = await this._db();
      return runTransaction(db, [RECORDS_STORE, VERSIONS_STORE], 'readwrite', async tx => {
        const records = tx.objectStore(RECORDS_STORE);
        const versions = tx.objectStore(VERSIONS_STORE);
        const [current, storedHistory] = await Promise.all([
          requestPromise(records.get(id)),
          requestPromise(versions.get(id))
        ]);
        if (current === undefined) {
          throw new SkillStoreError('NOT_FOUND', `Skill record not found: ${id}`);
        }
        const history = Array.isArray(storedHistory) ? storedHistory.slice() : [];
        if (history.length === 0) {
          throw new SkillStoreError('NO_PREVIOUS_VERSION', `No previous version for skill: ${id}`);
        }
        const restored = history.pop();
        await requestPromise(records.put(restored, id));
        if (history.length > 0) await requestPromise(versions.put(history, id));
        else await requestPromise(versions.delete(id));
        return restored;
      });
    }

    async prune(now) {
      const timestamp = now === undefined ? this._now() : now;
      if (!Number.isFinite(timestamp) || timestamp < 0) {
        throw new SkillStoreError('INVALID_TIMESTAMP', 'prune(now) requires a non-negative Unix ms number');
      }
      const db = await this._db();
      return runTransaction(db, [RECORDS_STORE, VERSIONS_STORE], 'readwrite', async tx => {
        const records = tx.objectStore(RECORDS_STORE);
        const versions = tx.objectStore(VERSIONS_STORE);
        const [allRecords, versionKeys, versionValues] = await Promise.all([
          requestPromise(records.getAll()),
          requestPromise(versions.getAllKeys()),
          requestPromise(versions.getAll())
        ]);

        const historyByKey = new Map();
        for (let i = 0; i < (versionKeys || []).length; i++) {
          historyByKey.set(versionKeys[i], (versionValues || [])[i]);
        }

        const stale = [];
        for (const record of (allRecords || [])) {
          if (!record || !record.skill || typeof record.skill.id !== 'string') continue;
          if (record.source !== 'community' || record.pinned === true) continue;
          const last = record.lastUsedAt > 0 ? record.lastUsedAt : record.updatedAt;
          if (typeof last !== 'number' || !Number.isFinite(last) || last < 0) continue;
          if (timestamp - last < this._communityTtlMs) continue;
          stale.push(record);
        }

        let freedBytes = 0;
        const removedIds = [];
        const deletes = [];
        for (const record of stale) {
          const id = record.skill.id;
          removedIds.push(id);
          freedBytes += jsonBytes(record);
          deletes.push(requestPromise(records.delete(id)));
          if (historyByKey.has(id)) {
            freedBytes += jsonBytes(historyByKey.get(id));
            deletes.push(requestPromise(versions.delete(id)));
          }
        }
        if (deletes.length > 0) await Promise.all(deletes);
        // Sort by code units to match list()/export ordering, not locale.
        removedIds.sort((a, b) => compareStrings(a, b));
        return { removedIds, freedBytes };
      });
    }

    async export() {
      const db = await this._db();
      return runTransaction(db, [RECORDS_STORE, VERSIONS_STORE], 'readonly', async tx => {
        const recordsStore = tx.objectStore(RECORDS_STORE);
        const versionsStore = tx.objectStore(VERSIONS_STORE);
        const [records, versionKeys, versionValues] = await Promise.all([
          requestPromise(recordsStore.getAll()),
          requestPromise(versionsStore.getAllKeys()),
          requestPromise(versionsStore.getAll())
        ]);
        const versions = {};
        const entries = [];
        for (let i = 0; i < (versionKeys || []).length; i++) {
          const key = versionKeys[i];
          const history = (versionValues || [])[i];
          if (Array.isArray(history) && history.length > 0) entries.push([key, history]);
        }
        entries.sort((a, b) => compareStrings(String(a[0]), String(b[0])));
        for (const [key, history] of entries) versions[key] = history;
        return {
          schemaVersion: SCHEMA_VERSION,
          exportedAt: this._now(),
          records: sortRecords(records || []),
          versions
        };
      });
    }
  }

  JevSkillStore.SOURCES = SOURCES;
  JevSkillStore.STATUSES = STATUSES;
  JevSkillStore.TYPES = TYPES;
  JevSkillStore.DEFAULT_QUOTA_BYTES = DEFAULT_QUOTA_BYTES;
  JevSkillStore.DEFAULT_COMMUNITY_TTL_MS = DEFAULT_COMMUNITY_TTL_MS;
  JevSkillStore.DB_VERSION = DB_VERSION;
  JevSkillStore.SCHEMA_VERSION = SCHEMA_VERSION;
  JevSkillStore.SkillStoreError = SkillStoreError;
  JevSkillStore.JevSkillStore = JevSkillStore;

  return JevSkillStore;
});
