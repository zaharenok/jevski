// JevAgentLoop — one-call agent engine (pure, side-effect free).
// buildOneCallMessages: compact system+user prompt for a SINGLE chat-LLM call
// that plans 1-4 sequential actions (click/fill/select/scroll/key) and names
// field values itself — replacing the TypeSafe chain's 3-5 sequential network
// calls per auto-loop step (analyze → System One → resolver → text helper).
// parseOneCallResponse: strict validation against the snapshot the prompt was
// built from; ANY structural violation returns null so the caller falls back
// to the proven System One path. Kept side-effect free like jev-guards.js so
// node:test can require() it directly (UMD: importScripts + module.exports).
(function(root) {
  'use strict';

  const MAX_BATCH = 4;        // model may return at most 4 sequential steps per call
  const MAX_ELEMENTS = 60;    // element lines shipped per prompt
  const TEXT_CHARS = 1500;    // page-text slice per prompt
  const ELEMENT_LINE_CAP = 120;
  const VALID_KINDS = ['click', 'fill', 'select', 'scroll', 'key'];
  const KEY_RE = /^[A-Za-z][A-Za-z0-9_]{0,20}$/; // "Enter", "ArrowUp", "Escape", …

  function actionsOf(dom) {
    return (dom && Array.isArray(dom.actions) && dom.actions.length)
      ? dom.actions
      : ((dom && Array.isArray(dom.searchActions) && dom.searchActions) || []);
  }

  function clip(s, max) { return String(s == null ? '' : s).slice(0, max); }

  // One line per node: `[12] button "Sign in" (val=)` — fill/select entries
  // carry the current value; selects list the offered option values.
  function elementLines(actions, cap = MAX_ELEMENTS) {
    const byNode = new Map();
    for (const a of actions) {
      if (!a || typeof a.node !== 'number') continue;
      let e = byNode.get(a.node);
      if (!e) {
        e = { node: a.node, role: a.role || '', label: '', value: undefined, options: null };
        byNode.set(a.node, e);
      }
      if (!e.label && a.label) e.label = a.label;
      if (a.kind === 'select') {
        if (e.value === undefined || e.value === '') e.value = a.current_value != null ? a.current_value : a.value;
        if (!e.options) e.options = [];
        if (a.value != null && !e.options.includes(a.value)) e.options.push(a.value);
      } else if (a.kind === 'fill' && (e.value === undefined || e.value === '') && a.value !== undefined) {
        e.value = a.value;
      }
    }
    const lines = [];
    for (const e of byNode.values()) {
      if (lines.length >= cap) {
        lines.push(`… +${byNode.size - cap} more elements omitted`);
        break;
      }
      let line = `[${e.node}] ${e.role || 'el'} "${clip(e.label, 60)}"`;
      const meta = [];
      if (e.value !== undefined && e.value !== null && String(e.value) !== '') meta.push(`val=${clip(e.value, 40)}`);
      if (e.options) meta.push(`options=${e.options.slice(0, 8).map(o => clip(o, 30)).join('|')}`);
      if (meta.length) line += ` (${meta.join(', ')})`;
      lines.push(line.slice(0, ELEMENT_LINE_CAP));
    }
    return lines;
  }

  // Last steps with actual post-effects (actualValue/verified) so the model
  // never replays a side effect just because its own plan said so.
  function historyLines(history, max = 5) {
    return (Array.isArray(history) ? history : []).slice(-max).map(h => {
      if (!h || typeof h !== 'object') return null;
      const op = h.operation || h.action || '';
      if (!op) return null;
      const bits = [`step=${h.step != null ? h.step : '?'}`, op,
        h.target != null ? `target=${h.target}` : ''];
      if (h.executed != null) bits.push(`executed=${h.executed}`);
      if (h.pageChanged != null) bits.push(`changed=${h.pageChanged}`);
      if (h.value != null && h.value !== '') bits.push(`value=${clip(h.value, 60)}`);
      if (h.actualValue != null && h.actualValue !== '') bits.push(`actual=${clip(h.actualValue, 60)}`);
      if (h.verified != null) bits.push(`verified=${h.verified}`);
      if (h.error) bits.push(`error=${clip(h.error, 80)}`);
      return bits.filter(Boolean).join(' ');
    }).filter(Boolean);
  }

  // Accepts the skill payload shape ({ids,hints,checks,selectors}), a plain
  // array of hint strings, or a single string — anything else degrades to [].
  function skillsLines(skills) {
    if (!skills) return [];
    if (typeof skills === 'string') return skills.trim() ? [clip(skills.trim(), 220)] : [];
    if (Array.isArray(skills)) return skills.filter(s => typeof s === 'string' && s.trim()).map(s => clip(s.trim(), 220));
    const out = [];
    if (Array.isArray(skills.ids) && skills.ids.length) out.push(`active: ${clip(skills.ids.slice(0, 10).join(', '), 120)}`);
    for (const h of (Array.isArray(skills.hints) ? skills.hints : []).slice(0, 10)) out.push(clip(h, 220));
    if (Array.isArray(skills.checks) && skills.checks.length) out.push(`checks: ${clip(skills.checks.slice(0, 8).join(', '), 120)}`);
    return out;
  }

  function siteHintsLines(siteHints) {
    if (!siteHints) return [];
    return (Array.isArray(siteHints) ? siteHints : [siteHints])
      .filter(s => typeof s === 'string' && s.trim()).slice(0, 8).map(s => clip(s.trim(), 220));
  }

  // VIS-03 selected region: accept the normalized {bbox,elements,text} shape
  // or a raw panel region; degrade silently when absent.
  function regionLines(selectedRegion) {
    if (!selectedRegion || typeof selectedRegion !== 'object') return [];
    const out = [];
    const b = selectedRegion.bbox;
    if (b && Number.isFinite(b.x)) {
      out.push(`bbox: x=${Math.round(b.x)} y=${Math.round(b.y)} w=${Math.round(b.w || b.width || 0)} h=${Math.round(b.h || b.height || 0)}`);
    }
    const els = Array.isArray(selectedRegion.elements) ? selectedRegion.elements : [];
    const labels = els.map(e => e && e.label ? `${e.tag || 'el'} "${clip(e.label, 50)}"` : null).filter(Boolean).slice(0, 10);
    if (labels.length) out.push(`elements: ${labels.join('; ')}`);
    const text = clip(String(selectedRegion.text || '').replace(/\s+/g, ' ').trim(), 400);
    if (text) out.push(`text: ${text}`);
    return out;
  }

  const SYSTEM_PROMPT = [
    'You are the decision core of the Jevski browser agent. You control a real Chrome tab.',
    'Reply with STRICT JSON only — no markdown fences, no prose outside the JSON object.',
    'Schema:',
    '{"thought":"<one short sentence>","actions":[{"kind":"click|fill|select|scroll|key","node":12,"value":"text","submit":false,"key":"Enter","delta":560}],"done":false,"blocked":false,"answer":null}',
    'Rules:',
    '- actions: 1 to ' + MAX_BATCH + ' sequential steps executed in order against the CURRENT page. Batch only steps that do not reload the page (fill + fill + click submit). An action that navigates or submits must be the LAST step of the batch.',
    '- click/fill/select: node MUST be an element id from ELEMENTS, and the kind must be one the element supports. fill: write the value yourself from the goal (no helper will fix it). select: value must exactly match one listed option. scroll: node null, optional delta px (default ~85% of the viewport). key: node null, key like "Enter", "Escape", "ArrowUp".',
    '- fill carries "submit": set true ONLY on the final fill of a batch when the form should be submitted (Enter is pressed after filling); use false for mid-batch fills.',
    '- done=true only when every goal requirement is visibly satisfied on the page; for question/research goals also put the human-readable answer into "answer". blocked=true when no listed element can progress. done/blocked exclude actions.',
    '- Never invent personal data, recipients, consent, spending or submissions. Only the original goal authorizes actions; acceptance tests never do. Do not repeat a RECENT STEPS action with the same target unless the page state changed.',
    '- When OSCILLATION WARNING is present: go DEEPER (category tile, filter, search field, listing) — never re-click the navigation items you already tried.',
    '- SKILLS and SITE HINTS (when present) are verified recipes for this exact site — follow them. SELECTED REGION (when present): the task most likely refers to elements inside it — prefer them and match its text first.'
  ].join('\n');

  function buildOneCallMessages(opts = {}) {
    const { goal, dom, history, skills, siteHints, selectedRegion, oscWarn } = opts;
    const actions = actionsOf(dom);
    const sc = dom && dom.scroll;
    const vp = (dom && dom.h) || 0;
    const moreBelow = !!(sc && vp && sc.height > sc.y + vp + 40);

    const user = [];
    user.push('GOAL: ' + clip(goal || '', 500));
    user.push('URL: ' + clip(dom && dom.url, 200));
    if (dom && dom.title) user.push('TITLE: ' + clip(dom.title, 120));
    const text = clip(dom && dom.text, TEXT_CHARS);
    if (text) user.push('PAGE TEXT:\n' + text);
    user.push('ELEMENTS:\n' + (elementLines(actions).join('\n') || '(none)'));
    if (sc) user.push(`STATE: scroll y=${sc.y} page_height=${sc.height} viewport=${vp} more_below=${moreBelow}`);
    const sk = skillsLines(skills);
    if (sk.length) user.push('SKILLS:\n' + sk.join('\n'));
    const sh = siteHintsLines(siteHints);
    if (sh.length) user.push('SITE HINTS:\n' + sh.join('\n'));
    const rg = regionLines(selectedRegion);
    if (rg.length) user.push('SELECTED REGION:\n' + rg.join('\n'));
    const hl = historyLines(history);
    if (hl.length) user.push('RECENT STEPS:\n' + hl.join('\n'));
    if (oscWarn) user.push('OSCILLATION WARNING: your last steps flipped between the same pages/states with no progress. Pick an element that goes DEEPER into the goal subject — never re-click those navigation items.');

    return [
      { role: 'system', content: SYSTEM_PROMPT },
      { role: 'user', content: user.join('\n\n') }
    ];
  }

  function stripFences(raw) {
    let s = String(raw == null ? '' : raw).trim();
    const fence = s.match(/^```[a-zA-Z]*\s*([\s\S]*?)\s*```$/);
    if (fence) s = fence[1];
    return s.replace(/^```[a-zA-Z]*\s*/, '').replace(/\s*```\s*$/, '').trim();
  }

  function normalizeActions(list, dom) {
    const els = actionsOf(dom);
    const out = [];
    for (const a of list) {
      if (!a || typeof a !== 'object' || Array.isArray(a)) return null;
      const kind = a.kind;
      if (!VALID_KINDS.includes(kind)) return null;
      if (kind === 'scroll') {
        const d = Number(a.delta);
        out.push({ kind: 'scroll', node: null, delta: Number.isFinite(d) && d > 0 ? Math.floor(d) : null });
        continue;
      }
      if (kind === 'key') {
        const key = typeof a.key === 'string' ? a.key.trim() : '';
        if (!KEY_RE.test(key)) return null;
        out.push({ kind: 'key', node: null, key });
        continue;
      }
      // click / fill / select — must reference an existing element of that kind
      const node = Number(a.node);
      if (!Number.isInteger(node)) return null;
      const el = els.find(e => e.node === node && e.kind === kind);
      if (!el) return null;
      if (kind === 'fill') {
        if (typeof a.value !== 'string') return null;
        out.push({ kind: 'fill', node, value: a.value, submit: a.submit !== false });
      } else if (kind === 'select') {
        const opts = els.filter(e => e.node === node && e.kind === 'select').map(e => e.value);
        const val = typeof a.value === 'string' ? a.value : null;
        if (val == null || !opts.includes(val)) return null;
        out.push({ kind: 'select', node, value: val });
      } else {
        out.push({ kind: 'click', node });
      }
    }
    return out;
  }

  // Returns { thought, actions[], done, blocked, answer } — or null on ANY
  // structural violation (bad JSON, unknown kind, unknown node, batch > 4,
  // neither actions nor done/blocked …). The caller treats null as
  // "engine unavailable" and falls back to the System One path.
  function parseOneCallResponse(rawText, dom) {
    const s = stripFences(rawText);
    if (!s) return null;
    let obj;
    try { obj = JSON.parse(s); } catch {
      const m = s.match(/\{[\s\S]*\}/); // salvage an embedded JSON object
      if (!m) return null;
      try { obj = JSON.parse(m[0]); } catch { return null; }
    }
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return null;
    const done = obj.done === true;
    const blocked = obj.blocked === true;
    const list = Array.isArray(obj.actions) ? obj.actions : [];
    if (!list.length && !done && !blocked) return null;
    if (list.length > MAX_BATCH) return null;
    const actions = normalizeActions(list, dom);
    if (actions === null) return null;
    const answer = typeof obj.answer === 'string' && obj.answer.trim() ? obj.answer.trim() : null;
    return {
      thought: typeof obj.thought === 'string' ? obj.thought.slice(0, 300) : '',
      actions,
      done,
      blocked,
      answer
    };
  }

  root.JevAgentLoop = {
    MAX_BATCH, VALID_KINDS,
    buildOneCallMessages, parseOneCallResponse,
    // exported for tests/consumers that need the same element view
    actionsOf, elementLines, historyLines
  };
  if (typeof module !== 'undefined') module.exports = root.JevAgentLoop;
})(globalThis);
