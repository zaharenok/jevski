/**
 * Jevski — Skills panel UI (P1, panel)
 *
 * Pure UI module for the side panel Skills tab. All data comes from the
 * background through the existing sendMessage-style request channel:
 *
 *   mount(container, request) -> { refresh(), destroy() }
 *   request(message) -> Promise
 *
 *   SKILLS_LIST      -> { success, records, activeIds }
 *   SKILLS_SET       -> { type: 'SKILLS_SET', id, enabled?, pinned? }
 *   SKILLS_REMOVE    -> { type: 'SKILLS_REMOVE', id }
 *   SKILLS_ROLLBACK  -> { type: 'SKILLS_ROLLBACK', id }
 *   mutations        -> { success, error? }
 *
 * No browser-extension APIs, no innerHTML with data: every value from the
 * response is written through textContent / setAttribute. Success rate is
 * computed only from real successes/failures counters; zero attempts shows no
 * percentage.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.JevSkillsUI = api;
})(typeof globalThis !== 'undefined' ? globalThis : (typeof self !== 'undefined' ? self : this), function () {
  'use strict';

  function asText(value) {
    if (typeof value === 'string') return value;
    if (typeof value === 'number' && Number.isFinite(value)) return String(value);
    return '';
  }

  function asStringArray(value) {
    if (!Array.isArray(value)) return [];
    return value.filter(item => typeof item === 'string' && item.length > 0);
  }

  function asCount(value) {
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return 0;
    return Math.floor(value);
  }

  function asTimestamp(value) {
    return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0;
  }

  function formatDate(ms) {
    if (!ms) return '';
    const date = new Date(ms);
    if (Number.isNaN(date.getTime())) return '';
    return date.toISOString().slice(0, 10);
  }

  function readRecord(record) {
    if (!record || typeof record !== 'object') return null;
    const skill = record.skill && typeof record.skill === 'object' ? record.skill : null;
    if (!skill) return null;
    const id = typeof skill.id === 'string' ? skill.id : '';
    if (!id) return null;
    return {
      id,
      name: asText(skill.name) || id,
      version: asText(skill.version),
      type: asText(skill.type) || 'unknown',
      domains: asStringArray(skill.domains),
      paths: asStringArray(skill.paths),
      keywords: asStringArray(skill.keywords),
      requires: asStringArray(skill.requires),
      hints: asStringArray(skill.hints),
      checks: asStringArray(skill.checks),
      source: asText(record.source) || 'unknown',
      status: asText(record.status) || 'unknown',
      enabled: record.enabled === true,
      pinned: record.pinned === true,
      updatedAt: asTimestamp(record.updatedAt),
      lastUsedAt: asTimestamp(record.lastUsedAt),
      successes: asCount(record.successes),
      failures: asCount(record.failures),
      license: asText(record.license),
      sourceUrl: asText(record.sourceUrl)
    };
  }

  function statsText(record) {
    const attempts = record.successes + record.failures;
    if (attempts === 0) return 'no attempts (0)';
    const rate = Math.round((record.successes / attempts) * 100);
    return `${rate}% · ${record.successes}/${attempts} attempts`;
  }

  function searchText(record) {
    return [
      record.name, record.id, record.type, record.source, record.status,
      ...record.domains, ...record.paths, ...record.keywords, ...record.hints
    ].join(' ').toLowerCase();
  }

  function makeEl(doc, tag, className, text) {
    const el = doc.createElement(tag);
    if (className) el.className = className;
    if (text !== undefined) el.textContent = text;
    return el;
  }

  function mount(container, request) {
    if (!container || typeof container.appendChild !== 'function') {
      throw new TypeError('JevSkillsUI.mount: container is required');
    }
    if (typeof request !== 'function') {
      throw new TypeError('JevSkillsUI.mount: request must be a function');
    }
    const doc = container.ownerDocument || (typeof document !== 'undefined' ? document : null);
    if (!doc) throw new Error('JevSkillsUI.mount: document is required');

    // ── DOM ──
    const root = makeEl(doc, 'div', 'jev-skills');

    const top = makeEl(doc, 'div', 'jev-skills-top');
    top.appendChild(makeEl(doc, 'h2', 'jev-skills-title', '/// SKILLS'));
    const refreshBtn = makeEl(doc, 'button', 'jev-skills-refresh', '↻ REFRESH');
    refreshBtn.type = 'button';
    refreshBtn.setAttribute('data-action', 'refresh');
    refreshBtn.setAttribute('aria-label', 'Refresh skills');
    top.appendChild(refreshBtn);
    root.appendChild(top);

    const toolbar = makeEl(doc, 'div', 'jev-skills-toolbar');
    const searchEl = makeEl(doc, 'input', 'jev-skills-search');
    searchEl.type = 'search';
    searchEl.placeholder = 'Search skills: name, id, domain, keyword…';
    searchEl.setAttribute('aria-label', 'Search skills');
    toolbar.appendChild(searchEl);
    root.appendChild(toolbar);

    const summaryEl = makeEl(doc, 'div', 'jev-skills-summary');
    root.appendChild(summaryEl);

    const statusEl = makeEl(doc, 'div', 'jev-skills-status');
    statusEl.setAttribute('role', 'status');
    root.appendChild(statusEl);

    const listEl = makeEl(doc, 'div', 'jev-skills-list');
    root.appendChild(listEl);

    container.replaceChildren(root);

    // ── State ──
    let records = [];
    let activeIds = [];
    let activeSet = new Set();
    let loaded = false;
    let filter = '';
    let busy = false;
    let destroyed = false;
    let seq = 0;

    function setStatus(kind, text) {
      statusEl.textContent = text || '';
      statusEl.className = 'jev-skills-status' + (kind ? ' is-' + kind : '');
    }

    function setBusy(next) {
      busy = next;
      root.classList.toggle('is-busy', busy);
      const buttons = root.querySelectorAll('button');
      for (let i = 0; i < buttons.length; i++) {
        if (buttons[i].getAttribute('data-action') !== 'refresh') buttons[i].disabled = busy;
      }
    }

    function makeBadge(label, kind) {
      return makeEl(doc, 'span', 'jev-skill-badge is-' + kind, label);
    }

    function makeAction(action, label, id, skillName) {
      const btn = makeEl(doc, 'button', 'jev-skill-action', label);
      btn.type = 'button';
      btn.setAttribute('data-action', action);
      btn.setAttribute('data-id', id);
      btn.setAttribute('aria-label', label + ' ' + skillName);
      return btn;
    }

    function renderCard(record) {
      const card = makeEl(doc, 'article', 'jev-skill-card');
      card.setAttribute('data-skill-id', record.id);
      if (activeSet.has(record.id)) card.classList.add('is-active');
      if (record.pinned) card.classList.add('is-pinned');
      if (!record.enabled) card.classList.add('is-disabled');

      const head = makeEl(doc, 'div', 'jev-skill-head');
      const nameWrap = makeEl(doc, 'div', 'jev-skill-name-wrap');
      nameWrap.appendChild(makeEl(doc, 'span', 'jev-skill-name', record.name));
      if (record.version) nameWrap.appendChild(makeEl(doc, 'span', 'jev-skill-version', 'v' + record.version));
      head.appendChild(nameWrap);

      const badges = makeEl(doc, 'div', 'jev-skill-badges');
      if (activeSet.has(record.id)) badges.appendChild(makeBadge('ACTIVE', 'active'));
      if (record.pinned) badges.appendChild(makeBadge('PINNED', 'pinned'));
      if (!record.enabled) badges.appendChild(makeBadge('DISABLED', 'disabled'));
      badges.appendChild(makeBadge(record.status.toUpperCase(), 'status'));
      badges.appendChild(makeBadge(record.source.toUpperCase(), 'source'));
      head.appendChild(badges);
      card.appendChild(head);

      card.appendChild(makeEl(doc, 'div', 'jev-skill-meta',
        `id: ${record.id} · type: ${record.type}`));

      if (record.domains.length) {
        card.appendChild(makeEl(doc, 'div', 'jev-skill-line', 'domains: ' + record.domains.join(', ')));
      }
      if (record.paths.length) {
        card.appendChild(makeEl(doc, 'div', 'jev-skill-line', 'paths: ' + record.paths.join(', ')));
      }
      if (record.requires.length) {
        card.appendChild(makeEl(doc, 'div', 'jev-skill-line', 'requires: ' + record.requires.join(', ')));
      }

      const stats = makeEl(doc, 'div', 'jev-skill-stats', 'success: ' + statsText(record));
      const dates = [];
      if (record.lastUsedAt) dates.push('last used: ' + formatDate(record.lastUsedAt));
      if (record.updatedAt) dates.push('updated: ' + formatDate(record.updatedAt));
      if (dates.length) {
        stats.appendChild(makeEl(doc, 'span', 'jev-skill-dates', ' · ' + dates.join(' · ')));
      }
      card.appendChild(stats);

      if (record.hints.length) {
        const hints = makeEl(doc, 'ul', 'jev-skill-hints');
        for (const hint of record.hints) {
          hints.appendChild(makeEl(doc, 'li', '', hint));
        }
        card.appendChild(hints);
      }

      if (record.sourceUrl || record.license) {
        const origin = [];
        if (record.license) origin.push('license: ' + record.license);
        if (record.sourceUrl) origin.push('source: ' + record.sourceUrl);
        card.appendChild(makeEl(doc, 'div', 'jev-skill-origin', origin.join(' · ')));
      }

      const actions = makeEl(doc, 'div', 'jev-skill-actions');
      actions.appendChild(makeAction('pin', record.pinned ? 'UNPIN' : 'PIN', record.id, record.name));
      actions.appendChild(makeAction('enable', record.enabled ? 'DISABLE' : 'ENABLE', record.id, record.name));
      actions.appendChild(makeAction('rollback', 'ROLLBACK', record.id, record.name));
      actions.appendChild(makeAction('remove', 'DELETE', record.id, record.name));
      card.appendChild(actions);

      return card;
    }

    function renderList() {
      listEl.replaceChildren();
      if (!loaded) {
        summaryEl.textContent = '';
        return;
      }
      const activeCount = records.filter(record => activeSet.has(record.id)).length;
      summaryEl.textContent = `${records.length} skill${records.length === 1 ? '' : 's'} · active on page: ${activeCount}`;

      const query = filter.trim().toLowerCase();
      const visible = query ? records.filter(record => searchText(record).includes(query)) : records;
      if (records.length === 0) {
        listEl.appendChild(makeEl(doc, 'div', 'jev-skills-empty', 'No skills installed.'));
        return;
      }
      if (visible.length === 0) {
        listEl.appendChild(makeEl(doc, 'div', 'jev-skills-empty', 'No skills match "' + filter.trim() + '".'));
        return;
      }
      for (const record of visible) listEl.appendChild(renderCard(record));
    }

    async function refresh() {
      if (destroyed) return false;
      const ticket = ++seq;
      setBusy(true);
      setStatus('loading', 'Loading skills…');
      let response;
      try {
        response = await request({ type: 'SKILLS_LIST' });
      } catch (err) {
        response = { success: false, error: err && err.message ? err.message : 'Request failed' };
      }
      if (destroyed || ticket !== seq) return false;
      if (!response || response.success !== true) {
        records = [];
        activeIds = [];
        activeSet = new Set();
        loaded = false;
        setStatus('error', 'Could not load skills: ' + (asText(response && response.error) || 'unknown error'));
      } else {
        records = (Array.isArray(response.records) ? response.records : [])
          .map(readRecord)
          .filter(Boolean);
        activeIds = Array.isArray(response.activeIds)
          ? response.activeIds.filter(id => typeof id === 'string')
          : [];
        activeSet = new Set(activeIds);
        loaded = true;
        setStatus('', '');
      }
      setBusy(false);
      renderList();
      return !!(response && response.success === true);
    }

    async function handleAction(action, id) {
      if (destroyed || busy || !id) return;
      if (action === 'refresh') {
        await refresh();
        return;
      }
      const record = records.find(item => item.id === id);
      if (!record) return;

      let message;
      if (action === 'pin') message = { type: 'SKILLS_SET', id, pinned: !record.pinned };
      else if (action === 'enable') message = { type: 'SKILLS_SET', id, enabled: !record.enabled };
      else if (action === 'rollback') message = { type: 'SKILLS_ROLLBACK', id };
      else if (action === 'remove') message = { type: 'SKILLS_REMOVE', id };
      else return;

      setBusy(true);
      let response;
      try {
        response = await request(message);
      } catch (err) {
        response = { success: false, error: err && err.message ? err.message : 'Request failed' };
      }
      if (destroyed) return;
      setBusy(false);
      if (!response || response.success !== true) {
        setStatus('error', 'Action failed: ' + (asText(response && response.error) || 'unknown error'));
        return;
      }
      await refresh();
    }

    function onSearch() {
      filter = asText(searchEl.value);
      renderList();
    }

    function onClick(event) {
      const target = event.target;
      const button = target && typeof target.closest === 'function'
        ? target.closest('button[data-action]')
        : null;
      if (!button || !root.contains(button)) return;
      const action = button.getAttribute('data-action');
      const id = button.getAttribute('data-id') || '';
      if (action) handleAction(action, id);
    }

    searchEl.addEventListener('input', onSearch);
    root.addEventListener('click', onClick);

    refresh();

    return {
      refresh,
      destroy() {
        if (destroyed) return;
        destroyed = true;
        seq++;
        searchEl.removeEventListener('input', onSearch);
        root.removeEventListener('click', onClick);
        if (root.parentNode) root.parentNode.removeChild(root);
        records = [];
        activeIds = [];
        activeSet = new Set();
        loaded = false;
      }
    };
  }

  return { mount };
});
