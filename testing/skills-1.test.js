'use strict';
// Test-local contract stubs for neighbouring skill modules (JevSkills / JevSkillStore
// style). Production modules are owned by other slices; this file only validates and
// resolves the static skills/ catalog against the documented contract.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const SKILLS_DIR = path.join(ROOT, 'skills');
const INDEX_PATH = path.join(SKILLS_DIR, 'index.json');

const EXPECTED = {
  core: ['mouse-control', 'keyboard', 'drag-drop'],
  tasks: ['drawing', 'form-filling', 'data-extraction', 'research', 'price-comparison'],
  sites: [
    'excalidraw', 'google-search', 'google-sheets', 'google-docs', 'google-slides', 'google-maps',
    'youtube', 'amazon', 'booking', 'wordpress', 'oebb', 'demoqa'
  ]
};

const REQUIRED_KEYS = [
  'schemaVersion', 'id', 'version', 'name', 'type', 'domains', 'paths',
  'keywords', 'requires', 'hints', 'selectors', 'checks'
];

const TYPE_BY_DIR = { core: 'core', tasks: 'task', sites: 'site' };
const ID_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const VERSION_RE = /^\d+\.\d+\.\d+$/;
const HOST_RE = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
const CHECK_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

const readJson = file => JSON.parse(fs.readFileSync(file, 'utf8'));

function readIndex() {
  const index = readJson(INDEX_PATH);
  assert.deepEqual(Object.keys(index), ['skills'], 'index.json has only the skills key');
  assert.ok(Array.isArray(index.skills) && index.skills.length > 0);
  return index;
}

function loadSkills() {
  return readIndex().skills.map(rel => {
    const file = path.join(ROOT, rel);
    return { rel, file, dir: path.dirname(file), skill: readJson(file) };
  });
}

// Mock of JevSkills.validate(skill) contract ({ok, errors}) — test-local only.
function mockValidate(skill, expectedDirName, expectedType) {
  const errors = [];
  if (!skill || typeof skill !== 'object' || Array.isArray(skill)) return { ok: false, errors: ['skill must be an object'] };
  for (const key of REQUIRED_KEYS) if (!(key in skill)) errors.push(`missing field: ${key}`);
  for (const key of Object.keys(skill)) if (!REQUIRED_KEYS.includes(key)) errors.push(`unexpected field: ${key}`);
  if (skill.schemaVersion !== 1) errors.push('schemaVersion must be 1');
  if (typeof skill.id !== 'string' || !ID_RE.test(skill.id)) errors.push('id must match [a-z0-9-]');
  if (expectedDirName && skill.id !== expectedDirName) errors.push('id must equal directory name');
  if (typeof skill.version !== 'string' || !VERSION_RE.test(skill.version)) errors.push('version must be X.Y.Z');
  if (typeof skill.name !== 'string' || !skill.name.trim()) errors.push('name must be non-empty');
  if (!['core', 'task', 'site', 'personal'].includes(skill.type)) errors.push('unknown type');
  if (expectedType && skill.type !== expectedType) errors.push('type must match folder');
  for (const key of ['domains', 'paths', 'keywords', 'requires', 'hints', 'checks']) {
    if (!Array.isArray(skill[key]) || skill[key].some(v => typeof v !== 'string' || !v.trim())) {
      errors.push(`${key} must be an array of non-empty strings`);
    }
  }
  if (!skill.selectors || typeof skill.selectors !== 'object' || Array.isArray(skill.selectors)) {
    errors.push('selectors must be an object');
  } else {
    for (const [k, v] of Object.entries(skill.selectors)) {
      if (!k.trim() || typeof v !== 'string' || !v.trim()) errors.push('selectors must map names to strings');
    }
  }
  if (Array.isArray(skill.domains)) {
    for (const d of skill.domains) {
      if (!HOST_RE.test(d)) errors.push(`invalid exact domain: ${d}`);
    }
    if (skill.type === 'site' && skill.domains.length === 0) errors.push('site requires a domain');
  }
  if (Array.isArray(skill.paths)) {
    for (const p of skill.paths) {
      if (typeof p !== 'string' || !p.startsWith('/') || p.includes('*') || p.includes('?') || /\s/.test(p)) {
        errors.push(`invalid path prefix: ${p}`);
      }
      if (p.length > 1 && p.endsWith('/')) errors.push(`path prefix must not end with /: ${p}`);
    }
    if (skill.type === 'site' && skill.paths.length === 0) errors.push('site requires a path');
  }
  if (Array.isArray(skill.requires)) {
    for (const r of skill.requires) if (!ID_RE.test(r)) errors.push(`invalid requires id: ${r}`);
  }
  if (Array.isArray(skill.hints)) {
    for (const h of skill.hints) if (h.length > 200) errors.push(`hint too long: ${h.slice(0, 24)}...`);
  }
  if (Array.isArray(skill.checks)) {
    for (const c of skill.checks) if (!CHECK_RE.test(c)) errors.push(`invalid check id: ${c}`);
  }
  return { ok: errors.length === 0, errors };
}

const UNSAFE_RE = /<script|javascript:|eval\s*\(|new\s+Function|fetch\s*\(|XMLHttpRequest|child_process|require\s*\(|https?:\/\//i;

function assertNoRemoteCode(text, label) {
  const bad = UNSAFE_RE.test(text);
  assert.equal(bad, false, `${label} must not contain executable or remote-code constructs`);
}

function parseFrontmatter(md, label) {
  const m = /^---\n([\s\S]*?)\n---\n/.exec(md);
  assert.ok(m, `${label} must start with YAML frontmatter`);
  const meta = {};
  for (const line of m[1].split('\n')) {
    const kv = /^([a-z]+):\s*(.+)$/.exec(line);
    if (kv) meta[kv[1]] = kv[2].trim();
  }
  assert.ok(meta.name, `${label} frontmatter has name`);
  assert.ok(meta.description, `${label} frontmatter has description`);
  return meta;
}

test('index.json lists every catalog skill and matches directory layout', () => {
  const res = readIndex();
  const expectedRel = [];
  for (const [folder, ids] of Object.entries(EXPECTED)) {
    for (const id of ids) expectedRel.push(`skills/${folder}/${id}/skill.json`);
  }
  assert.deepEqual([...res.skills].sort(), [...expectedRel].sort());

  const seen = new Set();
  for (const rel of res.skills) {
    const file = path.join(ROOT, rel);
    assert.ok(fs.existsSync(file), `${rel} exists`);
    assert.equal(fs.existsSync(path.join(path.dirname(file), 'SKILL.md')), true, `SKILL.md beside ${rel}`);
    assert.equal(seen.has(rel), false, `duplicate index entry ${rel}`);
    seen.add(rel);
  }

  // No skill.json or SKILL.md on disk that is absent from index.json.
  for (const folder of Object.keys(TYPE_BY_DIR)) {
    const base = path.join(SKILLS_DIR, folder);
    for (const id of fs.readdirSync(base)) {
      const rel = `skills/${folder}/${id}/skill.json`;
      assert.ok(res.skills.includes(rel), `${rel} is indexed`);
      assert.ok(fs.existsSync(path.join(base, id, 'SKILL.md')), `SKILL.md exists for ${rel}`);
    }
  }
});

test('all 20 skill.json files pass the validation contract', () => {
  const loaded = loadSkills();
  assert.equal(loaded.length, 20);
  const ids = new Set();
  for (const { rel, file, skill } of loaded) {
    const folder = path.relative(SKILLS_DIR, file).split(path.sep)[0];
    const dirName = path.basename(path.dirname(file));
    const res = mockValidate(skill, dirName, TYPE_BY_DIR[folder]);
    assert.deepEqual(res.errors, [], `${rel}: ${res.errors.join('; ')}`);
    assert.equal(ids.has(skill.id), false, `duplicate id ${skill.id}`);
    ids.add(skill.id);
    assertNoRemoteCode(fs.readFileSync(file, 'utf8'), rel);
  }
  const byId = Object.fromEntries(loaded.map(x => [x.skill.id, x.skill]));
  assert.equal(byId.excalidraw.type, 'site');
  assert.deepEqual(byId.excalidraw.domains.includes('excalidraw.com'), true);
  assert.equal(byId.excalidraw.requires.includes('drawing'), true);
  assert.deepEqual(byId.excalidraw.selectors, { canvas: 'canvas' });
  assert.equal(byId.drawing.type, 'task');
  assert.ok(byId.drawing.requires.includes('mouse-control'));
  assert.equal(byId['drag-drop'].requires.includes('mouse-control'), true);
});

test('dependencies exist, are acyclic, and every type has its required core/task links', () => {
  const loaded = loadSkills();
  const byId = Object.fromEntries(loaded.map(x => [x.skill.id, x.skill]));
  for (const s of Object.values(byId)) {
    for (const dep of s.requires) {
      assert.ok(byId[dep], `${s.id} requires unknown ${dep}`);
      assert.notEqual(dep, s.id, `${s.id} must not self-depend`);
    }
  }
  // Cycle detection over the declared requires graph.
  const state = new Map();
  const visit = (id, trail) => {
    if (state.get(id) === 1) assert.fail(`dependency cycle: ${[...trail, id].join(' -> ')}`);
    if (state.get(id) === 2) return;
    state.set(id, 1);
    for (const dep of byId[id].requires) visit(dep, [...trail, id]);
    state.set(id, 2);
  };
  for (const id of Object.keys(byId)) visit(id, []);
});

test('SKILL.md files are original markdown with required frontmatter and instructions', () => {
  const loaded = loadSkills();
  for (const { skill, dir, rel } of loaded) {
    const mdPath = path.join(dir, 'SKILL.md');
    const md = fs.readFileSync(mdPath, 'utf8');
    assert.ok(md.length > 300, `${rel} SKILL.md has instructions`);
    const meta = parseFrontmatter(md, rel);
    assert.equal(meta.name, skill.id, `${rel} frontmatter name equals skill id`);
    assert.ok(meta.description.length > 20, `${rel} has a descriptive summary`);
    assert.match(md, /^#\s+\S+/m, `${rel} has a markdown heading`);
    assert.equal(md.includes('```'), false, `${rel} must not embed executable code fences`);
    assert.equal(/<[a-z][^>]*>/i.test(md), false, `${rel} must not embed HTML`);
    assertNoRemoteCode(md, rel);
  }
});

test('domain/path matching is exact and dependency-ordered with JevSkills', () => {
  const core = require('../src/skills/jev-skills.js');
  const records = loadSkills().map(({ skill }) => {
    assert.deepEqual(core.validate(skill), {ok: true, errors: []}, skill.id);
    return core.createRecord(skill, 'builtin');
  });
  const resolveIds = (url, goal) => core.resolve(records, {url, goal}).map(r => r.skill.id);

  const face = resolveIds('https://excalidraw.com/', 'Нарисуй улыбающееся лицо в Excalidraw');
  assert.equal(face[0], 'mouse-control');
  assert.ok(face.indexOf('keyboard') < face.indexOf('drawing'));
  assert.ok(face.indexOf('drawing') < face.indexOf('excalidraw'));
  assert.equal(face.includes('google-search'), false);

  const lookalike = resolveIds('https://evil-excalidraw.com/', 'draw face');
  assert.equal(lookalike.includes('excalidraw'), false, 'host suffix spoof must not select the site skill');
  const lookalike2 = resolveIds('https://excalidraw.com.evil.example/', 'draw face');
  assert.equal(lookalike2.includes('excalidraw'), false, 'subdomain spoof must not select the site skill');
  assert.equal(lookalike.includes('drawing'), true, 'task skill still applies by keyword');

  // Same host, different path: /maps wins over google-search, Docs/Sheets stay separate.
  const mapsOrder = resolveIds('https://www.google.com/maps/search/pizza', 'найди кафе');
  assert.equal(mapsOrder.includes('google-maps'), true);
  assert.equal(mapsOrder.includes('google-search'), false);
  assert.ok(mapsOrder.indexOf('keyboard') < mapsOrder.indexOf('research'));
  assert.ok(mapsOrder.indexOf('mouse-control') < mapsOrder.indexOf('research'));
  assert.ok(mapsOrder.indexOf('research') < mapsOrder.indexOf('google-maps'));
  const mapsOnly = resolveIds('https://www.google.com/maps', 'maps').slice(-1)[0];
  assert.equal(mapsOnly, 'google-maps');
  const sheets = resolveIds('https://docs.google.com/spreadsheets/d/1', 'таблица формула');
  assert.equal(sheets.includes('google-sheets'), true);
  assert.equal(sheets.includes('google-docs'), false);
  const docs = resolveIds('https://docs.google.com/document/d/1', 'документ текст');
  assert.equal(docs.includes('google-docs'), true);
  assert.equal(docs.includes('google-sheets'), false);
});

test('no two site skills claim the same domain and path prefix', () => {
  const pairs = new Map();
  for (const { skill } of loadSkills()) {
    if (skill.type !== 'site') continue;
    for (const d of skill.domains) {
      for (const p of skill.paths) {
        const key = `${d}${p}`;
        assert.equal(pairs.has(key), false, `conflict for ${key}: ${pairs.get(key)} and ${skill.id}`);
        pairs.set(key, skill.id);
      }
    }
  }
});
