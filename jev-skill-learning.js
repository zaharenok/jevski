/**
 * Jevski — Skill learning (P2.1)
 * Pure, deterministic status/counter transitions for learned site skills.
 * No storage, network, timers or Date.now(): every timestamp comes from the
 * event. Only the public learning contract is kept; page content, URLs,
 * queries, cookies, keys and field values are never copied into records.
 *
 * Contract:
 *   event = { domain, taskId, checks, verified, outcome, now }
 *   outcome = success | failure | mismatch | cancelled
 *   propose(event) -> Record | null
 *   update(record, event) -> new Record (input is never mutated)
 */
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.JevSkillLearning = api;
})(typeof globalThis !== 'undefined' ? globalThis : (typeof self !== 'undefined' ? self : this), function () {
  'use strict';

  const OUTCOMES = new Set(['success', 'failure', 'mismatch', 'cancelled']);
  const SOURCES = new Set(['builtin', 'community', 'learned', 'personal']);
  const STATUSES = new Set(['draft', 'learned', 'verified', 'outdated', 'broken']);
  const RECOVERY_STATUSES = new Set(['outdated', 'broken']);
  const STATUS_RANK = { draft: 1, learned: 2, verified: 3 };
  const ID_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
  const SKILL_ID_RE = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/;
  const MAX_CHECKS = 32;

  // Thresholds from the plan: 1 confirmed success -> draft, 3 -> learned,
  // 5 -> verified; a repeated failure (2) marks broken; mismatch -> outdated.
  const LEARNED_AT = 3;
  const VERIFIED_AT = 5;
  const BROKEN_AFTER_FAILURES = 2;

  function isPlainObject(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
  }

  function normalizeDomain(value) {
    if (typeof value !== 'string') return null;
    const domain = value.trim().toLowerCase();
    if (!domain || domain.length > 253) return null;
    if (domain.endsWith('.')) return null;
    if (!/^[a-z0-9.-]+$/.test(domain)) return null;
    const labels = domain.split('.');
    if (!labels.length) return null;
    for (const label of labels) {
      if (!ID_RE.test(label)) return null;
    }
    return domain;
  }

  function normalizeId(value) {
    if (typeof value !== 'string') return null;
    const id = value.trim().toLowerCase();
    if (!id || !ID_RE.test(id)) return null;
    return id;
  }

  function normalizeChecks(value) {
    if (value === undefined || value === null) return [];
    if (!Array.isArray(value) || value.length > MAX_CHECKS) return null;
    const out = [];
    const seen = new Set();
    for (const item of value) {
      if (typeof item !== 'string') return null;
      const id = normalizeId(item);
      if (!id) return null;
      if (!seen.has(id)) {
        seen.add(id);
        out.push(id);
      }
    }
    return out;
  }

  function normalizeNow(value) {
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return null;
    return Math.floor(value);
  }

  function normalizeEvent(event) {
    if (!isPlainObject(event)) return null;
    if (typeof event.outcome !== 'string' || !OUTCOMES.has(event.outcome)) return null;
    const domain = normalizeDomain(event.domain);
    if (!domain) return null;
    const taskId = normalizeId(event.taskId);
    if (!taskId) return null;
    const checks = normalizeChecks(event.checks);
    if (!checks) return null;
    const now = normalizeNow(event.now);
    if (now === null) return null;
    return {
      domain,
      taskId,
      checks,
      verified: event.verified === true,
      outcome: event.outcome,
      now
    };
  }

  function cloneSkill(skill) {
    if (!isPlainObject(skill)) return {};
    // Skill payloads are plain JSON data. Cloning keeps records independent
    // and implicitly drops functions/symbols if a caller smuggled them in.
    return JSON.parse(JSON.stringify(skill));
  }

  function nonNegativeInt(value) {
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return 0;
    return Math.floor(value);
  }

  function cloneRecord(record) {
    if (!isPlainObject(record)) throw new TypeError('record must be an object');
    return {
      skill: cloneSkill(record.skill),
      source: SOURCES.has(record.source) ? record.source : 'community',
      status: STATUSES.has(record.status) ? record.status : 'draft',
      enabled: record.enabled === true,
      pinned: record.pinned === true,
      updatedAt: nonNegativeInt(record.updatedAt),
      lastUsedAt: nonNegativeInt(record.lastUsedAt),
      successes: nonNegativeInt(record.successes),
      failures: nonNegativeInt(record.failures),
      checksum: typeof record.checksum === 'string' ? record.checksum : '',
      license: typeof record.license === 'string' ? record.license : '',
      sourceUrl: typeof record.sourceUrl === 'string' ? record.sourceUrl : ''
    };
  }

  function domainMatches(record, domain) {
    const domains = isPlainObject(record.skill) && Array.isArray(record.skill.domains)
      ? record.skill.domains
      : [];
    if (domains.length === 0) return true;
    return domains.some(item => {
      const normalized = normalizeDomain(item);
      return normalized !== null && normalized === domain;
    });
  }

  function buildSkillId(domain, taskId) {
    const domainSlug = domain.replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
    return `${domainSlug}-${taskId}`;
  }

  function propose(event) {
    const ev = normalizeEvent(event);
    if (!ev || ev.outcome !== 'success') return null;
    // A mouse action dispatch is not proof of the outcome: only a verified
    // success with at least one built-in check can become a draft candidate.
    if (!ev.verified || ev.checks.length === 0) return null;
    const domainSlug = ev.domain.replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
    const id = buildSkillId(ev.domain, ev.taskId);
    if (!domainSlug || !SKILL_ID_RE.test(id)) return null;
    const skill = {
      schemaVersion: 1,
      id,
      version: '1.0.0',
      name: `${ev.domain} ${ev.taskId}`,
      type: 'site',
      domains: [ev.domain],
      paths: [],
      keywords: [ev.taskId],
      requires: [ev.taskId],
      hints: [],
      selectors: {},
      checks: ev.checks.slice()
    };
    return {
      skill,
      source: 'learned',
      status: 'draft',
      enabled: false,
      pinned: false,
      updatedAt: ev.now,
      lastUsedAt: ev.now,
      successes: 1,
      failures: 0,
      checksum: '',
      license: '',
      sourceUrl: ''
    };
  }

  function update(record, event) {
    const base = cloneRecord(record);
    const ev = normalizeEvent(event);
    // Invalid or privacy-unsafe events never alter the record.
    if (!ev) return base;
    // Events for another domain (domain substitution) are ignored.
    if (base.source !== 'learned' || !domainMatches(base, ev.domain) ||
        base.skill.id !== buildSkillId(ev.domain, ev.taskId) ||
        !base.skill.requires?.includes(ev.taskId)) return base;

    // Cancellation is not evidence of failure or success.
    if (ev.outcome === 'cancelled') return base;

    if (ev.outcome === 'mismatch') {
      return {
        ...base,
        status: 'outdated',
        updatedAt: ev.now,
        lastUsedAt: ev.now
      };
    }

    if (ev.outcome === 'failure') {
      const failures = base.failures + 1;
      return {
        ...base,
        failures,
        status: failures >= BROKEN_AFTER_FAILURES ? 'broken' : base.status,
        updatedAt: ev.now,
        lastUsedAt: ev.now
      };
    }

    // ev.outcome === 'success'
    // Unverified mouse actions do not prove the outcome; ignore them.
    if (!ev.verified || ev.checks.length === 0) return base;

    if (RECOVERY_STATUSES.has(base.status)) {
      const version = /^(\d+\.\d+\.)(\d+)$/.exec(base.skill.version);
      if (!version || !Number.isSafeInteger(Number(version[2]) + 1)) return base;
      // A verified success after outdated/broken is a recovery candidate:
      // a fresh draft version (store rollback keeps the previous version).
      // It is never auto-activated.
      return {
        ...base,
        skill: { ...base.skill, version: version[1] + (Number(version[2]) + 1), checks: ev.checks },
        checksum: '',
        status: 'draft',
        enabled: false,
        updatedAt: ev.now,
        lastUsedAt: ev.now,
        successes: 1,
        failures: 0
      };
    }

    if (!base.skill.checks.every(check => ev.checks.includes(check))) return base;
    const successes = base.successes + 1;
    const computed = successes >= VERIFIED_AT
      ? 'verified'
      : successes >= LEARNED_AT
        ? 'learned'
        : 'draft';
    // Never downgrade an active status because of an inconsistent counter.
    const status = STATUS_RANK[base.status] > STATUS_RANK[computed] ? base.status : computed;
    return {
      ...base,
      successes,
      status,
      // Statistics never enable a skill automatically.
      enabled: base.enabled,
      updatedAt: ev.now,
      lastUsedAt: ev.now
    };
  }

  function isRecoveryCandidate(record) {
    return isPlainObject(record) && RECOVERY_STATUSES.has(record.status);
  }

  return {
    propose,
    update,
    isRecoveryCandidate
  };
});
