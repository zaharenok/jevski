'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const learning = require('../src/skills/jev-skill-learning.js');

const baseEvent = (overrides = {}) => ({
  domain: 'excalidraw.com',
  taskId: 'drawing',
  checks: ['canvas-visible', 'region-changed'],
  verified: true,
  outcome: 'success',
  now: 1700000000000,
  ...overrides
});

const { validate } = require('../src/skills/jev-skills.js');


test('propose builds a disabled learned draft from a verified success', () => {
  const event = baseEvent();
  const record = learning.propose(event);

  assert.equal(record.status, 'draft');
  assert.equal(record.source, 'learned');
  assert.equal(record.enabled, false);
  assert.equal(record.pinned, false);
  assert.equal(record.successes, 1);
  assert.equal(record.failures, 0);
  assert.equal(record.updatedAt, 1700000000000);
  assert.equal(record.lastUsedAt, 1700000000000);
  assert.equal(record.checksum, '');
  assert.equal(record.license, '');
  assert.equal(record.sourceUrl, '');

  assert.equal(record.skill.schemaVersion, 1);
  assert.equal(record.skill.id, 'excalidraw-com-drawing');
  assert.equal(record.skill.version, '1.0.0');
  assert.equal(record.skill.type, 'site');
  assert.deepEqual(record.skill.domains, ['excalidraw.com']);
  assert.deepEqual(record.skill.requires, ['drawing']);
  assert.deepEqual(record.skill.checks, ['canvas-visible', 'region-changed']);
  assert.deepEqual(validate(record.skill), { ok: true, errors: [] });

  assert.equal(learning.propose(event) !== record, true, 'returns a new record each call');
  assert.notEqual(learning.propose(event).skill, record.skill);
});

test('propose requires a verified success with checks and rejects unsafe input', () => {
  assert.equal(learning.propose(baseEvent({ verified: false })), null);
  assert.equal(learning.propose(baseEvent({ verified: 'yes' })), null);
  assert.equal(learning.propose(baseEvent({ checks: [] })), null);
  assert.equal(learning.propose(baseEvent({ checks: ['canvas-visible', '<script>'] })), null);
  assert.equal(learning.propose(baseEvent({ outcome: 'failure' })), null);
  assert.equal(learning.propose(baseEvent({ outcome: 'mismatch' })), null);
  assert.equal(learning.propose(baseEvent({ outcome: 'cancelled' })), null);
  assert.equal(learning.propose(baseEvent({ domain: 'https://excalidraw.com/path?q=1' })), null);
  assert.equal(learning.propose(baseEvent({ domain: '*.excalidraw.com' })), null);
  assert.equal(learning.propose(baseEvent({ domain: 'evil.com/path' })), null);
  assert.equal(learning.propose(baseEvent({ taskId: 'password=secret' })), null);
  assert.equal(learning.propose(baseEvent({ taskId: 'https://evil.test' })), null);
  assert.equal(learning.propose(baseEvent({ now: -1 })), null);
  assert.equal(learning.propose(null), null);

  const longDomain = 'a1234567890.b1234567890.c1234567890.excalidraw.com';
  const longRecord = learning.propose(baseEvent({ domain: longDomain }));
  assert.ok(longRecord, 'long valid domains are supported');
  assert.deepEqual(longRecord.skill.domains, [longDomain]);
  assert.equal(/^[a-z0-9-]+$/.test(longRecord.skill.id), true);
});

test('sensitive fields from event and record are never stored', () => {
  const event = baseEvent({
    url: 'https://excalidraw.com/?token=SECRET',
    pageText: 'SECRET page content',
    cookies: 'session=SECRET',
    password: 'SECRET',
    values: ['SECRET field value'],
    screenshot: 'data:image/png;base64,SECRET'
  });
  const record = learning.propose(event);
  assert.ok(record);
  const serialized = JSON.stringify(record);
  assert.equal(serialized.includes('SECRET'), false);
  assert.equal('url' in record || 'url' in record.skill, false);

  record.pageText = 'SECRET extra';
  record.cookies = 'SECRET';
  const updated = learning.update(record, baseEvent({ now: 1700000001000, password: 'SECRET' }));
  assert.equal(JSON.stringify(updated).includes('SECRET'), false);
  assert.equal('pageText' in updated, false);
  assert.equal('cookies' in updated, false);
});

test('pure updates do not mutate frozen input events or records', () => {
  const event = Object.freeze(baseEvent({ checks: Object.freeze(['canvas-visible']) }));
  const record = learning.propose(event);
  Object.freeze(record);
  Object.freeze(record.skill);
  Object.freeze(record.skill.domains);
  Object.freeze(record.skill.checks);

  const next = learning.update(record, event);
  assert.notEqual(next, record);
  assert.equal(record.successes, 1);
  assert.equal(record.status, 'draft');
  assert.equal(next.successes, 2);
});

test('status thresholds: 1 draft, 3 learned, 5 verified; enabled stays false', () => {
  let record = learning.propose(baseEvent());
  assert.equal(record.status, 'draft');

  record = learning.update(record, baseEvent({ now: 1001 }));
  assert.equal(record.status, 'draft');
  assert.equal(record.successes, 2);

  record = learning.update(record, baseEvent({ now: 1002 }));
  assert.equal(record.status, 'learned');
  assert.equal(record.successes, 3);

  record = learning.update(record, baseEvent({ now: 1003 }));
  assert.equal(record.status, 'learned');
  assert.equal(record.successes, 4);

  record = learning.update(record, baseEvent({ now: 1004 }));
  assert.equal(record.status, 'verified');
  assert.equal(record.successes, 5);
  assert.equal(record.enabled, false, 'statistics never activate a skill');
  assert.equal(record.lastUsedAt, 1004);

  record = learning.update(record, baseEvent({ now: 1005 }));
  assert.equal(record.successes, 6);
  assert.equal(record.status, 'verified');
});

test('unverified success and cancellation do not count as evidence or errors', () => {
  let record = learning.propose(baseEvent());
  const unverified = learning.update(record, baseEvent({
    outcome: 'success',
    verified: false,
    now: 2001
  }));
  assert.notEqual(unverified, record);
  assert.equal(unverified.successes, 1);
  assert.equal(unverified.status, 'draft');
  assert.equal(unverified.updatedAt, record.updatedAt);

  const cancelled = learning.update(record, baseEvent({
    outcome: 'cancelled',
    verified: false,
    checks: [],
    now: 2002
  }));
  assert.equal(cancelled.successes, 1);
  assert.equal(cancelled.failures, 0);
  assert.equal(cancelled.status, 'draft');
  assert.equal(cancelled.updatedAt, record.updatedAt);
  assert.equal(record.failures, 0);
});

test('mismatch sets outdated and repeated failures set broken', () => {
  let record = learning.propose(baseEvent());
  record = learning.update(record, baseEvent({ outcome: 'mismatch', verified: false, checks: [], now: 3001 }));
  assert.equal(record.status, 'outdated');
  assert.equal(record.failures, 0);
  assert.equal(record.successes, 1);
  assert.equal(learning.isRecoveryCandidate(record), true);

  let failed = learning.propose(baseEvent());
  failed = learning.update(failed, baseEvent({ outcome: 'failure', verified: false, checks: [], now: 3101 }));
  assert.equal(failed.failures, 1);
  assert.equal(failed.status, 'draft', 'single failure is not yet repeated');
  failed = learning.update(failed, baseEvent({ outcome: 'failure', verified: false, checks: [], now: 3102 }));
  assert.equal(failed.failures, 2);
  assert.equal(failed.status, 'broken');
  assert.equal(learning.isRecoveryCandidate(failed), true);
  assert.equal(failed.enabled, false);
});

test('outdated and broken records are recovery candidates only after verified success', () => {
  let verified = learning.propose(baseEvent());
  for (let i = 0; i < 4; i += 1) verified = learning.update(verified, baseEvent({ now: 4000 + i }));
  verified.enabled = true;
  assert.equal(verified.status, 'verified');

  const outdated = learning.update(verified, baseEvent({ outcome: 'mismatch', checks: [], now: 4100 }));
  assert.equal(outdated.status, 'outdated');

  const stillOutdated = learning.update(outdated, baseEvent({
    outcome: 'success',
    verified: false,
    now: 4101
  }));
  assert.equal(stillOutdated.status, 'outdated');
  assert.equal(stillOutdated.enabled, true);

  const recovered = learning.update(outdated, baseEvent({ now: 4102 }));
  assert.equal(recovered.status, 'draft');
  assert.equal(recovered.successes, 1);
  assert.equal(recovered.failures, 0);
  assert.equal(recovered.enabled, false, 'recovered draft is not auto-activated');
  assert.notEqual(recovered, outdated);
  assert.equal(outdated.status, 'outdated');
  assert.equal(outdated.successes, 5);

  let broken = learning.propose(baseEvent());
  broken = learning.update(broken, baseEvent({ outcome: 'failure', checks: [], now: 4201 }));
  broken = learning.update(broken, baseEvent({ outcome: 'failure', checks: [], now: 4202 }));
  assert.equal(broken.status, 'broken');
  const restored = learning.update(broken, baseEvent({ now: 4203 }));
  assert.equal(restored.status, 'draft');
  assert.equal(learning.isRecoveryCandidate(restored), false);
});

test('events for a substituted domain are ignored', () => {
  const record = learning.propose(baseEvent());
  const next = learning.update(record, baseEvent({ domain: 'evil-excalidraw.com', now: 5001 }));
  assert.equal(next.successes, 1);
  assert.equal(next.status, 'draft');
  assert.equal(next.updatedAt, record.updatedAt);
  assert.notEqual(next, record);
  assert.equal(record.successes, 1);
});

test('unrelated tasks and incomplete checks cannot promote a draft', () => {
  const draft = learning.propose(baseEvent());
  for (const patch of [{ taskId: 'research' }, { checks: ['canvas-visible'] }]) {
    assert.deepEqual(learning.update(draft, baseEvent(patch)), draft);
  }
  for (const source of ['builtin', 'personal', 'community']) {
    const other = { ...draft, source };
    assert.deepEqual(learning.update(other, baseEvent()), other);
  }
});

test('recovery creates a new revision with current checks and no stale checksum', () => {
  const old = { ...learning.propose(baseEvent()), status: 'broken', checksum: 'previous' };
  const draft = learning.update(old, baseEvent({ checks: ['region-changed'] }));
  assert.equal(draft.skill.version, '1.0.1');
  assert.equal(old.skill.version, '1.0.0');
  assert.equal(draft.checksum, '');
  assert.deepEqual(draft.skill.checks, ['region-changed']);
});
