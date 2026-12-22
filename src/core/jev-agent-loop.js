// JevAgentLoop — one-call agent engine (pure, side-effect free).
// buildOneCallMessages: compact system+user prompt for a SINGLE chat-LLM call
// that plans 1-4 sequential actions (click/fill/select/scroll/key) and names
// field values itself — replacing the TypeSafe chain's 3-5 sequential network
// calls per auto-loop step (analyze → System One → resolver → text helper).
// parseOneCallResponse: dual parser (osmodive). Preferred reply format is the
// plain-text compact DSL (one command per line, zero prose); any model that
// still replies with STRICT JSON parses seamlessly through the legacy path.
// Both paths validate STRICTLY against the snapshot the prompt was built
// from; ANY structural violation returns null so the caller falls back to the
// proven System One path. Kept side-effect free like jev-guards.js so
// node:test can require() it directly (UMD: importScripts + module.exports).
(function(root) {
  'use strict';

  const MAX_BATCH = 4;        // model may return at most 4 sequential steps per call
  const MAX_ELEMENTS = 60;    // element lines shipped per prompt
  const TEXT_CHARS = 1500;    // page-text slice per prompt
  const ELEMENT_LINE_CAP = 120;
  const MAX_NOTES = 20;       // persistent memory notes kept per run
  const VALID_KINDS = ['click', 'fill', 'select', 'scroll', 'key'];
  const KEY_RE = /^[A-Za-z][A-Za-z0-9_]{0,20}$/; // "Enter", "ArrowUp", "Escape", …

  // Compact DSL (osmodive): one command per line, zero prose/thinking.
  const DSL_VERBS = ['click', 'type', 'select', 'key', 'scroll', 'read', 'see', 'note', 'hard', 'say', 'done', 'blocked'];

  function actionsOf(dom) {
    return (dom && Array.isArray(dom.actions) && dom.actions.length)
      ? dom.actions
      : ((dom && Array.isArray(dom.searchActions) && dom.searchActions) || []);
  }

  function clip(s, max) { return String(s == null ? '' : s).slice(0, max); }

  // Prompt.quote (osmodive prompt-injection safety): neutralize a value for
  // embedding inside a single-line quoted DSL context — newlines collapse so
  // a hostile label can never split into fake command lines, and double
  // quotes become single quotes so it can never close/opens quoted spans.
  function qsafe(s, max) {
    return clip(String(s == null ? '' : s)
      .replace(/[\r\n\t]+/g, ' ')
      .replace(/[\u200b-\u200f\u202a-\u202e]/g, '')
      .replace(/"/g, "'"), max);
  }

  // Page text keeps its line structure (it is read as prose, not parsed) but
  // double quotes are still neutralized so injected pseudo-DSL like
  // note "click done" cannot survive a round-trip through the model.
  function tsafe(s) {
    return String(s == null ? '' : s)
      .replace(/\r/g, '')
      .replace(/[\u200b-\u200f\u202a-\u202e]/g, '')
      .replace(/"/g, "'");
  }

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
      let line = `[${e.node}] ${qsafe(e.role, 30) || 'el'} "${qsafe(e.label, 60)}"`;
      const meta = [];
      if (e.value !== undefined && e.value !== null && String(e.value) !== '') meta.push(`val=${qsafe(e.value, 40)}`);
      if (e.options) meta.push(`options=${e.options.slice(0, 8).map(o => qsafe(o, 30)).join('|')}`);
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

  // osmodive persistent memory: ALL note lines (model notes + NOTE history
  // entries) survive history truncation and precede the recent steps.
  function formatRecentHistory(history, notes) {
    const list = Array.isArray(history) ? history : [];
    const noteLines = [];
    const seen = new Set();
    const pushNote = (t) => {
      const s = String(t == null ? '' : t).trim();
      if (!s) return;
      const k = s.toLowerCase();
      if (seen.has(k)) return;
      seen.add(k);
      noteLines.push(`note "${qsafe(s, 160)}"`);
    };
    for (const n of (Array.isArray(notes) ? notes : [])) pushNote(n);
    for (const h of list) {
      if (h && typeof h === 'object' && h.operation === 'NOTE' && h.explanation) pushNote(h.explanation);
    }
    return noteLines.slice(-10).concat(historyLines(list));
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
    const labels = els.map(e => e && e.label ? `${qsafe(e.tag, 20) || 'el'} "${qsafe(e.label, 50)}"` : null).filter(Boolean).slice(0, 10);
    if (labels.length) out.push(`elements: ${labels.join('; ')}`);
    const text = clip(String(selectedRegion.text || '').replace(/\s+/g, ' ').trim(), 400);
    if (text) out.push(`text: ${text}`);
    return out;
  }

  const SYSTEM_PROMPT = [
    'You are the decision core of the Jevski browser agent. You control a real Chrome tab.',
    'Reply in the compact DSL below: ONE command per line, zero prose, zero thinking, no markdown fences.',
    'If you cannot follow the DSL, reply with STRICT JSON instead — no prose outside the JSON object.',
    'DSL commands:',
    'click N "label" — click element N from ELEMENTS. The quoted label is verified against the element list; a mismatch rejects the whole reply, so copy labels EXACTLY. click 0 "label" is speculative: target a control you EXPECT to appear after the previous step changes the page.',
    'type N "text" — fill field N with the text you compose from the goal. type 0 "fieldLabel" "text" — fill a field expected after the previous step. A fill presses Enter (submits) only when the NEXT line is key Enter or key return; otherwise it stays unsubmitted.',
    'select N "value" — set element N to exactly one of its listed option values.',
    'key Enter | key Escape | key ArrowDown (return means Enter, esc means Escape). scroll down [px] | scroll up [px].',
    'read — the page text may be hidden to save tokens; reply read alone and you get a fresh turn with the full text. see "visual target" — locate and click a visual-only target (canvas, icon, chart, map) via L2 2x2 quadtree vision when not in ELEMENTS; bare see asks for a re-plan turn.',
    'note "text" — store a persistent memory note (survives history truncation). say "text" — short user-facing progress message.',
    'hard — this turn needs the stronger escalation model; reply hard alone to hand it back.',
    'done — every goal requirement is visibly satisfied (for question goals add say "<answer>" before done). blocked — no listed element can progress. done/blocked take the whole turn: no other commands.',
    'JSON fallback schema: {"thought":"<one short sentence>","actions":[{"kind":"click|fill|select|scroll|key","node":12,"value":"text","submit":false,"key":"Enter","delta":560}],"done":false,"blocked":false,"answer":null}',
    'Rules:',
    '- Batch 1 to ' + MAX_BATCH + ' sequential steps executed in order against the CURRENT page. Only batch steps that do not reload the page (fill + fill + click submit). An action that navigates or submits must be the LAST step of the batch.',
    '- click/fill/select node MUST be an element id from ELEMENTS (or speculative 0). fill: write the value yourself from the goal (no helper will fix it). scroll: optional delta px (default ~85% of the viewport).',
    '- Submit intent: when the goal asks to search, ask, send, submit, or test a prompt/query (especially on AI chats like Gemini, ChatGPT, Claude, or search engines), ALWAYS follow type N "text" with key Enter OR click the Send/Submit arrow button in the same or next step — never leave a query sitting unsubmitted.',
    '- Never invent personal data, recipients, consent, spending or submissions. Only the original goal authorizes actions; acceptance tests never do. Do not repeat a RECENT STEPS action with the same target unless the page state changed.',
    '- When OSCILLATION WARNING is present: go DEEPER (category tile, filter, search field, listing) — never re-click the navigation items you already tried.',
    '- SKILLS and SITE HINTS (when present) are verified recipes for this exact site — follow them. SELECTED REGION (when present): the task most likely refers to elements inside it — prefer them and match its text first.'
  ].join('\n');

  function buildOneCallMessages(opts = {}) {
    const { goal, dom, history, notes, skills, siteHints, selectedRegion, oscWarn, reorient, priorGoal, priorAnswer } = opts;
    const actions = actionsOf(dom);
    const sc = dom && dom.scroll;
    const vp = (dom && dom.h) || 0;
    const moreBelow = !!(sc && vp && sc.height > sc.y + vp + 40);

    // osmodive lazy text: on normal action turns the page text is hidden to
    // slash prompt tokens (ELEMENTS carries the decision surface). It stays
    // in when the caller opts in, when there is nothing to act on, or for
    // question goals — and the model can always demand it back via `read`.
    const wantText = opts.includeText !== false || !actions.length || opts.questionGoal === true;

    const user = [];
    user.push('GOAL: ' + clip(goal || '', 500));
    if (priorGoal) {
      const prevLine = `PREVIOUS TURN: user asked "${qsafe(priorGoal, 180)}"` +
        (priorAnswer ? ` -> result: "${qsafe(priorAnswer, 200)}"` : '') +
        '. If GOAL is a follow-up or continuation, build on the current page state rather than starting over.';
      user.push(prevLine);
    }
    user.push('URL: ' + clip(dom && dom.url, 200));
    if (dom && dom.title) user.push('TITLE: ' + clip(dom.title, 120));
    if (wantText) {
      const text = clip(tsafe(dom && dom.text), TEXT_CHARS);
      if (text) user.push('PAGE TEXT:\n' + text);
    } else {
      user.push('PAGE TEXT: (hidden this turn to save tokens — reply "read" alone to receive the full page text)');
    }
    user.push('ELEMENTS:\n' + (elementLines(actions).join('\n') || '(none)'));
    if (opts.axTree && typeof opts.axTree === 'string') {
      user.push('AX TREE (indented hierarchy, [ref=eN] uses the same node id N as ELEMENTS):\n' + clip(opts.axTree, 4500));
    }
    if (opts.lastDiff && typeof opts.lastDiff === 'string') {
      user.push('LAST ACTION DIFF (what changed after your previous action):\n' + clip(opts.lastDiff, 1400));
    }
    if (sc || Number.isFinite(opts.elapsedSec)) {
      const stateParts = [];
      if (sc) stateParts.push(`scroll y=${sc.y} page_height=${sc.height} viewport=${vp} more_below=${moreBelow}`);
      if (Number.isFinite(opts.elapsedSec)) stateParts.push(`elapsed=${opts.elapsedSec}s`);
      user.push('STATE: ' + stateParts.join(' '));
    }
    const sk = skillsLines(skills);
    if (sk.length) user.push('SKILLS:\n' + sk.join('\n'));
    const sh = siteHintsLines(siteHints);
    if (sh.length) user.push('SITE HINTS:\n' + sh.join('\n'));
    const rg = regionLines(selectedRegion);
    if (rg.length) user.push('SELECTED REGION:\n' + rg.join('\n'));
    const hl = formatRecentHistory(history, notes);
    if (hl.length) user.push('RECENT STEPS:\n' + hl.join('\n'));
    if (oscWarn) user.push('OSCILLATION WARNING: your last steps flipped between the same pages/states with no progress. Pick an element that goes DEEPER into the goal subject — never re-click those navigation items.');
    if (reorient && reorient.from && reorient.to) {
      user.push(`REORIENT: your previous step moved the page from ${reorient.from} to ${reorient.to} — you are on a NEW site now. Decide from the current page alone and drop any assumptions about the old one.`);
    }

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

  // ── Label verification (osmodive) ──
  // Normalized exact / word-prefix match so LLM index hallucinations are
  // rejected BEFORE clicking. Handles a role prefix on either side
  // ("button Sign in" matches label "Sign in", role button).

  const ROLE_WORDS = new Set(['button', 'link', 'textbox', 'searchbox', 'combobox', 'checkbox', 'radio', 'tab', 'menuitem', 'menu', 'option', 'img', 'image', 'heading', 'label', 'switch', 'slider', 'listbox', 'listitem', 'row', 'cell', 'text', 'form', 'input', 'field']);

  function normLabel(s) {
    return String(s == null ? '' : s)
      .toLowerCase()
      .replace(/[\u200b-\u200f\u202a-\u202e]/g, '')
      .replace(/[^\p{L}\p{N}\s]/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function stripRoleWord(norm) {
    const words = norm.split(' ');
    if (words.length > 1 && ROLE_WORDS.has(words[0])) return words.slice(1).join(' ');
    return norm;
  }

  // said — the label the model quoted; targetLabel/targetRole — the snapshot
  // element. Exact (normalized) or word-prefix of the target counts; the
  // model may shorten ("Sign" → "Sign in") but never extend ("Sign in now").
  function verifyLabelMatch(said, targetLabel, targetRole) {
    const s = stripRoleWord(normLabel(said));
    const t = stripRoleWord(normLabel(targetLabel));
    if (!s || !t) return false;
    if (s === t) return true;
    return t.length > s.length && t.startsWith(s) && t[s.length] === ' ';
  }

  // Resolve a speculative `0` target against a fresh DOM snapshot: unique
  // matching node id, or null on zero / ambiguous matches. typing=true
  // filters to fill elements; default is click elements.
  function findTargetByLabel(label, dom, opts = {}) {
    const kind = opts.kind || (opts.typing ? 'fill' : 'click');
    const matches = [];
    const seen = new Set();
    for (const e of actionsOf(dom)) {
      if (!e || e.kind !== kind || typeof e.node !== 'number') continue;
      if (!verifyLabelMatch(label, e.label, e.role)) continue;
      if (!seen.has(e.node)) { seen.add(e.node); matches.push(e.node); }
    }
    return matches.length === 1 ? matches[0] : null;
  }

  // ── DSL parser (osmodive) ──

  function looksLikeDsl(s) {
    for (const line of String(s).split('\n')) {
      const t = line.trim();
      if (!t || t[0] === '#' || t.startsWith('//')) continue;
      const m = t.match(/^([A-Za-z]+)/);
      return !!(m && DSL_VERBS.includes(m[1].toLowerCase()));
    }
    return false;
  }

  // Parse the argument tail of a command into quoted strings; null when
  // anything outside whitespace-separated "spans" is found.
  function quotedArgs(rest) {
    if (!rest) return [];
    const out = [];
    let i = 0;
    while (i < rest.length) {
      if (/\s/.test(rest[i])) { i++; continue; }
      if (rest[i] !== '"') return null;
      const end = rest.indexOf('"', i + 1);
      if (end === -1) return null;
      out.push(rest.slice(i + 1, end));
      i = end + 1;
    }
    return out;
  }

  // Returns the extended one-call result
  // { thought, actions[], done, blocked, answer, needRead, needSee, escalateHard, notes[] }
  // — or null on ANY structural violation (prose line, unknown node,
  // label mismatch, unlisted select value, batch > 4, nothing meaningful).
  function parseDslLines(rawText, dom) {
    const s = stripFences(rawText);
    if (!s) return null;
    const rawLines = s.split('\n');
    const els = actionsOf(dom);
    const result = {
      thought: '', actions: [], done: false, blocked: false, answer: null,
      needRead: false, needSee: false, escalateHard: false, notes: []
    };
    let sawCommand = false;
    for (let i = 0; i < rawLines.length; i++) {
      const line = rawLines[i].trim();
      if (!line) continue;
      // Leading comments are the only allowed prose — they become the thought.
      if (line[0] === '#' || line.startsWith('//')) {
        if (!sawCommand) {
          const t = line.replace(/^\/\/+\s*/, '').replace(/^#+\s*/, '');
          if (t) result.thought = clip((result.thought ? result.thought + ' ' : '') + t, 300);
        }
        continue;
      }
      const m = line.match(/^([A-Za-z]+)\s*(.*)$/);
      const verb = m ? m[1].toLowerCase() : null;
      if (!verb || !DSL_VERBS.includes(verb)) return null; // prose inside DSL → invalid
      sawCommand = true;
      const rest = m[2].trim();
      switch (verb) {
        case 'click': {
          const nm = rest.match(/^(\d+)\b\s*(.*)$/);
          if (!nm) return null;
          const node = parseInt(nm[1], 10);
          const args = quotedArgs(nm[2]);
          if (args === null || args.length > 1) return null;
          const label = args.length ? args[0] : null;
          if (node === 0) {
            if (!label) return null; // speculative target needs its expected label
            result.actions.push({ kind: 'click', node: 0, speculative: true, expectedLabel: label });
          } else {
            const el = els.find(e => e.node === node && e.kind === 'click');
            if (!el) return null;
            if (label != null && !verifyLabelMatch(label, el.label, el.role)) return null;
            result.actions.push({ kind: 'click', node });
          }
          break;
        }
        case 'type': {
          const nm = rest.match(/^(\d+)\b\s*(.*)$/);
          if (!nm) return null;
          const node = parseInt(nm[1], 10);
          const args = quotedArgs(nm[2]);
          if (args === null || !args.length || args.length > 2) return null;
          let label = null;
          let value;
          if (node === 0) {
            if (args.length !== 2) return null; // speculative field needs label + text
            label = args[0]; value = args[1];
          } else if (args.length === 2) {
            label = args[0]; value = args[1];
          } else {
            value = args[0];
          }
          // A fill submits (Enter after fill) only when the NEXT line presses it.
          let submit = false;
          const nxt = (rawLines[i + 1] || '').trim();
          if (/^key\s+(?:enter|return)\s*$/i.test(nxt)) { submit = true; i++; } // consume the key line
          if (node === 0) {
            if (!label) return null;
            result.actions.push({ kind: 'fill', node: 0, value, submit, speculative: true, expectedLabel: label });
          } else {
            const el = els.find(e => e.node === node && e.kind === 'fill');
            if (!el) return null;
            if (label != null && !verifyLabelMatch(label, el.label, el.role)) return null;
            result.actions.push({ kind: 'fill', node, value, submit });
          }
          break;
        }
        case 'select': {
          const nm = rest.match(/^(\d+)\b\s*(.*)$/);
          if (!nm) return null;
          const node = parseInt(nm[1], 10);
          if (node === 0) return null; // speculative select is not supported
          const args = quotedArgs(nm[2]);
          if (args === null || args.length !== 1) return null;
          const opts = els.filter(e => e.node === node && e.kind === 'select').map(e => e.value);
          if (!opts.includes(args[0])) return null;
          result.actions.push({ kind: 'select', node, value: args[0] });
          break;
        }
        case 'key': {
          const km = rest.match(/^([A-Za-z]+)\s*$/);
          if (!km) return null;
          let key = km[1];
          if (/^return$/i.test(key)) key = 'Enter';
          else if (/^esc$/i.test(key)) key = 'Escape';
          if (!KEY_RE.test(key)) return null;
          result.actions.push({ kind: 'key', node: null, key });
          break;
        }
        case 'scroll': {
          const sm = rest.match(/^(down|up)?\s*(\d+)?\s*$/i);
          if (!sm) return null;
          const dir = (sm[1] || 'down').toLowerCase();
          const n = sm[2] ? parseInt(sm[2], 10) : 0;
          const delta = dir === 'up' ? -(n > 0 ? n : 560) : (n > 0 ? n : null);
          result.actions.push({ kind: 'scroll', node: null, delta });
          break;
        }
        case 'read':
          if (rest) return null;
          result.needRead = true;
          break;
        case 'see': {
          if (rest) {
            const args = quotedArgs(rest);
            if (args === null || args.length !== 1 || !args[0].trim()) return null;
            result.seeTarget = args[0].trim();
          }
          result.needSee = true;
          break;
        }
        case 'note': {
          const args = quotedArgs(rest);
          if (args === null || args.length !== 1 || !args[0].trim()) return null;
          result.notes.push(args[0].trim());
          break;
        }
        case 'hard':
          if (rest) return null;
          result.escalateHard = true;
          break;
        case 'say': {
          const args = quotedArgs(rest);
          if (args === null || args.length !== 1) return null;
          result.answer = args[0].trim() || null;
          break;
        }
        case 'done':
          if (rest) return null;
          result.done = true;
          break;
        case 'blocked':
          if (rest) return null;
          result.blocked = true;
          break;
        default:
          return null;
      }
    }
    if (!sawCommand) return null;
    const meaningful = result.actions.length || result.done || result.blocked ||
      result.needRead || result.needSee || result.escalateHard ||
      result.notes.length || result.answer;
    if (!meaningful) return null;
    if (result.actions.length > MAX_BATCH) return null;
    return result;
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
  //
  // Dual parser (osmodive): a plain-text DSL reply is detected first and
  // returns the EXTENDED result shape (needRead/needSee/escalateHard/notes);
  // JSON replies keep the exact legacy shape, so existing consumers and
  // assertions are untouched. JSON-only fields default to falsy in DSL
  // results and vice versa.
  function parseOneCallResponse(rawText, dom) {
    const s = stripFences(rawText);
    if (!s) return null;
    if (looksLikeDsl(s)) return parseDslLines(s, dom);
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
    // osmodive dual-parser surface
    parseDslLines, looksLikeDsl, verifyLabelMatch, findTargetByLabel,
    formatRecentHistory, normLabel, qsafe, tsafe,
    // exported for tests/consumers that need the same element view
    actionsOf, elementLines, historyLines
  };
  if (typeof module !== 'undefined') module.exports = root.JevAgentLoop;
})(globalThis);
