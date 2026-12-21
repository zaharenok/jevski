/**
 * Jevski P1.2 — form, search and table result checks + submit protection.
 *
 * Standalone module: no DOM/browser dependencies at load time. Loaded into the
 * service worker via importScripts (exposes global `JevP12`) and requirable from
 * Node for tests. The only page-side code is `probeMainWorld`, a self-contained
 * function intended for chrome.scripting.executeScript({ world: 'MAIN' }).
 *
 * Other P1.2 stages (gestures, keyboard, drawing) are deliberately NOT here.
 * The shared action contract used by callers/executors is unchanged:
 *   executeAction({ kind: 'gesture', points: [{x,y}], durationMs }) -> { success, error? }
 *   window.__jevCancelGesture() cancels an in-flight gesture.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.JevP12 = api;
})(typeof globalThis !== 'undefined' ? globalThis : (typeof self !== 'undefined' ? self : null), function () {
  'use strict';

  // ── Text/value helpers ────────────────────────────────────────────────
  function collapse(v) {
    return String(v == null ? '' : v).replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
  }
  function normLower(v) { return collapse(v).toLowerCase(); }

  function hashString(str) {
    let h = 2166136261;
    const s = String(str == null ? '' : str);
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return (h >>> 0).toString(16).padStart(8, '0');
  }

  function parseNumericString(input) {
    if (typeof input === 'number') return Number.isFinite(input) ? input : null;
    if (input == null) return null;
    let s = collapse(input).replace(/[\u2212\u2013]/g, '-');
    if (!s) return null;
    let negative = false;
    if (/^\(.*\)$/.test(s)) { negative = true; s = s.slice(1, -1); }
    // Strip currency, letters, percent marks; keep digits, sign, separators.
    s = s.replace(/[^\d.,\s-]/g, '');
    const m = s.match(/-?\d[\d.,]*/);
    if (!m) return null;
    let raw = m[0];
    if (raw.startsWith('-')) { negative = true; raw = raw.slice(1); }
    const lastDot = raw.lastIndexOf('.');
    const lastComma = raw.lastIndexOf(',');
    let normalized;
    if (lastDot > -1 && lastComma > -1) {
      const decimalPos = Math.max(lastDot, lastComma);
      const decimalSep = raw[decimalPos];
      const thousandsSep = decimalSep === '.' ? ',' : '.';
      normalized = raw.split(thousandsSep).join('').replace(decimalSep, '.');
    } else if (lastComma > -1) {
      const parts = raw.split(',');
      const tail = parts[parts.length - 1];
      if (parts.length > 2 || (tail.length === 3 && raw.length > 4)) normalized = parts.join('');
      else normalized = raw.replace(',', '.');
    } else if (lastDot > -1) {
      const parts = raw.split('.');
      const tail = parts[parts.length - 1];
      if (parts.length > 2 || (tail.length === 3 && raw.length > 4)) normalized = parts.join('');
      else normalized = raw.replace('.', '.');
    } else normalized = raw;
    const n = Number(normalized);
    if (!Number.isFinite(n)) return null;
    return negative ? -n : n;
  }

  function parsePrice(input) {
    const n = parseNumericString(input);
    return n != null && n >= 0 ? n : null;
  }
  function parseNumber(input) { return parseNumericString(input); }
  function numEqual(a, b, eps = 1e-9) {
    return typeof a === 'number' && typeof b === 'number' && Math.abs(a - b) <= eps;
  }

  // ── Form checks ───────────────────────────────────────────────────────
  function normalizeFieldType(field) {
    const t = normLower(field && field.type);
    if (t === 'select-one' || t === 'select') return 'select';
    if (t === 'textarea') return 'textarea';
    if (t === 'contenteditable') return 'contenteditable';
    return t || 'text';
  }
  function typeMatches(expectedType, actualType) {
    const e = normLower(expectedType);
    const a = normLower(actualType);
    if (!e) return true;
    if (e === 'text') return ['text', 'search', 'url', 'tel', 'email', 'textarea', 'contenteditable'].includes(a);
    if (e === 'select') return a === 'select' || a === 'combobox';
    return e === a;
  }
  function normalizeFieldExpectation(exp, keyHint) {
    if (typeof exp === 'string') return { name: exp, label: exp, value: undefined, hasValue: false };
    const o = exp && typeof exp === 'object' ? exp : {};
    const out = {
      name: o.name || (keyHint && !o.label && !o.id && !o.ariaLabel ? keyHint : ''),
      id: o.id || '',
      label: o.label || (keyHint && o.name ? '' : ''),
      ariaLabel: o.ariaLabel || '',
      placeholder: o.placeholder || '',
      type: o.type || '',
      formId: o.formId || '',
      value: undefined,
      checked: undefined,
      hasValue: false,
      ignoreCase: !!o.ignoreCase,
      raw: o
    };
    if (o.hasOwnProperty('checked')) { out.checked = o.checked; out.hasValue = true; }
    if (o.hasOwnProperty('value')) { out.value = o.value; out.hasValue = true; }
    if (keyHint && !out.name && !out.id && !out.label && !out.ariaLabel && !out.placeholder) {
      out.name = keyHint; out.label = keyHint;
    }
    return out;
  }
  function fieldDesc(exp) {
    return exp.name || exp.id || exp.label || exp.ariaLabel || exp.placeholder || exp.type || 'field';
  }
  function scoreField(field, exp) {
    let score = 0;
    if (exp.type && !typeMatches(exp.type, field.type)) return 0;
    if (exp.formId && field.formId && normLower(exp.formId) !== normLower(field.formId)) score -= 20;
    if (exp.name && normLower(field.name) === normLower(exp.name)) score += 100;
    if (exp.id && normLower(field.id) === normLower(exp.id)) score += 90;
    if (exp.ariaLabel && normLower(field.ariaLabel) === normLower(exp.ariaLabel)) score += 80;
    if (exp.label && normLower(field.label) === normLower(exp.label)) score += 70;
    if (exp.placeholder && normLower(field.placeholder) === normLower(exp.placeholder)) score += 60;
    return score;
  }
  function findField(fields, exp) {
    const list = Array.isArray(fields) ? fields : [];
    const expectation = normalizeFieldExpectation(exp);
    let best = null, bestScore = 0;
    for (const f of list) {
      if (f && f.visible === false) continue;
      const s = scoreField(f, expectation);
      if (s > bestScore) { best = f; bestScore = s; }
    }
    return best;
  }
  function fieldSpec(field) {
    if (!field) return null;
    return {
      name: field.name || '',
      id: field.id || '',
      label: field.label || '',
      ariaLabel: field.ariaLabel || '',
      placeholder: field.placeholder || '',
      type: field.type || '',
      formId: field.formId || ''
    };
  }
  function fieldValuesEqual(expected, actual, opts) {
    if (typeof expected === 'boolean' || typeof actual === 'boolean') {
      const a = typeof actual === 'string' ? actual.toLowerCase() === 'true' : !!actual;
      return !!expected === a;
    }
    const e = collapse(expected), a = collapse(actual);
    return (opts && opts.ignoreCase) ? e.toLowerCase() === a.toLowerCase() : e === a;
  }

  /**
   * Verify expected field values on a (possibly re-rendered) field list.
   * `fields` is an observation's flattened field array; fields are re-found by
   * semantic identity (name/id/label/ariaLabel/placeholder/type), never by a
   * stale DOM node id.
   */
  function verifyFieldValues(fields, expected, options = {}) {
    let list;
    if (Array.isArray(expected)) list = expected.map(e => normalizeFieldExpectation(e));
    else if (expected && typeof expected === 'object') {
      if (['name', 'id', 'label', 'ariaLabel', 'placeholder', 'value', 'checked', 'type'].some(k => Object.prototype.hasOwnProperty.call(expected, k))) {
        list = [normalizeFieldExpectation(expected)];
      } else {
        list = Object.entries(expected).map(([k, v]) => normalizeFieldExpectation({ name: k, label: k, value: v }, k));
      }
    } else list = [];
    const matched = [], missing = [], mismatched = [];
    for (const exp of list) {
      const field = findField(fields, exp);
      if (!field) { missing.push({ field: fieldDesc(exp), spec: fieldSpecOf(exp) }); continue; }
      const isToggle = exp.checked !== undefined || ['checkbox', 'radio'].includes(normalizeFieldType(field));
      let ok = true;
      let actual;
      if (exp.hasValue) {
        if (isToggle) {
          actual = !!field.checked;
          if (exp.checked !== undefined) ok = fieldValuesEqual(!!exp.checked, actual);
          if (ok && exp.value !== undefined) ok = fieldValuesEqual(exp.value, actual);
        } else {
          actual = field.value;
          const primaryOk = fieldValuesEqual(exp.value, actual, { ignoreCase: exp.ignoreCase });
          const altOk = field.selectedLabel !== undefined && fieldValuesEqual(exp.value, field.selectedLabel, { ignoreCase: true });
          ok = primaryOk || altOk;
          if (!ok && options.numeric && parseNumber(exp.value) != null && parseNumber(actual) != null) {
            ok = numEqual(parseNumber(exp.value), parseNumber(actual));
          }
        }
      }
      if (ok) matched.push({ field: fieldDesc(exp), value: isToggle ? (actual != null ? actual : field.checked) : (field.value ?? field.selectedLabel ?? ''), fieldSpec: fieldSpec(field) });
      else mismatched.push({ field: fieldDesc(exp), expected: exp.checked !== undefined ? exp.checked : exp.value, actual: isToggle ? (actual != null ? actual : field.checked) : (field.value ?? field.selectedLabel ?? ''), fieldSpec: fieldSpec(field) });
    }
    return { ok: missing.length === 0 && mismatched.length === 0, matched, missing, mismatched, refound: matched.map(m => m.fieldSpec) };
  }
  function fieldSpecOf(exp) {
    return { name: exp.name, id: exp.id, label: exp.label, ariaLabel: exp.ariaLabel, placeholder: exp.placeholder, type: exp.type, formId: exp.formId };
  }

  function modalMatches(modal, expected) {
    if (!modal) return { ok: false, found: false, matched: [], missing: ['modal not open'], text: '' };
    if (modal.open === false) return { ok: false, found: false, matched: [], missing: ['modal not open'], text: '' };
    if (modal.visible === false) return { ok: false, found: false, matched: [], missing: ['modal not visible'], text: '' };
    const text = collapse([modal.title, modal.text, modal.body].filter(Boolean).join(' '));
    let entries = [];
    if (Array.isArray(expected)) entries = expected.map((v, i) => [`#${i}`, v]);
    else if (expected && typeof expected === 'object') entries = Object.entries(expected);
    const lower = text.toLowerCase();
    const matched = [], missing = [];
    for (const [k, v] of entries) {
      if (v === undefined || v === null) continue;
      const needle = collapse(v).toLowerCase();
      if (!needle) continue;
      if (lower.includes(needle)) matched.push(k);
      else missing.push(k);
    }
    return { ok: missing.length === 0, found: true, matched, missing, text };
  }

  function observationSignature(obs) {
    if (!obs || typeof obs !== 'object') return '';
    const fields = (obs.fields || []).map(f => [normLower(f.name), normLower(f.id), normLower(f.label), normLower(f.type), collapse(f.value), f.checked ? 1 : 0]);
    const modal = obs.modal ? [!!modalVisible(obs.modal), normLower(obs.modal.text), normLower(obs.modal.title)] : [false, '', ''];
    return JSON.stringify({
      url: collapse(obs.url), title: collapse(obs.title), fields, modal,
      messages: (obs.messages || []).map(m => collapse(typeof m === 'string' ? m : m && m.text)).filter(Boolean).
        slice(0, 20),
      cells: obs.cells ? Object.keys(obs.cells).sort().map(k => [k, collapse(typeof obs.cells[k] === 'object' ? obs.cells[k].value : obs.cells[k])]) : [],
      items: (obs.items || []).length
    });
  }
  function modalVisible(modal) {
    if (!modal) return false;
    return modal.open !== false && modal.visible !== false;
  }
  function observationsDiffer(before, after) {
    if (!before || !after) return null;
    return observationSignature(before) !== observationSignature(after);
  }

  /**
   * Verify a form action's result. Re-finds fields on the new observation,
   * checks entered values, modal contents and/or title, and reports whether
   * a resubmission would be a duplicate.
   *
   * input: {
   *   before?, after?, actionResult?,
   *   expectedFields?, expectedModal?, expectedTitle?,
   *   submitted?, numeric?
   * }
   */
  function verifyFormResult(input = {}) {
    const findings = [];
    const before = input.before || null;
    const after = input.after || null;
    if (input.actionResult && input.actionResult.success === false) {
      return {
        ok: false, status: 'action_failed', changed: false,
        findings: [input.actionResult.error || 'action failed'],
        resubmitForbidden: false, fieldCheck: null, modalCheck: null
      };
    }
    const changed = observationsDiffer(before, after);
    let fieldCheck = null, modalCheck = null;
    let ok = true;
    if (input.expectedFields) {
      fieldCheck = verifyFieldValues(after ? (after.fields || []) : [], input.expectedFields, { numeric: !!input.numeric });
      if (!fieldCheck.ok) {
        ok = false;
        for (const m of fieldCheck.missing) findings.push(`field not found after page change: ${m.field}`);
        for (const m of fieldCheck.mismatched) findings.push(`field value mismatch: ${m.field} (expected "${m.expected}", got "${m.actual}")`);
      }
    }
    if (input.expectedModal) {
      const modal = after && (after.modal || (after.modals && after.modals[0]) || null);
      modalCheck = modalMatches(modal, input.expectedModal);
      if (!modalCheck.ok) {
        ok = false;
        if (!modalCheck.found) findings.push('expected result modal is not open');
        for (const m of modalCheck.missing) findings.push(`result modal missing expected value for: ${m}`);
      }
    }
    if (input.expectedTitle) {
      const actualTitle = after ? after.title : '';
      if (normLower(actualTitle) !== normLower(input.expectedTitle)) {
        ok = false;
        findings.push(`title mismatch: expected "${collapse(input.expectedTitle)}", got "${collapse(actualTitle)}"`);
      }
    }
    if (ok && input.submitted && before && after && changed === false && !input.expectedFields && !input.expectedModal && !input.expectedTitle) {
      ok = false;
      findings.push('submitted action produced no observable page change');
    }
    let status = ok ? 'verified' : 'mismatch';
    if (ok && input.submitted && before && after && changed === false && (input.expectedFields || input.expectedModal)) {
      // Values/modal verified even if url/title stayed the same (SPA modal); not a failure.
    }
    if (!ok && !findings.length) findings.push('form result did not match expectations');
    return {
      ok, status, changed, findings,
      fieldCheck, modalCheck,
      resubmitForbidden: !!input.submitted || !!(input.actionResult && input.actionResult.success)
    };
  }

  /** After closing a modal/dialog (#48): dialog gone and page title readable. */
  function verifyModalDismissal(input = {}) {
    const after = input.after || {};
    const before = input.before || {};
    const afterModal = after.modal || (after.modals && after.modals[0]) || null;
    const stillOpen = afterModal ? modalVisible(afterModal) : after.modalOpen === true;
    const findings = [];
    let ok = true;
    let status = 'verified';
    if (stillOpen) {
      ok = false; status = 'modal_still_open';
      findings.push('modal is still open');
    }
    if (input.expectedTitle !== undefined) {
      if (normLower(after.title) !== normLower(input.expectedTitle)) {
        ok = false;
        if (status === 'verified') status = 'title_mismatch';
        findings.push(`title mismatch: expected "${collapse(input.expectedTitle)}", got "${collapse(after.title)}"`);
      }
    }
    return {
      ok, status, findings,
      closed: !stillOpen,
      wasOpen: beforeModalOpen(before),
      title: after.title || ''
    };
  }
  function beforeModalOpen(before) {
    if (!before) return false;
    const m = before.modal || (before.modals && before.modals[0]) || null;
    return m ? modalVisible(m) : before.modalOpen === true;
  }

  // ── Search results checks (ÖBB-style journeys + multi-tab prices) ─────
  const CURRENCY_RE = /(?:€|EUR)/i;

  function parseDurationUnits(text) {
    const s = collapse(text);
    let m = s.match(/(\d+)\s*(?:h|std\.?|hours?|hrs?)\s*(?:(\d+)\s*(?:m|min\.?|minutes?))?/i);
    if (m) return (+m[1]) * 60 + (+(m[2] || 0));
    m = s.match(/(\d+)\s*(?:m|min\.?|minutes?)\b/i);
    if (m) return +m[1];
    return null;
  }
  function parseDuration(text) {
    const units = parseDurationUnits(text);
    if (units != null) return units;
    const s = collapse(text);
    const m = s.match(/\b(\d{1,2}):([0-5]\d)\b/);
    if (m) return (+m[1]) * 60 + (+m[2]);
    return null;
  }
  function parseClock(text) {
    const m = collapse(text).match(/^(\d{1,2}):([0-5]\d)$/);
    return m ? `${String(+m[1]).padStart(2, '0')}:${m[2]}` : null;
  }
  function parseJourneyText(text) {
    const s = collapse(text);
    const times = [];
    for (const m of s.matchAll(/\b([01]?\d|2[0-3]):([0-5]\d)\b/g)) {
      times.push(`${String(+m[1]).padStart(2, '0')}:${m[2]}`);
    }
    const depart = times[0] || null;
    const arrive = times[1] || null;
    let durationMin = parseDurationUnits(s);
    if (durationMin == null && depart && arrive) {
      const [dh, dm] = depart.split(':').map(Number);
      const [ah, am] = arrive.split(':').map(Number);
      let diff = (ah * 60 + am) - (dh * 60 + dm);
      if (diff < 0) diff += 24 * 60;
      durationMin = diff;
    }
    let direct = null;
    if (/\b(?:direct|directly|direkt|non-?stop|ohne\s+umstieg(?:en)?|ohne\s+umsteigen|no\s+changes?)\b/i.test(s) || /\b0\s*(?:umst\.?|umstieg(?:e)?|changes?|transfers?)\b/i.test(s)) direct = true;
    else if (/\b(?:[1-9]\d*)\s*(?:umstieg(?:e)?|changes?|transfers?)\b/i.test(s) || /\bumsteigen\b/i.test(s)) direct = false;
    let price = null;
    const currBefore = s.match(/(?:ab\s*)?(?:€|EUR)\s*([\d.,\s]+)/i);
    const currAfter = s.match(/([\d.,\s]+)\s*(?:€|EUR)/i);
    if (currBefore) price = parsePrice(currBefore[1]);
    if (price == null && currAfter) price = parsePrice(currAfter[1]);
    if (price == null) {
      // No currency marker: strip times, dates, durations and change counts so
      // the remaining number is much more likely to be a fare.
      const rest = s.replace(/\b\d{1,2}:\d{2}\b/g, ' ')
        .replace(/\b\d{1,2}[./]\d{1,2}[./]\d{2,4}\b/g, ' ')
        .replace(/\b\d+\s*(?:h|std\.?|hours?|hrs?|m|min\.?|minutes?)\b/gi, ' ')
        .replace(/\b\d+\s*(?:umstieg(?:e)?|changes?|transfers?)\b/gi, ' ');
      price = parsePrice(rest);
    }
    const currency = /€|EUR/i.test(s) ? 'EUR' : (/\$|USD/i.test(s) ? 'USD' : (/£|GBP/i.test(s) ? 'GBP' : null));
    return { text: s, price, currency, depart, arrive, durationMin, direct };
  }

  function normalizeDateValue(v) {
    if (v == null) return null;
    if (v instanceof Date && !Number.isNaN(v.getTime())) return v.toISOString().slice(0, 10);
    const s = collapse(v);
    if (!s) return null;
    let m = s.match(/(\d{4})-(\d{2})-(\d{2})/);
    if (m) return `${m[1]}-${m[2]}-${m[3]}`;
    m = s.match(/\b(\d{1,2})[./](\d{1,2})[./](\d{4})\b/);
    if (m) return `${m[3]}-${String(+m[2]).padStart(2, '0')}-${String(+m[1]).padStart(2, '0')}`;
    return normLower(s);
  }
  function dateValuesEqual(a, b) {
    const na = normalizeDateValue(a), nb = normalizeDateValue(b);
    if (!na || !nb) return false;
    if (/^\d{4}-\d{2}-\d{2}$/.test(na) && /^\d{4}-\d{2}-\d{2}$/.test(nb)) return na === nb;
    return na === nb;
  }

  function readObservedValue(obs, key) {
    if (!obs || !key) return undefined;
    const k = normLower(key);
    if (obs.filters && typeof obs.filters === 'object') {
      for (const [kk, v] of Object.entries(obs.filters)) {
        if (normLower(kk) === k) return v;
      }
    }
    for (const [kk, v] of Object.entries(obs)) {
      if (normLower(kk) === k && kk !== 'fields') return v;
    }
    for (const field of (obs.fields || [])) {
      const names = [field.name, field.id, field.label, field.ariaLabel, field.placeholder]
        .map(normLower).filter(Boolean);
      if (names.some(n => n === k || n.split(/[\s_.:/-]+/).includes(k) || (k.length > 3 && n.includes(k)))) {
        return field.selectedLabel !== undefined ? field.selectedLabel : field.value;
      }
    }
    return undefined;
  }
  function verifySearchFilters(observation, expectedFilters) {
    const findings = [];
    const matched = [];
    if (expectedFilters && typeof expectedFilters === 'object') {
      for (const [key, want] of Object.entries(expectedFilters)) {
        if (want === undefined) continue;
        const got = readObservedValue(observation, key);
        if (got === undefined || got === null || collapse(got) === '') {
          findings.push(`filter/field not observed: ${key}`);
          continue;
        }
        const isDate = /date|datum/i.test(key);
        const ok = isDate ? dateValuesEqual(got, want) : normLower(got) === normLower(want);
        if (!ok) findings.push(`filter mismatch for ${key}: expected "${collapse(want)}", got "${collapse(got)}"`);
        else matched.push(key);
      }
    }
    return { ok: findings.length === 0, findings, matched };
  }

  function publicSearchItem(item) {
    return {
      index: item.index,
      text: item.text,
      price: item.price,
      currency: item.currency || null,
      durationMin: item.durationMin != null ? item.durationMin : null,
      depart: item.depart || null,
      arrive: item.arrive || null,
      direct: item.direct === true ? true : (item.direct === false ? false : null),
      date: item.date || null,
      source: item.source || null
    };
  }
  function cheapestItem(items) {
    if (!items.length) return null;
    const sorted = items.slice().sort((a, b) => {
      if (a.price !== b.price) return a.price - b.price;
      const da = a.durationMin != null ? a.durationMin : Infinity;
      const db = b.durationMin != null ? b.durationMin : Infinity;
      if (da !== db) return da - db;
      return String(a.text).localeCompare(String(b.text));
    });
    return publicSearchItem(sorted[0]);
  }

  /**
   * Verify search results (e.g. ÖBB fare list).
   * criteria: { date?, filters?, directOnly?, filter?(item), requirePrice?,
   *             minCount?, selectCheapest? }
   * observation: { url, title?, date?, filters?, fields?, items, source?,
   *                totalCount?, loadedCount?, truncated?, complete?, partialDay? }
   * Never reports results beyond the observed items: a partial day/list is
   * returned with viewedOnly:true + explicit limitations.
   */
  function verifySearchResults(observation = {}, criteria = {}) {
    const obs = observation || {};
    const findings = [];
    const rawItems = Array.isArray(obs.items) ? obs.items : [];
    const obsDateRaw = readObservedValue(obs, 'date');
    const obsDate = obsDateRaw !== undefined ? obsDateRaw : (obs.date !== undefined ? obs.date : (obs.selectedDate !== undefined ? obs.selectedDate : undefined));
    if (criteria.filters) {
      const fchk = verifySearchFilters(obs, criteria.filters);
      if (!fchk.ok) {
        return {
          ok: false, status: 'filters_mismatch', url: obs.url || null,
          items: [], cheapest: null, excluded: [], findings: fchk.findings,
          viewedOnly: false, scope: 'complete', complete: false, limitations: [],
          counts: { observed: rawItems.length, qualifying: 0, priced: 0, unpriced: 0 }
        };
      }
    }
    if (criteria.date && obsDate !== undefined && obsDate !== null && collapse(obsDate) !== '' && !dateValuesEqual(obsDate, criteria.date)) {
      return {
        ok: false, status: 'filters_mismatch', url: obs.url || null,
        items: [], cheapest: null, excluded: [], findings: [`date filter mismatch: expected "${collapse(criteria.date)}", got "${collapse(obsDate)}"`],
        viewedOnly: false, scope: 'complete', complete: false, limitations: [],
        counts: { observed: rawItems.length, qualifying: 0, priced: 0, unpriced: 0 }
      };
    }
    const items = rawItems.map((raw, idx) => {
      let base;
      if (typeof raw === 'string') base = { text: collapse(raw) };
      else {
        const o = raw && typeof raw === 'object' ? raw : {};
        const txt = collapse(o.text !== undefined ? o.text : (o.label !== undefined ? o.label : o.title));
        const parsed = txt ? parseJourneyText(txt) : {};
        base = {
          ...parsed,
          ...o,
          text: txt || parsed.text || '',
          index: idx
        };
      }
      const parsed = base.text ? parseJourneyText(base.text) : {};
      const price = (typeof raw === 'object' && raw && raw.price !== undefined)
        ? (typeof raw.price === 'number' ? raw.price : parsePrice(raw.price))
        : (base.price !== undefined ? base.price : parsed.price);
      const direct = typeof raw === 'object' && raw.direct !== undefined ? raw.direct : (base.direct !== undefined ? base.direct : parsed.direct);
      const durationMin = typeof raw === 'object' && raw.durationMin != null ? raw.durationMin : (base.durationMin != null ? base.durationMin : parsed.durationMin);
      const date = (typeof raw === 'object' && raw.date !== undefined) ? raw.date : (obsDate !== undefined ? obsDate : null);
      const source = (typeof raw === 'object' && raw.source !== undefined) ? raw.source : (obs.source || obs.url || null);
      return {
        ...base, index: idx, text: base.text || '',
        price: Number.isFinite(price) ? price : (price == null ? null : null),
        currency: base.currency || parsed.currency || null,
        depart: base.depart || parsed.depart || null,
        arrive: base.arrive || parsed.arrive || null,
        durationMin: durationMin != null ? durationMin : null,
        direct: direct === true ? true : (direct === false ? false : null),
        date: date != null ? date : null,
        source: source || null
      };
    });
    const qualifying = [], excluded = [];
    let dateSeen = obsDate !== undefined && obsDate !== null && collapse(obsDate) !== '';
    for (const item of items) {
      if (criteria.date) {
        if (!dateSeen && item.date != null && collapse(item.date) !== '') dateSeen = true;
        if (item.date == null || collapse(item.date) === '') {
          excluded.push({ index: item.index, text: item.text, reason: 'date_unknown' });
          continue;
        }
        if (!dateValuesEqual(item.date, criteria.date)) {
          excluded.push({ index: item.index, text: item.text, reason: 'date' });
          continue;
        }
      }
      if (criteria.directOnly && item.direct !== true) {
        excluded.push({ index: item.index, text: item.text, reason: item.direct === false ? 'not_direct' : 'direct_unknown' });
        continue;
      }
      if (typeof criteria.filter === 'function') {
        let pass = true;
        try { pass = !!criteria.filter(item); } catch { pass = false; }
        if (!pass) { excluded.push({ index: item.index, text: item.text, reason: 'filter' }); continue; }
      }
      qualifying.push(item);
    }
    const loaded = obs.loadedCount != null ? obs.loadedCount : rawItems.length;
    const total = obs.totalCount != null ? obs.totalCount : null;
    const viewedOnly = obs.partialDay === true || obs.complete === false || obs.truncated === true || (total != null && total > loaded);
    const limitations = [];
    if (viewedOnly) limitations.push('Only journeys observed in the viewed/loaded portion of the results are reported; the full day/list was not enumerated.');
    if (criteria.date && !dateSeen) {
      findings.push('date could not be verified from the observation');
      return {
        ok: false, status: 'incomplete', url: obs.url || null, date: criteria.date,
        items: qualifying.map(publicSearchItem), cheapest: null, excluded, findings,
        viewedOnly, scope: viewedOnly ? 'viewed_only' : 'complete', complete: !viewedOnly, limitations,
        counts: { observed: items.length, qualifying: qualifying.length, priced: 0, unpriced: 0 }
      };
    }
    const priced = qualifying.filter(it => typeof it.price === 'number' && Number.isFinite(it.price));
    const unpriced = qualifying.filter(it => !(typeof it.price === 'number' && Number.isFinite(it.price)));
    let status = 'verified', ok = true;
    if (qualifying.length === 0) {
      status = 'empty'; ok = false;
      findings.push(rawItems.length ? 'no observed results matched the requested criteria' : 'no results observed');
    } else if (unpriced.length > 0 && criteria.requirePrice !== false) {
      status = 'incomplete'; ok = false;
      findings.push(`${unpriced.length} matching result(s) have no readable price; cheapest cannot be proven`);
    }
    if (ok && criteria.minCount != null && qualifying.length < criteria.minCount) {
      status = 'incomplete'; ok = false;
      findings.push(`expected at least ${criteria.minCount} matching result(s), observed ${qualifying.length}`);
    }
    const cheapest = priced.length ? cheapestItem(priced) : null;
    return {
      ok, status, url: obs.url || null,
      date: criteria.date !== undefined ? criteria.date : (obsDate !== undefined ? obsDate : null),
      items: qualifying.map(publicSearchItem),
      cheapest,
      cheapestVerified: ok && !!cheapest && unpriced.length === 0 && qualifying.length > 0,
      excluded,
      findings,
      viewedOnly,
      scope: viewedOnly ? 'viewed_only' : 'complete',
      complete: !viewedOnly,
      limitations,
      counts: { observed: items.length, qualifying: qualifying.length, priced: priced.length, unpriced: unpriced.length }
    };
  }

  /**
   * Compare one product/price across tabs while keeping each price's source.
   * entries: [{ tabId?, url?, title?, seller?, source?, product?, price, currency? }]
   */
  function comparePriceTabs(entries = [], options = {}) {
    const expectedCount = options.expectedCount != null ? options.expectedCount : null;
    const list = Array.isArray(entries) ? entries : [];
    const normalized = list.map((raw, idx) => {
      const e = raw && typeof raw === 'object' ? raw : {};
      const priceRaw = e.price !== undefined ? e.price : (e.text !== undefined ? e.text : null);
      const price = typeof priceRaw === 'number' ? (Number.isFinite(priceRaw) ? priceRaw : null) : parsePrice(priceRaw);
      let source = collapse(e.source || e.seller || e.merchant || '');
      const url = collapse(e.url || '');
      if (!source && url) {
        try { source = new URL(url).hostname; } catch { source = url; }
      }
      let host = '';
      if (url) { try { host = new URL(url).hostname; } catch { host = ''; } }
      return {
        index: idx,
        tabId: e.tabId !== undefined ? e.tabId : null,
        url: url || null,
        host,
        title: collapse(e.title || ''),
        seller: collapse(e.seller || e.merchant || '') || null,
        source: source || null,
        product: collapse(e.product || ''),
        price: price != null ? price : null,
        currency: collapse(e.currency || '') || null
      };
    });
    const findings = [];
    const missingSource = normalized.filter(e => !e.source).map(e => ({ index: e.index, tabId: e.tabId, title: e.title }));
    const missingPrice = normalized.filter(e => e.price == null).map(e => ({ index: e.index, tabId: e.tabId, title: e.title, source: e.source }));
    if (missingSource.length) findings.push(`${missingSource.length} entr(y/ies) have no source URL/seller`);
    if (missingPrice.length) findings.push(`${missingPrice.length} entr(y/ies) have no readable price`);
    if (expectedCount != null && normalized.length < expectedCount) findings.push(`expected ${expectedCount} tabs, got ${normalized.length}`);
    let productMismatch = false;
    if (options.requireSameProduct) {
      const products = normalized.map(e => normLower(e.product)).filter(Boolean);
      const first = products[0];
      if (products.length !== normalized.length) {
        productMismatch = true; findings.push('some entries do not identify the product');
      } else if (products.some(p => p !== first)) {
        productMismatch = true; findings.push('entries describe different products');
      }
    }
    const priced = normalized.filter(e => e.price != null);
    let cheapest = null;
    for (const e of priced) {
      if (!cheapest || e.price < cheapest.price) cheapest = e;
    }
    const ok = normalized.length > 0 && (expectedCount == null || normalized.length >= expectedCount) &&
      missingSource.length === 0 && missingPrice.length === 0 && !productMismatch;
    return {
      ok,
      status: ok ? 'verified' : (normalized.length === 0 ? 'empty' : (missingSource.length ? 'source_missing' : (missingPrice.length ? 'price_missing' : 'incomplete'))),
      expectedCount,
      count: normalized.length,
      entries: normalized,
      cheapest: cheapest ? {
        index: cheapest.index, tabId: cheapest.tabId, source: cheapest.source, url: cheapest.url,
        host: cheapest.host, seller: cheapest.seller, title: cheapest.title,
        product: cheapest.product, price: cheapest.price, currency: cheapest.currency
      } : null,
      missingSource, missingPrice, findings
    };
  }

  // ── Tables (Sheets-style sparse cells, charts, sort/filter) ───────────
  function colToLetters(col) {
    let n = col, s = '';
    while (n > 0) {
      const rem = (n - 1) % 26;
      s = String.fromCharCode(65 + rem) + s;
      n = Math.floor((n - 1) / 26);
    }
    return s;
  }
  function lettersToCol(letters) {
    let n = 0;
    for (const ch of String(letters).toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
    return n;
  }
  function cellAddress(row, col) { return colToLetters(col) + row; }
  function parseCellAddress(addr) {
    const m = collapse(addr).toUpperCase().match(/^([A-Z]+)(\d+)$/);
    if (!m) return null;
    return { col: lettersToCol(m[1]), row: +m[2] };
  }
  function rangeToCells(range) {
    const parts = collapse(range).toUpperCase().split(':');
    const a = parseCellAddress(parts[0]);
    const b = parseCellAddress(parts[1] || parts[0]);
    if (!a || !b) return [];
    const r1 = Math.min(a.row, b.row), r2 = Math.max(a.row, b.row);
    const c1 = Math.min(a.col, b.col), c2 = Math.max(a.col, b.col);
    const out = [];
    for (let r = r1; r <= r2; r++) for (let c = c1; c <= c2; c++) out.push(cellAddress(r, c));
    return out;
  }
  function cellValueOf(raw) {
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) return raw.value;
    return raw;
  }
  function cellFormulaOf(raw) {
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) return raw.formula || null;
    return null;
  }
  function gridToCells(grid, offsets = {}) {
    const values = {}, formulas = {};
    const startRow = offsets.startRow || 1;
    const startCol = offsets.startCol || 1;
    const rows = Array.isArray(grid) ? grid : (grid && Array.isArray(grid.rows) ? grid.rows : []);
    rows.forEach((row, rIdx) => {
      let vals;
      if (Array.isArray(row)) vals = row;
      else if (row && Array.isArray(row.values)) vals = row.values;
      else if (row && Array.isArray(row.cells)) vals = row.cells;
      else vals = [];
      vals.forEach((cell, cIdx) => {
        let rowNum = (row && !Array.isArray(row) && Number.isFinite(row.rowIndex)) ? row.rowIndex : (startRow + rIdx);
        let colNum = (cell && typeof cell === 'object' && Number.isFinite(cell.colIndex)) ? cell.colIndex : (startCol + cIdx);
        if (rowNum < 1) rowNum += 1;
        if (colNum < 1) colNum += 1;
        const addr = cellAddress(rowNum, colNum);
        const val = cellValueOf(cell);
        const f = cellFormulaOf(cell);
        if (val !== undefined && val !== null && val !== '') values[addr] = val;
        if (f) formulas[addr] = f;
      });
    });
    return { values, formulas };
  }
  function collectCellData(observation, options = {}) {
    const obs = observation || {};
    const values = {}, formulas = {};
    if (obs.cells && typeof obs.cells === 'object' && !Array.isArray(obs.cells)) {
      for (const [addr, raw] of Object.entries(obs.cells)) {
        const key = collapse(addr).toUpperCase();
        const val = cellValueOf(raw);
        if (val !== undefined) values[key] = val;
        const f = cellFormulaOf(raw);
        if (f) formulas[key] = f;
      }
    }
    if (obs.formulas && typeof obs.formulas === 'object') {
      for (const [addr, f] of Object.entries(obs.formulas)) if (f) formulas[collapse(addr).toUpperCase()] = f;
    }
    if (Object.keys(values).length === 0 && obs.grid) {
      const g = gridToCells(obs.grid, obs.gridOffsets || options);
      Object.assign(values, g.values);
      Object.assign(formulas, g.formulas);
    }
    if (Object.keys(values).length === 0 && Array.isArray(obs.tables) && obs.tables.length) {
      const g = gridToCells(obs.tables[0], options);
      Object.assign(values, g.values);
      Object.assign(formulas, g.formulas);
    }
    return { values, formulas };
  }

  function verifyTableCells(observation, expectedCells, options = {}) {
    const { values } = collectCellData(observation, options);
    const matched = [], mismatched = [], missing = [];
    for (const [addrRaw, want] of Object.entries(expectedCells || {})) {
      const addr = collapse(addrRaw).toUpperCase();
      const raw = values[addr];
      if (raw === undefined || raw === null || collapse(raw) === '') {
        missing.push({ cell: addr, expected: want });
        continue;
      }
      let ok;
      if (typeof want === 'number') {
        const n = parseNumber(raw);
        ok = n != null && numEqual(n, want);
      } else if (typeof want === 'boolean') {
        ok = (String(raw).toLowerCase() === 'true') === want;
      } else {
        ok = collapse(raw) === collapse(want) || (options.ignoreCase && normLower(raw) === normLower(want));
      }
      if (ok) matched.push({ cell: addr, value: raw });
      else mismatched.push({ cell: addr, expected: want, actual: raw });
    }
    const ok = missing.length === 0 && mismatched.length === 0;
    return { ok, status: ok ? 'verified' : 'mismatch', matched, mismatched, missing };
  }

  /**
   * Verify a rendered sum/formula result (e.g. Sheets total).
   * spec: { sumCell, expected, range?, expectFormula?, formulaIncludes?,
   *         formulaRegex?, numeric? }
   */
  function verifyTableSum(observation, spec = {}) {
    const { values, formulas } = collectCellData(observation, spec);
    const findings = [];
    const sumAddr = collapse(spec.sumCell || '').toUpperCase();
    const expectNum = spec.expected !== undefined ? parseNumber(spec.expected) : null;
    let actual = null;
    if (!sumAddr) findings.push('sumCell not specified');
    else if (values[sumAddr] === undefined || values[sumAddr] === null || collapse(values[sumAddr]) === '') {
      findings.push(`sum cell ${sumAddr} is empty or not observed`);
    } else {
      actual = parseNumber(values[sumAddr]);
      if (actual == null) findings.push(`sum cell ${sumAddr} has no readable numeric value: "${collapse(values[sumAddr])}"`);
      else if (expectNum != null && !numEqual(actual, expectNum)) findings.push(`sum cell ${sumAddr} expected ${expectNum}, got ${actual}`);
    }
    let computed = null;
    if (spec.range) {
      const cells = rangeToCells(spec.range);
      if (!cells.length) findings.push(`invalid range: ${spec.range}`);
      else {
        const nums = cells.map(a => parseNumber(values[a]));
        const bad = cells.filter((a, i) => nums[i] == null);
        if (bad.length) findings.push(`range ${spec.range} has non-numeric/missing cells: ${bad.join(', ')}`);
        else {
          computed = nums.reduce((a, b) => a + b, 0);
          if (expectNum != null && !numEqual(computed, expectNum)) findings.push(`range ${spec.range} sums to ${computed}, expected ${expectNum}`);
          if (actual != null && !numEqual(computed, actual)) findings.push(`rendered total ${actual} does not match range sum ${computed}`);
        }
      }
    }
    const formula = (sumAddr && (formulas[sumAddr] || formulaFromCell(observation, sumAddr))) || null;
    if (spec.expectFormula) {
      if (!formula) findings.push(`no formula observed in ${sumAddr || 'sum cell'}`);
      else {
        const f = String(formula).replace(/\s+/g, '').replace(/\$/g, '').toUpperCase();
        const reqs = Array.isArray(spec.formulaIncludes) ? spec.formulaIncludes : (spec.formulaIncludes ? [spec.formulaIncludes] : []);
        for (const req of reqs) {
          if (!f.includes(String(req).replace(/\s+/g, '').replace(/\$/g, '').toUpperCase())) findings.push(`formula "${formula}" does not include "${req}"`);
        }
        if (spec.formulaRegex) {
          let re;
          try { re = spec.formulaRegex instanceof RegExp ? spec.formulaRegex : new RegExp(spec.formulaRegex, 'i'); } catch { re = null; }
          if (re && !re.test(String(formula))) findings.push(`formula "${formula}" does not match ${re}`);
        }
        if (spec.range && !f.includes(String(spec.range).replace(/\s+/g, '').replace(/\$/g, '').toUpperCase())) {
          findings.push(`formula "${formula}" does not reference range ${spec.range}`);
        }
      }
    }
    const ok = findings.length === 0 && (expectNum != null || actual != null);
    if (!ok && !findings.length) findings.push('sum could not be verified');
    return {
      ok, status: ok ? 'verified' : 'mismatch',
      cell: sumAddr || null, actual, expected: expectNum, computed, formula, findings
    };
  }
  function formulaFromCell(observation, addr) {
    const raw = observation && observation.cells && observation.cells[addr];
    return cellFormulaOf(raw);
  }

  /**
   * Verify a chart's rendered series (labels+values, no aggregate total).
   * observation.chart.series = [{label, value}]. DOM text alone is not enough
   * to associate labels with values, so missing series -> status 'incomplete'.
   */
  function verifyChart(observation = {}, spec = {}) {
    const obs = observation || {};
    const rawSeries = (obs.chart && Array.isArray(obs.chart.series)) ? obs.chart.series
      : (Array.isArray(obs.series) ? obs.series
        : (Array.isArray(obs.charts) && obs.charts[0] && Array.isArray(obs.charts[0].series) ? obs.charts[0].series : null));
    if (!rawSeries) {
      const textHint = (obs.chartTexts && obs.chartTexts.length) ? 'chart text observed but labels are not paired with values' : 'chart series not observed';
      return { ok: false, status: 'incomplete', findings: [textHint], series: [], matched: [], missing: [], extra: [], totalFound: false };
    }
    const series = rawSeries.map((s, i) => ({
      label: collapse(s && (s.label != null ? s.label : (s.name != null ? s.name : s.category))),
      value: parseNumber(s && (s.value !== undefined ? s.value : (s.amount !== undefined ? s.amount : s.total))),
      rawValue: s && (s.value !== undefined ? s.value : (s.amount !== undefined ? s.amount : s.total)),
      index: i
    }));
    let expected = [];
    if (Array.isArray(spec.series)) expected = spec.series.map(s => ({ label: collapse(s.label || s.name), value: parseNumber(s.value) }));
    else {
      const labels = Array.isArray(spec.labels) ? spec.labels : [];
      const values = Array.isArray(spec.values) ? spec.values : [];
      expected = labels.map((l, i) => ({ label: collapse(l), value: parseNumber(values[i]) }));
    }
    const findings = [];
    const used = new Set();
    const matched = [], missing = [];
    for (const exp of expected) {
      const idx = series.findIndex((s, i) => !used.has(i) && normLower(s.label) === normLower(exp.label));
      if (idx === -1) { missing.push({ label: exp.label, value: exp.value }); findings.push(`chart column missing: ${exp.label}`); continue; }
      const s = series[idx];
      used.add(idx);
      if (s.value == null || !numEqual(s.value, exp.value)) {
        findings.push(`chart column "${exp.label}" expected ${exp.value}, got ${s.value == null ? 'unreadable' : s.value}`);
        missing.push({ label: exp.label, value: exp.value, actual: s.value });
      } else {
        matched.push({ label: s.label, value: s.value });
      }
    }
    const extra = series.filter((s, i) => !used.has(i));
    const totalRe = /^(?:total|sum|итого|всего|сумма|total\s+expenses?|общий\s+итог)$/i;
    const totalFound = extra.some(s => totalRe.test(s.label)) || series.some(s => totalRe.test(s.label) && !expected.some(e => normLower(e.label) === normLower(s.label)));
    if (spec.forbidTotal !== false && totalFound) findings.push('aggregate/total column must not be in the chart');
    if (extra.length) {
      if (spec.exactCount !== false) findings.push(`unexpected extra chart column(s): ${extra.map(e => e.label || e.value).join(', ')}`);
    }
    if (expected.length === 0) findings.push('no expected chart columns specified');
    const ok = findings.length === 0;
    return {
      ok, status: ok ? 'verified' : 'mismatch',
      series, matched, missing, extra, totalFound, findings
    };
  }

  function normalizeTableRows(observation, spec = {}) {
    const obs = observation || {};
    let rows = [];
    if (Array.isArray(obs.rows)) rows = obs.rows;
    else {
      const { values } = collectCellData(obs, spec);
      const labelCol = lettersToCol(String(spec.labelColumn || 'A').toUpperCase());
      const amountCol = lettersToCol(String(spec.amountColumn || 'B').toUpperCase());
      const headerRow = spec.headerRow !== false;
      const startRow = spec.startRow || (headerRow ? 2 : 1);
      let maxRow = 0;
      for (const addr of Object.keys(values)) {
        const p = parseCellAddress(addr);
        if (p && p.row > maxRow) maxRow = p.row;
      }
      for (let r = startRow; r <= maxRow; r++) {
        const label = values[cellAddress(r, labelCol)];
        const amount = values[cellAddress(r, amountCol)];
        if ((label === undefined || label === '') && (amount === undefined || amount === '')) continue;
        rows.push({ label, amount });
      }
    }
    const labelKey = spec.labelKey || 'label';
    const amountKey = spec.amountKey || 'amount';
    return rows.map((row, i) => {
      if (row && typeof row === 'object') {
        const label = collapse(row[labelKey] !== undefined ? row[labelKey] : (row.label !== undefined ? row.label : (row.name !== undefined ? row.name : '')));
        const amountRaw = row[amountKey] !== undefined ? row[amountKey] : (row.amount !== undefined ? row.amount : row.value);
        const amount = typeof amountRaw === 'number' ? amountRaw : parseNumber(amountRaw);
        const hidden = row.hidden === true || row.visible === false || row.filtered === true || row.display === false || row.deleted === true;
        return { index: i, label, amount: Number.isFinite(amount) ? amount : null, hidden };
      }
      return { index: i, label: collapse(row), amount: null, hidden: false };
    });
  }

  /**
   * Verify sort order and filter result (#35): visible rows sorted by amount
   * descending (or spec.sortDirection), all visible amounts >= minAmount,
   * hidden rows do not meet the filter, expected visible order matches.
   */
  function verifyTableFilter(observation, spec = {}) {
    const rawRows = normalizeTableRows(observation, spec);
    const findings = [];
    const visible = rawRows.filter(r => !r.hidden);
    const hidden = rawRows.filter(r => r.hidden);
    const expectVisible = spec.expectedVisible;
    if (spec.sortDirection) {
      const dir = spec.sortDirection === 'asc' || spec.sortDirection === 'ascending' ? 'asc' : 'desc';
      const amounts = visible.map(r => r.amount);
      for (let i = 0; i < visible.length; i++) {
        if (amounts[i] == null) { findings.push(`visible row "${visible[i].label}" has no readable amount`); continue; }
        if (i > 0 && amounts[i - 1] != null) {
          if (dir === 'desc' && amounts[i] > amounts[i - 1]) findings.push(`sort order violated: "${visible[i - 1].label}" (${amounts[i - 1]}) before "${visible[i].label}" (${amounts[i]})`);
          if (dir === 'asc' && amounts[i] < amounts[i - 1]) findings.push(`sort order violated: "${visible[i - 1].label}" (${amounts[i - 1]}) before "${visible[i].label}" (${amounts[i]})`);
        }
      }
    }
    if (spec.minAmount != null) {
      const min = parseNumber(spec.minAmount);
      if (min != null) {
        for (const r of visible) {
          if (r.amount == null) findings.push(`visible row "${r.label}" has no readable amount`);
          else if (r.amount < min - 1e-9) findings.push(`visible row "${r.label}" (${r.amount}) is below filter minimum ${min}`);
        }
        for (const r of hidden) {
          if (r.amount != null && r.amount >= min - 1e-9) findings.push(`hidden row "${r.label}" (${r.amount}) satisfies filter >= ${min}; filter did not remove it correctly`);
        }
      }
    }
    if (Array.isArray(expectVisible)) {
      const exp = expectVisible.map(e => typeof e === 'object' && e ? { label: collapse(e.label || e.name), amount: e.amount !== undefined ? parseNumber(e.amount) : null } : { label: collapse(e), amount: null });
      if (exp.length !== visible.length) findings.push(`visible rows: expected ${exp.length}, got ${visible.length}`);
      for (let i = 0; i < Math.max(exp.length, visible.length); i++) {
        const e = exp[i], v = visible[i];
        if (!e || !v) continue;
        if (normLower(e.label) !== normLower(v.label)) findings.push(`visible row ${i + 1}: expected "${e.label}", got "${v.label}"`);
        if (e.amount != null && (v.amount == null || !numEqual(e.amount, v.amount))) findings.push(`visible row ${i + 1} "${e.label}" expected amount ${e.amount}, got ${v.amount}`);
      }
    }
    if (Array.isArray(spec.expectedHidden)) {
      for (const h of spec.expectedHidden) {
        const label = collapse(typeof h === 'object' && h ? (h.label || h.name) : h);
        if (!label) continue;
        if (visible.some(v => normLower(v.label) === normLower(label))) findings.push(`hidden row "${label}" is visible`);
        const obsHidden = hidden.find(v => normLower(v.label) === normLower(label));
        if (obsHidden && typeof h === 'object' && h && h.amount != null) {
          const ea = parseNumber(h.amount);
          if (ea != null && (obsHidden.amount == null || !numEqual(obsHidden.amount, ea))) findings.push(`hidden row "${label}" expected amount ${ea}, got ${obsHidden.amount}`);
        }
      }
    }
    const needRows = spec.requireRows !== false;
    const ok = findings.length === 0 && (!needRows || rawRows.length > 0);
    if (!ok && !findings.length) findings.push('no rows observed');
    return {
      ok, status: ok ? 'verified' : (rawRows.length === 0 ? 'empty' : 'mismatch'),
      visible: visible.map(r => ({ label: r.label, amount: r.amount })),
      hidden: hidden.map(r => ({ label: r.label, amount: r.amount })),
      rows: rawRows, findings
    };
  }

  // ── Submit protection ─────────────────────────────────────────────────
  function summarizeAction(action, meta) {
    const s = action || {}, m = meta || {};
    const label = collapse(s.label || m.label || s.title || m.title || '');
    const kind = s.submitKind || m.submitKind || 'submit';
    if (label) return `${label} (${kind})`;
    return `${s.kind || m.kind || 'action'} (${kind})`;
  }
  function actionRequiresConfirmation(action, meta) {
    const a = action || {}, m = meta || {};
    if (a.confirmationRequired === true || m.confirmationRequired === true) return true;
    if (a.confirm === true || m.confirm === true) return true;
    const kind = normLower(a.submitKind || m.submitKind || '');
    if (['external', 'send', 'publish', 'payment', 'destructive', 'delete'].includes(kind)) return true;
    if (['internal', 'search', 'filter', 'submit-internal'].includes(kind)) return false;
    // Label heuristics apply to click/press submits only (a form field called
    // "Publish date" must not require confirmation on fill+Enter).
    const opKind = normLower(a.kind || m.kind || '');
    if (!['click', 'tap', 'press'].includes(opKind)) return false;
    const label = collapse(a.label || m.label || a.title || m.title || '');
    if (!label) return false;
    return /\b(?:send|publish|pay|buy|delete|remove|checkout|place\s+order|share|invite)\b|отправ\w*|опублик\w*|оплат\w*|купить|удал\w*|поделит\w*|пригласит\w*/i.test(label);
  }
  function isSubmitAction(action, meta) {
    const a = action || {}, m = meta || {};
    if (a.submit === true || m.submit === true) return true;
    if (a.isSubmit === true || m.isSubmit === true) return true;
    return false;
  }
  function formKeyOf(action, meta) {
    const a = action || {}, m = meta || {};
    const explicit = a.formKey || m.formKey || a.formId || m.formId;
    if (explicit) return 'formkey:' + collapse(explicit);
    if (a.formNode != null) return 'formnode:' + a.formNode;
    if (m.formNode != null) return 'formnode:' + m.formNode;
    if (a.node != null) return 'node:' + a.node;
    return 'unknown';
  }
  function payloadOf(action) {
    const a = action || {};
    if (a.kind === 'fill') return `fill:${collapse(a.value)}`;
    if (a.kind === 'select') return `select:${collapse(a.value)}`;
    if (a.kind === 'click') return 'click';
    return `${a.kind || 'action'}:${collapse(a.value)}`;
  }

  /**
   * In-memory per-tab submit guard.
   *  - duplicate same form+payload submission blocked (including a click on
   *    the submit button right after a successful fill+submit);
   *  - external/destructive submit actions need an explicit confirmation
   *    token; approve() only marks it approved, refusal deletes it so a later
   *    execution with the same token is denied;
   *  - failed execution releases the in-flight record; successful execution
   *    keeps the duplicate record for duplicateTtlMs.
   */
  function createSubmitGuard(options = {}) {
    const clock = typeof options.now === 'function' ? options.now : () => Date.now();
    const confirmTtlMs = options.confirmTtlMs != null ? options.confirmTtlMs : 5 * 60 * 1000;
    const duplicateTtlMs = options.duplicateTtlMs != null ? options.duplicateTtlMs : 10 * 60 * 1000;
    const recentFormMs = options.recentFormMs != null ? options.recentFormMs : 30 * 1000;
    const pending = new Map();   // token -> request (state pending|approved)
    const inflight = new Map();  // key -> record
    const submitted = new Map(); // key -> submitted record
    const formLast = new Map();  // tabId|formKey -> last successful submit info
    let seq = 0;

    function prune() {
      const t = clock();
      for (const [k, r] of pending) if (r.expiresAt <= t) pending.delete(k);
      for (const [k, r] of inflight) if (t - r.at > duplicateTtlMs) inflight.delete(k);
      for (const [k, r] of submitted) if (t - r.at > duplicateTtlMs) submitted.delete(k);
      for (const [k, r] of formLast) if (t - r.at > Math.max(duplicateTtlMs, recentFormMs)) formLast.delete(k);
    }
    function newToken() {
      seq++;
      const t = clock();
      return 'p12_' + t.toString(36) + '_' + seq.toString(36) + '_' + hashString(String(t) + '|' + seq).slice(0, 6);
    }
    function findRecentFormSubmit(tabId, formKey, payloadHash, actionKind) {
      const key = `${tabId}|${formKey}|${payloadHash}`;
      const same = submitted.get(key);
      if (same && clock() - same.at <= duplicateTtlMs) return { reason: 'same form and payload already submitted', entry: same };
      const flight = inflight.get(key);
      if (flight) return { reason: 'the same submission is already in flight', entry: flight };
      if (actionKind === 'click') {
        const last = formLast.get(`${tabId}|${formKey}`);
        if (last && clock() - last.at <= recentFormMs) return { reason: 'submit click right after the form was already submitted', entry: last };
        for (const r of inflight.values()) {
          if (r.tabId === tabId && r.formKey === formKey && r.actionKind !== 'click') return { reason: 'form submission is in flight', entry: r };
        }
      }
      return null;
    }
    function allowRecord(tabId, formKey, payloadHash, actionKind, action, confirmed) {
      const key = `${tabId}|${formKey}|${payloadHash}`;
      const record = { tabId, formKey, payloadHash, actionKind, key, confirmed: !!confirmed };
      inflight.set(key, { tabId, formKey, payloadHash, actionKind, at: clock() });
      return { allowed: true, submit: true, confirmed: !!confirmed, record };
    }

    function beforeExecute(tabId, action, meta = {}) {
      prune();
      const a = action || {}, m = meta || {};
      if (!isSubmitAction(a, m) && !actionRequiresConfirmation(a, m)) return { allowed: true, submit: false };
      const tab = tabId != null ? tabId : 'unknown';
      const formKey = formKeyOf(a, m);
      const payloadHash = hashString(payloadOf(a));
      const actionKind = a.kind || m.kind || 'submit';
      const token = a.confirmToken || m.confirmToken || null;

      const dup = findRecentFormSubmit(tab, formKey, payloadHash, actionKind);
      if (dup) {
        return {
          allowed: false, submit: true, code: 'duplicate_submit',
          error: `Duplicate form submission blocked: ${dup.reason}`,
          formKey, tabId: tab
        };
      }

      let confirmed = false;
      if (token) {
        const req = pending.get(token);
        if (!req) {
          return {
            allowed: false, submit: true, code: 'confirmation_denied',
            error: 'Confirmation token is invalid, expired, or was refused',
            token, formKey, tabId: tab
          };
        }
        if (req.expiresAt <= clock()) {
          pending.delete(token);
          return {
            allowed: false, submit: true, code: 'confirmation_expired',
            error: 'Confirmation token expired', token, formKey, tabId: tab
          };
        }
        if (req.state !== 'approved') {
          return {
            allowed: false, submit: true, code: 'confirmation_pending',
            error: 'Confirmation was not approved', token, summary: req.summary, formKey, tabId: tab
          };
        }
        if (req.tabId !== tab || req.formKey !== formKey || req.payloadHash !== payloadHash) {
          pending.delete(token);
          return {
            allowed: false, submit: true, code: 'confirmation_mismatch',
            error: 'Confirmation token does not match this action', token, formKey, tabId: tab
          };
        }
        pending.delete(token);
        confirmed = true;
      }

      if (!confirmed && actionRequiresConfirmation(a, m)) {
        const t = clock();
        const tok = newToken();
        const summary = summarizeAction(a, m);
        const req = {
          token: tok, tabId: tab, action: a, meta: m,
          formKey, payloadHash, actionKind, summary,
          createdAt: t, expiresAt: t + confirmTtlMs, state: 'pending'
        };
        pending.set(tok, req);
        return {
          allowed: false, submit: true, code: 'confirmation_required',
          error: `Confirmation required before sending/submitting: ${summary}`,
          token: tok, summary, expiresAt: req.expiresAt, tabId: tab
        };
      }

      return allowRecord(tab, formKey, payloadHash, actionKind, a, confirmed);
    }

    function afterExecute(record, result) {
      if (!record || !record.key) return { recorded: false };
      const entry = inflight.get(record.key);
      if (!entry) return { recorded: false, error: 'unknown in-flight submission' };
      inflight.delete(record.key);
      if (result && result.success && result.result !== 'typed+newline' && result.submitted !== false) {
        const t = clock();
        const rec = {
          tabId: record.tabId, formKey: record.formKey, payloadHash: record.payloadHash,
          actionKind: record.actionKind, at: t
        };
        submitted.set(record.key, rec);
        formLast.set(`${record.tabId}|${record.formKey}`, {
          at: t, actionKind: record.actionKind, key: record.key, payloadHash: record.payloadHash
        });
        return { recorded: true, status: 'submitted' };
      }
      return { recorded: true, status: 'failed_released' };
    }

    function approve(token) {
      const req = pending.get(token);
      if (!req) return { ok: false, code: 'unknown_or_cancelled', error: 'No pending confirmation for this token' };
      if (req.expiresAt <= clock()) {
        pending.delete(token);
        return { ok: false, code: 'confirmation_expired', error: 'Confirmation expired' };
      }
      prune();
      if (req.state !== 'pending') {
        return { ok: false, code: 'already_approved', error: 'Confirmation was already approved' };
      }
      if (req.actionKind === 'click' && formLast.get(`${req.tabId}|${req.formKey}`)) {
        const last = formLast.get(`${req.tabId}|${req.formKey}`);
        if (clock() - last.at <= recentFormMs) {
          pending.delete(token);
          return { ok: false, code: 'duplicate_submit', error: 'Form was already submitted before confirmation' };
        }
      }
      req.state = 'approved';
      req.approvedAt = clock();
      return {
        ok: true, token, tabId: req.tabId, action: req.action,
        summary: req.summary, expiresAt: req.expiresAt
      };
    }

    function refuse(token) {
      const req = pending.get(token);
      if (!req) return { ok: false, code: 'unknown_or_already_resolved', error: 'No pending action for this token', cancelled: false };
      pending.delete(token);
      return { ok: true, cancelled: true, token, tabId: req.tabId, summary: req.summary };
    }

    function pendingInfo(token) {
      prune();
      const req = pending.get(token);
      if (!req) return null;
      return {
        token: req.token, tabId: req.tabId, summary: req.summary, state: req.state,
        createdAt: req.createdAt, expiresAt: req.expiresAt, formKey: req.formKey
      };
    }
    function listPending(tabId) {
      prune();
      const out = [];
      for (const req of pending.values()) {
        if (tabId === undefined || tabId === null || req.tabId === tabId) {
          out.push({ token: req.token, tabId: req.tabId, summary: req.summary, state: req.state, createdAt: req.createdAt, expiresAt: req.expiresAt });
        }
      }
      return out;
    }
    function reset(tabId) {
      prune();
      if (tabId === undefined || tabId === null) {
        pending.clear(); inflight.clear(); submitted.clear(); formLast.clear();
        return;
      }
      for (const [k, r] of pending) if (r.tabId === tabId) pending.delete(k);
      for (const [k, r] of inflight) if (r.tabId === tabId) inflight.delete(k);
      for (const [k, r] of submitted) if (r.tabId === tabId) submitted.delete(k);
      for (const k of formLast.keys()) if (k.startsWith(tabId + '|')) formLast.delete(k);
    }
    function debugState() {
      prune();
      return {
        pending: listPending(),
        inflight: [...inflight.values()].map(r => ({ tabId: r.tabId, formKey: r.formKey, actionKind: r.actionKind })),
        submitted: [...submitted.values()].map(r => ({ tabId: r.tabId, formKey: r.formKey, actionKind: r.actionKind, at: r.at }))
      };
    }

    // ── FIX-11 (v0.2.128): persistence across service-worker restarts ──
    // The SW can idle out at any moment; an in-memory duplicate-submit guard
    // is useless if a restart wipes it right before a resubmit attempt.
    // serialize() produces a plain JSON-able snapshot (chrome.storage.session
    // shape); restore() repopulates the maps and drops records that already
    // expired by their own TTL at restore time.
    function serialize() {
      prune();
      return {
        version: 1,
        seq,
        pending: [...pending.values()].map(r => ({ ...r })),
        // the values of inflight/submitted/formLast do NOT carry the map key —
        // re-attach it so restore() can rebuild the exact map
        inflight: [...inflight.entries()].map(([k, r]) => ({ key: k, ...r })),
        submitted: [...submitted.entries()].map(([k, r]) => ({ key: k, ...r })),
        formLast: [...formLast.entries()].map(([k, r]) => ({ key: k, ...r }))
      };
    }
    function restore(saved) {
      pending.clear(); inflight.clear(); submitted.clear(); formLast.clear();
      if (!saved || typeof saved !== 'object') return { ok: true, restored: 0 };
      const t = clock();
      let n = 0;
      const admit = rec => {
        if (!rec || typeof rec !== 'object') return false;
        if (rec.expiresAt != null && rec.expiresAt <= t) return false;           // confirmation expired
        if (rec.at != null && t - rec.at > Math.max(duplicateTtlMs, recentFormMs)) return false; // duplicate window over
        return true;
      };
      for (const r of Array.isArray(saved.pending) ? saved.pending : []) if (admit(r) && r.token) { pending.set(r.token, r); n++; }
      for (const r of Array.isArray(saved.inflight) ? saved.inflight : []) if (admit(r) && r.key) { inflight.set(r.key, r); n++; }
      for (const r of Array.isArray(saved.submitted) ? saved.submitted : []) if (admit(r) && r.key) { submitted.set(r.key, r); n++; }
      for (const r of Array.isArray(saved.formLast) ? saved.formLast : []) {
        const k = r && r.key ? r.key : (r ? `${r.tabId}|${r.formKey}` : null);
        if (k && admit(r)) { formLast.set(k, r); n++; }
      }
      if (Number.isFinite(saved.seq)) seq = Math.max(seq, saved.seq);
      return { ok: true, restored: n };
    }

    return {
      beforeExecute, afterExecute, approve, refuse, pending: pendingInfo,
      listPending, reset, debugState, serialize, restore
    };
  }

  /** Copy only safe metadata from a snapshot action onto the execution action. */
  function actionMetaFromTarget(target) {
    const out = {};
    if (!target || typeof target !== 'object') return out;
    if (target.isSubmit === true) out.isSubmit = true;
    if (target.isSearchInput === true) out.isSearchInput = true;
    if (target.formNode != null) out.formNode = target.formNode;
    if (target.formId != null) out.formId = target.formId;
    if (target.role) out.role = target.role;
    if (target.label) out.label = collapse(target.label).slice(0, 120);
    if (target.href) out.href = target.href;
    return out;
  }

  // ── Page observation probe (MAIN world, self-contained) ───────────────
  // Must not reference anything outside its own body: it is serialized by
  // chrome.scripting.executeScript. Passwords' values are never collected.
  function probeMainWorld() {
    const MAX_TEXT = 2000;
    const collapse = (v) => String(v == null ? '' : v).replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
    const clip = (s, n) => collapse(s).slice(0, n || MAX_TEXT);
    const visibleEl = (e) => {
      if (!e) return false;
      try { if (e.closest && e.closest('[aria-hidden="true"],[inert]')) return false; } catch {}
      try {
        if (e.checkVisibility) {
          if (!e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) return false;
        }
      } catch {}
      try {
        const st = typeof getComputedStyle === 'function' ? getComputedStyle(e) : null;
        if (st && (st.display === 'none' || st.visibility === 'hidden')) return false;
      } catch {}
      return true;
    };
    const attr = (e, k) => (e && typeof e.getAttribute === 'function' ? e.getAttribute(k) : null) || '';
    const labelOf = (e) => {
      if (!e) return '';
      const ids = attr(e, 'aria-labelledby').split(/\s+/).filter(Boolean);
      if (ids.length) {
        const parts = [];
        for (const id of ids) {
          const ref = typeof document.getElementById === 'function' ? document.getElementById(id) : null;
          if (ref) parts.push(ref.innerText || ref.textContent || '');
        }
        const joined = collapse(parts.join(' '));
        if (joined) return clip(joined, 160);
      }
      const aria = attr(e, 'aria-label');
      if (aria) return clip(aria, 160);
      try {
        if (e.labels && e.labels.length) {
          const t = collapse(Array.from(e.labels).map(l => l.innerText || l.textContent || '').join(' '));
          if (t) return clip(t, 160);
        }
      } catch {}
      const title = attr(e, 'title');
      if (title) return clip(title, 160);
      return '';
    };
    const fields = [];
    const fieldSel = 'input,textarea,select,[contenteditable="true"],[role="textbox"],[role="searchbox"],[role="combobox"],[role="spinbutton"]';
    let fieldNodes = [];
    try { fieldNodes = Array.from(document.querySelectorAll(fieldSel)); } catch {}
    const seenField = new Set();
    for (const e of fieldNodes) {
      if (!e || seenField.has(e)) continue;
      seenField.add(e);
      const tag = (e.tagName || '').toLowerCase();
      const typeRaw = tag === 'input' ? (e.type || 'text') : (tag === 'select' ? 'select' : (tag === 'textarea' ? 'textarea' : (e.isContentEditable ? 'contenteditable' : (e.getAttribute && e.getAttribute('role') || 'text'))));
      if (['hidden', 'file', 'submit', 'button', 'reset', 'image'].includes(String(typeRaw).toLowerCase())) continue;
      if (!visibleEl(e)) continue;
      let value = '';
      const isPassword = String(typeRaw).toLowerCase() === 'password';
      if (isPassword) value = '';
      else if (tag === 'select') {
        if (e.selectedOptions && e.selectedOptions.length) value = collapse(e.selectedOptions[0].label || e.selectedOptions[0].textContent || '');
        else if (e.options && e.selectedIndex >= 0 && e.options[e.selectedIndex]) value = collapse(e.options[e.selectedIndex].textContent || e.value || '');
        else value = collapse(e.value || '');
      } else if (e.isContentEditable) value = clip(e.innerText || e.textContent || '', MAX_TEXT);
      else if ('value' in e) value = clip(e.value == null ? '' : e.value, MAX_TEXT);
      const selectedLabel = tag === 'select' && e.options && e.selectedIndex >= 0 && e.options[e.selectedIndex] ? collapse(e.options[e.selectedIndex].textContent || '') : undefined;
      let invalid = attr(e, 'aria-invalid') === 'true';
      try { if (e.validity && e.validity.invalid) invalid = true; } catch {}
      fields.push({
        name: attr(e, 'name') || (e.name || ''),
        id: e.id || '',
        tag,
        type: typeRaw,
        role: attr(e, 'role') || '',
        ariaLabel: attr(e, 'aria-label') || '',
        label: labelOf(e),
        placeholder: attr(e, 'placeholder') || '',
        value,
        ...(selectedLabel !== undefined ? { selectedLabel } : {}),
        ...(isPassword ? { redacted: true } : {}),
        checked: !!e.checked,
        disabled: !!e.disabled || attr(e, 'aria-disabled') === 'true',
        readOnly: !!e.readOnly || attr(e, 'aria-readonly') === 'true',
        required: !!e.required || attr(e, 'aria-required') === 'true',
        invalid,
        formId: (e.form && e.form.id) || '',
        visible: true
      });
    }
    const messages = [];
    const msgSeen = new Set();
    let msgNodes = [];
    try {
      msgNodes = Array.from(document.querySelectorAll('[role="alert"],[role="status"],[aria-live],[aria-invalid="true"],.error,.error-message,.invalid-feedback,.validation-error,.field-error'));
    } catch {}
    for (const e of msgNodes) {
      if (!visibleEl(e)) continue;
      const text = clip(e.innerText || e.textContent || attr(e, 'aria-label') || '', 400);
      if (!text || msgSeen.has(text.toLowerCase())) continue;
      msgSeen.add(text.toLowerCase());
      messages.push({ text, role: attr(e, 'role') || '', kind: /error|invalid|feedback|validation/i.test((e.className || '') + ' ' + attr(e, 'role')) ? 'error' : 'status' });
      if (messages.length >= 40) break;
    }
    const modals = [];
    let modalNodes = [];
    try {
      modalNodes = Array.from(document.querySelectorAll('dialog[open],[role="dialog"],[aria-modal="true"],.modal.show,.modal.in,.modal[style*="display: block"]'));
    } catch {}
    const modalSeen = new Set();
    for (const e of modalNodes) {
      if (!visibleEl(e)) continue;
      const text = clip(e.innerText || e.textContent || '', MAX_TEXT);
      if (modalSeen.has(text)) continue;
      modalSeen.add(text);
      const titleEl = e.querySelector && e.querySelector('h1,h2,h3,h4,.modal-title,[role="heading"]');
      const title = collapse((titleEl && (titleEl.innerText || titleEl.textContent)) || attr(e, 'aria-label') || '') || '';
      modals.push({ open: true, title, text });
      if (modals.length >= 5) break;
    }
    const tables = [];
    let tableNodes = [];
    try { tableNodes = Array.from(document.querySelectorAll('table,[role="table"],[role="grid"]')); } catch {}
    for (const t of tableNodes) {
      if (!visibleEl(t)) continue;
      if (t.parentElement && t.parentElement.closest && t.parentElement.closest('table')) continue;
      const rows = [];
      let rowNodes = [];
      try { rowNodes = Array.from(t.querySelectorAll('tr,[role="row"]')); } catch {}
      for (const r of rowNodes) {
        if (!visibleEl(r)) continue;
        let cellNodes = [];
        try { cellNodes = Array.from(r.querySelectorAll('th,td,[role="gridcell"],[role="columnheader"],[role="rowheader"]')); } catch {}
        const cells = [];
        for (const c of cellNodes) {
          const rowAttr = parseInt(attr(c, 'aria-rowindex'), 10);
          const colAttr = parseInt(attr(c, 'aria-colindex'), 10);
          cells.push({
            text: clip(c.innerText || c.textContent || '', 500),
            ...(Number.isFinite(rowAttr) ? { rowIndex: rowAttr } : {}),
            ...(Number.isFinite(colAttr) ? { colIndex: colAttr } : {}),
            ...(attr(c, 'aria-hidden') === 'true' ? { hidden: true } : {})
          });
          if (cells.length >= 40) break;
        }
        const rowAttr = parseInt(attr(r, 'aria-rowindex'), 10);
        rows.push({ ...(Number.isFinite(rowAttr) ? { rowIndex: rowAttr } : {}), cells });
        if (rows.length >= 200) break;
      }
      tables.push({ rows });
      if (tables.length >= 5) break;
    }
    const items = [];
    let itemNodes = [];
    try { itemNodes = Array.from(document.querySelectorAll('[role="listitem"],main li,main article,main [role="row"]')); } catch {}
    const itemSeen = new Set();
    for (const e of itemNodes) {
      if (!visibleEl(e)) continue;
      const text = clip(e.innerText || e.textContent || '', 500);
      if (!text || itemSeen.has(text)) continue;
      itemSeen.add(text);
      const link = e.querySelector && e.querySelector('a[href]');
      items.push({ text, ...(link && link.href ? { url: link.href } : {}) });
      if (items.length >= 100) break;
    }
    const chartTexts = [];
    let svgTexts = [];
    try { svgTexts = Array.from(document.querySelectorAll('svg text')); } catch {}
    for (const e of svgTexts) {
      const text = clip(e.textContent || '', 120);
      if (text) chartTexts.push(text);
      if (chartTexts.length >= 100) break;
    }
    return {
      url: (typeof location !== 'undefined' && location.href) || '',
      title: document.title || '',
      fields,
      messages,
      modalOpen: modals.length > 0,
      modals,
      tables,
      items,
      chartTexts,
      viewport: { w: (typeof innerWidth !== 'undefined' ? innerWidth : 0), h: (typeof innerHeight !== 'undefined' ? innerHeight : 0) },
      scroll: { x: (typeof scrollX !== 'undefined' ? scrollX : 0), y: (typeof scrollY !== 'undefined' ? scrollY : 0) }
    };
  }

  return {
    // helpers
    collapse, normLower, hashString, parsePrice, parseNumber, numEqual,
    parseDuration, parseClock, parseJourneyText, normalizeDateValue,
    // forms
    fieldSpec, findField, verifyFieldValues, modalMatches, observationsDiffer,
    verifyFormResult, verifyModalDismissal,
    // search
    verifySearchFilters, verifySearchResults, comparePriceTabs,
    // tables
    cellAddress, parseCellAddress, rangeToCells, collectCellData,
    verifyTableCells, verifyTableSum, verifyChart, verifyTableFilter,
    // submit protection
    createSubmitGuard, actionRequiresConfirmation, isSubmitAction,
    summarizeAction, actionMetaFromTarget,
    // page probe
    probeMainWorld
  };
});
