'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { planDrawing, validatePlan } = require('../src/core/drawing-plan.js');

const board = { bounds: { x: 85, y: 120, width: 800, height: 600 }, boardKey: 'board-1' };

test('face then glasses keep all gesture points inside the working area', () => {
  const face = planDrawing('Нарисуй улыбающееся лицо', board);
  assert.equal(face.ok, true);
  assert.deepEqual(face.plan.steps.map(s => s.tool), ['ellipse', 'ellipse', 'ellipse', 'draw']);
  const glasses = planDrawing('Добавь круглые красные очки', { ...board, context: face.plan.nextContext });
  assert.equal(glasses.ok, true);
  assert.deepEqual(glasses.plan.steps.map(s => s.tool), ['ellipse', 'ellipse', 'line']);
  for (const step of glasses.plan.steps) assert.equal(step.color.name, 'red');
  for (const { plan } of [face, glasses]) {
    assert.equal(validatePlan(plan).ok, true);
    for (const { points } of plan.steps) {
      for (const { x, y } of points) assert.ok(x >= 85 && x < 885 && y >= 120 && y < 720);
    }
  }
});

test('glasses require a face on the same board', () => {
  const command = 'Добавь ему очки';
  assert.equal(planDrawing(command, board).ok, false);
  const context = planDrawing('Нарисуй лицо', board).plan.nextContext;
  assert.equal(planDrawing(command, { ...board, boardKey: 'other', context }).ok, false);
});
