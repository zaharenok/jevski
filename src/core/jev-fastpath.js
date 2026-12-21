// Zero-LLM Fast-Path — side-effect-free matcher for trivial chat commands
// (<50ms): switch/close tab, history navigation, reload, edge scroll and
// arithmetic. Pure module: no chrome.* calls, no DOM, no network, no eval.
// Loaded via importScripts('core/jev-fastpath.js') in the service worker;
// module.exports for Node tests.
(function(root) {
  'use strict';

  const MAX_EXPR_LEN = 120; // arithmetic expression hard cap (chars)
  const MAX_TOKENS = 80;    // tokenizer cap (anti-bloat)
  const MAX_DEPTH = 24;     // parenthesis nesting cap

  // Compound-tail guard: coordination/subsequence connectors mean a multi-step
  // task («закрой вкладку и найди там письмо») — the fast path must NEVER
  // swallow it, so the full pipeline keeps the rest of the job. Words are
  // split on punctuation/space boundaries (JS \b is ASCII-only and misfires
  // on Cyrillic, so explicit splitting is used instead).
  const COMPOUND_WORDS = new Set(['и', 'или', 'потом', 'затем', 'также', 'and', 'or', 'then', 'also']);
  const WORD_SPLIT_RE = /[\s,.!?;:()«»"'\u2018\u2019\u201C\u201D…\-]+/;

  function isCompound(goal) {
    const words = String(goal || '').toLowerCase().split(WORD_SPLIT_RE).filter(Boolean);
    for (let i = 0; i < words.length; i++) {
      if (COMPOUND_WORDS.has(words[i])) return true;
      if (words[i] === 'после' && words[i + 1] === 'этого') return true;
      if (words[i] === 'after' && words[i + 1] === 'that') return true;
    }
    return false;
  }

  // Lowercase, strip quotes, collapse whitespace, strip trailing punctuation.
  function normalizeGoal(goal) {
    return String(goal == null ? '' : goal)
      .toLowerCase()
      .replace(/[\u00AB\u00BB\u2018\u2019\u201C\u201D"'`]/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .replace(/[.!?,;:…]+\s*$/, '')
      .trim();
  }

  // Exact-match command table (normalized phrase → command object).
  const EXACT_COMMANDS = new Map();
  function addExact(cmd, phrases) { for (const p of phrases) EXACT_COMMANDS.set(p, cmd); }

  addExact({ kind: 'close_tab' }, [
    'закрой вкладку', 'закрой эту вкладку', 'закрой текущую вкладку', 'закрой активную вкладку',
    'закройте вкладку', 'закройте эту вкладку',
    'close tab', 'close the tab', 'close this tab', 'close current tab'
  ]);

  addExact({ kind: 'history', dir: 'back' }, [
    'назад', 'иди назад', 'вернись назад', 'вернись на предыдущую страницу', 'предыдущая страница',
    'go back', 'back', 'previous page', 'go to previous page'
  ]);
  addExact({ kind: 'history', dir: 'forward' }, [
    'вперёд', 'вперед', 'иди вперёд', 'иди вперед',
    'go forward', 'forward'
  ]);

  addExact({ kind: 'reload' }, [
    'обнови страницу', 'обнови', 'обнови вкладку', 'обновить страницу',
    'перезагрузи страницу', 'перезагрузи', 'перезагрузить страницу',
    'reload', 'reload page', 'refresh', 'refresh page'
  ]);

  addExact({ kind: 'scroll_edge', edge: 'bottom' }, [
    'прокрути в самый низ', 'в самый низ',
    'прокрути до конца', 'прокрути до конца страницы',
    'прокрути в конец', 'прокрути в конец страницы', 'в конец страницы', 'в самый конец страницы',
    'scroll to bottom', 'scroll to the bottom', 'scroll to the end', 'scroll to end of page',
    'go to bottom', 'jump to bottom'
  ]);
  addExact({ kind: 'scroll_edge', edge: 'top' }, [
    'наверх', 'наверх страницы', 'прокрути наверх',
    'в начало страницы', 'прокрути в начало', 'прокрути в начало страницы',
    'в самое начало страницы', 'в самый верх', 'прокрути в самый верх',
    'scroll to top', 'scroll to the top', 'scroll to top of page',
    'go to top', 'jump to top'
  ]);

  // Parameterized: switch_tab («переключись на github», «switch to tab mail»).
  const SWITCH_RES = [
    /^переключись на (?:вкладку |таб )?(.+)$/,
    /^переключить(?:ся)? на (?:вкладку |таб )?(.+)$/,
    /^открой (?:вкладку|таб) (.+)$/,
    /^switch to (?:the )?tab (.+)$/
  ];

  function cleanQuery(raw) {
    let q = String(raw || '').trim().replace(/^(?:с |with )/, '').trim();
    if (!q || q.length > 80) return null;
    return q;
  }

  // Safe arithmetic: tokenizer + recursive-descent parser. NO eval / Function.
  // Anything outside [0-9 + - * / ( ) space] is rejected before parsing, so
  // «12; rm -rf /» or «process.exit()» can never reach evaluation.
  function evalArithmetic(input) {
    const src = String(input == null ? '' : input);
    if (!src.length || src.length > MAX_EXPR_LEN) return null;
    if (!/^[0-9+\-*/().\s]+$/.test(src)) return null;

    // Tokenize with a sticky regex — every token must start exactly at the
    // cursor, so junk characters («1.2.3», «1 2») can never be skipped over.
    const re = /\d+(?:\.\d+)?|[+\-*/()]/y;
    const tokens = [];
    let pos = 0;
    while (pos < src.length) {
      if (src[pos] === ' ') { pos++; continue; }
      re.lastIndex = pos;
      const m = re.exec(src);
      if (!m || m.index !== pos) return null;
      if (/^\d/.test(m[0])) tokens.push({ n: parseFloat(m[0]) });
      else tokens.push({ op: m[0] });
      pos += m[0].length;
    }
    if (!tokens.length || tokens.length > MAX_TOKENS) return null;

    let i = 0;
    let depth = 0;
    function parseExpr() {
      let v = parseTerm();
      while (tokens[i] && (tokens[i].op === '+' || tokens[i].op === '-')) {
        const op = tokens[i++].op;
        const r = parseTerm();
        v = op === '+' ? v + r : v - r;
      }
      return v;
    }
    function parseTerm() {
      let v = parseUnary();
      while (tokens[i] && (tokens[i].op === '*' || tokens[i].op === '/')) {
        const op = tokens[i++].op;
        const r = parseUnary();
        if (op === '/') {
          if (r === 0) throw new Error('division by zero');
          v = v / r;
        } else v = v * r;
      }
      return v;
    }
    function parseUnary() {
      const t = tokens[i];
      if (!t) throw new Error('unexpected end');
      if (t.op === '+') { i++; return parseUnary(); }
      if (t.op === '-') { i++; return -parseUnary(); }
      if (t.op === '(') {
        if (++depth > MAX_DEPTH) throw new Error('too deep');
        i++;
        const v = parseExpr();
        if (!tokens[i] || tokens[i].op !== ')') throw new Error('unbalanced paren');
        i++; depth--;
        return v;
      }
      if (t.op === undefined && typeof t.n === 'number' && Number.isFinite(t.n)) { i++; return t.n; }
      throw new Error('unexpected token');
    }
    try {
      const v = parseExpr();
      if (i !== tokens.length) return null; // trailing garbage («1 2», «1)»)
      if (!Number.isFinite(v)) return null;
      return Math.round(v * 1e10) / 1e10;   // kill float dust (0.1+0.2 → 0.3)
    } catch { return null; }
  }

  function calcCommand(raw) {
    const expression = String(raw || '').replace(/[=:;\s]+$/, '').replace(/\s+/g, ' ').trim();
    if (!expression || expression.length > MAX_EXPR_LEN) return null;
    const value = evalArithmetic(expression);
    if (value === null) return null;
    return { kind: 'calc', expression, value };
  }

  const CALC_RES = [
    /^сколько\s+(?:будет|равно|это|получится|выйдет)\s+(.+)$/,
    /^сколько\s+(.+)$/,
    /^(?:посчитай|посчитать|вычисли|вычислить|рассчитай|рассчитать|calculate|compute|calc|evaluate|solve)\s+(.+)$/,
    /^what\s+is\s+(.+)$/,
    /^whats\s+(.+)$/
  ];

  const BARE_EXPR_RE = /^[0-9+\-*/().\s]+$/;

  // The one entry point: goal string → command object, or null when the goal
  // is not a trivial command (including ALL compound/multi-step goals).
  function matchFastCommand(goal) {
    const norm = normalizeGoal(goal);
    if (!norm || norm.length > 200) return null;
    if (isCompound(norm)) return null; // multi-step task → full pipeline

    const exact = EXACT_COMMANDS.get(norm);
    if (exact) return { ...exact };

    for (const re of SWITCH_RES) {
      const m = norm.match(re);
      if (m) {
        const query = cleanQuery(m[1]);
        if (!query) return null; // verb without target — ambiguous, normal flow
        return { kind: 'switch_tab', query };
      }
    }

    for (const re of CALC_RES) {
      const m = norm.match(re);
      if (m) return calcCommand(m[1]); // unparsable → null → LLM answers
    }

    // Bare expression goal («12 * 24», «(2+3)*4») — needs an operator and
    // at least two digits so a lone number never hijacks the chat.
    if (BARE_EXPR_RE.test(norm) && /[+\-*/]/.test(norm) && (norm.match(/\d/g) || []).length >= 2) {
      return calcCommand(norm);
    }
    return null;
  }

  root.JevFastPath = { matchFastCommand, normalizeGoal, evalArithmetic };
  if (typeof module !== 'undefined') module.exports = root.JevFastPath;
})(globalThis);
