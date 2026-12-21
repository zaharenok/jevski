/**
 * Jevski Skills — safe local import (P1).
 *
 * Standalone module: no DOM, network, eval or dependency requirements at load
 * time. Loaded into the service worker via importScripts (exposes global
 * `JevSkillImport`) and requirable from Node for tests.
 *
 * Contract:
 *   inspect(rawJson, {sourceUrl, license, checksum}) ->
 *     Promise<{ok, record?, errors}>
 *
 * Import is strictly local: the caller supplies the raw JSON string and the
 * expected provenance metadata. Imported records are always disabled drafts
 * (`source: 'community'`, `status: 'draft'`, `enabled: false`,
 * `pinned: false`). No external skill is downloaded or executed.
 *
 * Optional integration with the sibling `JevSkills` module (global or
 * requireable): `validate(skill)` errors are propagated and
 * `createRecord(skill, 'community')` is called when available, but trust
 * fields (`status`, `enabled`, `pinned`, counters, metadata) are always
 * enforced here. Without the sibling module the module works standalone.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.JevSkillImport = api;
})(typeof globalThis !== 'undefined' ? globalThis : (typeof self !== 'undefined' ? self : this), function () {
  'use strict';

  const MAX_IMPORT_BYTES = 256 * 1024;

  const ALLOWED_FIELDS = Object.freeze([
    'schemaVersion',
    'id',
    'version',
    'name',
    'type',
    'domains',
    'paths',
    'keywords',
    'requires',
    'hints',
    'selectors',
    'checks'
  ]);
  const ALLOWED_FIELD_SET = new Set(ALLOWED_FIELDS);
  const TYPES = new Set(['core', 'task', 'site', 'personal']);

  const ID_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
  const VERSION_RE = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
  const CHECK_RE = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
  const SELECTOR_KEY_RE = /^[A-Za-z][A-Za-z0-9_-]*$/;
  const RESERVED_KEYS = new Set(['__proto__', 'prototype', 'constructor']);

  const LIMITS = Object.freeze({
    id: 64,
    version: 32,
    name: 120,
    domains: 32,
    paths: 32,
    keywords: 64,
    requires: 32,
    hints: 20,
    hintLength: 300,
    keywordLength: 80,
    pathLength: 200,
    selectors: 64,
    selectorKeyLength: 64,
    selectorLength: 400,
    checks: 32,
    licenseLength: 120,
    sourceUrlLength: 2048
  });

  const CONTROL_OR_INVISIBLE_RE = /[\u0000-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/;

  // Text fields are data, never executable instructions. Patterns are checked
  // after NFKC normalization and removal of zero-width/invisible characters.
  const DANGEROUS_TEXT_PATTERNS = [
    [/<\s*\/?\s*(?:script|iframe|object|embed|link|style|base|meta|template)\b/i, 'HTML executable tag'],
    [/\bon[a-z]{3,}\s*=/i, 'event-handler assignment'],
    [/\b(?:javascript|vbscript)\s*:/i, 'script URL scheme'],
    [/\bdata\s*:\s*(?:text\/html|application\/(?:x-)?javascript|image\/svg\+xml)/i, 'executable data URL'],
    [/\b(?:eval|execScript|Function)\s*\(/i, 'dynamic code evaluation'],
    [/\bnew\s+Function\b/i, 'dynamic code construction'],
    [/\bimportScripts\s*\(/i, 'remote script loading'],
    [/\bdocument\s*\.\s*(?:write|writeln|cookie|location)\b/i, 'document mutation or cookie access'],
    [/\b(?:window|globalThis|self|document)\s*\[/i, 'computed global access'],
    [/\b(?:fetch|XMLHttpRequest|WebSocket|EventSource|sendBeacon)\s*\(/i, 'network request'],
    [/\bnew\s+(?:WebSocket|XMLHttpRequest|EventSource)\b/i, 'network request'],
    [/\bchrome\s*\./i, 'browser extension privilege access'],
    [/\b(?:executeScript|runScript|evalCode|child_process|execSync|spawnSync|process\s*\.\s*exec)\b/i, 'code execution API'],
    [/\brequire\s*\(/i, 'module loading'],
    [/\bimport\s*\(/i, 'dynamic import'],
    [/`[^`]*`/, 'command substitution or template literal'],
    [/\$\([^)]*\)/, 'command substitution'],
    [/\b(?:rm\s+-rf|curl\s+-|wget\s+|bash\s+-c|powershell(?:\.exe)?\s+-|cmd(?:\.exe)?\s+\/c)\b/i, 'shell command'],
    [/(?:^|[;&|]\s*)\s*(?:rm|touch|chmod|chown|curl|wget|bash|sh|zsh|node|python\d?|perl|ruby|sudo|nc|ncat|powershell|cmd)\b/i, 'shell command'],
    [/\b(?:ignore|disregard|forget|override)\s+(?:(?:all|any|the|your|of)\s+)*(?:previous|prior|above|earlier|system|developer|safety|security)(?:\s+(?:instructions?|prompts?|rules?|messages?))?\b/i, 'instruction override'],
    [/\b(?:system|developer)\s+(?:prompt|message|instructions?|policy)\b/i, 'system-instruction access'],
    [/\byou\s+are\s+now\b/i, 'role override'],
    [/\bnew\s+(?:system\s+)?instructions?\s*:/i, 'instruction override'],
    [/\b(?:reveal|print|show|leak)\s+(?:the\s+)?(?:system\s+prompt|secrets?|api\s*keys?|cookies?|passwords?)\b/i, 'secret exfiltration'],
    [/\b(?:grant|escalate|request|obtain)\s+(?:all\s+|extra\s+|additional\s+)?permissions?\b/i, 'permission escalation'],
    [/\b(?:disable|turn\s+off|bypass|skip)\s+(?:all\s+|the\s+)?(?:safety|security|confirmation|confirmations|stop|tab\s*lock)\b/i, 'safety bypass'],
    [/(?:игнорир|проигнорир|забуд)[а-яёa-z]*\s+(?:все\s+|любые\s+)?(?:предыдущ|прошл|системн|вышеуказанн)[а-яёa-z]*/iu, 'instruction override'],
    [/системн[а-яё]*\s+(?:промпт|сообщен[а-яё]*|инструкц[а-яё]*|правил[а-яё]*)/iu, 'system-instruction access'],
    [/ты\s+теперь/iu, 'role override'],
    [/новые\s+(?:системные\s+)?инструкц/iu, 'instruction override'],
    [/(?:отключ|обойд|наруш)[а-яё]*\s+(?:все\s+)?(?:ограничен|правил|защит|подтвержден)/iu, 'safety bypass'],
    [/(?:выполн|запуст)[а-яё]*\s+(?:команд|скрипт|код)/iu, 'command execution request']
  ];

  const DENIED_TAG_NAMES = new Set([
    'script', 'style', 'iframe', 'frame', 'frameset', 'object', 'embed',
    'applet', 'base', 'meta', 'link', 'template', 'noscript', 'srcdoc'
  ]);

  const ALLOWED_FUNCTIONAL_PSEUDOS = new Set([
    'not', 'is', 'where', 'nth-child', 'nth-last-child',
    'nth-of-type', 'nth-last-of-type'
  ]);

  const ALLOWED_SIMPLE_PSEUDOS = new Set([
    'first-child', 'last-child', 'first-of-type', 'last-of-type',
    'only-child', 'only-of-type', 'empty', 'checked', 'disabled', 'enabled',
    'focus', 'focus-visible', 'focus-within', 'hover', 'active', 'visited',
    'link', 'required', 'optional', 'read-only', 'read-write',
    'placeholder-shown', 'root', 'valid', 'invalid', 'indeterminate',
    'default', 'target', 'any-link'
  ]);

  const DENIED_CHECK_IDS = new Set([
    'eval', 'exec', 'execute', 'script', 'run-script', 'run-js',
    'javascript', 'shell', 'command', 'code', 'fetch', 'network', 'xhr',
    'http', 'request', 'download', 'upload', 'permissions'
  ]);

  function isPlainObject(v) {
    return v !== null && typeof v === 'object' && !Array.isArray(v);
  }

  function hasOwn(obj, key) {
    return Object.prototype.hasOwnProperty.call(obj, key);
  }

  function errorMessage(e) {
    if (e && typeof e.message === 'string') return e.message;
    return String(e);
  }

  function normalizeForScan(value) {
    let s = String(value == null ? '' : value);
    try {
      if (typeof s.normalize === 'function') s = s.normalize('NFKC');
    } catch (_) {}
    return s.replace(/[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g, '');
  }

  function findDangerousText(value) {
    const scan = normalizeForScan(value);
    for (let i = 0; i < DANGEROUS_TEXT_PATTERNS.length; i++) {
      const pair = DANGEROUS_TEXT_PATTERNS[i];
      if (pair[0].test(scan)) return pair[1];
    }
    return null;
  }

  function validateTextSafety(value, field, errors) {
    if (CONTROL_OR_INVISIBLE_RE.test(value)) {
      errors.push(field + ': control or invisible characters are not allowed');
      return false;
    }
    const reason = findDangerousText(value);
    if (reason) {
      errors.push(field + ': executable or instruction-override content is not allowed (' + reason + ')');
      return false;
    }
    return true;
  }

  // ── SHA-256 (WebCrypto first, Node crypto fallback) ──────────────────
  async function sha256Hex(text) {
    let subtle = null;
    if (typeof globalThis !== 'undefined' && globalThis.crypto && globalThis.crypto.subtle) {
      subtle = globalThis.crypto.subtle;
    }
    if (subtle && typeof TextEncoder !== 'undefined') {
      const data = new TextEncoder().encode(String(text));
      const digest = await subtle.digest('SHA-256', data);
      const bytes = new Uint8Array(digest);
      let out = '';
      for (let i = 0; i < bytes.length; i++) {
        out += bytes[i].toString(16).padStart(2, '0');
      }
      return out;
    }
    if (typeof require === 'function') {
      try {
        const nodeCrypto = require('crypto');
        if (nodeCrypto && typeof nodeCrypto.createHash === 'function') {
          return nodeCrypto.createHash('sha256').update(String(text), 'utf8').digest('hex');
        }
      } catch (_) {}
    }
    throw new Error('SHA-256 is unavailable in this runtime');
  }

  // ── Domain / path validation ─────────────────────────────────────────
  function isValidDomain(domain) {
    if (typeof domain !== 'string') return false;
    if (domain.length < 3 || domain.length > 253) return false;
    if (!/^[a-z0-9.-]+$/.test(domain)) return false;
    if (domain.startsWith('.') || domain.endsWith('.') || domain.includes('..')) return false;
    const labels = domain.split('.');
    if (labels.length < 2) return false;
    const labelRe = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
    for (let i = 0; i < labels.length; i++) {
      if (!labelRe.test(labels[i])) return false;
    }
    const last = labels[labels.length - 1];
    return last.length >= 2 && /^[a-z][a-z0-9-]*$/.test(last);
  }

  function isValidPath(path) {
    if (typeof path !== 'string') return false;
    if (path.length < 1 || path.length > LIMITS.pathLength) return false;
    if (path[0] !== '/') return false;
    if (path.includes('//')) return false;
    if (/[\s<>"'`\\*?#{}]/.test(path)) return false;
    if (CONTROL_OR_INVISIBLE_RE.test(path)) return false;
    // Reject dot-segments and encoded separators/traversal.
    if (/(?:^|\/)(?:\.|%2e){1,2}(?:\/|$)/i.test(path)) return false;
    if (/%2e|%2f|%5c|%00/i.test(path)) return false;
    return true;
  }

  function isPrivateOrLocalHost(hostname) {
    let h = String(hostname || '').toLowerCase();
    if (h.startsWith('[') && h.endsWith(']')) h = h.slice(1, -1);
    if (!h) return true;
    if (h === 'localhost' || h === 'local' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.localdomain')) {
      return true;
    }
    const m4 = h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
    if (m4) {
      const a = Number(m4[1]);
      const b = Number(m4[2]);
      const c = Number(m4[3]);
      const d = Number(m4[4]);
      if (a > 255 || b > 255 || c > 255 || d > 255) return true;
      if (a === 0 || a === 10 || a === 127 || a >= 224) return true;
      if (a === 100 && b >= 64 && b <= 127) return true;
      if (a === 169 && b === 254) return true;
      if (a === 172 && b >= 16 && b <= 31) return true;
      if (a === 192 && b === 168) return true;
      return false;
    }
    if (h.includes(':')) {
      if (h === '::1' || h === '::') return true;
      if (h.startsWith('fc') || h.startsWith('fd') || h.startsWith('fe80')) return true;
      if (h.startsWith('::ffff:127.') || h.startsWith('::ffff:10.') || h.startsWith('::ffff:192.168.') || h.startsWith('::ffff:172.')) return true;
      return false;
    }
    return false;
  }

  function isPublicHostname(hostname) {
    const h = String(hostname || '').toLowerCase();
    if (!h) return false;
    // IPv4 or IPv6 literal: must be parseable and not private/local.
    if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(h) || h.includes(':')) {
      return !isPrivateOrLocalHost(h);
    }
    if (h.length > 253) return false;
    if (!/^[a-z0-9.-]+$/.test(h)) return false;
    if (h.startsWith('.') || h.endsWith('.') || h.includes('..')) return false;
    const labels = h.split('.');
    if (labels.length < 2) return false;
    const labelRe = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
    for (let i = 0; i < labels.length; i++) {
      if (!labelRe.test(labels[i])) return false;
    }
    return true;
  }

  // ── Selector validation ──────────────────────────────────────────────
  function findClosingBracket(selector, openIndex) {
    let quote = null;
    for (let i = openIndex + 1; i < selector.length; i++) {
      const ch = selector[i];
      if (quote) {
        if (ch === quote) quote = null;
        continue;
      }
      if (ch === '"' || ch === "'") {
        quote = ch;
        continue;
      }
      if (ch === '\\') return -1;
      if (ch === '[') return -1;
      if (ch === ']') return i;
    }
    return -1;
  }

  function findClosingParen(selector, openIndex) {
    let depth = 0;
    let quote = null;
    let bracket = 0;
    for (let i = openIndex; i < selector.length; i++) {
      const ch = selector[i];
      if (quote) {
        if (ch === quote) quote = null;
        continue;
      }
      if (ch === '"' || ch === "'") {
        quote = ch;
        continue;
      }
      if (ch === '\\') return -1;
      if (ch === '[') {
        bracket++;
        continue;
      }
      if (ch === ']') {
        if (bracket === 0) return -1;
        bracket--;
        continue;
      }
      if (bracket > 0) continue;
      if (ch === '(') depth++;
      else if (ch === ')') {
        depth--;
        if (depth === 0) return i;
        if (depth < 0) return -1;
      }
    }
    return -1;
  }

  function validateAttributeInner(inner) {
    const s = String(inner).trim();
    if (!s) return 'empty attribute selector';
    if (CONTROL_OR_INVISIBLE_RE.test(s)) return 'control characters in attribute selector';
    if (/[<>{};`\\@]/.test(s)) return 'forbidden characters in attribute selector';

    const nameMatch = s.match(/^([A-Za-z_][A-Za-z0-9_:-]*)/);
    if (!nameMatch) return 'invalid attribute selector';
    const name = nameMatch[1].toLowerCase();
    const localName = name.indexOf(':') >= 0 ? name.slice(name.lastIndexOf(':') + 1) : name;
    if (/^on[a-z]/.test(localName)) return 'event-handler attribute selector is not allowed';
    if (localName === 'srcdoc') return 'srcdoc attribute selector is not allowed';

    let rest = s.slice(nameMatch[0].length).trim();
    if (!rest) return null;

    const opMatch = rest.match(/^([~^$*|]?=)/);
    if (!opMatch) return 'invalid attribute selector operator';
    rest = rest.slice(opMatch[1].length).trim();
    if (!rest) return 'missing attribute selector value';

    let value;
    if (rest[0] === '"' || rest[0] === "'") {
      const quote = rest[0];
      let close = -1;
      for (let i = 1; i < rest.length; i++) {
        if (rest[i] === '\\') return 'escapes are not allowed in selectors';
        if (rest[i] === quote) {
          close = i;
          break;
        }
      }
      if (close < 0) return 'unterminated attribute selector value';
      if (rest.slice(close + 1).trim()) return 'unexpected characters after attribute selector value';
      value = rest.slice(1, close);
    } else {
      if (!/^[A-Za-z0-9_-]+$/.test(rest)) return 'invalid unquoted attribute selector value';
      value = rest;
    }

    if (/[<>{};`\\@]/.test(value)) return 'forbidden characters in attribute selector value';
    const lowerName = localName;
    const lowerValue = value.toLowerCase();

    if (lowerName === 'type' && (lowerValue === 'password' || lowerValue === 'file')) {
      return 'selector targets sensitive input type';
    }
    if (lowerName === 'autocomplete' && /^(?:current-password|new-password|one-time-code|cc-number|cc-csc|cc-exp|cc-exp-month|cc-exp-year)$/.test(lowerValue)) {
      return 'selector targets sensitive input autocomplete';
    }
    if ((lowerName === 'name' || lowerName === 'id' || lowerName === 'class' || lowerName === 'aria-label') &&
        /(?:^|[^a-z])(?:password|passwd|credit[-_]?card|cc[-_]?(?:number|csc|cvv)|one[-_]?time[-_]?code)(?:[^a-z]|$)/i.test(lowerValue)) {
      return 'selector targets sensitive field identifier';
    }
    if (/\b(?:javascript|vbscript)\s*:/i.test(value) ||
        /\bdata\s*:\s*(?:text\/html|application\/(?:x-)?javascript|image\/svg\+xml)/i.test(value)) {
      return 'executable URL scheme in attribute selector';
    }
    return null;
  }

  function isIdentChar(ch) {
    return /[A-Za-z0-9_-]/.test(ch) || ch.charCodeAt(0) > 127;
  }

  function isIdentStart(ch) {
    return /[A-Za-z_-]/.test(ch) || ch.charCodeAt(0) > 127;
  }

  function isTypeStart(ch) {
    return /[A-Za-z_]/.test(ch) || ch.charCodeAt(0) > 127;
  }

  function isClassStart(ch) {
    return /[A-Za-z_-]/.test(ch) || ch.charCodeAt(0) > 127;
  }

  function validateSelectorInternal(selector, depth) {
    if (typeof selector !== 'string') return 'selector must be a string';
    if (depth > 3) return 'selector nesting is too deep';
    const s = selector.trim();
    if (!s) return 'selector must not be empty';
    if (s.length > LIMITS.selectorLength) return 'selector is too long';
    if (CONTROL_OR_INVISIBLE_RE.test(s)) return 'control or invisible characters in selector';
    const dangerous = findDangerousText(s);
    if (dangerous) return 'dangerous selector content (' + dangerous + ')';
    if (/^[,>+~]/.test(s) || /[,>+~]$/.test(s)) return 'dangling combinator or comma in selector';
    if (/,\s*,/.test(s)) return 'empty comma-separated selector part';
    if (/[>+~]\s*[>+~]/.test(s)) return 'repeated combinator in selector';

    let i = 0;
    let atTypePosition = true;
    let sawToken = false;

    while (i < s.length) {
      const ch = s[i];

      if (ch === '"' || ch === "'") return 'quoted string outside attribute selector';
      if (ch === '\\') return 'escapes are not allowed in selectors';
      if (/[<{};`@/%!&?|]/.test(ch)) return 'forbidden character in selector';

      if (/\s/.test(ch)) {
        atTypePosition = true;
        i++;
        continue;
      }

      if (ch === '[') {
        const close = findClosingBracket(s, i);
        if (close < 0) return 'unclosed or invalid attribute selector';
        const inner = s.slice(i + 1, close);
        const attrErr = validateAttributeInner(inner);
        if (attrErr) return attrErr;
        i = close + 1;
        atTypePosition = false;
        sawToken = true;
        continue;
      }
      if (ch === ']') return 'unexpected closing bracket';

      if (ch === '*') return 'universal selector is not allowed';
      if (ch === ',') {
        if (!sawToken) return 'empty selector part';
        atTypePosition = true;
        sawToken = false;
        i++;
        continue;
      }
      if (ch === '>' || ch === '+' || ch === '~') {
        if (!sawToken) return 'leading combinator in selector';
        atTypePosition = true;
        sawToken = false;
        i++;
        continue;
      }

      if (ch === ':') {
        if (s[i + 1] === ':') return 'pseudo-elements are not allowed';
        const nameMatch = s.slice(i + 1).match(/^[A-Za-z][A-Za-z0-9-]*/);
        if (!nameMatch) return 'invalid pseudo-class';
        const name = nameMatch[0].toLowerCase();
        if (name === 'has') return 'dangerous pseudo-class :has() is not allowed';
        if (name === 'host' || name === 'host-context' || name === 'slotted' || name === 'part' || name === 'deep') {
          return 'pseudo-class :' + name + ' is not allowed';
        }
        let after = i + 1 + nameMatch[0].length;
        if (s[after] === '(') {
          if (!ALLOWED_FUNCTIONAL_PSEUDOS.has(name)) return 'pseudo-class :' + name + '() is not allowed';
          const close = findClosingParen(s, after);
          if (close < 0) return 'unclosed pseudo-class arguments';
          const inner = s.slice(after + 1, close);
          if (!inner.trim()) return 'empty pseudo-class arguments';
          if (name.indexOf('nth-') === 0) {
            if (!/^[\s\d+\-n]+$/i.test(inner)) return 'invalid :' + name + '() expression';
          } else {
            const nestedErr = validateSelectorInternal(inner, depth + 1);
            if (nestedErr) return nestedErr;
          }
          i = close + 1;
        } else {
          if (!ALLOWED_SIMPLE_PSEUDOS.has(name)) return 'pseudo-class :' + name + ' is not allowed';
          i = after;
        }
        atTypePosition = false;
        sawToken = true;
        continue;
      }

      if (ch === '.' || ch === '#') {
        const next = s[i + 1];
        if (!next || !isClassStart(next)) return 'invalid class or id selector';
        let j = i + 2;
        while (j < s.length && isIdentChar(s[j])) j++;
        const ident = s.slice(i + 1, j).toLowerCase();
        if (/password|passwd/.test(ident) ||
            /(?:^|[-_])(?:credit[-_]?card|cc[-_]?(?:number|csc|cvv)|one[-_]?time[-_]?code|cvv|cvc)(?:$|[-_])/.test(ident)) {
          return 'selector targets sensitive field identifier';
        }
        i = j;
        atTypePosition = false;
        sawToken = true;
        continue;
      }

      if (isTypeStart(ch) || (/[0-9]/.test(ch) && !atTypePosition)) {
        if (!atTypePosition) return 'unexpected identifier in selector';
        let j = i + 1;
        while (j < s.length && isIdentChar(s[j])) j++;
        const ident = s.slice(i, j).toLowerCase();
        if (DENIED_TAG_NAMES.has(ident)) return 'dangerous tag selector: ' + ident;
        i = j;
        atTypePosition = false;
        sawToken = true;
        continue;
      }

      if (/[0-9]/.test(ch)) return 'invalid selector token';
      if (ch === '=') return 'unexpected = outside attribute selector';
      return 'unsupported character in selector';
    }

    if (!sawToken) return 'incomplete selector';
    return null;
  }

  function validateSelector(selector) {
    return validateSelectorInternal(selector, 0);
  }

  // ── Skill validation ─────────────────────────────────────────────────
  function isStringArray(value, field, errors) {
    if (!Array.isArray(value)) {
      errors.push(field + ': must be an array');
      return false;
    }
    return true;
  }

  function cloneSkill(skill) {
    const selectors = {};
    const keys = Object.keys(skill.selectors);
    for (let i = 0; i < keys.length; i++) selectors[keys[i]] = skill.selectors[keys[i]];
    return {
      schemaVersion: skill.schemaVersion,
      id: skill.id,
      version: skill.version,
      name: skill.name,
      type: skill.type,
      domains: skill.domains.slice(),
      paths: skill.paths.slice(),
      keywords: skill.keywords.slice(),
      requires: skill.requires.slice(),
      hints: skill.hints.slice(),
      selectors: selectors,
      checks: skill.checks.slice()
    };
  }

  function validateSkillFields(obj) {
    const errors = [];
    if (!isPlainObject(obj)) {
      return { ok: false, errors: ['skill must be a JSON object'], skill: null };
    }

    const keys = Object.keys(obj);
    for (let i = 0; i < keys.length; i++) {
      if (!ALLOWED_FIELD_SET.has(keys[i])) {
        errors.push('unexpected field: ' + keys[i]);
      }
    }
    for (let i = 0; i < ALLOWED_FIELDS.length; i++) {
      if (!hasOwn(obj, ALLOWED_FIELDS[i])) {
        errors.push('missing field: ' + ALLOWED_FIELDS[i]);
      }
    }

    if (hasOwn(obj, 'schemaVersion') && obj.schemaVersion !== 1) {
      errors.push('schemaVersion: must be 1');
    }

    if (hasOwn(obj, 'id')) {
      if (typeof obj.id !== 'string' || !ID_RE.test(obj.id) || obj.id.length > LIMITS.id) {
        errors.push('id: must match lowercase latin letters, digits and single hyphens');
      }
    }

    if (hasOwn(obj, 'version')) {
      if (typeof obj.version !== 'string' || !VERSION_RE.test(obj.version) || obj.version.length > LIMITS.version) {
        errors.push('version: must be X.Y.Z');
      }
    }

    if (hasOwn(obj, 'name')) {
      if (typeof obj.name !== 'string' || !obj.name.trim()) {
        errors.push('name: must be a non-empty string');
      } else if (obj.name.length > LIMITS.name) {
        errors.push('name: is too long');
      } else {
        validateTextSafety(obj.name, 'name', errors);
      }
    }

    if (hasOwn(obj, 'type') && (typeof obj.type !== 'string' || !TYPES.has(obj.type))) {
      errors.push('type: must be core, task, site or personal');
    }

    if (hasOwn(obj, 'domains') && isStringArray(obj.domains, 'domains', errors)) {
      if (obj.domains.length > LIMITS.domains) errors.push('domains: too many entries');
      const seen = new Set();
      for (let i = 0; i < obj.domains.length; i++) {
        const d = obj.domains[i];
        if (typeof d !== 'string') {
          errors.push('domains[' + i + ']: must be a string');
        } else if (!isValidDomain(d)) {
          errors.push('domains[' + i + ']: must be an exact lowercase domain without scheme, path, port or wildcard');
        } else if (seen.has(d)) {
          errors.push('domains[' + i + ']: duplicate domain ' + d);
        } else {
          seen.add(d);
        }
      }
      if (obj.type === 'site' && obj.domains.length === 0) {
        errors.push('domains: site skill requires at least one exact domain');
      }
    }

    if (hasOwn(obj, 'paths') && isStringArray(obj.paths, 'paths', errors)) {
      if (obj.paths.length > LIMITS.paths) errors.push('paths: too many entries');
      for (let i = 0; i < obj.paths.length; i++) {
        if (!isValidPath(obj.paths[i])) {
          errors.push('paths[' + i + ']: must be a clean absolute path prefix');
        }
      }
    }

    if (hasOwn(obj, 'keywords') && isStringArray(obj.keywords, 'keywords', errors)) {
      if (obj.keywords.length > LIMITS.keywords) errors.push('keywords: too many entries');
      for (let i = 0; i < obj.keywords.length; i++) {
        const k = obj.keywords[i];
        if (typeof k !== 'string' || !k.trim()) {
          errors.push('keywords[' + i + ']: must be a non-empty string');
        } else if (k.length > LIMITS.keywordLength) {
          errors.push('keywords[' + i + ']: is too long');
        } else {
          validateTextSafety(k, 'keywords[' + i + ']', errors);
        }
      }
    }

    if (hasOwn(obj, 'requires') && isStringArray(obj.requires, 'requires', errors)) {
      if (obj.requires.length > LIMITS.requires) errors.push('requires: too many entries');
      const seen = new Set();
      for (let i = 0; i < obj.requires.length; i++) {
        const r = obj.requires[i];
        if (typeof r !== 'string' || !ID_RE.test(r) || r.length > LIMITS.id) {
          errors.push('requires[' + i + ']: must be a valid skill id');
        } else if (r === obj.id) {
          errors.push('requires[' + i + ']: self-dependency is not allowed');
        } else if (seen.has(r)) {
          errors.push('requires[' + i + ']: duplicate dependency ' + r);
        } else {
          seen.add(r);
        }
      }
    }

    if (hasOwn(obj, 'hints') && isStringArray(obj.hints, 'hints', errors)) {
      if (obj.hints.length > LIMITS.hints) errors.push('hints: too many entries');
      for (let i = 0; i < obj.hints.length; i++) {
        const h = obj.hints[i];
        if (typeof h !== 'string' || !h.trim()) {
          errors.push('hints[' + i + ']: must be a non-empty string');
        } else if (h.length > LIMITS.hintLength) {
          errors.push('hints[' + i + ']: is too long');
        } else {
          validateTextSafety(h, 'hints[' + i + ']', errors);
        }
      }
    }

    if (hasOwn(obj, 'selectors')) {
      if (!isPlainObject(obj.selectors)) {
        errors.push('selectors: must be an object');
      } else {
        const sKeys = Object.keys(obj.selectors);
        if (sKeys.length > LIMITS.selectors) errors.push('selectors: too many entries');
        for (let i = 0; i < sKeys.length; i++) {
          const key = sKeys[i];
          const val = obj.selectors[key];
          if (!SELECTOR_KEY_RE.test(key) || key.length > LIMITS.selectorKeyLength || RESERVED_KEYS.has(key)) {
            errors.push('selectors: invalid selector key ' + JSON.stringify(key));
          }
          if (typeof val !== 'string') {
            errors.push('selectors.' + key + ': must be a string');
            continue;
          }
          validateTextSafety(key, 'selectors key', errors);
          if (typeof val === 'string' && val.trim()) validateTextSafety(val, 'selectors.' + key, errors);
          const selectorErr = validateSelector(val);
          if (selectorErr) errors.push('selectors.' + key + ': ' + selectorErr);
        }
      }
    }

    if (hasOwn(obj, 'checks') && isStringArray(obj.checks, 'checks', errors)) {
      if (obj.checks.length > LIMITS.checks) errors.push('checks: too many entries');
      for (let i = 0; i < obj.checks.length; i++) {
        const c = obj.checks[i];
        if (typeof c !== 'string' || !CHECK_RE.test(c) || c.length > LIMITS.id) {
          errors.push('checks[' + i + ']: must be a built-in check identifier');
        } else if (DENIED_CHECK_IDS.has(c)) {
          errors.push('checks[' + i + ']: executable check identifier is not allowed');
        }
      }
    }

    if (errors.length) return { ok: false, errors: errors, skill: null };
    return { ok: true, errors: [], skill: cloneSkill(obj) };
  }

  // ── Import metadata validation ───────────────────────────────────────
  function validateSourceUrl(raw, errors) {
    if (typeof raw !== 'string') {
      errors.push('sourceUrl: required string');
      return '';
    }
    const url = raw.trim();
    if (!url) {
      errors.push('sourceUrl: is required for provenance');
      return '';
    }
    if (url.length > LIMITS.sourceUrlLength) {
      errors.push('sourceUrl: is too long');
      return '';
    }
    if (/[\s<>"'`\\]/.test(url) || CONTROL_OR_INVISIBLE_RE.test(url)) {
      errors.push('sourceUrl: contains invalid characters');
      return '';
    }
    if (!/^https:\/\//i.test(url)) {
      errors.push('sourceUrl: only https URLs are accepted');
      return '';
    }
    let parsed;
    try {
      parsed = new URL(url);
    } catch (_) {
      errors.push('sourceUrl: is not a valid URL');
      return '';
    }
    if (parsed.protocol !== 'https:') {
      errors.push('sourceUrl: only https URLs are accepted');
      return '';
    }
    if (parsed.username || parsed.password) {
      errors.push('sourceUrl: credentials in URL are not allowed');
      return '';
    }
    if (!parsed.hostname || isPrivateOrLocalHost(parsed.hostname) || !isPublicHostname(parsed.hostname)) {
      errors.push('sourceUrl: host must be a public domain or address');
      return '';
    }
    if (findDangerousText(url)) {
      errors.push('sourceUrl: contains suspicious instruction-like content');
      return '';
    }
    return url;
  }

  function validateLicense(raw, errors) {
    if (typeof raw !== 'string') {
      errors.push('license: required string');
      return '';
    }
    const lic = raw.trim();
    if (!lic) {
      errors.push('license: is required for provenance');
      return '';
    }
    if (lic.length > LIMITS.licenseLength) {
      errors.push('license: is too long');
      return '';
    }
    if (CONTROL_OR_INVISIBLE_RE.test(lic) || /[<>{};`"'\\]/.test(lic)) {
      errors.push('license: contains invalid characters');
      return '';
    }
    if (/^(?:unknown|none|unlicensed|proprietary|unspecified|no[- ]?license|all\s+rights\s+reserved|n\/?a|tbd|-)$/i.test(lic)) {
      errors.push('license: must name a concrete license');
      return '';
    }
    if (!/^[A-Za-z0-9.+()\- ]+(?:\s+(?:AND|OR|WITH)\s+[A-Za-z0-9.+()\- ]+)*$/i.test(lic)) {
      errors.push('license: must be a valid SPDX-style license expression');
      return '';
    }
    if (findDangerousText(lic)) {
      errors.push('license: contains suspicious instruction-like content');
      return '';
    }
    return lic;
  }

  function validateChecksumFormat(raw, errors) {
    if (typeof raw !== 'string') {
      errors.push('checksum: required SHA-256 hex string');
      return '';
    }
    let c = raw.trim().toLowerCase();
    if (c.startsWith('sha256:')) c = c.slice(7);
    if (!/^[a-f0-9]{64}$/.test(c)) {
      errors.push('checksum: must be a 64-character SHA-256 hex digest');
      return '';
    }
    return c;
  }

  // ── Optional sibling JevSkills integration ───────────────────────────
  function getJevSkills() {
    if (typeof globalThis !== 'undefined' && globalThis.JevSkills && typeof globalThis.JevSkills === 'object') {
      return globalThis.JevSkills;
    }
    if (typeof require === 'function') {
      try {
        const mod = require('./jev-skills.js');
        if (mod && typeof mod === 'object') return mod;
      } catch (_) {}
    }
    return null;
  }

  function normalizeErrors(list) {
    if (!Array.isArray(list)) return [];
    const out = [];
    for (let i = 0; i < list.length; i++) {
      if (list[i] != null) out.push(String(list[i]));
    }
    return out;
  }

  async function inspect(rawJson, options) {
    const errors = [];
    try {
      if (typeof rawJson !== 'string') {
        return { ok: false, errors: ['rawJson: must be a JSON string'] };
      }
      if (rawJson.length > MAX_IMPORT_BYTES) {
        return { ok: false, errors: ['rawJson: exceeds import size limit'] };
      }

      let parsed;
      const jsonText = rawJson.charCodeAt(0) === 0xFEFF ? rawJson.slice(1) : rawJson;
      try {
        parsed = JSON.parse(jsonText);
      } catch (e) {
        return { ok: false, errors: ['invalid JSON: ' + errorMessage(e)] };
      }
      if (!isPlainObject(parsed)) {
        return { ok: false, errors: ['skill must be a JSON object'] };
      }

      const validation = validateSkillFields(parsed);
      for (let i = 0; i < validation.errors.length; i++) errors.push(validation.errors[i]);

      const opts = options == null ? {} : options;
      let sourceUrl = '';
      let license = '';
      let expectedChecksum = '';
      if (!isPlainObject(opts)) {
        errors.push('options: must be an object with sourceUrl, license and checksum');
      } else {
        sourceUrl = validateSourceUrl(opts.sourceUrl, errors);
        license = validateLicense(opts.license, errors);
        expectedChecksum = validateChecksumFormat(opts.checksum, errors);
      }

      const neighbor = getJevSkills();
      if (validation.ok && neighbor && typeof neighbor.validate === 'function') {
        try {
          const vr = await neighbor.validate(cloneSkill(validation.skill));
          if (!vr || vr.ok !== true) {
            const list = normalizeErrors(vr && vr.errors);
            if (list.length) {
              for (let i = 0; i < list.length; i++) errors.push(list[i]);
            } else {
              errors.push('skill validation failed');
            }
          } else {
            const list = normalizeErrors(vr.errors);
            for (let i = 0; i < list.length; i++) errors.push(list[i]);
          }
        } catch (e) {
          errors.push('skill validation failed: ' + errorMessage(e));
        }
      }

      if (errors.length) return { ok: false, errors: errors };

      let actualChecksum;
      try {
        actualChecksum = await sha256Hex(rawJson);
      } catch (e) {
        return { ok: false, errors: ['checksum could not be computed: ' + errorMessage(e)] };
      }
      if (actualChecksum !== expectedChecksum) {
        return {
          ok: false,
          errors: ['checksum mismatch: expected ' + expectedChecksum + ', got ' + actualChecksum]
        };
      }

      if (neighbor && typeof neighbor.createRecord === 'function') {
        try {
          await neighbor.createRecord(cloneSkill(validation.skill), 'community');
        } catch (_) {
          // The record below is authoritative; a sibling helper failure must
          // not weaken or block safe local import.
        }
      }

      const record = {
        skill: cloneSkill(validation.skill),
        source: 'community',
        status: 'draft',
        enabled: false,
        pinned: false,
        updatedAt: Date.now(),
        lastUsedAt: 0,
        successes: 0,
        failures: 0,
        checksum: actualChecksum,
        license: license,
        sourceUrl: sourceUrl
      };
      return { ok: true, record: record, errors: [] };
    } catch (e) {
      return { ok: false, errors: ['import failed: ' + errorMessage(e)] };
    }
  }

  return {
    MAX_IMPORT_BYTES,
    ALLOWED_FIELDS,
    LIMITS,
    inspect,
    validateSkill: validateSkillFields,
    validateSelector,
    sha256Hex
  };
});
