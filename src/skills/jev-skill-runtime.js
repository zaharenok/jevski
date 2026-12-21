/**
 * Jevski — Skills runtime (skills 6)
 * Loads bundled skills from skills/index.json through the JevSkills contract,
 * merges the JevSkillStore cache, resolves active site/task skills for a page
 * and exposes panel routes. Built-in hints are the only instructions ever
 * projected into model payloads; community/learned/personal records stay
 * withheld unless explicitly reviewed elsewhere. Everything fails open.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.JevSkillRuntime = api;
})(typeof globalThis !== 'undefined' ? globalThis : (typeof self !== 'undefined' ? self : this), function () {
  'use strict';

  const INDEX_PATH = 'skills/index.json';
  const CACHE_TTL_MS = 30 * 1000;
  const FETCH_TIMEOUT_MS = 2000;
  const REMOTE_INDEX_URL_DEFAULT = 'https://raw.githubusercontent.com/zaharenok/jevski/main/skills/index.json';
  const REMOTE_TTL_MS = 24 * 60 * 60 * 1000;
  const REMOTE_MAX_SKILLS = 50;
  const MAX_INDEX_ENTRIES = 200;
  const MAX_SKILLS = 50;
  const SAFE_SKILL_PATH_RE = /^skills\/[a-z0-9-]+\/[a-z0-9-]+\/skill\.json$/;
  const SAFE_ID_RE = /^[a-z0-9-]+$/;
  const SAFE_VERSION_RE = /^\d+\.\d+\.\d+$/;
  const SAFE_CHECK_RE = /^[a-z0-9][a-z0-9._-]{0,63}$/i;
  const SAFE_SELECTOR_KEY_RE = /^[a-zA-Z][a-zA-Z0-9_-]{0,31}$/;
  const SKILL_TYPES = ['core', 'task', 'site', 'personal'];
  const RECORD_SOURCES = ['builtin', 'community', 'learned', 'personal'];
  const RECORD_STATUSES = ['draft', 'learned', 'verified', 'outdated', 'broken'];
  const BLOCKED_STATUSES = new Set(['draft', 'outdated', 'broken']);

  function isPlainObject(v) {
    return !!v && typeof v === 'object' && !Array.isArray(v);
  }
  function asString(v, max = 300) {
    if (typeof v !== 'string') return '';
    return v.trim().slice(0, max);
  }
  function asStringArray(v, maxItems = 50, maxLen = 160) {
    if (!Array.isArray(v)) return [];
    const out = [];
    for (const item of v.slice(0, maxItems)) {
      if (typeof item !== 'string') continue;
      const s = item.trim().slice(0, maxLen);
      if (s) out.push(s);
    }
    return out;
  }
  function finiteNumber(v, fallback = 0) {
    return Number.isFinite(Number(v)) ? Number(v) : fallback;
  }
  function nonNegativeInt(v) {
    const n = Math.floor(Number(v));
    return Number.isFinite(n) && n > 0 ? n : 0;
  }
  function normalizeUrlInfo(url) {
    try {
      const u = new URL(String(url || ''));
      if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
      return {
        url: u.href,
        origin: u.origin,
        host: u.hostname.toLowerCase(),
        pathname: u.pathname || '/'
      };
    } catch { return null; }
  }
  function safeSkillPath(p) {
    return typeof p === 'string' && p.length <= 200 && SAFE_SKILL_PATH_RE.test(p);
  }
  function safeId(id) {
    return typeof id === 'string' && id.length <= 64 && SAFE_ID_RE.test(id);
  }
  function cloneJson(v) {
    return v == null ? v : JSON.parse(JSON.stringify(v));
  }

  // Whitelisted view of a validated skill description: no executable fields,
  // no unknown keys, bounded sizes. Used both for trusted built-ins and for
  // stored records (which are untrusted input).
  function sanitizeSkill(raw) {
    if (!isPlainObject(raw)) return null;
    const id = asString(raw.id, 64);
    const version = asString(raw.version, 32);
    const name = asString(raw.name, 120);
    const type = asString(raw.type, 16);
    if (!safeId(id) || !SAFE_VERSION_RE.test(version) || !name || !SKILL_TYPES.includes(type)) return null;
    if (raw.schemaVersion !== 1) return null;
    const domains = asStringArray(raw.domains, 30, 120).map(d => d.toLowerCase());
    const paths = asStringArray(raw.paths, 30, 160);
    if (type === 'site' && domains.length === 0) return null;
    if (type === 'site' && paths.some(p => !p.startsWith('/'))) return null;
    const selectors = {};
    if (raw.selectors !== undefined) {
      if (!isPlainObject(raw.selectors)) return null;
      for (const [k, v] of Object.entries(raw.selectors).slice(0, 20)) {
        if (!SAFE_SELECTOR_KEY_RE.test(k) || typeof v !== 'string') return null;
        const val = v.trim().slice(0, 120);
        if (!val || /[\u0000-\u001f\u007f]/.test(val)) return null;
        selectors[k] = val;
      }
    }
    const requires = asStringArray(raw.requires, 20, 64);
    if (requires.some(r => !safeId(r))) return null;
    return {
      schemaVersion: 1,
      id,
      version,
      name,
      type,
      domains,
      paths,
      keywords: asStringArray(raw.keywords, 40, 80).map(k => k.toLowerCase()),
      requires,
      hints: asStringArray(raw.hints, 20, 300),
      selectors,
      checks: asStringArray(raw.checks, 20, 64).filter(c => SAFE_CHECK_RE.test(c))
    };
  }

  function cloneRecord(rec) {
    if (!isPlainObject(rec) || !isPlainObject(rec.skill)) return null;
    const skill = sanitizeSkill(rec.skill);
    if (!skill) return null;
    const source = RECORD_SOURCES.includes(rec.source) ? rec.source : 'community';
    return {
      skill,
      source,
      status: RECORD_STATUSES.includes(rec.status) ? rec.status : 'draft',
      enabled: rec.enabled === true,
      pinned: rec.pinned === true,
      updatedAt: finiteNumber(rec.updatedAt, 0),
      lastUsedAt: finiteNumber(rec.lastUsedAt, 0),
      successes: nonNegativeInt(rec.successes),
      failures: nonNegativeInt(rec.failures),
      checksum: asString(rec.checksum, 128),
      license: asString(rec.license, 120),
      sourceUrl: asString(rec.sourceUrl, 300)
    };
  }

  function classifyTask(goal) {
    const g = String(goal || '').toLowerCase();
    if (!g.trim()) return null;
    if (/нарису|рисуй|\bdraw\b|\bpaint\b|\bsketch\b|очк|\bglasses\b|лицо|\bface\b|эллипс|\bellipse\b|прямоугольник|\brectangle\b|диаграмм|\bdiagram\b/i.test(g)) {
      return 'drawing';
    }
    if (/(сравн\w*\s+цен|price\s*compar|cheapest|дешев)/i.test(g)) return 'price-comparison';
    if (/(купи|купить|заказ|оформ|\bbuy\b|\border\b|checkout|корзин|\bcart\b)/i.test(g)) return 'shopping';
    if (/(заполн|\bform\b|анкет|\bsubmit\b|регистр)/i.test(g)) return 'form-filling';
    if (/(собери|спарси|\bextract\b|\bscrape\b|вытащи|\bcollect\b)/i.test(g)) return 'data-extraction';
    if (/(найди|\bsearch\b|\bresearch\b|исслед|сравни|\bcompare\b)/i.test(g)) return 'research';
    return null;
  }

  function recordUsable(rec) {
    if (!rec || !rec.skill || !safeId(rec.skill.id)) return false;
    if (rec.enabled === false) return false;
    if (BLOCKED_STATUSES.has(rec.status)) return false;
    return true;
  }

  function siteMatches(skill, info) {
    if (skill.type !== 'site') return true;
    const host = String(info.host || '').replace(/^www\./, '');
    const domains = Array.isArray(skill.domains) ? skill.domains : [];
    const domainOk = domains.some(d => {
      const dom = String(d || '').toLowerCase().replace(/^www\./, '');
      return dom && (host === dom || host.endsWith('.' + dom));
    });
    if (!domainOk) return false;
    const paths = Array.isArray(skill.paths) ? skill.paths : [];
    if (!paths.length) return true;
    const path = info.pathname || '/';
    return paths.some(p => {
      if (typeof p !== 'string' || !p.startsWith('/')) return false;
      const base = p.length > 1 && p.endsWith('/') ? p.slice(0, -1) : p;
      if (base === '/') return true;
      return path === base || path.startsWith(base + '/');
    });
  }

  function orderWithDependencies(candidates) {
    const byId = new Map(candidates.map(r => [r.skill.id, r]));
    const state = new Map(); // id -> 'visiting' | 'valid' | 'invalid'
    function check(id) {
      const st = state.get(id);
      if (st === 'visiting') return false;
      if (st === 'valid') return true;
      if (st === 'invalid') return false;
      const rec = byId.get(id);
      if (!rec) { state.set(id, 'invalid'); return false; }
      state.set(id, 'visiting');
      const requires = Array.isArray(rec.skill.requires) ? rec.skill.requires : [];
      for (const req of requires) {
        if (!byId.has(req) || !check(req)) {
          state.set(id, 'invalid');
          return false;
        }
      }
      state.set(id, 'valid');
      return true;
    }
    for (const rec of candidates) check(rec.skill.id);
    const ordered = [];
    const done = new Set();
    function append(id) {
      if (done.has(id)) return;
      const rec = byId.get(id);
      if (!rec || state.get(id) !== 'valid') return;
      const requires = Array.isArray(rec.skill.requires) ? rec.skill.requires : [];
      for (const req of requires) append(req);
      if (!done.has(id)) { done.add(id); ordered.push(rec); }
    }
    for (const rec of candidates) append(rec.skill.id);
    return ordered;
  }

  function projectModel(ordered, trustedById) {
    const ids = [];
    const hints = [];
    const selectors = {};
    const checks = [];
    const seenHints = new Set();
    const seenChecks = new Set();
    const skills = [];
    for (const rec of ordered) {
      if (rec.source !== 'builtin') continue; // external/learned/personal never auto-passed
      const bundled = trustedById.get(rec.skill.id);
      if (!bundled) continue;
      if (rec.enabled === false || BLOCKED_STATUSES.has(rec.status)) continue;
      const skill = bundled;
      const skillHints = asStringArray(skill.hints, 20, 300);
      const skillSelectors = {};
      for (const [k, v] of Object.entries(skill.selectors || {}).slice(0, 20)) {
        if (!SAFE_SELECTOR_KEY_RE.test(k) || typeof v !== 'string') continue;
        const val = v.trim().slice(0, 120);
        if (!val || /[\u0000-\u001f\u007f]/.test(val)) continue;
        skillSelectors[k] = val;
        if (!(k in selectors)) selectors[k] = val;
      }
      const skillChecks = asStringArray(skill.checks, 20, 64).filter(c => SAFE_CHECK_RE.test(c));
      ids.push(skill.id);
      for (const h of skillHints) {
        if (!seenHints.has(h)) { seenHints.add(h); hints.push(h); }
      }
      for (const c of skillChecks) {
        if (!seenChecks.has(c)) { seenChecks.add(c); checks.push(c); }
      }
      skills.push({
        id: skill.id,
        type: skill.type,
        version: skill.version,
        hints: skillHints,
        ...(Object.keys(skillSelectors).length ? { selectors: skillSelectors } : {}),
        ...(skillChecks.length ? { checks: skillChecks } : {})
      });
    }
    return { ids, hints, selectors, checks, skills };
  }

  function summarizeContext(ctx) {
    if (!ctx) return { active: [], applied: [], withheld: [], cache: 'none', checks: [], fallback: 'none', excalidraw: false };
    const active = Array.isArray(ctx.activeIds) ? ctx.activeIds.slice() : [];
    const applied = ctx.model && Array.isArray(ctx.model.ids) ? ctx.model.ids.slice() : [];
    return {
      active,
      applied,
      withheld: active.filter(id => !applied.includes(id)),
      cache: ctx.cache || 'none',
      checks: ctx.model && Array.isArray(ctx.model.checks) ? ctx.model.checks.slice() : [],
      fallback: ctx.fallback || null,
      excalidraw: !!(ctx.excalidraw && ctx.excalidraw.isExcalidraw)
    };
  }

  function emptyContext(url, goal, reason) {
    return {
      url: url || '',
      host: '',
      pathname: '/',
      taskId: classifyTask(goal),
      activeIds: [],
      applied: [],
      model: { ids: [], hints: [], selectors: {}, checks: [], skills: [] },
      hints: [],
      selectors: {},
      checks: [],
      excalidraw: { isExcalidraw: false },
      cache: 'none',
      fallback: reason || 'empty'
    };
  }

  function createRuntime(options = {}) {
    let storeInstance = null;
    let initPromise = null;
    let initError = null;
    let builtinsLoaded = false;
    let builtins = [];
    let trustedById = new Map();
    let builtinErrors = [];
    let storeRecords = [];
    let storeError = null;
    let remoteRecords = [];
    let remoteState = 'idle'; // idle | fresh | ok | failed | off | cached
    let remoteFetchedAt = 0;
    let remoteErrors = [];
    let recordsGeneration = 0;
    let contextCache = new Map();
    let lastGoodByKey = new Map();
    let cacheHits = 0;
    let cacheMisses = 0;

    function now() {
      return typeof options.now === 'function' ? options.now() : Date.now();
    }

    function modules() {
      if (typeof options.getModules === 'function') return options.getModules() || {};
      if (options.modules) return options.modules;
      const g = options.global || (typeof globalThis !== 'undefined' ? globalThis : {});
      return {
        JevSkills: g.JevSkills,
        JevSkillStore: g.JevSkillStore,
        JevSkillImport: g.JevSkillImport,
        JevSkillLearning: g.JevSkillLearning
      };
    }

    function coreAvailable() {
      const m = modules();
      const core = m && m.JevSkills;
      return !!(core && typeof core.validate === 'function' &&
        typeof core.resolve === 'function' && typeof core.createRecord === 'function');
    }

    function getStore() {
      if (options.store) return options.store;
      if (storeInstance) return storeInstance;
      const m = modules();
      const S = m && m.JevSkillStore;
      if (!S) return null;
      try {
        if (S.instance) storeInstance = S.instance;
        else if (typeof S.create === 'function') storeInstance = S.create();
        else if (typeof S === 'function') storeInstance = new S();
        else if (typeof S.list === 'function') storeInstance = S;
      } catch (err) {
        storeError = err && err.message ? err.message : String(err);
        storeInstance = null;
      }
      return storeInstance;
    }

    function resolveUrl(path) {
      if (/^https?:\/\//i.test(String(path))) return path; // absolute remote URLs pass through
      if (typeof options.resolveUrl === 'function') return options.resolveUrl(path);
      if (typeof chrome !== 'undefined' && chrome && chrome.runtime && typeof chrome.runtime.getURL === 'function') {
        try { return chrome.runtime.getURL(path); } catch {}
      }
      if (options.baseUrl) return String(options.baseUrl).replace(/\/?$/, '/') + String(path).replace(/^\/+/, '');
      return path;
    }

    function withTimeout(promise) {
      const ms = Number(options.fetchTimeoutMs) > 0 ? Number(options.fetchTimeoutMs) : FETCH_TIMEOUT_MS;
      if (!Number.isFinite(ms)) return promise;
      return new Promise((resolve, reject) => {
        let done = false;
        const timer = setTimeout(() => {
          if (done) return;
          done = true;
          reject(new Error('skill fetch timeout'));
        }, ms);
        Promise.resolve(promise).then(v => {
          if (done) return;
          done = true;
          clearTimeout(timer);
          resolve(v);
        }, e => {
          if (done) return;
          done = true;
          clearTimeout(timer);
          reject(e);
        });
      });
    }

    async function fetchJson(path) {
      const url = resolveUrl(path);
      if (typeof options.fetchJson === 'function') {
        const raw = await withTimeout(Promise.resolve().then(() => options.fetchJson(url, path)));
        if (typeof raw === 'string') return JSON.parse(raw);
        return raw;
      }
      const f = options.fetch || (typeof fetch === 'function' ? fetch : null);
      if (!f) throw new Error('fetch unavailable');
      const res = await withTimeout(Promise.resolve().then(() => f(url)));
      if (!res) throw new Error('empty response');
      if (res.ok === false) throw new Error('HTTP ' + (res.status || 'error'));
      if (typeof res.json === 'function') return withTimeout(res.json());
      if (typeof res === 'string') return JSON.parse(res);
      return res;
    }

    async function loadBuiltins() {
      const m = modules();
      const core = m.JevSkills;
      let raw;
      try {
        raw = await fetchJson(INDEX_PATH);
      } catch (err) {
        builtinErrors.push('index: ' + (err && err.message ? err.message : String(err)));
        return;
      }
      if (!isPlainObject(raw) || !Array.isArray(raw.skills)) {
        builtinErrors.push('index: expected {"skills":[...]}');
        return;
      }
      const paths = [];
      const seenPath = new Set();
      for (const p of raw.skills.slice(0, MAX_INDEX_ENTRIES)) {
        if (!safeSkillPath(p) || seenPath.has(p)) {
          builtinErrors.push('index: rejected path');
          continue;
        }
        seenPath.add(p);
        paths.push(p);
      }
      const results = await Promise.all(paths.map(async p => {
        try {
          const skill = await fetchJson(p);
          const verdict = core.validate(skill);
          if (!verdict || verdict.ok !== true) {
            return { error: p + ': invalid skill' };
          }
          const rec = core.createRecord(skill, 'builtin');
          if (!rec || !rec.skill || !safeId(rec.skill.id)) {
            return { error: p + ': createRecord failed' };
          }
          const skillSafe = sanitizeSkill(skill);
          if (!skillSafe) return { error: p + ': skill rejected by runtime schema' };
          return { record: rec, skill: skillSafe };
        } catch (err) {
          return { error: p + ': ' + (err && err.message ? err.message : String(err)) };
        }
      }));
      const nextBuiltins = [];
      const nextTrusted = new Map();
      const seenIds = new Set();
      for (let i = 0; i < results.length; i++) {
        const item = results[i];
        if (item.error) { builtinErrors.push(item.error); continue; }
        const recSafe = cloneRecord(item.record);
        if (!recSafe || !item.skill) { builtinErrors.push('builtin record rejected'); continue; }
        const id = item.skill.id;
        if (seenIds.has(id)) { builtinErrors.push('duplicate builtin id: ' + id); continue; }
        seenIds.add(id);
        const trustRec = {
          ...recSafe,
          skill: item.skill,
          source: 'builtin',
          status: recSafe.status === 'draft' ? 'verified' : recSafe.status,
          enabled: item.record.enabled !== false,
          pinned: recSafe.pinned === true
        };
        nextBuiltins.push(trustRec);
        nextTrusted.set(id, item.skill);
      }
      builtins = nextBuiltins;
      trustedById = nextTrusted;
      builtinsLoaded = true;
    }

    function normalizeStoredRecord(raw) {
      if (!isPlainObject(raw) || !isPlainObject(raw.skill)) return null;
      const m = modules();
      const core = m.JevSkills;
      if (core && typeof core.validate === 'function') {
        let verdict;
        try { verdict = core.validate(raw.skill); } catch { return null; }
        if (!verdict || verdict.ok !== true) return null;
      }
      const rec = cloneRecord(raw);
      if (!rec) return null;
      return rec;
    }

    function mergeRecords() {
      const map = new Map();
      for (const rec of builtins) map.set(rec.skill.id, cloneRecord(rec));
      for (const stored of storeRecords) {
        const id = stored.skill.id;
        const existing = map.get(id);
        if (existing && existing.source === 'builtin') {
          if (stored.source !== "builtin") continue;
          // Stored record for a built-in id may only carry user controls/status;
          // bundled skill content stays authoritative (no injected instructions).
          if (stored.enabled === false) existing.enabled = false;
          else existing.enabled = true;
          existing.pinned = stored.pinned === true;
          if (RECORD_STATUSES.includes(stored.status) && stored.status !== 'draft' && stored.status !== 'learned') {
            existing.status = stored.status;
          }
          if (stored.updatedAt > existing.updatedAt) existing.updatedAt = stored.updatedAt;
          if (stored.lastUsedAt > existing.lastUsedAt) existing.lastUsedAt = stored.lastUsedAt;
          existing.successes = stored.successes;
          existing.failures = stored.failures;
          continue;
        }
        const rec = cloneRecord(stored);
        if (!rec) continue;
        if (rec.source === 'builtin') rec.source = 'community'; // store cannot mint built-ins
        map.set(id, rec);
      }
      // Remote catalog: override a BUNDLED skill only on a strictly higher
      // semver; user toggles (enabled/pinned) carry over. User/community
      // records in the store always win over remote.
      for (const rem of remoteRecords) {
        const id = rem.skill.id;
        const existing = map.get(id);
        if (!existing) {
          const rec = cloneRecord(rem);
          if (rec) { if (rec.source === 'builtin') rec.source = 'community'; map.set(id, rec); }
          continue;
        }
        if (existing.source !== 'builtin') continue;
        if (!semverGreater(rem.skill.version, existing.skill.version)) continue;
        const rec = cloneRecord(rem);
        if (!rec) continue;
        rec.source = 'community';
        rec.enabled = existing.enabled;
        rec.pinned = existing.pinned;
        rec.updatedAt = Math.max(rec.updatedAt, existing.updatedAt);
        map.set(id, rec);
      }
      return [...map.values()];
    }

    async function refreshStore() {
      const store = getStore();
      if (!store || typeof store.list !== 'function') {
        storeRecords = [];
        return;
      }
      try {
        const list = await store.list();
        const next = [];
        let rejected = false;
        if (!Array.isArray(list)) throw new Error('store list did not return an array');
        for (const raw of list.slice(0, 500)) {
          const rec = normalizeStoredRecord(raw);
          if (rec) next.push(rec);
          else rejected = true;
        }
        storeRecords = next;
        storeError = rejected ? 'rejected invalid stored record' : null;
      } catch (err) {
        storeError = err && err.message ? err.message : String(err);
        // Keep the last working store snapshot when the store is temporarily
        // unavailable; built-ins remain authoritative and available.
      }
      recordsGeneration++;
      invalidateCache();
    }

    async function init() {
      if (initPromise) return initPromise;
      initError = null;
      initPromise = (async () => {
        if (!coreAvailable()) {
          initError = 'core-unavailable';
          return;
        }
        try {
          if (!builtinsLoaded) await loadBuiltins();
          try {
            const store = getStore();
            if (store && typeof store.prune === 'function') await store.prune(now());
          } catch (err) {
            storeError = err && err.message ? err.message : String(err);
          }
          await refreshStore();
          await loadRemoteCache();
        } catch (err) {
          initError = err && err.message ? err.message : String(err);
        }
      })().finally(() => {
        if (initError === 'core-unavailable') initPromise = null;
      });
      return initPromise;
    }

    function invalidateCache() {
      contextCache = new Map();
      lastGoodByKey = new Map();
    }

    function cloneContext(ctx) {
      return cloneJson(ctx);
    }

    function buildExcalidrawInfo(info, ordered, model) {
      const isExcalidraw = info && (info.host === 'excalidraw.com' || info.host.endsWith('.excalidraw.com'));
      if (!isExcalidraw) return { isExcalidraw: false };
      const site = ordered.find(r => r.skill.type === 'site' && siteMatches(r.skill, info));
      const taskIds = ordered.filter(r => r.skill.type === 'task').map(r => r.skill.id);
      return {
        isExcalidraw: true,
        siteId: site ? site.skill.id : null,
        taskIds,
        canvasSelector: model && model.selectors && typeof model.selectors.canvas === 'string' ? model.selectors.canvas : null
      };
    }

    async function contextFor(request = {}) {
      const url = typeof request === 'string' ? request : (request && request.url);
      const goal = request && typeof request === 'object' && request.goal != null ? String(request.goal) : '';
      const info = normalizeUrlInfo(url);
      if (!info) return emptyContext(url || '', goal, 'unsupported-url');
      const requestedTask = request && typeof request === 'object' && safeId(request.taskId) ? request.taskId : null;
      const taskId = requestedTask || classifyTask(goal);
      const baseKey = `${info.origin}${info.pathname}|${taskId || ''}|${goal.slice(0, 200)}|`;
      const useCache = !(request && typeof request === 'object' && request.useCache === false);
      try {
        await init();
        if (initError) {
          const fallbackKey = info.origin + info.pathname;
          const lastGood = lastGoodByKey.get(fallbackKey);
          if (lastGood) return cloneContext({ ...lastGood, cache: 'last-good', fallback: initError });
          return emptyContext(info.url, goal, initError);
        }
        if (!coreAvailable()) return emptyContext(info.url, goal, 'core-unavailable');
        const cacheKey = baseKey + recordsGeneration;
        if (useCache) {
          const hit = contextCache.get(cacheKey);
          if (hit && now() - hit.at <= CACHE_TTL_MS) {
            cacheHits++;
            return cloneContext({ ...hit.context, cache: 'hit' });
          }
        }
        cacheMisses++;
        const m = modules();
        const core = m.JevSkills;
        const records = mergeRecords();
        const eligible = records.filter(recordUsable);
        const eligibleById = new Map(eligible.map(r => [r.skill.id, r]));
        let resolvedRaw;
        try {
          resolvedRaw = await Promise.resolve(core.resolve(eligible, { url: info.url, goal, ...(taskId ? { taskId } : {}) }));
        } catch (err) {
          throw err;
        }
        if (!Array.isArray(resolvedRaw)) resolvedRaw = [];
        const candidates = [];
        const seen = new Set();
        for (const item of resolvedRaw.slice(0, MAX_SKILLS)) {
          const rawId = item && typeof item === 'object'
            ? (item.skill && typeof item.skill.id === 'string' ? item.skill.id : item.id)
            : (typeof item === 'string' ? item : null);
          if (!rawId || seen.has(rawId)) continue;
          const rec = eligibleById.get(rawId);
          if (!rec) continue;
          if (rec.skill.type === 'site' && !siteMatches(rec.skill, info)) continue;
          seen.add(rawId);
          candidates.push(rec);
        }
        const ordered = orderWithDependencies(candidates);
        const model = projectModel(ordered, trustedById);
        const context = {
          url: info.url,
          host: info.host,
          pathname: info.pathname,
          taskId: taskId || null,
          activeIds: ordered.map(r => r.skill.id),
          applied: ordered.map(r => ({
            id: r.skill.id,
            type: r.skill.type,
            source: r.source,
            status: r.status
          })),
          model,
          hints: model.hints,
          selectors: model.selectors,
          checks: model.checks,
          excalidraw: buildExcalidrawInfo(info, ordered, model),
          cache: 'fresh',
          fallback: null
        };
        if (contextCache.size >= 100) {
          const firstKey = contextCache.keys().next().value;
          if (firstKey !== undefined) contextCache.delete(firstKey);
        }
        contextCache.set(cacheKey, { at: now(), context });
        const lastGoodKey = info.origin + info.pathname;
        lastGoodByKey.set(lastGoodKey, context);
        return cloneContext(context);
      } catch (err) {
        const fallbackKey = info.origin + info.pathname;
        const lastGood = lastGoodByKey.get(fallbackKey);
        if (lastGood) return cloneContext({ ...lastGood, cache: 'last-good', fallback: 'resolve-failed' });
        return emptyContext(info.url, goal, 'resolve-failed');
      }
    }

    function upsertStoreRecord(records, next, builtinIds) {
      const out = [];
      let replaced = false;
      for (const rec of records) {
        if (rec.skill.id === next.skill.id) {
          out.push(cloneRecord(next));
          replaced = true;
        } else {
          out.push(rec);
        }
      }
      if (!replaced) out.push(cloneRecord(next));
      return out;
    }

    async function panelRequest(message, context = {}) {
      const type = message && message.type;
      if (type === 'SKILLS_LIST') {
        await init();
        if (initError === 'core-unavailable' || !coreAvailable()) {
          return {
            success: false,
            error: 'core-unavailable',
            records: [],
            activeIds: [],
            context: summarizeContext(emptyContext('', '', 'core-unavailable'))
          };
        }
        const records = mergeRecords();
        const url = context.url || message.url || '';
        const goal = context.goal != null ? String(context.goal) : (message.goal != null ? String(message.goal) : '');
        const info = normalizeUrlInfo(url);
        const activeCtx = info ? await contextFor({ url: info.url, goal }) : emptyContext(url, goal, 'no-url');
        return {
          success: true,
          records: records.map(cloneRecord).filter(Boolean),
          activeIds: activeCtx.activeIds.slice(),
          context: summarizeContext(activeCtx)
        };
      }

      const id = message && typeof message.id === 'string' ? message.id : '';
      if (!safeId(id)) return { success: false, error: 'invalid skill id' };
      await init();
      if (initError === 'core-unavailable' || !coreAvailable()) return { success: false, error: 'core-unavailable' };

      if (type === 'SKILLS_SET') {
        const hasEnabled = Object.prototype.hasOwnProperty.call(message, 'enabled') && message.enabled !== undefined;
        const hasPinned = Object.prototype.hasOwnProperty.call(message, 'pinned') && message.pinned !== undefined;
        if (!hasEnabled && !hasPinned) return { success: false, error: 'enabled or pinned boolean required' };
        if ((hasEnabled && typeof message.enabled !== 'boolean') ||
            (hasPinned && typeof message.pinned !== 'boolean')) {
          return { success: false, error: 'enabled/pinned must be boolean' };
        }
        const records = mergeRecords();
        const target = records.find(r => r.skill.id === id);
        if (!target) return { success: false, error: 'skill not found' };
        const store = getStore();
        if (!store || typeof store.put !== 'function') return { success: false, error: storeError || 'skill store unavailable' };
        const next = {
          ...cloneRecord(target),
          ...(hasEnabled ? { enabled: message.enabled } : {}),
          ...(hasPinned ? { pinned: message.pinned } : {}),
          updatedAt: now()
        };
        try {
          await store.put(cloneRecord(next));
        } catch (err) {
          return { success: false, error: err && err.message ? err.message : String(err) };
        }
        storeRecords = upsertStoreRecord(storeRecords, next, new Set(builtins.map(r => r.skill.id)));
        recordsGeneration++;
        invalidateCache();
        return { success: true };
      }

      if (type === 'SKILLS_REMOVE') {
        const records = mergeRecords();
        const target = records.find(r => r.skill.id === id);
        if (!target) return { success: false, error: 'skill not found' };
        if (target.source === 'builtin' || builtins.some(r => r.skill.id === id)) {
          return { success: false, error: 'builtin skills cannot be removed; disable instead' };
        }
        const store = getStore();
        if (!store || typeof store.remove !== 'function') return { success: false, error: storeError || 'skill store unavailable' };
        try {
          await store.remove(id);
        } catch (err) {
          return { success: false, error: err && err.message ? err.message : String(err) };
        }
        storeRecords = storeRecords.filter(r => r.skill.id !== id);
        recordsGeneration++;
        invalidateCache();
        return { success: true };
      }

      if (type === 'SKILLS_ROLLBACK') {
        const store = getStore();
        if (!store || typeof store.rollback !== 'function') return { success: false, error: storeError || 'skill store unavailable' };
        try {
          const res = await store.rollback(id);
          if (res === false || (res && typeof res === 'object' && (res.ok === false || res.success === false))) {
            return { success: false, error: (res && res.error) || 'rollback failed' };
          }
        } catch (err) {
          return { success: false, error: err && err.message ? err.message : String(err) };
        }
        await refreshStore();
        return { success: true };
      }

      return { success: false, error: 'unknown skills request: ' + String(type || '') };
    }

    async function status() {
      await init();
      return {
        available: coreAvailable() && !initError,
        initError: initError || null,
        builtinCount: builtins.length,
        builtinErrors: builtinErrors.slice(0, 10),
        storedCount: storeRecords.length,
        storeError: storeError || null,
        remote: {
          state: remoteState,
          count: remoteRecords.length,
          fetchedAt: remoteFetchedAt || null,
          errors: remoteErrors.slice(0, 5)
        },
        generation: recordsGeneration,
        cache: {
          size: contextCache.size,
          hits: cacheHits,
          misses: cacheMisses,
          ttlMs: CACHE_TTL_MS,
          lastGood: lastGoodByKey.size
        }
      };
    }

    // ── Remote catalog (v0.2.106, hybrid) ──
    // GitHub raw index is the update channel; the BUNDLED catalog stays the
    // always-present base. Remote records override a bundled skill only on a
    // strictly higher semver; user toggles (enabled/pinned) survive. Fetch
    // failures keep the last good cache — runs never block on the network.
    function remoteAdapter() {
      return typeof options.remoteCache === 'object' && options.remoteCache ? options.remoteCache : null;
    }
    function semverGreater(a, b) {
      const pa = String(a || '').split('.'), pb = String(b || '').split('.');
      if (pa.length !== 3 || pb.length !== 3) return false;
      for (let i = 0; i < 3; i++) {
        const x = parseInt(pa[i], 10), y = parseInt(pb[i], 10);
        if (!Number.isFinite(x) || !Number.isFinite(y)) return false;
        if (x !== y) return x > y;
      }
      return false;
    }
    async function loadRemoteCache() {
      const adapter = remoteAdapter();
      if (!adapter || typeof adapter.load !== 'function') return;
      try {
        const cached = await adapter.load();
        if (!cached || typeof cached !== 'object') return;
        remoteFetchedAt = Number(cached.fetchedAt) || 0;
        const list = Array.isArray(cached.records) ? cached.records : [];
        const next = [];
        for (const raw of list.slice(0, REMOTE_MAX_SKILLS)) {
          const rec = normalizeStoredRecord(raw);
          if (rec) next.push(rec);
        }
        remoteRecords = next;
        if (remoteRecords.length) {
          remoteState = 'cached';
          recordsGeneration++;
          invalidateCache();
        }
      } catch { /* cache is an optimization — ignore */ }
    }
    async function refreshRemoteSkills(force = false) {
      const adapter = remoteAdapter();
      if (!adapter || typeof adapter.save !== 'function') {
        remoteState = 'off';
        return { skipped: 'no-adapter' };
      }
      if (!force && remoteFetchedAt && now() - remoteFetchedAt < REMOTE_TTL_MS) {
        remoteState = 'fresh';
        return { skipped: 'ttl', fetchedAt: remoteFetchedAt };
      }
      const indexUrl = String(options.remoteIndexUrl || REMOTE_INDEX_URL_DEFAULT);
      // Index paths are repo-root relative ("skills/sites/…/skill.json") while
      // the index itself lives under skills/ — strip that segment so
      // base + path doesn't double the "skills/" directory (all 404s).
      const base = indexUrl.replace(/skills\/index\.json(?:[?#].*)?$/i, '');
      remoteErrors = [];
      try {
        const rawIndex = await fetchJson(indexUrl);
        if (!isPlainObject(rawIndex) || !Array.isArray(rawIndex.skills)) {
          throw new Error('index: expected {"skills":[...]}');
        }
        const paths = rawIndex.skills
          .filter(p => safeSkillPath(p))
          .slice(0, REMOTE_MAX_SKILLS);
        const m = modules();
        const core = m.JevSkills;
        const results = await Promise.all(paths.map(async p => {
          try {
            const skill = await fetchJson(base + p);
            const verdict = core.validate(skill);
            if (!verdict || verdict.ok !== true) return null;
            const rec = core.createRecord(skill, 'community');
            if (!rec || !rec.skill || !safeId(rec.skill.id)) return null;
            const skillSafe = sanitizeSkill(skill);
            if (!skillSafe) return null;
            return {
              ...cloneRecord(rec),
              skill: skillSafe,
              source: 'community',
              status: 'verified',
              enabled: true,
              updatedAt: now()
            };
          } catch (err) {
            remoteErrors.push(p + ': ' + (err && err.message ? err.message : String(err)));
            return null;
          }
        }));
        remoteRecords = results.filter(Boolean);
        remoteFetchedAt = now();
        remoteState = 'ok';
        try {
          await adapter.save({ fetchedAt: remoteFetchedAt, records: remoteRecords });
        } catch (err) {
          remoteErrors.push('cache save: ' + (err && err.message ? err.message : String(err)));
        }
        recordsGeneration++;
        invalidateCache();
        return { ok: true, count: remoteRecords.length, errors: remoteErrors.length };
      } catch (err) {
        remoteState = 'failed';
        remoteErrors.push('index: ' + (err && err.message ? err.message : String(err)));
        return { ok: false, error: remoteErrors[0] || 'remote fetch failed' };
      }
    }

    return {
      init,
      contextFor,
      panelRequest,
      status,
      refreshRemoteSkills,
      loadRemoteCache,
      classifyTask,
      invalidateCache,
      summarizeContext,
      emptyContext,
      _internal: {
        mergeRecords,
        sanitizeSkill,
        modules,
        coreAvailable
      }
    };
  }

  return {
    INDEX_PATH,
    CACHE_TTL_MS,
    classifyTask,
    sanitizeSkill,
    summarizeContext,
    emptyContext,
    createRuntime
  };
});
