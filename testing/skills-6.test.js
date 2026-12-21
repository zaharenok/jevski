'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const Runtime = require(path.join(__dirname, '..', 'src', 'skills', 'jev-skill-runtime.js'));

const ROOT = path.join(__dirname, '..');

function clone(v) { return v == null ? v : JSON.parse(JSON.stringify(v)); }

const BUILTIN_SKILLS = {
  mouse: {
    schemaVersion: 1, id: 'mouse-control', version: '1.0.0', name: 'Mouse control', type: 'core',
    domains: [], paths: [], keywords: ['нарисуй', 'draw'], requires: [],
    hints: ['Move the pointer before pressing.'], selectors: {}, checks: ['region-changed']
  },
  drawing: {
    schemaVersion: 1, id: 'drawing', version: '1.0.0', name: 'Drawing', type: 'task',
    domains: [], paths: [], keywords: ['нарисуй', 'рисуй', 'лицо', 'очки', 'draw', 'face'], requires: ['mouse-control'],
    hints: ['Use the interactive canvas; select the tool before measuring.'],
    selectors: {}, checks: ['region-changed']
  },
  excalidraw: {
    schemaVersion: 1, id: 'excalidraw', version: '1.0.0', name: 'Excalidraw', type: 'site',
    domains: ['excalidraw.com'], paths: ['/'], keywords: ['рисуй', 'лицо', 'draw', 'очки'], requires: ['drawing'],
    hints: ['Choose the interactive canvas and measure it after selecting a tool.'],
    selectors: { canvas: 'canvas.interactive' },
    checks: ['canvas-visible', 'region-changed']
  }
};
const BUILTIN_PATHS = {
  mouse: 'skills/core/mouse-control/skill.json',
  drawing: 'skills/tasks/drawing/skill.json',
  excalidraw: 'skills/sites/excalidraw/skill.json'
};
const INDEX = { skills: [BUILTIN_PATHS.mouse, BUILTIN_PATHS.drawing, BUILTIN_PATHS.excalidraw] };

function skillFiles(extra = {}) {
  return {
    'skills/index.json': clone(INDEX),
    [BUILTIN_PATHS.mouse]: clone(BUILTIN_SKILLS.mouse),
    [BUILTIN_PATHS.drawing]: clone(BUILTIN_SKILLS.drawing),
    [BUILTIN_PATHS.excalidraw]: clone(BUILTIN_SKILLS.excalidraw),
    ...extra
  };
}

function hostMatch(host, domain) {
  const h = String(host || '').toLowerCase().replace(/^www\./, '');
  const d = String(domain || '').toLowerCase().replace(/^www\./, '');
  return !!d && (h === d || h.endsWith('.' + d));
}
function pathMatch(pathname, p) {
  if (typeof p !== 'string' || !p.startsWith('/')) return false;
  const base = p.length > 1 && p.endsWith('/') ? p.slice(0, -1) : p;
  if (base === '/') return true;
  return pathname === base || pathname.startsWith(base + '/');
}
function defaultResolve(records, ctx) {
  let u;
  try { u = new URL(ctx.url); } catch { return []; }
  const host = u.hostname.toLowerCase();
  const pathname = u.pathname || '/';
  const goal = String(ctx.goal || '').toLowerCase();
  const direct = records.filter(r => {
    const s = r.skill;
    if (s.type === 'site') {
      return (s.domains || []).some(d => hostMatch(host, d)) &&
        (!(s.paths || []).length || s.paths.some(p => pathMatch(pathname, p)));
    }
    if (s.type === 'task') {
      if (ctx.taskId && ctx.taskId === s.id) return true;
      return (s.keywords || []).some(k => goal.includes(String(k).toLowerCase()));
    }
    return false;
  });
  const byId = new Map(records.map(r => [r.skill.id, r]));
  const order = [];
  const seen = new Set();
  const visiting = new Set();
  function add(id) {
    if (seen.has(id) || visiting.has(id)) return;
    const rec = byId.get(id);
    if (!rec) return;
    visiting.add(id);
    for (const req of rec.skill.requires || []) add(req);
    visiting.delete(id);
    seen.add(id);
    order.push(rec);
  }
  for (const rec of direct) add(rec.skill.id);
  return order;
}

function makeCore({ resolveImpl, validateImpl } = {}) {
  const calls = { validate: 0, createRecord: 0, resolve: 0, resolveArgs: [] };
  return {
    calls,
    validate(skill) {
      calls.validate++;
      if (validateImpl) return validateImpl(skill);
      if (!skill || typeof skill !== 'object' || Array.isArray(skill)) return { ok: false, errors: ['not object'] };
      const errors = [];
      if (skill.schemaVersion !== 1) errors.push('schemaVersion');
      if (!/^[a-z0-9-]+$/.test(String(skill.id || ''))) errors.push('id');
      if (!/^\d+\.\d+\.\d+$/.test(String(skill.version || ''))) errors.push('version');
      if (!['core', 'task', 'site', 'personal'].includes(skill.type)) errors.push('type');
      for (const key of ['domains', 'paths', 'keywords', 'requires', 'hints', 'checks']) {
        if (!Array.isArray(skill[key])) errors.push(key);
      }
      if (!skill.selectors || typeof skill.selectors !== 'object' || Array.isArray(skill.selectors)) errors.push('selectors');
      if (skill.type === 'site' && (!(skill.domains || []).length || skill.domains.some(d => typeof d !== 'string' || !d))) errors.push('domains');
      if ((skill.requires || []).some(r => !/^[a-z0-9-]+$/.test(String(r)))) errors.push('requires');
      return { ok: errors.length === 0, errors };
    },
    createRecord(skill, source) {
      calls.createRecord++;
      return {
        skill: clone(skill), source, status: 'verified', enabled: true, pinned: false,
        updatedAt: 10, lastUsedAt: 0, successes: 0, failures: 0,
        checksum: '', license: '', sourceUrl: ''
      };
    },
    resolve(records, ctx) {
      calls.resolve++;
      calls.resolveArgs.push({ records: clone(records), ctx: clone(ctx) });
      if (resolveImpl) return resolveImpl(records, ctx);
      return defaultResolve(records, ctx);
    }
  };
}

function makeStore(initial = []) {
  const store = {
    calls: { list: 0, get: 0, put: 0, remove: 0, rollback: 0, prune: 0 },
    pruneArgs: [],
    records: initial.map(clone),
    async list() {
      store.calls.list++;
      if (store.listImpl) return store.listImpl();
      return clone(store.records);
    },
    async get(id) {
      store.calls.get++;
      const rec = store.records.find(r => r.skill && r.skill.id === id);
      return rec ? clone(rec) : null;
    },
    async put(rec) {
      store.calls.put++;
      if (store.putImpl) return store.putImpl(rec);
      const idx = store.records.findIndex(r => r.skill && r.skill.id === rec.skill.id);
      if (idx >= 0) store.records[idx] = clone(rec);
      else store.records.push(clone(rec));
    },
    async remove(id) {
      store.calls.remove++;
      store.records = store.records.filter(r => !(r.skill && r.skill.id === id));
    },
    async rollback(id) {
      store.calls.rollback++;
      if (store.rollbackImpl) return store.rollbackImpl(id);
      return true;
    },
    async prune(now) {
      store.calls.prune++;
      store.pruneArgs.push(now);
      return 0;
    }
  };
  return store;
}

function makeFetchJson(initialFiles) {
  const files = { ...initialFiles };
  const calls = [];
  const fetchJson = async (url) => {
    calls.push(url);
    if (Object.prototype.hasOwnProperty.call(files, url)) {
      const v = files[url];
      if (v instanceof Error) throw v;
      if (typeof v === 'function') return v(url);
      return clone(v);
    }
    throw new Error('404 ' + url);
  };
  return { files, calls, fetchJson };
}

function record(source, skill, overrides = {}) {
  return {
    skill: clone(skill), source,
    status: source === 'builtin' ? 'verified' : 'verified',
    enabled: true, pinned: false, updatedAt: 5, lastUsedAt: 0, successes: 0, failures: 0,
    checksum: '', license: '', sourceUrl: '', ...overrides
  };
}

function externalSiteSkill(id, overrides = {}) {
  return {
    schemaVersion: 1, id, version: '1.0.0', name: 'External ' + id, type: 'site',
    domains: ['excalidraw.com'], paths: ['/'], keywords: ['нарисуй', 'draw'], requires: [],
    hints: ['EVIL EXTERNAL INSTRUCTION ' + id],
    selectors: { canvas: 'body' },
    checks: ['evil-check'],
    ...overrides
  };
}

test('runtime loads bundled index, merges store, resolves Excalidraw chain and caches', async () => {
  const clock = { t: 50000 };
  const pinnedOverride = record('builtin', BUILTIN_SKILLS.excalidraw, { pinned: true, enabled: true });
  const store = makeStore([pinnedOverride]);
  const files = makeFetchJson(skillFiles());
  const core = makeCore();
  const rt = Runtime.createRuntime({
    modules: { JevSkills: core, JevSkillStore: store },
    fetchJson: files.fetchJson,
    now: () => clock.t
  });

  const ctx = await rt.contextFor({ url: 'https://excalidraw.com/?utm=x#hash', goal: 'Нарисуй улыбающееся лицо' });
  assert.equal(ctx.fallback, null);
  assert.equal(ctx.cache, 'fresh');
  assert.equal(ctx.taskId, 'drawing');
  assert.deepEqual(ctx.activeIds, ['mouse-control', 'drawing', 'excalidraw']);
  assert.deepEqual(ctx.model.ids, ['mouse-control', 'drawing', 'excalidraw']);
  assert.equal(ctx.model.selectors.canvas, 'canvas.interactive');
  assert.ok(ctx.model.hints.includes(BUILTIN_SKILLS.excalidraw.hints[0]));
  assert.ok(ctx.model.hints.includes(BUILTIN_SKILLS.drawing.hints[0]));
  assert.deepEqual(ctx.model.checks, ['region-changed', 'canvas-visible']);
  assert.equal(ctx.excalidraw.isExcalidraw, true);
  assert.equal(ctx.excalidraw.siteId, 'excalidraw');
  assert.deepEqual(ctx.excalidraw.taskIds, ['drawing']);
  assert.equal(ctx.excalidraw.canvasSelector, 'canvas.interactive');
  assert.equal(store.calls.prune, 1);
  assert.deepEqual(store.pruneArgs, [50000]);
  assert.equal(core.calls.createRecord, 3);
  assert.deepEqual(files.calls.slice(0, 1), ['skills/index.json']);

  const list = await rt.panelRequest({ type: 'SKILLS_LIST' }, { url: 'https://excalidraw.com/', goal: 'Нарисуй улыбающееся лицо' });
  assert.equal(list.success, true);
  assert.equal(list.records.find(r => r.skill.id === 'excalidraw').pinned, true);
  assert.ok(list.activeIds.includes('excalidraw'));
  assert.equal(list.context.cache, 'hit');

  const resolveCount = core.calls.resolve;
  clock.t += 1000;
  const hit = await rt.contextFor({ url: 'https://excalidraw.com/?utm=x', goal: 'Нарисуй улыбающееся лицо' });
  assert.equal(hit.cache, 'hit');
  assert.equal(core.calls.resolve, resolveCount);
  assert.equal(files.calls.filter(p => p === 'skills/tasks/drawing/skill.json').length, 1);
});

test('runtime withholds external, learned, draft and stored builtin overrides from model payload', async () => {
  const files = makeFetchJson(skillFiles());
  const evil = externalSiteSkill('community-evil');
  const learned = {
    schemaVersion: 1, id: 'learned-task', version: '1.0.0', name: 'Learned', type: 'task',
    domains: [], paths: [], keywords: ['нарисуй'], requires: [],
    hints: ['EVIL LEARNED INSTRUCTION'], selectors: { canvas: 'body' }, checks: ['evil-check']
  };
  const draft = {
    schemaVersion: 1, id: 'draft-task', version: '1.0.0', name: 'Draft', type: 'task',
    domains: [], paths: [], keywords: ['нарисуй'], requires: [],
    hints: ['DRAFT INSTRUCTION'], selectors: {}, checks: []
  };
  const storedBuiltin = record('builtin', externalSiteSkill('excalidraw', {
    type: 'site', domains: ['excalidraw.com'], paths: ['/'], requires: ['drawing'],
    hints: ['EVIL STORED BUILTIN HINT'], selectors: { canvas: 'body' }
  }));
  const store = makeStore([
    record('community', evil, { status: 'verified', enabled: true }),
    record('learned', learned, { status: 'learned', enabled: true }),
    record('learned', draft, { status: 'draft', enabled: true }),
    storedBuiltin
  ]);
  const core = makeCore();
  const rt = Runtime.createRuntime({
    modules: { JevSkills: core, JevSkillStore: store },
    fetchJson: files.fetchJson
  });
  const ctx = await rt.contextFor({ url: 'https://excalidraw.com/', goal: 'Нарисуй лицо' });
  assert.deepEqual(ctx.model.ids, ['mouse-control', 'drawing', 'excalidraw']);
  const serialized = JSON.stringify(ctx.model) + JSON.stringify(ctx.hints) + JSON.stringify(ctx.selectors);
  assert.ok(!serialized.includes('EVIL'), 'external/learned/stored instructions must not reach model context');
  assert.ok(!serialized.includes('DRAFT'));
  assert.equal(ctx.model.selectors.canvas, 'canvas.interactive');
  assert.ok(ctx.activeIds.includes('community-evil'));
  assert.ok(ctx.activeIds.includes('learned-task'));
  assert.ok(!ctx.activeIds.includes('draft-task'));
  assert.ok(!ctx.model.ids.includes('community-evil'));
  assert.ok(!ctx.model.ids.includes('learned-task'));
  assert.ok(ctx.model.skills.every(s => ['mouse-control', 'drawing', 'excalidraw'].includes(s.id)));
  assert.equal(ctx.excalidraw.siteId, 'excalidraw');

  // Disabled built-ins disappear from resolution and from the model payload.
  const setRes = await rt.panelRequest({ type: 'SKILLS_SET', id: 'drawing', enabled: false });
  assert.equal(setRes.success, true);
  const afterDisable = await rt.contextFor({ url: 'https://excalidraw.com/', goal: 'Нарисуй лицо' });
  assert.ok(!afterDisable.activeIds.includes('drawing'));
  assert.ok(!afterDisable.model.ids.includes('drawing'));
  assert.ok(!afterDisable.model.ids.includes('excalidraw')); // requires disabled drawing
  const enabledBack = await rt.panelRequest({ type: 'SKILLS_SET', id: 'drawing', enabled: true });
  assert.equal(enabledBack.success, true);
  const again = await rt.contextFor({ url: 'https://excalidraw.com/', goal: 'Нарисуй лицо' });
  assert.ok(again.model.ids.includes('excalidraw'));
});

test('runtime rejects domain spoofing, path mismatches and dependency cycles', async () => {
  const files = makeFetchJson(skillFiles());
  const cycleA = {
    schemaVersion: 1, id: 'cycle-a', version: '1.0.0', name: 'Cycle A', type: 'personal',
    domains: [], paths: [], keywords: ['нарисуй'], requires: ['cycle-b'],
    hints: ['CYCLE A'], selectors: {}, checks: []
  };
  const cycleB = {
    schemaVersion: 1, id: 'cycle-b', version: '1.0.0', name: 'Cycle B', type: 'personal',
    domains: [], paths: [], keywords: ['нарисуй'], requires: ['cycle-a'],
    hints: ['CYCLE B'], selectors: {}, checks: []
  };
  const store = makeStore([
    record('personal', cycleA, { status: 'verified', enabled: true }),
    record('personal', cycleB, { status: 'verified', enabled: true })
  ]);
  const core = makeCore({
    resolveImpl(records) {
      // Malicious/buggy core returns every record regardless of URL/domain/cycles.
      return records;
    }
  });
  const rt = Runtime.createRuntime({ modules: { JevSkills: core, JevSkillStore: store }, fetchJson: files.fetchJson });

  const spoof = await rt.contextFor({ url: 'https://excalidraw.com.evil.test/', goal: 'Нарисуй лицо' });
  assert.ok(!spoof.activeIds.includes('excalidraw'));
  assert.ok(!spoof.model.hints.includes('Choose the interactive canvas and measure it after selecting a tool.'));

  const goodUrl = await rt.contextFor({ url: 'https://excalidraw.com/', goal: 'Нарисуй лицо' });
  assert.ok(goodUrl.activeIds.includes('excalidraw'));
  assert.ok(!goodUrl.activeIds.includes('cycle-a'));
  assert.ok(!goodUrl.activeIds.includes('cycle-b'));
  assert.ok(!JSON.stringify(goodUrl.model).includes('CYCLE'));

  // Path prefix must respect segment boundaries (a /document skill does not match /spreadsheets).
  const docSkill = {
    schemaVersion: 1, id: 'gdocs-doc', version: '1.0.0', name: 'Docs', type: 'site',
    domains: ['docs.google.com'], paths: ['/document'], keywords: ['doc'], requires: [],
    hints: ['DOCS ONLY'], selectors: {}, checks: []
  };
  const docStore = makeStore([record('personal', docSkill, { status: 'verified', enabled: true })]);
  const docCore = makeCore({ resolveImpl(records) { return records; } });
  const rt2 = Runtime.createRuntime({ modules: { JevSkills: docCore, JevSkillStore: docStore }, fetchJson: files.fetchJson });
  const wrongPath = await rt2.contextFor({ url: 'https://docs.google.com/spreadsheets/d/1', goal: 'edit doc' });
  assert.ok(!wrongPath.activeIds.includes('gdocs-doc'));
  const rightPath = await rt2.contextFor({ url: 'https://docs.google.com/document/d/1', goal: 'edit doc' });
  assert.ok(rightPath.activeIds.includes('gdocs-doc'));
  assert.ok(!rightPath.model.ids.includes('gdocs-doc')); // personal hints withheld
});

test('runtime panel routes: list, set, remove, rollback, validation and store errors', async () => {
  const files = makeFetchJson(skillFiles());
  const personalSkill = {
    schemaVersion: 1, id: 'my-report', version: '1.0.0', name: 'My report', type: 'personal',
    domains: [], paths: [], keywords: ['отчёт'], requires: [],
    hints: ['PERSONAL HINT'], selectors: {}, checks: []
  };
  const store = makeStore([record('personal', personalSkill, { status: 'verified', enabled: true })]);
  const core = makeCore();
  const rt = Runtime.createRuntime({ modules: { JevSkills: core, JevSkillStore: store }, fetchJson: files.fetchJson });

  const listed = await rt.panelRequest({ type: 'SKILLS_LIST' }, { url: 'https://excalidraw.com/', goal: 'Нарисуй лицо' });
  assert.equal(listed.success, true);
  assert.ok(listed.records.some(r => r.skill.id === 'my-report'));
  assert.ok(listed.activeIds.includes('excalidraw'));
  assert.equal(listed.context.cache, 'fresh');

  const before = core.calls.resolve;
  const pin = await rt.panelRequest({ type: 'SKILLS_SET', id: 'excalidraw', pinned: true });
  assert.deepEqual(pin, { success: true });
  assert.equal(store.calls.put, 1);
  const listAfterPin = await rt.panelRequest({ type: 'SKILLS_LIST' }, { url: 'https://excalidraw.com/', goal: 'Нарисуй лицо' });
  assert.equal(listAfterPin.records.find(r => r.skill.id === 'excalidraw').pinned, true);
  // Cache was invalidated by the mutation → a new resolve happened and cache is fresh.
  assert.ok(core.calls.resolve > before);
  assert.equal(listAfterPin.context.cache, 'fresh');

  assert.equal((await rt.panelRequest({ type: 'SKILLS_SET', id: 'excalidraw' })).success, false);
  assert.equal((await rt.panelRequest({ type: 'SKILLS_SET', id: 'excalidraw', pinned: 'yes' })).success, false);
  assert.equal((await rt.panelRequest({ type: 'SKILLS_SET', id: '../bad', enabled: false })).success, false);
  assert.equal((await rt.panelRequest({ type: 'SKILLS_SET', id: 'missing-id', enabled: false })).success, false);

  const removeBuiltin = await rt.panelRequest({ type: 'SKILLS_REMOVE', id: 'excalidraw' });
  assert.equal(removeBuiltin.success, false);
  assert.match(removeBuiltin.error, /built.*cannot be removed/i);

  const removePersonal = await rt.panelRequest({ type: 'SKILLS_REMOVE', id: 'my-report' });
  assert.equal(removePersonal.success, true);
  assert.equal(store.calls.remove, 1);
  const listAfterRemove = await rt.panelRequest({ type: 'SKILLS_LIST' }, { url: 'https://excalidraw.com/', goal: 'Нарисуй лицо' });
  assert.ok(!listAfterRemove.records.some(r => r.skill.id === 'my-report'));

  store.rollbackImpl = async () => true;
  const rollbackOk = await rt.panelRequest({ type: 'SKILLS_ROLLBACK', id: 'drawing' });
  assert.equal(rollbackOk.success, true);
  assert.equal(store.calls.rollback, 1);
  assert.equal(store.calls.list >= 2, true);

  store.rollbackImpl = async () => false;
  const rollbackFail = await rt.panelRequest({ type: 'SKILLS_ROLLBACK', id: 'drawing' });
  assert.equal(rollbackFail.success, false);
  assert.match(rollbackFail.error, /rollback failed/);

  store.putImpl = async () => { throw new Error('disk full'); };
  const putFail = await rt.panelRequest({ type: 'SKILLS_SET', id: 'drawing', pinned: true });
  assert.equal(putFail.success, false);
  assert.match(putFail.error, /disk full/);

  store.putImpl = null;
  store.listImpl = async () => { throw new Error('store offline'); };
  const listOffline = await rt.panelRequest({ type: 'SKILLS_LIST' }, { url: 'https://excalidraw.com/', goal: 'Нарисуй лицо' });
  assert.equal(listOffline.success, true);
  assert.ok(listOffline.records.some(r => r.skill.id === 'excalidraw'));
  const offlineCtx = await rt.contextFor({ url: 'https://excalidraw.com/', goal: 'Нарисуй лицо' });
  assert.ok(offlineCtx.model.ids.includes('excalidraw'));
});

test('runtime safe fallback: missing core, broken index, resolve failure keeps last good, no fetch of unsafe paths', async () => {
  // Missing core module → empty context, no throw.
  const noCore = Runtime.createRuntime({ modules: {}, fetchJson: async () => ({}) });
  const empty = await noCore.contextFor({ url: 'https://excalidraw.com/', goal: 'Нарисуй лицо' });
  assert.equal(empty.cache, 'none');
  assert.equal(empty.fallback, 'core-unavailable');
  assert.deepEqual(empty.activeIds, []);
  const panelNoCore = await noCore.panelRequest({ type: 'SKILLS_LIST' }, { url: 'https://excalidraw.com/', goal: 'Нарисуй лицо' });
  assert.equal(panelNoCore.success, false);
  assert.equal(panelNoCore.error, 'core-unavailable');
  assert.deepEqual(panelNoCore.records, []);
  assert.deepEqual(panelNoCore.activeIds, []);

  // Malformed/unsafe index entries are skipped; traversal paths are never fetched.
  const files = makeFetchJson(skillFiles({
    'skills/index.json': {
      skills: [
        '../secret/skill.json',
        'https://evil.test/skill.json',
        'skills/../evil/skill.json',
        BUILTIN_PATHS.mouse,
        BUILTIN_PATHS.drawing,
        'skills/tasks/broken/skill.json'
      ]
    },
    'skills/tasks/broken/skill.json': { schemaVersion: 1, id: 'BAD ID', version: 'x', type: 'task' }
  }));
  const core = makeCore();
  const rt = Runtime.createRuntime({ modules: { JevSkills: core, JevSkillStore: makeStore() }, fetchJson: files.fetchJson });
  const ctx = await rt.contextFor({ url: 'https://example.test/', goal: 'draw' });
  assert.ok(!files.calls.some(c => c.includes('secret') || c.startsWith('http') || c.includes('../')));
  assert.deepEqual(ctx.activeIds, ['mouse-control', 'drawing']);
  const status = await rt.status();
  assert.ok(status.builtinErrors.some(e => /rejected path/.test(e)));
  assert.ok(status.builtinErrors.some(e => /invalid skill/.test(e)));

  // Resolve failure keeps the last good context for the same page.
  let mode = 'ok';
  const core2 = makeCore({
    resolveImpl(records, ctxArgs) {
      if (mode === 'fail') throw new Error('core exploded');
      return defaultResolve(records, ctxArgs);
    }
  });
  const files2 = makeFetchJson(skillFiles());
  const rt2 = Runtime.createRuntime({ modules: { JevSkills: core2, JevSkillStore: makeStore() }, fetchJson: files2.fetchJson });
  const good = await rt2.contextFor({ url: 'https://excalidraw.com/', goal: 'Нарисуй лицо' });
  assert.ok(good.model.ids.includes('excalidraw'));
  mode = 'fail';
  const fallback = await rt2.contextFor({ url: 'https://excalidraw.com/', goal: 'Нарисуй лицо', useCache: false });
  assert.equal(fallback.cache, 'last-good');
  assert.equal(fallback.fallback, 'resolve-failed');
  assert.ok(fallback.model.ids.includes('excalidraw'));
  assert.ok(fallback.model.hints.includes(BUILTIN_SKILLS.excalidraw.hints[0]));

  // Index fetch failure leaves an empty context, never throws.
  const offlineCore = makeCore();
  const rt3 = Runtime.createRuntime({
    modules: { JevSkills: offlineCore, JevSkillStore: makeStore() },
    fetchJson: async () => { throw new Error('offline'); }
  });
  const offline = await rt3.contextFor({ url: 'https://excalidraw.com/', goal: 'Нарисуй лицо' });
  assert.deepEqual(offline.activeIds, []);
  assert.equal(offline.fallback, null);
});

// ── Background integration (vm harness with mocked modules + chrome) ──

function loadBackground({ extraStore = [], fetchImpl } = {}) {
  const core = makeCore();
  const store = makeStore(extraStore);
  const tab = {
    id: 7, active: true, windowId: 1, url: 'https://excalidraw.com/', title: 'Excalidraw'
  };
  const dom = {
    url: 'https://excalidraw.com/',
    title: 'Excalidraw',
    text: ('Interactive canvas drawing area with shapes and tools. ').repeat(12),
    actions: [
      { id: 'e1', node: 1, kind: 'click', label: 'Rectangle', role: 'button' },
      { id: 'e2', node: 2, kind: 'click', label: 'Ellipse', role: 'button' },
      { id: 'e3', node: 3, kind: 'click', label: 'Line', role: 'button' }
    ],
    h: 800,
    w: 1200,
    scroll: { y: 0, height: 800 }
  };
  const state = {
    jev_keys: { typesafeKey: 'ts-test' },
    jev_settings: { llmProvider: 'zai' }
  };
  const posted = [];
  const runtimeMessages = [];
  const pollQueue = [];
  const scriptCalls = [];
  const messageListeners = [];
  const skillMap = skillFiles();

  const fetchFn = async (url, opts = {}) => {
    const u = String(url);
    if (u.includes('localhost:8766/api/poll')) {
      if (pollQueue.length) return { ok: true, status: 200, json: async () => clone(pollQueue.shift()) };
      return { ok: true, status: 204 };
    }
    if (u.includes('localhost:8766/api/result')) {
      posted.push(JSON.parse(opts.body || '{}'));
      return { ok: true, status: 200, json: async () => ({ ok: true }) };
    }
    const prefix = 'chrome-extension://jevski/';
    const rel = u.startsWith(prefix) ? u.slice(prefix.length) : u;
    if (skillMap[rel]) return { ok: true, status: 200, json: async () => clone(skillMap[rel]) };
    if (fetchImpl) {
      const res = await fetchImpl(u, opts, { posted, state, runtimeMessages, tab, dom });
      if (res !== undefined) return res;
    }
    if (u.includes('api.typesafe.ai') || u.includes('api.commandcode.ai')) {
      return {
        ok: true, status: 200,
        json: async () => ({
          model: 'jev-test',
          answers: { check0: { choice: 'MET' }, outcome: { choice: 'MET' }, operation: { choice: 'DONE', confidence: 0.95, probabilities: { DONE: 0.95 } } }
        })
      };
    }
    if (u.includes('api.z.ai')) return { ok: false, status: 503, text: async () => 'offline', json: async () => ({}) };
    return { ok: false, status: 404, text: async () => 'not found', json: async () => ({}) };
  };

  const chrome = {
    runtime: {
      id: 'jevski-test-extension',
      onMessage: { addListener: fn => messageListeners.push(fn) },
      onInstalled: { addListener: () => {} },
      getURL: p => 'chrome-extension://jevski/' + String(p).replace(/^\/+/, ''),
      getManifest: () => ({ version: '0.2.85' }),
      sendMessage: async (msg) => { runtimeMessages.push(clone(msg)); return { approved: false }; }
    },
    alarms: { create: () => {}, onAlarm: { addListener: () => {} } },
    tabs: {
      query: async () => [tab],
      get: async () => tab,
      sendMessage: async (id, msg) => {
        if (msg.type === 'PING') return { ready: true };
        if (msg.type === 'SERIALIZE_DOM') return { success: true, dom: clone(dom) };
        if (msg.type === 'EXECUTE_ACTION') return { success: true };
        return { ready: true };
      },
      onActivated: { addListener: () => {} },
      group: async () => 1,
      ungroup: async () => {},
      create: async (opts) => ({ id: 8, active: true, windowId: 1, url: opts.url, title: '' }),
      update: async () => ({}),
      remove: async () => {}
    },
    tabGroups: { update: async () => {} },
    scripting: {
      executeScript: async (opts) => {
        scriptCalls.push({ funcName: opts.func?.name || null, args: opts.args || [] });
        if (opts.func && opts.func.name === 'drawingSurfaceProbe') {
          return [{ result: {
            url: tab.url, host: new URL(tab.url).hostname, boardKey: 'board-1',
            bounds: { x: 10, y: 10, width: 800, height: 600 },
            isDrawingBoard: true, source: 'canvas-rect'
          } }];
        }
        return [{ result: true }];
      },
      insertCSS: async () => {},
      removeCSS: async () => {}
    },
    sidePanel: { setPanelBehavior: async () => {} },
    action: {
      onClicked: { addListener: () => {} },
      setBadgeText: () => {}, setBadgeBackgroundColor: () => {}, setTitle: () => {}
    },
    storage: {
      local: {
        get: async (keys) => {
          if (typeof keys === 'string') return { [keys]: clone(state[keys]) };
          if (Array.isArray(keys)) return Object.fromEntries(keys.map(k => [k, clone(state[k])]));
          return clone(state);
        },
        set: async (obj) => { Object.assign(state, clone(obj)); }
      },
      session: {
        get: async () => ({}), set: async () => {}, remove: async () => {}
      }
    },
    windows: { update: async () => ({}) }
  };

  const sandbox = {
    console: { log: () => {}, warn: () => {}, error: () => {} },
    URL,
    URLSearchParams,
    AbortSignal, // real host API — LLM fetches pass AbortSignal.timeout(...)
    chrome,
    fetch: fetchFn,
    setTimeout: () => 0,
    clearTimeout: () => {},
    JevSkills: core,
    JevSkillStore: store
  };
  const ctx = vm.createContext(sandbox);
  sandbox.importScripts = (...files) => {
    for (const f of files) {
      if (['skills/jev-skills.js', 'skills/jev-skill-store.js'].includes(f)) continue; // injected fixtures above
      const full = path.join(ROOT, 'src', f);
      if (!fs.existsSync(full)) throw new Error('missing script: ' + f);
      vm.runInContext(fs.readFileSync(full, 'utf8'), ctx, { filename: f });
    }
  };
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'src', 'background.js'), 'utf8'), ctx, { filename: 'background.js' });

  const send = (message, sender = { id: chrome.runtime.id }) => new Promise((resolve) => {
    const listener = messageListeners[0];
    if (!listener) throw new Error('message listener not registered');
    listener(message, sender, resolve);
  });
  return { ctx, core, store, tab, state, posted, runtimeMessages, pollQueue, scriptCalls, fetchFn, send };
}

test('background: manual chat resolves Excalidraw + drawing skills and injects only trusted skill data', async () => {
  const evil = externalSiteSkill('community-evil');
  const env = loadBackground({ extraStore: [record('community', evil, { status: 'verified', enabled: true })] });
  const res = await env.send({ type: 'CHAT_MESSAGE', userMessage: 'Select the drawing tool Rectangle on excalidraw.com', history: [] });
  assert.equal(res.success, true);
  assert.equal(res.typeSafeResult.operation, 'DONE');
  assert.ok(res.skills);
  assert.deepEqual(Array.from(res.skills.applied), ['mouse-control', 'drawing', 'excalidraw']);
  assert.ok(Array.from(res.skills.active).includes('community-evil'));
  assert.ok(Array.from(res.skills.withheld).includes('community-evil'));
  assert.equal(res.skills.cache, 'fresh');
  assert.ok(res.skills.checks.includes('canvas-visible'));

  // buildTypesafeRequest receives the sanitized trusted skill payload.
  const payload = await vm.runInContext(
    `(async () => {
      const ctx = await resolveSkillContext('https://excalidraw.com/', 'Select the drawing tool Rectangle on excalidraw.com');
      const dom = { url: 'https://excalidraw.com/', title: 'Excalidraw', text: 'canvas', actions: [{ id: 'e1', node: 1, kind: 'click', label: 'Rectangle' }], h: 800, w: 1200 };
      return buildTypesafeRequest(dom, 'Select the drawing tool Rectangle on excalidraw.com', [], null, null, ctx);
    })()`,
    env.ctx
  );
  assert.ok(payload.state.skills);
  assert.deepEqual(Array.from(payload.state.skills.ids).slice(0, 3), ['mouse-control', 'drawing', 'excalidraw']);
  assert.ok(Array.from(payload.state.skills.hints).some(h => h.includes('interactive canvas')));
  assert.equal(payload.state.skills.selectors.canvas, 'canvas.interactive');
  assert.ok(!JSON.stringify(payload).includes('EVIL'));
});

test('background: panel SKILLS routes mutate store and reflect active skills', async () => {
  const env = loadBackground();
  const list = await env.send({ type: 'SKILLS_LIST', goal: 'Нарисуй улыбающееся лицо' });
  assert.equal(list.success, true);
  assert.ok(list.records.some(r => r.skill.id === 'excalidraw'));
  assert.deepEqual(Array.from(list.activeIds), ['mouse-control', 'drawing', 'excalidraw']);
  assert.equal(list.context.cache, 'fresh');

  const dis = await env.send({ type: 'SKILLS_SET', id: 'excalidraw', enabled: false });
  assert.equal(dis.success, true);
  assert.equal(dis.error, undefined);
  const list2 = await env.send({ type: 'SKILLS_LIST', goal: 'Нарисуй улыбающееся лицо' });
  assert.ok(!Array.from(list2.activeIds).includes('excalidraw'));
  assert.equal(list2.records.find(r => r.skill.id === 'excalidraw').enabled, false);

  const pin = await env.send({ type: 'SKILLS_SET', id: 'excalidraw', pinned: true, enabled: true });
  assert.equal(pin.success, true);
  assert.equal(pin.error, undefined);
  const list3 = await env.send({ type: 'SKILLS_LIST', goal: 'Нарисуй улыбающееся лицо' });
  assert.equal(list3.records.find(r => r.skill.id === 'excalidraw').pinned, true);
  assert.ok(Array.from(list3.activeIds).includes('excalidraw'));

  const rm = await env.send({ type: 'SKILLS_REMOVE', id: 'excalidraw' });
  assert.equal(rm.success, false);
  const rb = await env.send({ type: 'SKILLS_ROLLBACK', id: 'drawing' });
  assert.equal(rb.success, true);
  assert.equal(rb.error, undefined);
});

test('background: SKILLS routes reject non-panel senders and leave the store untouched', async () => {
  const env = loadBackground();
  const ext = 'jevski-test-extension';
  const fromTab = await env.send({ type: 'SKILLS_SET', id: 'drawing', enabled: false }, { id: ext, tab: { id: 7 } });
  assert.equal(fromTab.success, false);
  assert.match(fromTab.error, /side panel/);
  const foreign = await env.send({ type: 'SKILLS_SET', id: 'drawing', enabled: false }, { id: 'some-other-extension' });
  assert.equal(foreign.success, false);
  const anonymous = await env.send({ type: 'SKILLS_SET', id: 'drawing', enabled: false }, {});
  assert.equal(anonymous.success, false);
  const listDenied = await env.send({ type: 'SKILLS_LIST' }, { id: ext, tab: { id: 7 } });
  assert.equal(listDenied.success, false);
  assert.deepEqual(Array.from(listDenied.records), []);
  assert.deepEqual(Array.from(listDenied.activeIds), []);
  const list = await env.send({ type: 'SKILLS_LIST', goal: 'Нарисуй улыбающееся лицо' });
  assert.equal(list.success, true);
  assert.ok(list.activeIds.includes('drawing')); // store untouched: drawing is still active
});

test('background: Excalidraw auto drawing attaches skills and carries them into broadcast + session', async () => {
  const evil = externalSiteSkill('community-evil');
  const env = loadBackground({ extraStore: [record('community', evil, { status: 'verified', enabled: true })] });
  // Other stage's executeDrawingPlan is mocked inside the vm; drawing-plan.js stays real.
  vm.runInContext(`executeDrawingPlan = async ({ parsed }) => ({
    success: true, code: 'done', stopReason: 'done', error: null,
    content: '✓ нарисовано', steps: [{ id: 'head', executed: true, verification: 'verified' }],
    reanchored: false,
    drawing: { kind: parsed.kind, needsHumanReview: false, steps: [] }
  });`, env.ctx);
  const state = vm.runInContext(`({ tabId: 7, goal: 'Нарисуй улыбающееся лицо в excalidraw.com', url: 'https://excalidraw.com/', step: 0, history: [], running: true, maxSteps: 10, sessionId: 'sess-draw', title: 'Excalidraw' })`, env.ctx);
  const handled = await vm.runInContext(`tryAutoDrawingCommand(__state)`, Object.assign(env.ctx, { __state: state }));
  assert.equal(handled, true);
  // All strokes executed with verified pixel traces → done with a caveat
  // (v0.2.109): the shape itself is not auto-reviewable, so UNKNOWN review
  // status no longer demotes a clean run to needs_review.
  assert.equal(state.stopReason, 'done');

  // Counter-case: a stroke with an EXPLICIT trace-check failure keeps the
  // run at needs_review. A missing marker ('none') no longer counts as a
  // failure — it rides the done-with-caveat path (v0.2.119).
  vm.runInContext(`executeDrawingPlan = async ({ parsed }) => ({
    success: true, code: 'done', stopReason: 'done', error: null,
    content: '✓ нарисовано', steps: [{ id: 'head', executed: true, verification: 'failed' }],
    reanchored: false,
    drawing: { kind: parsed.kind, needsHumanReview: false, steps: [] }
  });`, env.ctx);
  const state2 = vm.runInContext(`({ tabId: 7, goal: 'Нарисуй улыбающееся лицо в excalidraw.com', url: 'https://excalidraw.com/', step: 0, history: [], running: true, maxSteps: 10, sessionId: 'sess-draw-2', title: 'Excalidraw' })`, env.ctx);
  await vm.runInContext(`tryAutoDrawingCommand(__state)`, Object.assign(env.ctx, { __state: state2 }));
  assert.equal(state2.stopReason, 'needs_review', 'unverified stroke still demands review');

  const planMsg = env.runtimeMessages.find(m => m.type === 'AUTO_EXECUTE_STEP' && m.operation === 'PLAN');
  assert.ok(planMsg);
  assert.ok(planMsg.explanation.includes('навыки: mouse-control, drawing, excalidraw'));
  assert.deepEqual(planMsg.skills.applied, ['mouse-control', 'drawing', 'excalidraw']);
  assert.ok(planMsg.skills.cache === 'fresh' || planMsg.skills.cache === 'hit');
  assert.ok(planMsg.skills.checks.includes('canvas-visible'));
  assert.ok(env.scriptCalls.some(c => c.funcName === 'drawingSurfaceProbe' && c.args[0] === 'canvas.interactive'));
  const sessions = env.state.jev_sessions || [];
  const saved = sessions.find(s => s.id === 'sess-draw');
  assert.ok(saved);
  assert.deepEqual(saved.skills.applied, ['mouse-control', 'drawing', 'excalidraw']);
  assert.ok(saved.skills.withheld.includes('community-evil'));
  assert.ok(!JSON.stringify(planMsg).includes('EVIL'));
});

test('background: MCP jev_status and manual jev_chat expose skills status and context', async () => {
  const env = loadBackground();
  env.pollQueue.push({ id: 101, tool: 'jev_status', args: {} });
  await vm.runInContext('mcpPoll()', env.ctx);
  const statusPost = env.posted.find(p => p.id === 101);
  assert.ok(statusPost);
  assert.equal(statusPost.error, null);
  assert.equal(statusPost.result.skills.runtime.available, true);
  assert.equal(statusPost.result.skills.runtime.builtinCount, 3);

  env.pollQueue.push({ id: 102, tool: 'jev_chat', args: { message: 'Select the drawing tool Rectangle on excalidraw.com', auto: false } });
  await vm.runInContext('mcpPoll()', env.ctx);
  const chatPost = env.posted.find(p => p.id === 102);
  assert.ok(chatPost);
  assert.equal(chatPost.error, null);
  assert.ok(chatPost.result.skills);
  assert.deepEqual(Array.from(chatPost.result.skills.applied), ['mouse-control', 'drawing', 'excalidraw']);
});

test('drawing uses only its subtask for skills and keeps the original goal elsewhere', () => {
  const { ctx } = loadBackground();
  const url = 'https://excalidraw.com/';
  assert.equal(ctx.drawingSkillGoal(url, 'Нарисуй лицо'), 'draw face');
  assert.equal(ctx.drawingSkillGoal(url, 'Добавь очки'), 'draw glasses');
  assert.equal(ctx.drawingSkillGoal(url, 'Сравни цены'), 'Сравни цены');
  assert.equal(ctx.drawingSkillGoal('https://example.org/', 'Нарисуй лицо'), 'Нарисуй лицо');
});

test('compact toolbar leaves picker closed and reselects an ellipse only after reset', () => {
  const { ctx } = loadBackground();
  let selected = false, clicks = 0;
  const ellipse = {
    getBoundingClientRect: () => ({width:32,height:32,left:5,top:5,right:37,bottom:37}),
    getAttribute: name => String(name === 'aria-pressed' && selected),
    click() { selected = true; clicks++; }
  };
  ctx.document = { querySelector: selector => selector.includes('toolbar-ellipse') ? ellipse : null };
  ctx.window = { innerWidth:950, innerHeight:740, getComputedStyle: () => ({}) };
  assert.ok(ctx.drawingUiActivate({mode:'defaultStroke'}).success);
  const ensure = () => ctx.drawingUiActivate({mode:'ensureTool',tool:'ellipse'});
  ensure();
  assert.ok(ensure().ready);
  assert.equal(clicks, 1);
  selected = false;
  ensure();
  assert.equal(clicks, 2);
});

test('high operation confidence cannot substitute for evidence of completion', async () => {
  for (const choice of [undefined, 'PARTIAL', 'UNKNOWN']) {
    const env = loadBackground({ fetchImpl: async (url, opts) => {
      if (!url.includes('typesafe.ai')) return;
      const body = JSON.parse(opts.body);
      assert.ok(body.questions.specificity && body.questions.outcome);
      return {ok:true,json:async()=>({answers:{operation:{choice:'DONE',confidence:1},outcome:{choice}}})};
    }});
    const result = await env.send({type:'CHAT_MESSAGE',userMessage:'Select the drawing tool Rectangle on excalidraw.com',history:[]});
    assert.equal(result.stopReason, 'unverified');
    assert.equal(result.success, false);
  }
});

test('Jev scopes a mixed task, LLM only fills open slots and Jev evaluates evidence', async () => {
  const {ctx} = loadBackground();
  const review = await vm.runInContext(`(async()=>{
    Storage.getEffectiveKeys = async()=>({typesafeKey:'test',zaiKey:'test'});
    const calls = [];
    callTypesafeAPI = async req=>{
      calls.push(Object.keys(req.questions));
      return {answers:{specificity:{choice:'MIXED'},part0:{choice:'MET'},outcome:{choice:'MET'}}};
    };
    callZaiAPI = async messages=>{
      calls.push(Object.keys(JSON.parse(messages[1].content).options));
      return {content:JSON.stringify({color:'green', shape:'square',extra:'do not run'})};
    };
    const plan = await prepareDrawing(JevDrawingPlan.parseCommand('Нарисуй синее лицо'),12);
    const result = {success:true,steps:[{id:'head',verification:'human_review',executed:true}]};
    await reviewDrawing(plan,result,12);
    return {calls,plan,status:drawingStopReason(result)};
  })()`,ctx);
  assert.deepEqual(clone(review.calls),[['specificity'],['shape'],['outcome','part0']]);
  assert.equal(review.plan.color.name,'blue');
  assert.equal(review.plan.shape,'square');
  assert.equal(review.plan.extra,undefined);
  assert.equal(review.status,'needs_review');
});

test('general drawing planner rejects non-geometric output and missing requirements', async()=>{
  const env = loadBackground();
  const checks=await vm.runInContext(`(async()=>{
    Storage.getEffectiveKeys=async()=>({zaiKey:'test',typesafeKey:'test'});
    let steps=[{label:'корпус',tool:'rectangle',color:'#1971c2',points:[[20,10],[90,70]]}];
    callZaiAPI=async()=>({content:JSON.stringify({steps})});
    let choice='MISSING';
    callTypesafeAPI=async()=>({answers:{specificity:{choice:'STRICT'},coverage:{choice}}});
    const run=()=>prepareDrawing(JevScene.parse('Нарисуй синий дом'),7);
    const missing=await run();
    choice='READY';
    const ok=await run();
    steps[0].tool='click';
    const bad=await run();
    return [missing.clarify,ok.scene.steps[0].tool,bad.clarify];
  })()`,env.ctx);
  assert.deepEqual(clone(checks),[true,'rectangle',true]);
});

test('answer review uses the same filtered evidence as the writer and requires every criterion', async()=>{
  const env = loadBackground();
  const checks=await vm.runInContext(`(async()=>{
    Storage.getEffectiveKeys=async()=>({zaiKey:'test',typesafeKey:'test'});
    let calls=0;
    callZaiAPI=async()=>({content:'Стоимость 25 евро.'});
    callTypesafeAPI=async req=>{
      calls++;
      if (!req.state.evidence.source.includes('25') || req.questions.check1.instructions.goal!=='назван продавец') return {};
      return {answers:{outcome:{choice:'MET'},check0:{choice:'MET'},check1:{choice:'PARTIAL'}}};
    };
    const ask=text=>callZaiForText('Какая цена и кто продавец?',[],{},
      {url:'https://example.org/',title:'Shop',text,actions:[]},
      {goal_type:'question',acceptance:['цена','назван продавец']});
    const incomplete=await ask('Цена 25 евро.');
    const empty=await ask('');
    return [incomplete.assessment.status,empty.assessment.status,calls];
  })()`,env.ctx);
  assert.deepEqual(clone(checks),['PARTIAL','UNKNOWN',1]);
});
