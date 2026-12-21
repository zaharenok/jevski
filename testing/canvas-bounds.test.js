const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');

test('Excalidraw input layer is the drawing surface, not a blocking panel', () => {
  const script = fs.readFileSync(require.resolve('../src/core/jev-snapshot.js'), 'utf8');
  const start = script.indexOf('function __jevIntersectRects');
  const end = script.indexOf('  // Fractions of the unobscured', start);
  assert.ok(start > 0 && end > start);
  const layer = pointerEvents => ({
    tagName: 'CANVAS', pointerEvents, position: 'absolute', textContent: 'Drawing canvas',
    getBoundingClientRect: () => ({ left: 0, top: 0, right: 800, bottom: 600, width: 800, height: 600 })
  });
  const canvas = [layer('none'), layer('auto')];
  const elements = [...canvas];
  const probe = vm.runInNewContext('let __jevBoundsCache; ' + script.slice(start, end) + '; __jevCanvasBounds', {
    innerWidth: 800, innerHeight: 600, getComputedStyle: el => el,
    document: { querySelectorAll: selector => selector === 'body *' ? elements : canvas }
  });
  assert.equal(probe().working.width, 800);
  elements.push({ ...layer('auto'), tagName: 'DIALOG', textContent: 'Blocking dialog' });
  assert.equal(probe({ refresh: true }).working, null);
});
