/**
 * jev-redact.js — privacy redaction & bug-report builder for Jevski.
 *
 * Zero dependencies, side-effect free. Shipped as UMD so the same file works
 * in the Chrome MV3 service worker via importScripts('core/jev-redact.js')
 * (→ self.JevRedact) and in Node via require('../src/core/jev-redact.js').
 *
 *   JevRedact.redactString(s)             mask secrets/PII in one string
 *   JevRedact.redactObject(value, depth)  deep-clone + redact a structure
 *   JevRedact.buildBugReport(opts)        { markdown, githubIssueUrl }
 *
 * Design rule: keep debugging signal readable (hosts, paths, status codes,
 * latencies, versions, element labels) and mask credentials and personal
 * data. Conservative on purpose: ambiguous numbers (timestamps, dates,
 * versions, tab IDs) stay untouched, and already-masked values are never
 * re-masked with a less specific label.
 */
(function (root, factory) {
  if (typeof exports === 'object' && typeof module !== 'undefined') {
    module.exports = factory();
  } else if (typeof define === 'function' && define.amd) {
    define([], factory);
  } else {
    root.JevRedact = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const REDACTED = '[REDACTED]';
  const REDACTED_KEY = '[REDACTED_KEY]';
  const REDACTED_JWT = '[REDACTED_JWT]';
  const REDACTED_EMAIL = '[REDACTED_EMAIL]';
  const REDACTED_CARD = '[REDACTED_CARD]';
  const REDACTED_PHONE = '[REDACTED_PHONE]';
  const TRUNCATED = '[TRUNCATED]';

  const GITHUB_NEW_ISSUE = 'https://github.com/zaharenok/jevski/issues/new';
  const MAX_LOG_LINES = 80;
  const MAX_LOGS_CHARS = 4000;
  const MAX_URL_CHARS = 6500;
  const MAX_NOTE_CHARS = 1500;
  const MAX_LOG_LINE_CHARS = 600;
  const MAX_OBJECT_DEPTH = 6;
  const MIN_PHONE_DIGITS = 7;
  const MAX_PHONE_DIGITS = 15;

  const SENSITIVE_URL_PARAMS =
    'token|key|api_key|apikey|access_token|refresh_token|auth|secret|password|passwd|pwd|code|session|sig|signature|cookie';

  const SENSITIVE_JSON_KEYS =
    'password|pass|pwd|secret|token|apiKey|api_key|apikey|accessToken|access_token|refreshToken|refresh_token|zaiKey|cmdKey|typesafeKey|jevskiKey|jevKey|authorization|auth|cookie';

  // Exact key names (case-insensitive) whose value is dropped wholesale in redactObject.
  const SENSITIVE_OBJ_KEYS = new RegExp(
    '^(?:password|pass|pwd|secret|token|api_?key|access_?token|refresh_?token|zaikey|cmdkey|typesafekey|jevskikey|jevkey|authorization|auth|cookie|email|phone|card|cvv|ssn)$',
    'i'
  );

  // Token shapes. Case-sensitive on purpose: these prefixes are literal.
  const RE_JWT = /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{4,}/g;
  const RE_KEY_SK = /\bsk-[A-Za-z0-9_-]{8,}/g;
  const RE_KEY_GOOGLE = /\bAIza[A-Za-z0-9_-]{10,}/g;
  const RE_KEY_GITHUB = /\bgh[pousr]_[A-Za-z0-9]{16,}\b|\bgithub_pat_[A-Za-z0-9_]{20,}\b/g;
  const RE_KEY_SLACK = /\bxox[abprs]-[A-Za-z0-9-]{10,}/g;

  // Header-style secrets.
  const RE_BEARER = /\b(bearer\s+)(?!\[)[A-Za-z0-9._~+/=-]{6,}/gi;
  // Value = one or more tokens (covers "Basic <base64>" style scheme + credentials).
  const RE_AUTHORIZATION = /\b(authorization\s*[:=]\s*)(?!bearer\b)(?!\[)([^\s"',;}{()]{3,}(?:\s+[^\s"',;}{()]{3,})*)/gi;
  const RE_API_KEY_HEADER = /\b((?:x-)?api[_-]?key\s*[:=]\s*)(?!\[)[A-Za-z0-9._~+/=-]{6,}/gi;

  // URL query/hash parameters: keep the name, mask the value.
  const RE_URL_PARAM = new RegExp('([?&#])(' + SENSITIVE_URL_PARAMS + ')=([^&#]*)', 'gi');

  // JSON fields ("key":"value") and JS-object style key: 'value' pairs.
  const RE_JSON_FIELD = new RegExp(
    '("(?:' + SENSITIVE_JSON_KEYS + ')"\\s*:\\s*)"((?:[^"\\\\]|\\\\.)*)"',
    'gi'
  );
  const RE_KV_QUOTED = new RegExp(
    "\\b(" + SENSITIVE_JSON_KEYS + ")\\s*:\\s*([\"'])(?!\\[REDACTED)(?:[^\"'\\\\]|\\\\.)*\\2",
    'gi'
  );
  const RE_KV_BARE =
    /\b(password|passwd|pwd|secret|token|access_token|refresh_token|auth|session)\s*=\s*(?!\[REDACTED)[^\s&"'<>]{3,64}/gi;

  const RE_EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+/g;

  // Phone candidates: '+' + country code + 2-4 digit groups separated by
  // spaces, dashes or brackets. '.' and ':' are deliberately NOT separators,
  // so decimals (lng=+103.8198) and UTC offsets (+01:00) never match, and a
  // digit-count validator rejects short arithmetic leftovers (+100 -200).
  const RE_PHONE = /\+\d{1,3}(?:[ \-()]{0,3}\d{2,4}){2,4}/g;

  // Cards: exact 4x4 groups, or one 13-19 digit run that passes Luhn.
  const RE_CARD_GROUPED = /(?<![\d.])\d{4}[ \-]\d{4}[ \-]\d{4}[ \-]\d{4}(?![\d.])/g;
  const RE_CARD_RUN = /(?<!\d)\d{13,19}(?!\d)/g;

  function luhnValid(digits) {
    let sum = 0;
    let dbl = false;
    for (let i = digits.length - 1; i >= 0; i--) {
      let d = digits.charCodeAt(i) - 48;
      if (d < 0 || d > 9) return false;
      if (dbl) {
        d += d;
        if (d > 9) d -= 9;
      }
      sum += d;
      dbl = !dbl;
    }
    return sum % 10 === 0;
  }

  function looksRedacted(s) {
    return typeof s === 'string' && s.indexOf('[REDACTED') !== -1;
  }

  function maskPhone(m) {
    const digits = m.replace(/\D/g, '');
    return digits.length >= MIN_PHONE_DIGITS && digits.length <= MAX_PHONE_DIGITS
      ? REDACTED_PHONE
      : m;
  }

  /**
   * Mask secrets and PII in a single string. Returns '' for nullish input.
   * Idempotent: redacting an already-redacted string changes nothing.
   */
  function redactString(input) {
    if (input === null || input === undefined) return '';
    let s = String(input);
    if (!s) return s;

    s = s.replace(RE_JWT, REDACTED_JWT);
    s = s.replace(RE_KEY_SK, REDACTED_KEY);
    s = s.replace(RE_KEY_GOOGLE, REDACTED_KEY);
    s = s.replace(RE_KEY_GITHUB, REDACTED_KEY);
    s = s.replace(RE_KEY_SLACK, REDACTED_KEY);
    s = s.replace(RE_BEARER, '$1' + REDACTED);
    s = s.replace(RE_AUTHORIZATION, '$1' + REDACTED);
    s = s.replace(RE_API_KEY_HEADER, '$1' + REDACTED);
    s = s.replace(RE_URL_PARAM, function (m, pre, name, val) {
      return looksRedacted(val) ? m : pre + name + '=' + REDACTED;
    });
    s = s.replace(RE_JSON_FIELD, function (m, pre, val) {
      return looksRedacted(val) ? m : pre + '"' + REDACTED + '"';
    });
    s = s.replace(RE_KV_QUOTED, '$1: ' + REDACTED);
    s = s.replace(RE_KV_BARE, '$1=' + REDACTED);
    s = s.replace(RE_EMAIL, REDACTED_EMAIL);
    s = s.replace(RE_PHONE, maskPhone);
    s = s.replace(RE_CARD_GROUPED, REDACTED_CARD);
    s = s.replace(RE_CARD_RUN, function (m) {
      return luhnValid(m) ? REDACTED_CARD : m;
    });
    return s;
  }

  function isPlainObject(v) {
    if (v === null || typeof v !== 'object') return false;
    const proto = Object.getPrototypeOf(v);
    return proto === Object.prototype || proto === null;
  }

  /**
   * Recursively clone a structure, masking values under sensitive keys with
   * '[REDACTED]' and running redactString on every string. Non-plain values
   * (Dates, Maps, functions...) pass through by reference. Object/array
   * recursion stops at depth 6 and yields '[TRUNCATED]' beyond that.
   */
  function redactObject(value, depth) {
    const d = typeof depth === 'number' ? depth : 0;
    if (Array.isArray(value)) {
      if (d >= MAX_OBJECT_DEPTH) return TRUNCATED;
      const out = [];
      for (let i = 0; i < value.length; i++) out.push(redactObject(value[i], d + 1));
      return out;
    }
    if (isPlainObject(value)) {
      if (d >= MAX_OBJECT_DEPTH) return TRUNCATED;
      const out = {};
      const keys = Object.keys(value);
      for (let i = 0; i < keys.length; i++) {
        const k = keys[i];
        const v = value[k];
        if (SENSITIVE_OBJ_KEYS.test(k)) {
          out[k] = REDACTED;
        } else if (typeof v === 'string') {
          out[k] = redactString(v);
        } else if (v !== null && typeof v === 'object') {
          out[k] = redactObject(v, d + 1);
        } else {
          out[k] = v;
        }
      }
      return out;
    }
    if (typeof value === 'string') return redactString(value);
    return value;
  }

  function majorVersion(v) {
    return String(v || '').split('.')[0] || '';
  }

  /** Best-effort "Chrome 141 on Windows 10/11" summary from a raw UA string. */
  function describeUserAgent(ua) {
    if (!ua) return '';
    let m = null;
    let browser = '';
    if ((m = ua.match(/(?:Edg|EdgiOS|EdgA)\/([\d.]+)/))) {
      browser = 'Edge ' + majorVersion(m[1]);
    } else if ((m = ua.match(/(?:Chrome|CriOS|Chromium)\/([\d.]+)/))) {
      browser = 'Chrome ' + majorVersion(m[1]);
    } else if ((m = ua.match(/(?:Firefox|FxiOS)\/([\d.]+)/))) {
      browser = 'Firefox ' + majorVersion(m[1]);
    } else if ((m = ua.match(/Version\/([\d.]+).*Safari/))) {
      browser = 'Safari ' + majorVersion(m[1]);
    }

    let os = '';
    if ((m = ua.match(/Windows NT ([\d.]+)/))) {
      const ntMap = { '10.0': 'Windows 10/11', '6.3': 'Windows 8.1', '6.2': 'Windows 8', '6.1': 'Windows 7' };
      os = ntMap[m[1]] || 'Windows';
    } else if (/CrOS\s/.test(ua)) {
      os = 'ChromeOS';
    } else if ((m = ua.match(/Android\s([\d.]+)/))) {
      os = 'Android ' + m[1];
    } else if ((m = ua.match(/(?:iPhone|iPad|iPod)[^)]*OS\s([\d_]+)/))) {
      os = 'iOS ' + m[1].replace(/_/g, '.');
    } else if ((m = ua.match(/Mac OS X ([\d_]+)/))) {
      os = 'macOS ' + m[1].replace(/_/g, '.');
    } else if (/\bLinux\b/.test(ua)) {
      os = 'Linux';
    }

    if (!browser && !os) return '';
    return browser + (os ? (browser ? ' on ' : '') + os : '');
  }

  /** Redact, keep the last 80 lines and cap the joined text at ~4000 chars. */
  function prepareLogs(raw) {
    let list;
    if (Array.isArray(raw)) list = raw.map(String);
    else if (typeof raw === 'string') list = raw.split(/\r?\n/);
    else list = [];

    list = list.slice(-MAX_LOG_LINES).map(function (line) {
      const red = redactString(line);
      return red.length > MAX_LOG_LINE_CHARS ? red.slice(0, MAX_LOG_LINE_CHARS) : red;
    });

    let text = list.join('\n');
    while (text.length > MAX_LOGS_CHARS && list.length > 1) {
      list.shift();
      text = list.join('\n');
    }
    if (text.length > MAX_LOGS_CHARS) text = text.slice(-MAX_LOGS_CHARS);
    if (!text) return [];
    return text.split('\n');
  }

  function issueUrl(version, body) {
    const title = version ? 'Jevski v' + version + ' bug report' : 'Jevski bug report';
    return (
      GITHUB_NEW_ISSUE +
      '?title=' + encodeURIComponent(title) +
      '&body=' + encodeURIComponent(body) +
      '&labels=bug'
    );
  }

  /**
   * Build a privacy-safe Markdown bug report.
   * opts: { version, userAgent, provider, model, agentEngine, logs, note }
   * Returns { markdown, githubIssueUrl }. The GitHub prefill URL is trimmed
   * (oldest log lines first, then the note) until it stays under 6500 chars,
   * and the returned markdown always matches the URL body exactly.
   */
  function buildBugReport(opts) {
    opts = opts || {};

    const envLines = [];
    if (opts.version) envLines.push('- Jevski version: ' + redactString(String(opts.version)));
    const uaSummary = describeUserAgent(String(opts.userAgent || ''));
    if (uaSummary) envLines.push('- Browser/OS: ' + uaSummary);
    if (opts.provider) envLines.push('- Provider: ' + redactString(String(opts.provider)));
    if (opts.model) envLines.push('- Model: ' + redactString(String(opts.model)));
    if (opts.agentEngine) envLines.push('- Agent engine: ' + redactString(String(opts.agentEngine)));

    let note = opts.note ? redactString(String(opts.note)).trim() : '';
    if (note.length > MAX_NOTE_CHARS) note = note.slice(0, MAX_NOTE_CHARS) + '…';

    const logLines = prepareLogs(opts.logs);

    function assemble(noteText, lines) {
      const parts = [];
      if (envLines.length) parts.push('### Environment\n\n' + envLines.join('\n'));
      if (noteText) parts.push('### Notes\n\n' + noteText);
      if (lines.length) {
        parts.push(
          '### Logs (last ' + lines.length + ' lines)\n\n````text\n' + lines.join('\n') + '\n````'
        );
      }
      return parts.join('\n\n');
    }

    let lines = logLines;
    let noteText = note;
    let url = issueUrl(opts.version, assemble(noteText, lines));
    while (url.length > MAX_URL_CHARS && lines.length > 0) {
      lines = lines.slice(1);
      url = issueUrl(opts.version, assemble(noteText, lines));
    }
    while (url.length > MAX_URL_CHARS && noteText.length > 40) {
      noteText = noteText.slice(0, Math.ceil(noteText.length / 2));
      url = issueUrl(opts.version, assemble(noteText, lines));
    }

    const markdown = assemble(noteText, lines);
    return { markdown: markdown, githubIssueUrl: url };
  }

  function toBase64Url(str) {
    if (typeof Buffer !== 'undefined') {
      return Buffer.from(str, 'utf8').toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    }
    const bytes = new TextEncoder().encode(str);
    let bin = '';
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  /**
   * Build the jevski.com/report#data=<base64url> link for the Turnstile-gated
   * bug report intake page. Hash fragments stay client-side until Submit.
   */
  function buildSiteReportUrl(opts) {
    opts = opts || {};
    const base = 'https://jevski.com/report#data=';
    let lines = prepareLogs(opts.logs);
    const make = function (logLines) {
      const payload = {
        v: opts.version ? redactString(String(opts.version)) : '',
        ua: describeUserAgent(String(opts.userAgent || '')) || '',
        provider: opts.provider ? redactString(String(opts.provider)) : '',
        model: opts.model ? redactString(String(opts.model)) : '',
        url: opts.url ? redactString(String(opts.url)).slice(0, 300) : '',
        goal: opts.goal ? redactString(String(opts.goal)).slice(0, 300) : '',
        error: opts.error ? redactString(String(opts.error)).slice(0, 300) : '',
        stopReason: opts.stopReason ? redactString(String(opts.stopReason)).slice(0, 60) : '',
        ts: new Date().toISOString(),
        log: logLines.join('\n')
      };
      return base + toBase64Url(JSON.stringify(payload));
    };
    let out = make(lines);
    while (out.length > MAX_URL_CHARS && lines.length > 0) {
      lines = lines.slice(1);
      out = make(lines);
    }
    return out;
  }

  return {
    redactString: redactString,
    redactObject: redactObject,
    buildBugReport: buildBugReport,
    buildSiteReportUrl: buildSiteReportUrl,
  };
});
