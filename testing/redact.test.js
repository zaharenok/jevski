'use strict';
// Unit tests for src/core/jev-redact.js — redaction + bug-report builder.
const test = require('node:test');
const assert = require('node:assert/strict');

const JevRedact = require('../src/core/jev-redact.js');
const { redactString, redactObject, buildBugReport } = JevRedact;

const WIN_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36';

// ---------- module surface ----------

test('exports the documented API', () => {
  assert.equal(typeof JevRedact.redactString, 'function');
  assert.equal(typeof JevRedact.redactObject, 'function');
  assert.equal(typeof JevRedact.buildBugReport, 'function');
});

test('redactString tolerates empty and non-string input', () => {
  assert.equal(redactString(''), '');
  assert.equal(redactString(null), '');
  assert.equal(redactString(undefined), '');
  assert.equal(redactString(1584), '1584');
});

// ---------- auth headers ----------

test('masks Bearer and Authorization headers', () => {
  assert.equal(
    redactString('Authorization: Bearer abc123def456ghi789'),
    'Authorization: Bearer [REDACTED]'
  );
  assert.equal(
    redactString('authorization: Basic dXNlcm5hbWU6cGFzc3dvcmQxMjM='),
    'authorization: [REDACTED]'
  );
  assert.equal(
    redactString('{"Authorization": "Bearer tok_987654321"}'),
    '{"Authorization": "Bearer [REDACTED]"}'
  );
  assert.equal(redactString('Bearer sk-abc123def456ghi789'), 'Bearer [REDACTED_KEY]');
  assert.equal(redactString('x-api-key: AbCdEf123456'), 'x-api-key: [REDACTED]');
});

// ---------- API keys & JWTs ----------

test('masks known API key shapes', () => {
  assert.equal(redactString('key sk-abc123def456'), 'key [REDACTED_KEY]');
  assert.equal(redactString('sk-ant-api03-AbCdEfGh1234567890'), '[REDACTED_KEY]');
  assert.equal(redactString('sk-proj-XXXXXXXX1234567890'), '[REDACTED_KEY]');
  assert.equal(redactString('AIzaSyD1234567890abcdefghijklmnopqrstuv'), '[REDACTED_KEY]');
  assert.equal(redactString('token ghp_0123456789abcdefABCDEF'), 'token [REDACTED_KEY]');
  assert.equal(redactString('gho_0123456789abcdefghijklm'), '[REDACTED_KEY]');
  assert.equal(redactString('xoxb-123456789012-1234567890123-abcdef'), '[REDACTED_KEY]');
  assert.equal(
    redactString('{"apiKey":"sk-abc123def456ghi"}'),
    '{"apiKey":"[REDACTED_KEY]"}'
  );
  // "sk-" inside a word must not match (word boundary required)
  assert.equal(
    redactString('word risk-assessment-12345678 stays'),
    'word risk-assessment-12345678 stays'
  );
});

test('masks JWTs', () => {
  const jwt =
    'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c';
  assert.equal(redactString('auth token ' + jwt), 'auth token [REDACTED_JWT]');
  // JWT keeps its label even inside a sensitive URL parameter
  assert.equal(
    redactString('https://x.dev/cb?token=' + jwt),
    'https://x.dev/cb?token=[REDACTED_JWT]'
  );
});

// ---------- URL query parameters ----------

test('masks sensitive URL query parameters, keeps the names', () => {
  assert.equal(
    redactString('https://api.example.com/cb?q=oil&token=abc123'),
    'https://api.example.com/cb?q=oil&token=[REDACTED]'
  );
  assert.equal(
    redactString('https://x.dev/oauth?code=4%2F0AbCdEf&state=xyz'),
    'https://x.dev/oauth?code=[REDACTED]&state=xyz'
  );
  assert.equal(
    redactString('https://app.example.com/cb#access_token=ya29.abc123&scope=openid'),
    'https://app.example.com/cb#access_token=[REDACTED]&scope=openid'
  );
  assert.equal(
    redactString('https://example.com/search?session=abc12345&user=bob'),
    'https://example.com/search?session=[REDACTED]&user=bob'
  );
  assert.equal(
    redactString('https://api.z.ai/v1/chat?api_key=abcdefgh123'),
    'https://api.z.ai/v1/chat?api_key=[REDACTED]'
  );
});

// ---------- JSON / key=value fields ----------

test('masks sensitive JSON and key=value fields', () => {
  assert.equal(
    redactString('{"password":"hunter2","name":"jo"}'),
    '{"password":"[REDACTED]","name":"jo"}'
  );
  assert.equal(redactString('{"zaiKey":"abc123def456"}'), '{"zaiKey":"[REDACTED]"}');
  assert.equal(
    redactString('{"cmdKey":"k1","typesafeKey":"k2","jevskiKey":"k3"}'),
    '{"cmdKey":"[REDACTED]","typesafeKey":"[REDACTED]","jevskiKey":"[REDACTED]"}'
  );
  assert.equal(redactString('password=hunter2'), 'password=[REDACTED]');
  assert.equal(redactString('data: token=abc123def end'), 'data: token=[REDACTED] end');
  assert.equal(redactString("{ apiKey: 'short-secret-1' }"), '{ apiKey: [REDACTED] }');
  assert.equal(redactString('{"cookie":"sid=abc; ok=1"}'), '{"cookie":"[REDACTED]"}');
});

// ---------- emails ----------

test('masks email addresses', () => {
  assert.equal(redactString('ping me at john.doe@example.co.uk ok'), 'ping me at [REDACTED_EMAIL] ok');
  assert.equal(redactString('from user+tag@sub.example.org'), 'from [REDACTED_EMAIL]');
});

// ---------- credit cards ----------

test('masks credit card numbers', () => {
  assert.equal(redactString('card 4111111111111111'), 'card [REDACTED_CARD]');
  assert.equal(redactString('card 4111 1111 1111 1111'), 'card [REDACTED_CARD]');
  assert.equal(redactString('card 4111-1111-1111-1111'), 'card [REDACTED_CARD]');
  assert.equal(redactString('amex 378282246310005'), 'amex [REDACTED_CARD]');
  // 4x4 groups count as a card even when the digits fail Luhn
  assert.equal(redactString('grouped 1234 5678 9012 3456'), 'grouped [REDACTED_CARD]');
});

test('keeps ordinary numbers that are not cards', () => {
  assert.equal(redactString('tab 277856542 active'), 'tab 277856542 active');
  assert.equal(redactString('n 4111111111111112 fails luhn'), 'n 4111111111111112 fails luhn');
  assert.equal(redactString('ms: 1584'), 'ms: 1584');
});

// ---------- phones ----------

test('masks international phone numbers', () => {
  assert.equal(redactString('call +43 664 1234567 now'), 'call [REDACTED_PHONE] now');
  assert.equal(redactString('office +1 (555) 123-4567 fax'), 'office [REDACTED_PHONE] fax');
  assert.equal(redactString('mobile +4915112345678'), 'mobile [REDACTED_PHONE]');
  assert.equal(redactString('tel:+4366412345678'), 'tel:[REDACTED_PHONE]');
});

test('does not mistake technical numbers for phones', () => {
  const keep = [
    'rendered at 20:11:05.513',
    'due 2026-12-21',
    'version 0.2.138',
    'took 1584ms',
    'tz offset +01:00',
    'lng=+103.8198',
    'math +100 -200',
    'C++17 standard',
  ];
  for (const s of keep) assert.equal(redactString(s), s, s);
});

// ---------- combined behaviour ----------

test('handles mixed lines and is idempotent', () => {
  const line = 'CHAT ok token=abc123def456 from user@x.com +43 664 1234567 in 1584ms status=200';
  const once = redactString(line);
  assert.equal(
    once,
    'CHAT ok token=[REDACTED] from [REDACTED_EMAIL] [REDACTED_PHONE] in 1584ms status=200'
  );
  assert.equal(redactString(once), once);
});

test('keeps technical debugging details readable', () => {
  const keep = [
    'https://finance.yahoo.com/quote/CL=F?p=CL=F',
    'GET /api/poll 200 12ms',
    'callTypesafeAPI 200 in 1584ms',
    'element button role=submit',
  ];
  for (const s of keep) assert.equal(redactString(s), s, s);
});

// ---------- redactObject ----------

test('redactObject masks sensitive keys and redacts strings in place', () => {
  const input = {
    keys: { zaiKey: 'secret-zai-key-123', typesafeKey: 'ts-key-456', cmdKey: 'cc-789' },
    user: { name: 'Oleg', email: 'oleg@example.com', phone: '+43 664 1234567' },
    headers: { Authorization: 'Bearer tok123456789', 'Content-Type': 'application/json' },
    deep: { a: { b: { c: { password: 'hunter2', note: 'took 1584ms' } } } },
    list: ['plain', 'sk-abc123def456'],
    count: 5,
    ok: true,
    nothing: null,
  };
  const out = redactObject(input);

  assert.equal(out.keys.zaiKey, '[REDACTED]');
  assert.equal(out.keys.typesafeKey, '[REDACTED]');
  assert.equal(out.keys.cmdKey, '[REDACTED]');
  assert.equal(out.user.name, 'Oleg');
  assert.equal(out.user.email, '[REDACTED]');
  assert.equal(out.user.phone, '[REDACTED]');
  assert.equal(out.headers.Authorization, '[REDACTED]');
  assert.equal(out.headers['Content-Type'], 'application/json');
  assert.equal(out.deep.a.b.c.password, '[REDACTED]');
  assert.equal(out.deep.a.b.c.note, 'took 1584ms');
  assert.equal(out.list[0], 'plain');
  assert.equal(out.list[1], '[REDACTED_KEY]');
  assert.equal(out.count, 5);
  assert.equal(out.ok, true);
  assert.equal(out.nothing, null);

  // the input must never be mutated
  assert.equal(input.keys.zaiKey, 'secret-zai-key-123');
  assert.equal(input.user.email, 'oleg@example.com');
  assert.equal(input.headers.Authorization, 'Bearer tok123456789');
});

test('redactObject matches sensitive keys case-insensitively', () => {
  const out = redactObject({ Password: 'x', TOKEN: 'y', EMAIL: 'a@b.co', Cookie: 'sid=1' });
  assert.equal(out.Password, '[REDACTED]');
  assert.equal(out.TOKEN, '[REDACTED]');
  assert.equal(out.EMAIL, '[REDACTED]');
  assert.equal(out.Cookie, '[REDACTED]');
});

test('redactObject stops recursing at depth 6', () => {
  const deep = { l1: { l2: { l3: { l4: { l5: { l6: { l7: { secret: 'x' } } } } } } } };
  const out = redactObject(deep);
  assert.equal(out.l1.l2.l3.l4.l5.l6, '[TRUNCATED]');
});

test('redactObject handles arrays, top-level strings and odd values', () => {
  const arr = redactObject(['sk-abc123def456', { token: 't1' }, 42, null]);
  assert.deepEqual(arr, ['[REDACTED_KEY]', { token: '[REDACTED]' }, 42, null]);

  assert.equal(redactObject('mail me@a.co now'), 'mail [REDACTED_EMAIL] now');

  const weird = { fn: () => 1, u: undefined, nested: [{ secret: 's' }] };
  const out = redactObject(weird);
  assert.equal(out.nested[0].secret, '[REDACTED]');
  assert.equal(out.fn, weird.fn); // non-plain values pass through by reference
  assert.equal(out.u, undefined);
});

// ---------- buildBugReport ----------

test('buildBugReport produces a privacy-safe markdown report', () => {
  const r = buildBugReport({
    version: '0.2.138',
    userAgent: WIN_UA,
    provider: 'zai',
    model: 'glm-4.6',
    agentEngine: 'typesafe',
    logs: [
      '[BG] CHAT_MESSAGE "найди билеты" token=sk-secret123456',
      '[BG] callTypesafeAPI 200 in 1584ms',
      '[SidePanel] user@mail.example.com typed',
    ],
    note: 'Crashed on token=abc123def by me@example.com',
  });

  assert.ok(r.markdown.includes('0.2.138'));
  assert.ok(r.markdown.includes('Provider: zai'));
  assert.ok(r.markdown.includes('Model: glm-4.6'));
  assert.ok(r.markdown.includes('Agent engine: typesafe'));
  assert.ok(r.markdown.includes('Chrome 141 on Windows 10/11'));
  assert.ok(!r.markdown.includes('AppleWebKit')); // raw UA stays out
  assert.ok(!r.markdown.includes('sk-secret123456'));
  assert.ok(!r.markdown.includes('abc123def'));
  assert.ok(!r.markdown.includes('me@example.com'));
  assert.ok(!r.markdown.includes('user@mail.example.com'));
  assert.ok(r.markdown.includes('1584ms'));
  assert.ok(r.markdown.includes('найди билеты'));
  assert.ok(r.markdown.includes('[REDACTED]'));
});

test('buildBugReport returns a GitHub issue URL within safe length', () => {
  const r = buildBugReport({
    version: '0.2.138',
    userAgent: WIN_UA,
    provider: 'zai',
    model: 'glm-4.6',
    agentEngine: 'typesafe',
    logs: ['[BG] step one token=abc123def', '[BG] step two ok in 1584ms'],
    note: 'breaks on reload',
  });

  assert.ok(r.githubIssueUrl.startsWith('https://github.com/zaharenok/jevski/issues/new?title='));
  assert.ok(r.githubIssueUrl.includes('labels=bug'));
  assert.ok(r.githubIssueUrl.length <= 6500);

  const bodyMatch = r.githubIssueUrl.match(/&body=([^&]*)/);
  assert.ok(bodyMatch);
  const body = decodeURIComponent(bodyMatch[1]);
  assert.equal(body, r.markdown);
  assert.ok(body.includes('[REDACTED]'));
  assert.ok(!body.includes('abc123def'));
});

test('buildBugReport keeps only the last 80 log lines', () => {
  const logs = Array.from({ length: 200 }, (_, i) => '[BG] step line number ' + (i + 1));
  const r = buildBugReport({ version: '0.2.138', userAgent: WIN_UA, provider: 'zai', model: 'glm-4.6', logs });
  assert.ok(r.markdown.includes('### Logs (last 80 lines)'));
  assert.ok(r.markdown.includes('step line number 200'));
  assert.ok(r.markdown.includes('step line number 121'));
  assert.ok(!r.markdown.includes('step line number 119'));
});

test('buildBugReport caps the logs section at ~4000 chars', () => {
  const logs = Array.from({ length: 80 }, (_, i) => '[BG] ' + i + ' ' + 'y'.repeat(120));
  const r = buildBugReport({ version: '0.2.138', userAgent: WIN_UA, provider: 'zai', model: 'glm-4.6', logs });
  const m = r.markdown.match(/````text\n([\s\S]*)\n````/);
  assert.ok(m);
  assert.ok(m[1].length <= 4000);
  assert.ok(m[1].length > 0);
});

test('buildBugReport trims older log lines until the issue URL fits', () => {
  const logs = Array.from(
    { length: 80 },
    (_, i) => '[BG] Строка лога номер ' + (i + 1) + ', русский текст для проверки длины URL'
  );
  const r = buildBugReport({
    version: '0.2.138',
    userAgent: WIN_UA,
    provider: 'zai',
    model: 'glm-4.6',
    logs,
    note: 'Заметка: ' + 'б'.repeat(300),
  });
  assert.ok(r.githubIssueUrl.length <= 6500);
  assert.ok(r.githubIssueUrl.includes('labels=bug'));
  const body = decodeURIComponent(r.githubIssueUrl.match(/&body=([^&]*)/)[1]);
  assert.equal(body, r.markdown);
  assert.ok(body.includes('Строка лога номер'));
});

test('buildBugReport accepts logs as a single string', () => {
  const r = buildBugReport({ version: '0.2.138', logs: 'line1 sk-abc123def456\nline2 done' });
  assert.ok(r.markdown.includes('line1 [REDACTED_KEY]'));
  assert.ok(r.markdown.includes('line2 done'));
});

test('buildBugReport works with no optional input', () => {
  const r = buildBugReport({});
  assert.equal(r.markdown, '');
  assert.ok(r.githubIssueUrl.startsWith('https://github.com/zaharenok/jevski/issues/new?title='));
  assert.ok(r.githubIssueUrl.includes('labels=bug'));
  assert.ok(r.githubIssueUrl.length <= 6500);
});

test('userAgent is summarized, not echoed', () => {
  const mac =
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';
  const edge =
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36 Edg/120.0.2210.91';
  const r1 = buildBugReport({ version: '0.2.138', userAgent: mac, logs: [] });
  const r2 = buildBugReport({ version: '0.2.138', userAgent: edge, logs: [] });
  assert.ok(r1.markdown.includes('Chrome 126 on macOS 10.15.7'));
  assert.ok(r2.markdown.includes('Edge 120 on Windows 10/11'));
  assert.ok(!r1.markdown.includes('AppleWebKit'));
  assert.ok(!r2.markdown.includes('AppleWebKit'));
});
