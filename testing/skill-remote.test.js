'use strict';
// Hybrid skill catalog (v0.2.106): bundled = always-present base, remote
// GitHub index = update layer. Remote overrides bundled ONLY on a strictly
// higher semver; failures keep the last good cache; TTL skips redundant
// fetches; a warm cache applies without any network.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const RT = require('../src/skills/jev-skill-runtime.js');
const JevSkills = require('../src/skills/jev-skills.js');

const ROOT = path.join(__dirname, '..');
const BUNDLED_INDEX = JSON.parse(fs.readFileSync(path.join(ROOT, 'skills/index.json'), 'utf8'));

function readBundled(p) {
  return JSON.parse(fs.readFileSync(path.join(ROOT, p), 'utf8'));
}

// fetch fake: serves the real bundled catalog locally and a remote catalog
// whose google-search version/extra hint is configurable per test.
function makeFetch({ remoteVersion = null, remoteFail = false, calls = null } = {}) {
  return async (url, p) => {
    if (calls) calls.push(String(p || url));
    const urlStr = String(url);
    if (urlStr.startsWith('https://remote/')) {
      // Remote contract: index paths are repo-root relative — the base must
      // NOT double the skills/ directory (v0.2.107 regression guard).
      if (calls && /skills\/skills\//.test(urlStr)) {
        throw new Error('malformed remote URL: ' + urlStr);
      }
      if (remoteFail) throw new Error('network down');
      if (urlStr.endsWith('index.json')) return { skills: BUNDLED_INDEX.skills };
      const idMatch = urlStr.match(/skills\/sites\/([a-z0-9-]+)\/skill\.json$/);
      if (idMatch && idMatch[1] === 'google-search' && remoteVersion) {
        const base = readBundled('skills/sites/google-search/skill.json');
        return { ...base, version: remoteVersion, hints: [...base.hints, 'REMOTE MARKER HINT'] };
      }
      return readBundled(p);
    }
    return readBundled(p);
  };
}

function makeRuntime({ remoteVersion, remoteFail, cacheStore } = {}) {
  const calls = [];
  const mem = cacheStore || { data: null };
  const rt = RT.createRuntime({
    modules: { JevSkills },
    fetchJson: makeFetch({ remoteVersion, remoteFail, calls }),
    remoteIndexUrl: 'https://remote/skills/index.json',
    remoteCache: {
      load: async () => mem.data,
      save: async (obj) => { mem.data = obj; }
    },
    fetchTimeoutMs: 1000
  });
  return { rt, calls, mem };
}

test('remote higher version overrides the bundled skill; lower versions ignored', async () => {
  const { rt } = makeRuntime({ remoteVersion: '9.9.9' });
  await rt.init();
  const res = await rt.refreshRemoteSkills(true);
  assert.equal(res.ok, true);
  const merged = rt._internal.mergeRecords().find(r => r.skill.id === 'google-search');
  assert.equal(merged.skill.version, '9.9.9');
  assert.equal(merged.source, 'community');
  assert.ok(merged.skill.hints.includes('REMOTE MARKER HINT'));

  const { rt: rtLow } = makeRuntime({ remoteVersion: '0.0.1' });
  await rtLow.init();
  await rtLow.refreshRemoteSkills(true);
  const mergedLow = rtLow._internal.mergeRecords().find(r => r.skill.id === 'google-search');
  assert.equal(mergedLow.skill.version, readBundled('skills/sites/google-search/skill.json').version);
  assert.ok(!mergedLow.skill.hints.includes('REMOTE MARKER HINT'));
});

test('remote fetch failure keeps the bundled catalog fully working', async () => {
  const { rt } = makeRuntime({ remoteFail: true });
  await rt.init();
  const res = await rt.refreshRemoteSkills(true);
  assert.equal(res.ok, false);
  const st = await rt.status();
  assert.equal(st.remote.state, 'failed');
  assert.ok(st.builtinCount >= 20, 'bundled catalog intact');
  const ctx = await rt.contextFor('https://www.google.com/search?q=test', { goal: 'найди', useCache: false });
  assert.ok(ctx.hints.length > 0, 'bundled hints still resolve');
});

test('TTL: a fresh cache skips the network fetch', async () => {
  const calls = [];
  const cacheStore = { data: { fetchedAt: Date.now(), records: [] } };
  const { rt } = makeRuntime({ remoteVersion: '9.9.9', calls, cacheStore });
  await rt.init();
  const res = await rt.refreshRemoteSkills(false); // cache is seconds old → skip
  assert.equal(res.skipped, 'ttl');
  assert.ok(!calls.some(u => String(u).startsWith('https://remote/')), 'no remote fetch happened');
});

test('warm cache applies remote skills with zero network', async () => {
  // pre-fill the cache the way a previous session's refresh would have
  const JevSkillsLocal = JevSkills;
  const base = readBundled('skills/sites/google-search/skill.json');
  const skill = { ...base, version: '7.7.7', hints: [...base.hints, 'REMOTE MARKER HINT'] };
  const verdict = JevSkillsLocal.validate(skill);
  assert.equal(verdict.ok, true);
  const rec = JevSkillsLocal.createRecord(skill, 'community');
  const cached = {
    fetchedAt: Date.now(),
    records: [{ ...rec, skill, source: 'community', status: 'verified', enabled: true, updatedAt: Date.now() }]
  };
  const rt = RT.createRuntime({
    modules: { JevSkills },
    fetchJson: async () => { throw new Error('network must not be touched'); },
    remoteIndexUrl: 'https://remote/skills/index.json',
    remoteCache: { load: async () => cached, save: async () => {} },
    fetchTimeoutMs: 1000
  });
  await rt.init(); // loads the warm cache
  const merged = rt._internal.mergeRecords().find(r => r.skill.id === 'google-search');
  assert.equal(merged.skill.version, '7.7.7');
  assert.ok(merged.skill.hints.includes('REMOTE MARKER HINT'));
  const st = await rt.status();
  assert.equal(st.remote.state, 'cached');
});

test('user-disabled bundled skill stays disabled after a remote override', async () => {
  const fetch = makeFetch({ remoteVersion: '9.9.9' });
  const store = {
    list: async () => [{
      skill: readBundled('skills/sites/google-search/skill.json'),
      source: 'builtin',
      status: 'verified',
      enabled: false,
      pinned: false,
      updatedAt: Date.now(),
      lastUsedAt: 0,
      successes: 0,
      failures: 0
    }]
  };
  const rt2 = RT.createRuntime({
    modules: { JevSkills },
    fetchJson: fetch,
    store,
    remoteIndexUrl: 'https://remote/skills/index.json',
    remoteCache: { load: async () => null, save: async () => {} },
    fetchTimeoutMs: 1000
  });
  await rt2.init();
  await rt2.refreshRemoteSkills(true);
  const merged = rt2._internal.mergeRecords().find(r => r.skill.id === 'google-search');
  assert.equal(merged.enabled, false, 'user toggle survives the remote override');
});
