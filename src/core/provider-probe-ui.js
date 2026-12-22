// ── Validation probe panel logic (v0.3.8) ──
// Pure decision helpers behind the settings VALIDATE + MODELS flow. Kept out
// of sidepanel.js so the model-selection rules are unit-testable: the v0.3.7
// incident (a failed validation emptied the select, one Save persisted
// model:'' → dead fallback model → 400 storms) must stay structurally
// impossible. Loaded by sidepanel.html before sidepanel.js; same
// root + module.exports shape as jev-guards.js.
(function (root) {
  'use strict';

  // The id the model select should carry after a validation that returned
  // `models`: the previously stored model when the provider still lists it,
  // otherwise the first chat-capable model (the list is already filtered and
  // sorted by FETCH_MODELS). NEVER returns '' while the list is non-empty —
  // an empty select is what created the model:'' bug.
  function planModelSelection(models, storedModel) {
    const list = Array.isArray(models) ? models.filter(Boolean) : [];
    if (list.length === 0) return String(storedModel || '');
    const stored = String(storedModel || '');
    if (stored && list.some(m => (m.id || m) === stored)) return stored;
    const first = list[0];
    return String(first.id || first);
  }

  // Failure path: the select keeps whatever it holds, with the stored value
  // re-selected when present. Returns true when the select still carries a
  // real model (panel keeps it visible), false when it only holds the
  // "— validate the key —" placeholder (panel keeps it hidden as before).
  function keepSelectOnFailure(select) {
    if (!select) return false;
    const options = Array.from(select.options || []);
    const real = options.filter(o => o.value);
    if (real.length === 0) return false;
    const current = String(select.value || '');
    if (current && real.some(o => o.value === current)) select.value = current;
    else select.value = real[0].value;
    return true;
  }

  // Populate a select from a validated models list. Applies planModelSelection
  // and returns the chosen id. Never leaves the select empty on a non-empty
  // list; never touches storage — saving stays an explicit Save press.
  function applyModelsToSelect(select, models, storedModel) {
    if (!select) return '';
    const list = Array.isArray(models) ? models.filter(Boolean) : [];
    select.innerHTML = '';
    const doc = typeof document !== 'undefined' ? document : null;
    for (const m of list) {
      const opt = doc ? doc.createElement('option') : { value: '', textContent: '' };
      const id = String(m.id || m);
      opt.value = id;
      opt.textContent = id;
      select.appendChild(opt);
    }
    const chosen = planModelSelection(list, storedModel);
    if (chosen) select.value = chosen;
    return chosen;
  }

  // Human line + color for the probe verdict, rendered under the models
  // select. probe = { status, model, message } from FETCH_MODELS; messages
  // are written by the background probe. Calm Russian, no blame, no em-dash.
  const PROBE_COLORS = {
    ok: '#00ff41',
    unsupported_model: '#ffb347',
    rate_or_credits: '#ffb347',
    auth: '#ff3333',
    network: '#ffb347',
    other: '#ffb347'
  };
  // Fallback line when the background answers without a probe (older SW) —
  // the failure text itself is shown instead.
  function describeProbe(probe, fallbackText) {
    const p = probe && probe.status ? probe : null;
    if (!p) return { text: String(fallbackText || ''), color: '#ff3333' };
    let text = String(p.message || '').trim();
    if (!text) {
      if (p.status === 'ok') text = `Ключ ок, модель ${p.model} отвечает`;
      else if (p.status === 'network') text = 'Провайдер недоступен (сеть или таймаут)';
      else if (p.status === 'rate_or_credits') text = 'Провайдер отвечает, но лимит/кредиты исчерпаны — подожди или пополни баланс';
      else if (p.status === 'unsupported_model') text = `Ключ ок, но модель ${p.model} провайдером не поддерживается — выбери из списка`;
      else text = `Провайдер ответил ошибкой (${p.model || 'чат'})`;
    }
    return { text, color: PROBE_COLORS[p.status] || '#ffb347' };
  }

  root.JevProbeUI = { planModelSelection, keepSelectOnFailure, applyModelsToSelect, describeProbe, PROBE_COLORS };
  if (typeof module !== 'undefined') module.exports = root.JevProbeUI;
})(globalThis);
