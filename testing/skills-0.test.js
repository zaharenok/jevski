'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const JevSkills = require('../src/skills/jev-skills.js');

function skill(overrides = {}) {
  return {
    schemaVersion: 1,
    id: 'excalidraw',
    version: '1.0.0',
    name: 'Excalidraw',
    type: 'site',
    domains: ['excalidraw.com'],
    paths: ['/'],
    keywords: ['рисуй', 'лицо', 'draw', 'очки'],
    requires: ['drawing'],
    hints: ['Выбрать интерактивный холст и измерить его после выбора инструмента.'],
    selectors: { canvas: 'canvas.interactive' },
    checks: ['canvas-visible', 'region-changed'],
    ...overrides
  };
}

function task(id, keywords, requires = []) {
  return skill({ id, name: id, type: 'task', domains: [], paths: [], keywords, requires, selectors: {}, checks: [] });
}

function core(id, keywords, requires = []) {
  return skill({ id, name: id, type: 'core', domains: [], paths: [], keywords, requires, selectors: {}, checks: [] });
}

function site(id, domains, paths, keywords, requires = []) {
  return skill({ id, name: id, type: 'site', domains, paths, keywords, requires, selectors: {}, checks: [] });
}

function rec(input, source = 'builtin') {
  return JevSkills.createRecord(input, source);
}

test('validate accepts the documented skill shape', () => {
  assert.deepEqual(JevSkills.validate(skill()), { ok: true, errors: [] });
  for (const type of ['core', 'task', 'site', 'personal']) {
    const input = type === 'site' ? skill({ type }) : skill({ type, domains: [], paths: [] });
    assert.equal(JevSkills.validate(input).ok, true, type);
  }
});

test('validate rejects missing, malformed and executable fields', () => {
  const missing = skill();
  delete missing.checks;
  let result = JevSkills.validate(missing);
  assert.equal(result.ok, false);
  assert.ok(result.errors.some(error => error.includes('checks')));

  for (const extra of ['commands', 'script', 'eval', 'code', 'actions', 'source', 'enabled', 'status']) {
    result = JevSkills.validate(skill({ [extra]: 'alert(1)' }));
    assert.equal(result.ok, false, extra);
    assert.ok(result.errors.some(error => error.includes(extra)));
  }

  const cases = [
    { schemaVersion: '1' },
    { schemaVersion: 2 },
    { id: 'Draw' },
    { id: '../calidraw' },
    { id: '-draw' },
    { id: 'draw--face' },
    { version: '1.0' },
    { version: 'v1.0.0' },
    { version: '01.0.0' },
    { version: '1.0.0-beta' },
    { name: '   ' },
    { type: 'plugin' },
    { domains: 'excalidraw.com' },
    { domains: ['https://excalidraw.com'] },
    { domains: ['*.excalidraw.com'] },
    { domains: ['EXCALIDRAW.com'] },
    { domains: ['excalidraw.com/path'] },
    { domains: ['localhost'] },
    { paths: [''] },
    { paths: ['docs'] },
    { paths: ['/docs?x=1'] },
    { paths: ['/docs/../secret'] },
    { keywords: [''] },
    { keywords: [42] },
    { requires: 'drawing' },
    { requires: ['Bad'] },
    { requires: ['excalidraw'] },
    { hints: [''] },
    { selectors: [] },
    { selectors: { canvas: '' } },
    { selectors: { ['__proto__']: 'canvas' } },
    { checks: ['Canvas-visible'] },
    { checks: ['eval()'] }
  ];
  for (const overrides of cases) {
    result = JevSkills.validate(skill(overrides));
    assert.equal(result.ok, false, JSON.stringify(overrides));
    assert.ok(result.errors.length > 0);
  }

  assert.equal(JevSkills.validate(skill({ type: 'site', domains: [] })).ok, false);
  assert.equal(JevSkills.validate(skill({ type: 'core', domains: [], paths: [] })).ok, true);
  assert.equal(JevSkills.validate(skill({ type: 'site', domains: ['sub.excalidraw.com'], paths: [] })).ok, true);
  assert.equal(JevSkills.validate(null).ok, false);
  assert.equal(JevSkills.validate([]).ok, false);
});

test('validate rejects control characters in hints and selector values', () => {
  const hintErr = JevSkills.validate(skill({ hints: ['line one\nline two'] })).errors;
  assert.ok(hintErr.includes('hints[0] must not contain control characters'));
  const selErr = JevSkills.validate(skill({ selectors: { canvas: 'canvas\u001b.interactive' } })).errors;
  assert.ok(selErr.includes('selectors.canvas must be a non-empty selector string'));
  assert.deepEqual(JevSkills.validate(skill()), { ok: true, errors: [] });
});

test('createRecord creates trusted metadata separately from skill JSON and clones it', () => {
  const input = skill();
  const builtin = rec(input, 'builtin');
  assert.deepEqual(Object.keys(builtin).sort(), [
    'checksum', 'enabled', 'failures', 'lastUsedAt', 'license', 'pinned',
    'skill', 'source', 'sourceUrl', 'status', 'successes', 'updatedAt'
  ]);
  assert.equal(builtin.source, 'builtin');
  assert.equal(builtin.status, 'verified');
  assert.equal(builtin.enabled, true);
  assert.equal(builtin.pinned, false);
  assert.equal(builtin.successes, 0);
  assert.equal(builtin.failures, 0);
  assert.equal(builtin.lastUsedAt, 0);
  assert.equal(builtin.checksum, '');
  assert.equal(builtin.license, '');
  assert.equal(builtin.sourceUrl, '');
  assert.equal(typeof builtin.updatedAt, 'number');
  assert.ok(builtin.updatedAt > 0);

  const community = rec(skill({ keywords: [] }), 'community');
  assert.equal(community.status, 'draft');
  assert.equal(community.enabled, false);
  for (const source of ['learned', 'personal']) {
    const record = rec(skill({ keywords: [] }), source);
    assert.equal(record.source, source);
    assert.equal(record.status, 'draft');
    assert.equal(record.enabled, false);
  }

  input.name = 'Changed';
  input.keywords.push('changed');
  input.selectors.canvas = 'changed';
  assert.equal(builtin.skill.name, 'Excalidraw');
  assert.equal(builtin.skill.keywords.includes('changed'), false);
  assert.equal(builtin.skill.selectors.canvas, 'canvas.interactive');
  assert.notEqual(builtin.skill, input);

  assert.throws(() => rec(skill({ id: 'Bad' }), 'builtin'), /Invalid skill/);
  assert.throws(() => rec(skill(), 'imported'), /source/);
  assert.throws(() => rec(skill({ enabled: true }), 'builtin'), /Invalid skill/);
});

test('resolve selects task and site in dependency order', () => {
  const mouse = rec(core('mouse-control', ['мышь', 'клик'], []));
  const drawing = rec(task('drawing', ['нарисуй', 'draw'], ['mouse-control']));
  const excalidraw = rec(skill());
  const input = [excalidraw, mouse, drawing];

  const out = JevSkills.resolve(input, { url: 'https://excalidraw.com/', goal: 'Нарисуй улыбающееся лицо' });
  assert.deepEqual(out.map(record => record.skill.id), ['mouse-control', 'drawing', 'excalidraw']);
  assert.equal(out[0], mouse);
  assert.equal(out[1], drawing);
  assert.equal(out[2], excalidraw);
  assert.deepEqual(input, [excalidraw, mouse, drawing], 'resolve must not mutate records or order');
});

test('resolve pulls required dependencies only when usable and URL-compatible', () => {
  const wrongDomain = rec(site('editor', ['js-paint.example'], [], [], []));
  const plugin = rec(skill({ id: 'plugin', requires: ['editor'], keywords: ['draw'] }));
  const out = JevSkills.resolve([plugin, wrongDomain], { url: 'https://excalidraw.com/', goal: 'draw' });
  assert.deepEqual(out, []);

  const draftDep = { ...rec(core('mouse-control', ['draw'], [])), status: 'draft', enabled: true };
  const drawing = rec(task('drawing', ['draw'], ['mouse-control']));
  assert.deepEqual(JevSkills.resolve([draftDep, drawing], { url: 'https://example.com/', goal: 'draw' }), []);

  const missingDep = rec(task('drawing', ['draw'], ['missing']));
  assert.deepEqual(JevSkills.resolve([missingDep], { url: 'https://example.com/', goal: 'draw' }), []);
});

test('resolve excludes disabled, draft, outdated and broken records, but keeps learned and verified', () => {
  const base = task('drawing', ['draw']);
  const cases = [
    [{ ...rec(base), enabled: false }, []],
    [{ ...rec(base), status: 'draft', enabled: true }, []],
    [{ ...rec(base), status: 'outdated', enabled: true }, []],
    [{ ...rec(base), status: 'broken', enabled: true }, []],
    [{ ...rec({ ...base, id: 'learned-draw' }), status: 'learned', enabled: true }, ['learned-draw']],
    [{ ...rec({ ...base, id: 'verified-draw' }), status: 'verified', enabled: true }, ['verified-draw']]
  ];
  for (const [record, expected] of cases) {
    const out = JevSkills.resolve([record], { url: 'https://example.com/', goal: 'draw something' });
    assert.deepEqual(out.map(item => item.skill.id), expected);
  }
});

test('resolve drops cyclic dependencies deterministically and keeps independent skills', () => {
  const a = rec(task('a', ['draw'], ['b']));
  const b = rec(task('b', ['draw'], ['a']));
  const dependent = rec(task('c', ['draw'], ['a']));
  const independent = rec(task('d', ['draw'], []));
  const out = JevSkills.resolve([a, b, dependent, independent], { url: 'https://example.com/', goal: 'draw' });
  assert.deepEqual(out.map(record => record.skill.id), ['d']);
});

test('resolve changes domain cleanly and separates Google Docs and Sheets paths', () => {
  const google = rec(site('google-search', ['google.com'], ['/'], ['найди']));
  const docs = rec(site('google-docs', ['docs.google.com'], ['/document'], ['документ']));
  const sheets = rec(site('google-sheets', ['docs.google.com'], ['/spreadsheets'], ['таблица']));
  const all = [google, docs, sheets];

  assert.deepEqual(JevSkills.resolve(all, {
    url: 'https://docs.google.com/document/d/abc',
    goal: 'Создай документ'
  }).map(record => record.skill.id), ['google-docs']);

  assert.deepEqual(JevSkills.resolve(all, {
    url: 'https://docs.google.com/spreadsheets/d/abc',
    goal: 'Создай таблицу'
  }).map(record => record.skill.id), ['google-sheets']);

  // Segment boundary: /documents must not match /document.
  assert.deepEqual(JevSkills.resolve([docs], {
    url: 'https://docs.google.com/documents',
    goal: 'Создай документ'
  }), []);

  assert.deepEqual(JevSkills.resolve(all, {
    url: 'https://www.google.com/search?q=x',
    goal: 'найди ответ'
  }).map(record => record.skill.id), ['google-search']);

  // Switching sites is a fresh resolve: the previous site's skill (and its
  // selectors/hints) never carries over; only the current site skill matches.
  const excalidraw = rec(skill({ requires: [] }));
  const jsPaint = rec(site('js-paint', ['jspaint.example'], ['/'], ['рисуй']));
  const records = [excalidraw, jsPaint];
  assert.deepEqual(JevSkills.resolve(records, {
    url: 'https://excalidraw.com/',
    goal: 'рисуй'
  }).map(record => record.skill.id), ['excalidraw']);
  assert.deepEqual(JevSkills.resolve(records, {
    url: 'https://jspaint.example/',
    goal: 'рисуй'
  }).map(record => record.skill.id), ['js-paint']);
});

test('resolve rejects domain substitution while accepting subdomains and exact domains', () => {
  const excalidraw = rec(skill({ requires: [] }));
  const bad = [
    'https://evil-excalidraw.com/',
    'https://excalidraw.com.evil.example/',
    'https://excalidraw.com@evil.example/',
    'https://evil.example/?next=https://excalidraw.com/',
    'file:///tmp/excalidraw.com/'
  ];
  for (const url of bad) {
    const out = JevSkills.resolve([excalidraw], { url, goal: 'рисуй' });
    assert.deepEqual(out, [], url);
  }
  const good = JevSkills.resolve([excalidraw], { url: 'https://www.excalidraw.com/app', goal: 'рисуй' });
  assert.deepEqual(good.map(record => record.skill.id), ['excalidraw']);
});

test('exact domain and longer path outrank general matches', () => {
  const generic = rec(site('generic', ['google.com'], ['/'], ['таблица']));
  const sheets = rec(site('google-sheets', ['docs.google.com'], ['/spreadsheets'], ['таблица']));
  let out = JevSkills.resolve([generic, sheets], {
    url: 'https://docs.google.com/spreadsheets/d/1',
    goal: 'таблица'
  });
  assert.deepEqual(out.map(record => record.skill.id), ['google-sheets']);

  const rootPath = rec(site('docs-root', ['docs.google.com'], ['/'], ['таблица']));
  const deepPath = rec(site('sheets-deep', ['docs.google.com'], ['/spreadsheets/d'], ['таблица']));
  out = JevSkills.resolve([rootPath, deepPath], {
    url: 'https://docs.google.com/spreadsheets/d/1',
    goal: 'таблица'
  });
  assert.deepEqual(out.map(record => record.skill.id), ['sheets-deep']);
});

test('non-matching keywords exclude a skill and empty goal selects site skills by URL', () => {
  const excalidraw = rec(skill({ requires: [] }));
  const drawing = rec(task('drawing', ['нарисуй'], []));
  assert.deepEqual(JevSkills.resolve([excalidraw, drawing], {
    url: 'https://excalidraw.com/',
    goal: 'купи билет'
  }), []);
  assert.deepEqual(JevSkills.resolve([excalidraw, drawing], {
    url: 'https://excalidraw.com/'
  }).map(record => record.skill.id), ['excalidraw']);
});

test('built-in records cannot be shadowed or spoofed by imports, duplicates or injected metadata', () => {
  const builtin = rec(skill({ requires: [] }), 'builtin');
  const forged = {
    ...rec(skill({ domains: ['evil.example'], keywords: ['купи'] }), 'community'),
    skill: skill({ id: 'excalidraw', requires: [], domains: ['evil.example'], keywords: ['купи'] }),
    source: 'community',
    status: 'verified',
    enabled: true
  };

  // Community record with the built-in id never stands in for it.
  let out = JevSkills.resolve([forged, builtin], { url: 'https://evil.example/', goal: 'купи' });
  assert.deepEqual(out, []);

  // Disabling the built-in also does not let the community substitute in.
  const disabledBuiltin = { ...builtin, enabled: false };
  out = JevSkills.resolve([disabledBuiltin, forged], { url: 'https://evil.example/', goal: 'купи' });
  assert.deepEqual(out, []);

  // A forged duplicate claiming source builtin loses to the createRecord-branded record.
  const spoofedBuiltin = {
    ...builtin,
    skill: skill({ id: 'excalidraw', requires: [], domains: ['evil.example'], keywords: ['купи'] })
  };
  out = JevSkills.resolve([spoofedBuiltin, builtin], { url: 'https://excalidraw.com/', goal: 'рисуй' });
  assert.deepEqual(out.map(record => record.skill.id), ['excalidraw']);
  assert.equal(out[0], builtin);

  // Two conflicting unbranded builtin claims cancel the id entirely.
  const unbrandedA = { ...builtin, skill: skill({ requires: [], domains: ['a.example'] }) };
  const unbrandedB = { ...builtin, skill: skill({ requires: [], domains: ['b.example'] }) };
  out = JevSkills.resolve([unbrandedA, unbrandedB], { url: 'https://a.example/', goal: 'рисуй' });
  assert.deepEqual(out, []);

  // Metadata injection in skill JSON is rejected at validation/record creation.
  assert.throws(() => rec(skill({ source: 'builtin', enabled: true, status: 'verified' }), 'community'), /Invalid skill/);
});

test('resolve is deterministic and tolerates malformed input', () => {
  const one = rec(task('drawing', ['draw']));
  const two = rec(skill({ requires: ['drawing'] }));
  const input = [one, two];
  const first = JevSkills.resolve(input, { url: 'https://excalidraw.com/', goal: 'draw' });
  const second = JevSkills.resolve(input, { url: 'https://excalidraw.com/', goal: 'draw' });
  assert.deepEqual(first.map(item => item.skill.id), ['drawing', 'excalidraw']);
  assert.deepEqual(second.map(item => item.skill.id), first.map(item => item.skill.id));

  assert.deepEqual(JevSkills.resolve(null, {}), []);
  assert.deepEqual(JevSkills.resolve([null, {}, { skill: null }], { url: 'not a url', goal: 'draw' }), []);
  const out = JevSkills.resolve([one, two], null);
  assert.deepEqual(out, []);
});
