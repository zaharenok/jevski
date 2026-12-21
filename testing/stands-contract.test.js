'use strict';
// Stands ↔ verifier ↔ skill contract tests (P1.2 equipping, v0.2.96).
// The stands in testing/stands/ are live-DOM E2E targets for the P1.2 checks
// in jev-p12-checks.js. These tests pin the contract so a stand edit or a
// verifier edit that breaks compatibility fails here first:
//   1. every new skill.json passes the JevSkills schema and is indexed;
//   2. stand journey texts parse through J.parseJourneyText (ÖBB verifier);
//   3. stands carry the semantic hooks the p12 probe expects
//      (dialog[open], [role=grid], svg text, [role=alert/status], inputs).

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const JevSkills = require(path.join(ROOT, 'src', 'skills', 'jev-skills.js'));
const J = require(path.join(ROOT, 'src', 'core', 'jev-p12-checks.js'));

function read(p) { return fs.readFileSync(path.join(ROOT, p), 'utf8'); }

test('new P1.2 site skills pass the JevSkills schema and are indexed', () => {
  const index = JSON.parse(read('skills/index.json'));
  assert.ok(Array.isArray(index.skills), 'index.skills is an array');
  for (const id of ['google-slides', 'demoqa']) {
    const file = `skills/sites/${id}/skill.json`;
    const raw = JSON.parse(read(file));
    const res = JevSkills.validate(raw);
    assert.equal(res.ok, true, `${file}: ${JSON.stringify(res)}`);
    assert.ok(index.skills.includes(file), `${file} must be listed in skills/index.json`);
    assert.ok(raw.hints.length >= 3 && raw.hints.every(h => typeof h === 'string' && h.length > 10));
  }
  // index entries resolve to real files — catches typos in the manifest
  for (const rel of index.skills) {
    assert.ok(fs.existsSync(path.join(ROOT, rel)), `missing indexed skill file: ${rel}`);
  }
});

test('search stand journeys parse through the ÖBB verifier (parseJourneyText)', () => {
  const html = read('testing/stands/search.html');
  const texts = [...html.matchAll(/<li>([^<]+→[^<]+)<\/li>/g)].map(m => m[1]);
  assert.ok(texts.length >= 4, 'stand must ship at least 4 journey rows');
  for (const t of texts) {
    const j = J.parseJourneyText(t);
    assert.ok(j && j.depart && j.arrive, `unparseable journey text: ${t}`);
    assert.equal(typeof j.price, 'number', `no price parsed from: ${t}`);
    assert.equal(typeof j.direct, 'boolean');
  }
  // prices in the seen-summary table must match the parsed journeys
  const prices = texts.map(t => J.parseJourneyText(t).price);
  assert.deepEqual(prices.sort((a, b) => a - b), [19.9, 24.9, 29.9, 39.9]);
});

test('form stand carries the probe hooks: inputs, alert, dialog, status, guard', () => {
  const html = read('testing/stands/form.html');
  for (const hook of [
    /<input[^>]*name="email"/,
    /<select[^>]*name="track"/,
    /role="alert"/,
    /<dialog[^>]*id="confirm-dialog"/,
    /role="status"/,
    /btn\.disabled = true/,        // double-submit guard (DOM level)
    /if \(submitted\) return/,     // double-submit guard (state level)
    /replaceWith\(fresh\)/         // stale-reference forcing (field re-find)
  ]) {
    assert.ok(hook.test(html), `form stand must contain ${hook}`);
  }
});

test('table stand matches the probe contract: [role=grid], svg text, SUM recompute', () => {
  const html = read('testing/stands/table.html');
  for (const hook of [
    /role="grid"/,
    /role="columnheader">A</,
    /<svg[\s\S]*?<text[\s\S]*?<\/svg>/,
    /=SUM\(B2:B4\)/,
    /data-cell="B3"/,
    /addEventListener\('input', recompute\)/,
    /aria-label="Show column"/      // filter control for verifyTableFilter
  ]) {
    assert.ok(hook.test(html), `table stand must contain ${hook}`);
  }
});

test('every stand referenced by the roadmap exists and is valid HTML skeleton', () => {
  for (const f of ['drag.html', 'form.html', 'search.html', 'table.html']) {
    const html = read(`testing/stands/${f}`);
    assert.ok(/<!DOCTYPE html>/i.test(html), `${f}: doctype`);
    assert.ok(/<script>[\s\S]*<\/script>/.test(html), `${f}: has behavior`);
    assert.ok(/<\/html>\s*$/.test(html), `${f}: closes html`);
  }
});
