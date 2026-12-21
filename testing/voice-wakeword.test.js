const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

// voice.js is a browser IIFE that publishes window.JevVoice. At load time it
// touches no browser APIs (everything else sits inside functions), so it can
// be evaluated in a bare vm sandbox with a stub window.
const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'voice.js'), 'utf8');
const sandbox = { window: {} };
vm.runInNewContext(src, sandbox, { filename: 'voice.js' });
const { stripWakeWord } = sandbox.window.JevVoice;

test('JevVoice still exposes the session API and now stripWakeWord', () => {
  for (const name of ['start', 'stop', 'get', 'isActive', 'stripWakeWord']) {
    assert.equal(typeof sandbox.window.JevVoice[name], 'function', name);
  }
});

test('russian: wake prefix stripped, clean command returned', () => {
  assert.equal(stripWakeWord('джевски открой ютуб'), 'открой ютуб');
  assert.equal(stripWakeWord('джевски, открой YouTube'), 'открой YouTube');
  assert.equal(stripWakeWord('Джевски: найди билеты на поезд'), 'найди билеты на поезд');
  assert.equal(stripWakeWord('Джевски! остановись'), 'остановись');
  assert.equal(stripWakeWord('джевски - включи музыку'), 'включи музыку');
});

test('russian: any case of the wake word matches', () => {
  assert.equal(stripWakeWord('ДЖЕВСКИ ВКЛЮЧИ СВЕТ'), 'ВКЛЮЧИ СВЕТ');
  assert.equal(stripWakeWord('Джевски Открой Почту'), 'Открой Почту');
  assert.equal(stripWakeWord('ДжЕвСкИ, привет'), 'привет');
});

test('english: wake prefix stripped, clean command returned', () => {
  assert.equal(stripWakeWord('jevski open youtube'), 'open youtube');
  assert.equal(stripWakeWord('Jevski: open settings'), 'open settings');
  assert.equal(stripWakeWord('JEVSKI STOP'), 'STOP');
  assert.equal(stripWakeWord('Jevski, go to github.com'), 'go to github.com');
});

test('punctuation and quotes around the prefix are handled', () => {
  assert.equal(stripWakeWord('"jevski, hello"'), 'hello"');
  assert.equal(stripWakeWord('«джевски, привет»'), 'привет»');
  assert.equal(stripWakeWord('  jevski   scroll down  '), 'scroll down');
});

test('phrases without the wake word are ignored (null)', () => {
  assert.equal(stripWakeWord('открой ютуб'), null);
  assert.equal(stripWakeWord('hello world'), null);
  assert.equal(stripWakeWord('напомни купить хлеб'), null);
});

test('wake word only counts at the start of the phrase', () => {
  assert.equal(stripWakeWord('скажи джевски привет'), null);
  assert.equal(stripWakeWord('кто такой jevski'), null);
});

test('a bare wake word with no command is ignored (null)', () => {
  assert.equal(stripWakeWord('джевски'), null);
  assert.equal(stripWakeWord('Jevski!'), null);
  assert.equal(stripWakeWord('джевски???'), null);
});

test('no boundary after the prefix → not a wake phrase', () => {
  // "джевскиоткрой" is one unknown token, not prefix + command
  assert.equal(stripWakeWord('джевскиоткрой'), null);
  assert.equal(stripWakeWord('jevskiopen'), null);
});

test('empty and non-string input is ignored (null)', () => {
  assert.equal(stripWakeWord(''), null);
  assert.equal(stripWakeWord('   '), null);
  assert.equal(stripWakeWord(null), null);
  assert.equal(stripWakeWord(undefined), null);
  assert.equal(stripWakeWord(42), null);
});

test('clean commands survive multi-word payloads intact', () => {
  assert.equal(
    stripWakeWord('Джевски, найди на how2austria статьи про австрийские авиалинии'),
    'найди на how2austria статьи про австрийские авиалинии'
  );
  assert.equal(
    stripWakeWord('jevski open https://example.com and take a screenshot'),
    'open https://example.com and take a screenshot'
  );
});
