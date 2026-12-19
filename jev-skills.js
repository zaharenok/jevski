/**
 * Jevski — Skills contract (P0)
 * Pure, deterministic validation, trusted record construction, and safe
 * selection of task/site skills. No browser APIs, no network, no eval:
 * unit-testable in Node and loaded in the service worker via importScripts.
 *
 * Untrusted skill JSON is validated against a closed schema (unknown fields,
 * including any executable-command fields, are errors). Record trust metadata
 * is assigned by createRecord, never copied from skill JSON. Built-in records
 * cannot be shadowed by another source with the same id.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.JevSkills = api;
})(typeof globalThis !== 'undefined' ? globalThis : (typeof self !== 'undefined' ? self : this), function () {
  'use strict';

  const SCHEMA_VERSION = 1;
  const TYPES = Object.freeze(['core', 'task', 'site', 'personal']);
  const SOURCES = Object.freeze(['builtin', 'community', 'learned', 'personal']);
  const STATUSES = Object.freeze(['draft', 'learned', 'verified', 'outdated', 'broken']);
  // Unconfirmed drafts and failed/outdated records never take part in a run.
  const SELECTABLE_STATUSES = new Set(['learned', 'verified']);
  const ALLOWED_FIELDS = Object.freeze([
    'schemaVersion', 'id', 'version', 'name', 'type', 'domains',
    'paths', 'keywords', 'requires', 'hints', 'selectors', 'checks'
  ]);
  const ALLOWED_FIELD_SET = new Set(ALLOWED_FIELDS);
  const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

  const LIMITS = Object.freeze({
    idLength: 64,
    nameLength: 120,
    versionLength: 20,
    domainLength: 253,
    pathLength: 256,
    keywordLength: 64,
    keywordCount: 100,
    hintLength: 500,
    hintCount: 32,
    selectorKeyLength: 64,
    selectorValueLength: 500,
    selectorCount: 100,
    checkCount: 32,
    requireCount: 32,
    domainCount: 32,
    pathCount: 32
  });

  const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
  const VERSION_RE = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
  const DOMAIN_LABEL_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
  const DOMAIN_TLD_RE = /^(?:[a-z]{2,63}|xn--[a-z0-9-]{1,59})$/;
  const CHECK_RE = /^[a-z][a-z0-9]*(?:[-_][a-z0-9]+)*$/;
  const CONTROL_RE = /[\u0000-\u001f\u007f]/;

  // Object identity of built-in records produced by createRecord. Used only
  // to resolve conflicting duplicate built-in claims; persisted/unbranded
  // records are still accepted when unambiguous.
  const BRANDED_BUILTINS = new WeakSet();

  function isPlainObject(value) {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
    const proto = Object.getPrototypeOf(value);
    return proto === Object.prototype || proto === null;
  }

  function ownKeys(value) {
    return Reflect.ownKeys(value);
  }

  function hasField(value, key) {
    return Object.prototype.hasOwnProperty.call(value, key);
  }

  function isSlug(value, maxLength) {
    return typeof value === 'string' && value.length > 0 &&
      value.length <= (maxLength || LIMITS.idLength) && SLUG_RE.test(value);
  }

  function isDomain(value) {
    if (typeof value !== 'string' || value.length === 0 || value.length > LIMITS.domainLength) return false;
    if (value !== value.toLowerCase()) return false;
    if (!/^[a-z0-9.-]+$/.test(value)) return false;
    const labels = value.split('.');
    if (labels.length < 2) return false;
    for (const label of labels) {
      if (!DOMAIN_LABEL_RE.test(label)) return false;
    }
    return DOMAIN_TLD_RE.test(labels[labels.length - 1]);
  }

  function isPathPrefix(value) {
    if (typeof value !== 'string' || value.length === 0 || value.length > LIMITS.pathLength) return false;
    if (value[0] !== '/') return false;
    if (/[\s?#\\]/.test(value)) return false;
    if (CONTROL_RE.test(value)) return false;
    const segments = value.split('/');
    for (const segment of segments) {
      if (segment === '.' || segment === '..') return false;
    }
    return true;
  }

  function pushStringArray(errors, skill, field, opts) {
    const value = skill[field];
    if (!Array.isArray(value)) {
      errors.push(field + ' must be an array');
      return;
    }
    if (value.length > opts.maxCount) {
      errors.push(field + ' must contain at most ' + opts.maxCount + ' items');
      return;
    }
    value.forEach((item, index) => {
      if (typeof item !== 'string') {
        errors.push(field + '[' + index + '] must be a string');
        return;
      }
      if (item.trim().length === 0) {
        errors.push(field + '[' + index + '] must not be empty');
        return;
      }
      if (item.length > opts.maxLength) {
        errors.push(field + '[' + index + '] must be at most ' + opts.maxLength + ' characters');
        return;
      }
      if (opts.noControl && CONTROL_RE.test(item)) {
        errors.push(field + '[' + index + '] must not contain control characters');
        return;
      }
      if (opts.check) {
        const error = opts.check(item, index);
        if (error) errors.push(error);
      }
    });
  }

  function validate(skill) {
    const errors = [];
    if (!isPlainObject(skill)) return { ok: false, errors: ['skill must be a plain object'] };

    let keys;
    try {
      keys = ownKeys(skill);
    } catch {
      return { ok: false, errors: ['skill properties are not readable'] };
    }
    for (const key of keys) {
      if (typeof key !== 'string') {
        errors.push('skill must not contain symbol fields');
        continue;
      }
      if (!ALLOWED_FIELD_SET.has(key)) {
        errors.push('unknown field: ' + key);
      }
    }
    for (const field of ALLOWED_FIELDS) {
      if (!hasField(skill, field)) errors.push('missing field: ' + field);
    }
    if (errors.length) {
      // Still validate present fields when possible, but do not read getters
      // from a malformed object.
      if (errors.every(error => error.startsWith('missing field:'))) {
        // fall through to field checks below
      } else {
        return { ok: false, errors };
      }
    }

    try {
      if (skill.schemaVersion !== SCHEMA_VERSION) errors.push('schemaVersion must be 1');
      if (!isSlug(skill.id)) errors.push('id must contain only lowercase latin letters, digits and hyphens');
      if (typeof skill.version !== 'string' || skill.version.length > LIMITS.versionLength ||
          !VERSION_RE.test(skill.version)) {
        errors.push('version must be X.Y.Z');
      }
      if (typeof skill.name !== 'string' || skill.name.trim().length === 0 ||
          skill.name.length > LIMITS.nameLength || CONTROL_RE.test(skill.name)) {
        errors.push('name must be a non-empty string of at most ' + LIMITS.nameLength + ' characters');
      }
      if (!TYPES.includes(skill.type)) errors.push('type must be one of core, task, site, personal');

      pushStringArray(errors, skill, 'domains', {
        maxCount: LIMITS.domainCount,
        maxLength: LIMITS.domainLength,
        noControl: true,
        check(item, index) {
          if (!isDomain(item)) return 'domains[' + index + '] must be an exact lowercase domain';
          return null;
        }
      });
      if (Array.isArray(skill.domains) && skill.type === 'site' && skill.domains.length === 0) {
        errors.push('site skills require at least one exact domain');
      }

      pushStringArray(errors, skill, 'paths', {
        maxCount: LIMITS.pathCount,
        maxLength: LIMITS.pathLength,
        noControl: true,
        check(item, index) {
          if (!isPathPrefix(item)) return 'paths[' + index + '] must be a path prefix starting with / without query, hash, whitespace or dot segments';
          return null;
        }
      });

      pushStringArray(errors, skill, 'keywords', {
        maxCount: LIMITS.keywordCount,
        maxLength: LIMITS.keywordLength,
        noControl: true
      });

      if (!Array.isArray(skill.requires)) {
        errors.push('requires must be an array');
      } else if (skill.requires.length > LIMITS.requireCount) {
        errors.push('requires must contain at most ' + LIMITS.requireCount + ' items');
      } else {
        skill.requires.forEach((item, index) => {
          if (!isSlug(item)) errors.push('requires[' + index + '] must be a lowercase latin id');
          else if (item === skill.id) errors.push('requires[' + index + '] must not require the skill itself');
        });
      }

      pushStringArray(errors, skill, 'hints', {
        maxCount: LIMITS.hintCount,
        maxLength: LIMITS.hintLength,
        noControl: false
      });

      if (!isPlainObject(skill.selectors)) {
        errors.push('selectors must be a plain object');
      } else {
        let selectorKeys;
        try {
          selectorKeys = ownKeys(skill.selectors);
        } catch {
          selectorKeys = null;
          errors.push('selectors properties are not readable');
        }
        if (selectorKeys) {
          if (selectorKeys.length > LIMITS.selectorCount) {
            errors.push('selectors must contain at most ' + LIMITS.selectorCount + ' entries');
          }
          for (const key of selectorKeys) {
            if (typeof key !== 'string') {
              errors.push('selectors must not contain symbol fields');
              continue;
            }
            if (DANGEROUS_KEYS.has(key)) {
              errors.push('selectors must not contain dangerous key: ' + key);
              continue;
            }
            if (key.trim().length === 0 || key.length > LIMITS.selectorKeyLength || CONTROL_RE.test(key)) {
              errors.push('selector key must be a non-empty string of at most ' + LIMITS.selectorKeyLength + ' characters');
              continue;
            }
            const value = skill.selectors[key];
            if (typeof value !== 'string' || value.trim().length === 0 ||
                value.length > LIMITS.selectorValueLength || value.includes('\u0000')) {
              errors.push('selectors.' + key + ' must be a non-empty selector string');
            }
          }
        }
      }

      pushStringArray(errors, skill, 'checks', {
        maxCount: LIMITS.checkCount,
        maxLength: LIMITS.idLength,
        noControl: true,
        check(item, index) {
          if (!CHECK_RE.test(item)) return 'checks[' + index + '] must be a built-in check identifier';
          return null;
        }
      });
    } catch {
      errors.push('skill properties are not readable');
    }

    return { ok: errors.length === 0, errors };
  }

  function cloneSkill(skill) {
    const selectors = {};
    for (const key of Object.keys(skill.selectors)) {
      if (DANGEROUS_KEYS.has(key)) continue;
      Object.defineProperty(selectors, key, {
        value: skill.selectors[key],
        enumerable: true,
        writable: true,
        configurable: true
      });
    }
    return {
      schemaVersion: skill.schemaVersion,
      id: skill.id,
      version: skill.version,
      name: skill.name,
      type: skill.type,
      domains: skill.domains.slice(),
      paths: skill.paths.slice(),
      keywords: skill.keywords.slice(),
      requires: skill.requires.slice(),
      hints: skill.hints.slice(),
      selectors,
      checks: skill.checks.slice()
    };
  }

  function createRecord(skill, source) {
    if (!SOURCES.includes(source)) throw new TypeError('source must be one of ' + SOURCES.join(', '));
    const result = validate(skill);
    if (!result.ok) {
      const error = new Error('Invalid skill: ' + result.errors.join('; '));
      error.errors = result.errors.slice();
      throw error;
    }
    const builtin = source === 'builtin';
    const record = {
      skill: cloneSkill(skill),
      source,
      status: builtin ? 'verified' : 'draft',
      enabled: builtin,
      pinned: false,
      updatedAt: Date.now(),
      lastUsedAt: 0,
      successes: 0,
      failures: 0,
      checksum: '',
      license: '',
      sourceUrl: ''
    };
    if (builtin) BRANDED_BUILTINS.add(record);
    return record;
  }

  function normalizeText(value) {
    return String(value || '').normalize('NFKC').toLowerCase().replace(/ё/g, 'е').replace(/\s+/g, ' ').trim();
  }

  const RU_ENDING_RE = /(?:ами|ями|ого|его|ому|ему|ыми|ими|ах|ях|ам|ям|ов|ев|ей|ой|ий|ый|ая|яя|ое|ее|ые|ие|ую|юю|ом|ем|ью|ья|ье|ьи|ия|ии|ию|а|я|о|е|ы|и|у|ю|ь|й)$/u;

  function stemWord(word) {
    if (word.length < 4) return word;
    return word.replace(RU_ENDING_RE, '');
  }

  function tokenizeWords(text) {
    return text.match(/[\p{L}\p{N}]+/gu) || [];
  }

  function keywordMatches(text, goal) {
    if (goal.includes(text)) return true;
    const keywordWords = tokenizeWords(text);
    if (keywordWords.length === 0) return false;
    const goalWords = tokenizeWords(goal);
    const goalStems = new Set(goalWords.map(stemWord));
    return keywordWords.every(word => {
      const stem = stemWord(word);
      if (goalStems.has(stem)) return true;
      return goalWords.some(goalWord => goalWord.startsWith(stem));
    });
  }

  function keywordHits(keywords, goal) {
    let hits = 0;
    const seen = new Set();
    for (const keyword of keywords) {
      const text = normalizeText(keyword);
      if (!text || seen.has(text)) continue;
      seen.add(text);
      if (keywordMatches(text, goal)) hits += 1;
    }
    return hits;
  }

  function parsePageUrl(url) {
    if (typeof url !== 'string' || url.length === 0) return null;
    let parsed;
    try {
      parsed = new URL(url);
    } catch {
      return null;
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    if (parsed.username || parsed.password) return null;
    let hostname = parsed.hostname.toLowerCase();
    if (hostname.endsWith('.')) hostname = hostname.slice(0, -1);
    if (!hostname) return null;
    return { hostname, pathname: parsed.pathname || '/' };
  }

  function domainMatches(hostname, domain) {
    return hostname === domain || hostname.endsWith('.' + domain);
  }

  function pathSpecificity(pathname, prefix) {
    let p = prefix;
    while (p.length > 1 && p.endsWith('/')) p = p.slice(0, -1);
    if (p === '/') return 0;
    if (pathname === p) return p.length * 2 + 1;
    if (pathname.startsWith(p + '/')) return p.length * 2;
    return null;
  }

  function matchScope(skill, page) {
    const hasScope = skill.domains.length > 0 || skill.paths.length > 0;
    let domainScore = 0;
    if (skill.domains.length > 0) {
      if (!page) return null;
      let best = -1;
      for (const domain of skill.domains) {
        if (!domainMatches(page.hostname, domain)) continue;
        const score = page.hostname === domain ? 1000 + domain.length : domain.length;
        if (score > best) best = score;
      }
      if (best < 0) return null;
      domainScore = best;
    }
    let pathScore = 0;
    if (skill.paths.length > 0) {
      if (!page) return null;
      let best = -1;
      for (const prefix of skill.paths) {
        const score = pathSpecificity(page.pathname, prefix);
        if (score === null) continue;
        if (score > best) best = score;
      }
      if (best < 0) return null;
      pathScore = best;
    }
    return { hasScope, domainScore, pathScore };
  }

  // Decides whether a skill that passed scope checks should activate for the
  // current goal. Required dependencies bypass keyword matching later.
  function triggerMatch(skill, goal, scope) {
    const keywords = skill.keywords;
    if (goal) {
      if (keywords.length > 0) {
        const hits = keywordHits(keywords, goal);
        return hits > 0 ? { hits } : null;
      }
      if (skill.type === 'site') return { hits: 0 };
      if (skill.type === 'personal' && scope.hasScope) return { hits: 0 };
      return null;
    }
    if (skill.type === 'site') return { hits: 0 };
    if (keywords.length === 0 && scope.hasScope) return { hits: 0 };
    return null;
  }

  function canonicalSkill(skill) {
    const selectors = {};
    for (const key of Object.keys(skill.selectors).sort()) selectors[key] = skill.selectors[key];
    return JSON.stringify({
      schemaVersion: skill.schemaVersion,
      id: skill.id,
      version: skill.version,
      name: skill.name,
      type: skill.type,
      domains: skill.domains,
      paths: skill.paths,
      keywords: skill.keywords,
      requires: skill.requires,
      hints: skill.hints,
      selectors,
      checks: skill.checks
    });
  }

  function pickBuiltin(list) {
    if (list.length === 1) return list[0];
    const branded = list.filter(entry => entry.branded);
    if (branded.length === 1) return branded[0];
    const pool = branded.length > 0 ? branded : list;
    const firstForm = canonicalSkill(pool[0].skill);
    for (const entry of pool) {
      if (canonicalSkill(entry.skill) !== firstForm) return null;
    }
    return pool[0];
  }

  function pickNonBuiltin(list) {
    const priority = { personal: 3, learned: 2, community: 1 };
    let top = 0;
    for (const entry of list) top = Math.max(top, priority[entry.source] || 0);
    const pool = list.filter(entry => (priority[entry.source] || 0) === top);
    const firstForm = canonicalSkill(pool[0].skill);
    for (const entry of pool) {
      if (canonicalSkill(entry.skill) !== firstForm) return null;
    }
    return pool[0];
  }

  function resolve(records, options) {
    if (!Array.isArray(records)) return [];
    const opts = isPlainObject(options) ? options : {};
    const goal = normalizeText(typeof opts.goal === 'string' ? opts.goal : '');
    const page = parsePageUrl(opts.url);

    const groups = new Map();
    for (let index = 0; index < records.length; index += 1) {
      const record = records[index];
      if (!isPlainObject(record)) continue;
      const check = validate(record.skill);
      if (!check.ok) continue;
      if (!SOURCES.includes(record.source)) continue;
      if (!STATUSES.includes(record.status)) continue;
      const skill = record.skill;
      const entry = {
        record,
        index,
        skill,
        id: skill.id,
        source: record.source,
        status: record.status,
        enabled: record.enabled === true,
        branded: record.source === 'builtin' && BRANDED_BUILTINS.has(record)
      };
      if (!groups.has(entry.id)) groups.set(entry.id, []);
      groups.get(entry.id).push(entry);
    }

    // Deduplicate by skill id. Any built-in claim reserves the id: a
    // non-builtin record can never shadow or stand in for a built-in one.
    // Conflicting duplicate built-in claims are resolved only when one exact
    // record was constructed by createRecord (or all claims are identical).
    const candidates = new Map();
    for (const [id, list] of groups) {
      const builtins = list.filter(entry => entry.source === 'builtin');
      if (builtins.length > 0) {
        const chosen = pickBuiltin(builtins);
        if (chosen) candidates.set(id, chosen);
      } else {
        const chosen = pickNonBuiltin(list);
        if (chosen) candidates.set(id, chosen);
      }
    }

    const usable = entry => entry && entry.enabled && SELECTABLE_STATUSES.has(entry.status);
    const availableForDependency = entry => {
      if (!usable(entry)) return false;
      return matchScope(entry.skill, page) !== null;
    };

    const spontaneous = [];
    for (const entry of candidates.values()) {
      if (!usable(entry)) continue;
      const scope = matchScope(entry.skill, page);
      if (!scope) continue;
      const trigger = triggerMatch(entry.skill, goal, scope);
      if (!trigger) continue;
      spontaneous.push({ entry, scope, hits: trigger.hits });
    }

    // Exact domain and longer path prefixes take precedence over general
    // matches for site skills: a matched specific profile suppresses the
    // less-specific profiles it shadows.
    let selectedSpontaneous = spontaneous;
    const siteMatches = spontaneous.filter(match => match.entry.skill.type === 'site');
    if (siteMatches.length > 1) {
      const maxDomain = Math.max(...siteMatches.map(match => match.scope.domainScore));
      const domainTier = siteMatches.filter(match => match.scope.domainScore === maxDomain);
      const maxPath = Math.max(...domainTier.map(match => match.scope.pathScore));
      const keep = new Set(domainTier
        .filter(match => match.scope.pathScore === maxPath)
        .map(match => match.entry.id));
      selectedSpontaneous = spontaneous.filter(match =>
        match.entry.skill.type !== 'site' || keep.has(match.entry.id));
    }
    if (selectedSpontaneous.length === 0) return [];

    // Pull required dependencies transitively, even if their keywords did not
    // match the goal — but only when they are usable and URL-compatible.
    const selected = new Set(selectedSpontaneous.map(match => match.entry.id));
    const queue = [...selected];
    const availabilityCache = new Map();
    const dependencyAvailable = id => {
      if (!availabilityCache.has(id)) {
        availabilityCache.set(id, availableForDependency(candidates.get(id)));
      }
      return availabilityCache.get(id);
    };
    while (queue.length > 0) {
      const id = queue.shift();
      const entry = candidates.get(id);
      if (!entry) continue;
      for (const depId of new Set(entry.skill.requires)) {
        if (!dependencyAvailable(depId)) continue;
        if (!selected.has(depId)) {
          selected.add(depId);
          queue.push(depId);
        }
      }
    }

    // A record with a missing/unavailable dependency is dropped, then this
    // propagates to everything that requires it.
    const valid = new Set(selected);
    let changed = true;
    while (changed) {
      changed = false;
      for (const id of [...valid]) {
        const entry = candidates.get(id);
        if (!entry || !availableForDependency(entry)) {
          valid.delete(id);
          changed = true;
          continue;
        }
        for (const depId of new Set(entry.skill.requires)) {
          if (!valid.has(depId)) {
            valid.delete(id);
            changed = true;
            break;
          }
        }
      }
    }
    if (valid.size === 0) return [];

    // Deterministic Kahn topological order. Nodes left behind are cycles or
    // depend on cycles and are omitted entirely.
    const indegree = new Map();
    const dependents = new Map();
    for (const id of valid) {
      const entry = candidates.get(id);
      const deps = [...new Set(entry.skill.requires)];
      indegree.set(id, deps.length);
      for (const depId of deps) {
        if (!dependents.has(depId)) dependents.set(depId, []);
        dependents.get(depId).push(id);
      }
    }
    const ready = [...valid]
      .filter(id => indegree.get(id) === 0)
      .sort((a, b) => candidates.get(a).index - candidates.get(b).index);
    const insertReady = id => {
      const index = candidates.get(id).index;
      let pos = ready.length;
      while (pos > 0 && candidates.get(ready[pos - 1]).index > index) pos -= 1;
      ready.splice(pos, 0, id);
    };
    const ordered = [];
    while (ready.length > 0) {
      const id = ready.shift();
      ordered.push(candidates.get(id).record);
      for (const dependent of dependents.get(id) || []) {
        const remaining = indegree.get(dependent) - 1;
        indegree.set(dependent, remaining);
        if (remaining === 0) insertReady(dependent);
      }
    }
    return ordered;
  }

  return {
    SCHEMA_VERSION,
    TYPES,
    SOURCES,
    STATUSES,
    LIMITS,
    validate,
    createRecord,
    resolve
  };
});
