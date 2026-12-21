const test = require('node:test');
const assert = require('node:assert/strict');
const drawing = require('../src/core/drawing-plan.js');
const goal = require('../src/core/jev-goal.js');

test('strict face keeps requested shape, color, size, anchor and expression', () => {
  const input = drawing.parseCommand('Нарисуй большое красное овальное лицо слева, грустное');
  const task = goal.complete(input,'OPEN',{color:'green',shape:'square',scale:0.1});
  assert.equal(task.brief.mode,'STRICT');
  assert.equal(task.scale,1.12);
  assert.equal(task.expression,'sad');
  const {plan} = drawing.planDrawing(task,{bounds:{x:0,y:0,width:900,height:640},boardKey:'a'});
  const rect = plan.nextContext.faceBounds;
  assert.ok(rect.width < rect.height && rect.x+rect.width/2 < 450);
  assert.ok(plan.steps.every(step=>step.color.name==='red'));
  assert.equal(plan.steps[3].id,'frown');
});

test('short prompt varies even if the LLM repeats, strict policy has no randomness',()=>{
  const parsed = drawing.parseCommand('Нарисуй лицо');
  const proposal = {shape:'square',color:'red'};
  const a = goal.complete(parsed,'OPEN',proposal);
  const b = goal.complete(parsed,'OPEN',proposal,a.brief.picks);
  assert.notDeepEqual(a.brief.picks,b.brief.picks);
  assert.equal(drawing.planDrawing(a,{bounds:{x:0,y:0,width:640,height:640},boardKey:'a'}).plan.steps[0].tool,'rectangle');
  assert.deepEqual(goal.complete(parsed,'STRICT',proposal).brief.picks,{});
  assert.equal(goal.complete(parsed,'OPEN',{color:'javascript:'},null,()=>0).color.name,'blue');
});

test('explicit glasses and conflicting instructions',()=>{
  const task = goal.complete(drawing.parseCommand('Добавь круглые красные очки без перемычки'),'OPEN',{shape:'rect'});
  assert.equal(task.frameShape,'round');
  assert.equal(task.bridge,false);
  for(const text of ['круглое квадратное лицо','лицо без глаз','не рисуй лицо','красное синее лицо']) {
    assert.ok(drawing.parseCommand(text).conflict,text);
  }
});

test('whole-task threshold requires all parts, observations and a separate overall verdict',()=>{
  const steps = [{id:'head',verification:'verified',executed:true}];
  const met = {choice:'MET'};
  assert.equal(goal.assessment(steps,{part0:met,outcome:met}).status,'MET');
  assert.equal(goal.assessment(steps,{part0:met}).status,'UNKNOWN');
  assert.equal(goal.assessment(steps,{part0:{choice:'PARTIAL'},outcome:met}).status,'PARTIAL');
  assert.equal(goal.assessment(steps,{outcome:met}).status,'UNKNOWN');
  steps[0].verification='human_review';
  assert.equal(goal.assessment(steps,{part0:met,outcome:met}).status,'UNKNOWN');
});

test('intermediate stage can advance before outcome, final stage needs both',()=>{
  const partial={subtask:'open result',stage:'MET',outcome:'PARTIAL'};
  assert.equal(goal.canFinish(partial,false),true);
  assert.equal(goal.canFinish(partial,true),false);
  assert.equal(goal.canFinish({...partial,stage:'UNKNOWN',outcome:'MET'},true),false);
  assert.equal(goal.canFinish({...partial,outcome:'MET'},true),true);
  assert.equal(goal.canFinish({outcome:'UNKNOWN'},true),false);
});
