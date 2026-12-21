'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
require('../src/core/jev-benchmark');
require('../src/core/drawing-plan');
require('../src/core/jev-goal');
const task = require('../src/core/jev-task');
const scene = require('../src/core/jev-scene');

test('all 50 benchmark prompts retain their own acceptance test and require evidence',()=>{
  const md = fs.readFileSync(path.join(__dirname,'../docs/benchmark/browser-benchmark.md'),'utf8');
  const rows = md.split('\n').filter(line=>/^\| \[[ xX]\] \| \d+ /.test(line));
  assert.equal(rows.length,50);
  assert.equal(globalThis.JevBenchmark.length,rows.length);
  for (const row of rows) {
    const [,,id,goal,,check] = row.split('|').map(s=>s.trim());
    const spec = task.brief(goal+'.');
    assert.equal(spec.benchmark,Number(id));
    assert.deepEqual(spec.acceptance,[check]);
    assert.equal(task.questions(spec).check0.instructions.goal,check);
    const met={choice:'MET'};
    assert.equal(task.grade(spec,{observed:false},{outcome:met,check0:met}).status,'UNKNOWN');
    assert.equal(task.grade(spec,{observed:true},{outcome:met,check0:{choice:'PARTIAL'}}).status,'PARTIAL');
  }
});
test('arbitrary strict tasks preserve literal constraints, discard invented constraints and choices',()=>{
  const spec = task.brief('Строго 12 строк по 5 столбцов',{constraints:['12 строк','10 столбцов'],choices:['sort descending'],acceptance:['12 rows','5 columns']});
  assert.deepEqual(spec.constraints,['12 строк']);
  assert.deepEqual(spec.choices,[]);
  assert.equal(spec.benchmark,null);
  assert.equal(task.grade(spec,{observed:true},{outcome:{choice:'MET'},check0:{choice:'MET'}}).status,'UNKNOWN');
});
test('a short extraction cannot pass on judge confidence alone',()=>{
  const t = task.brief('Собери заголовки, даты и ссылки десяти статей');
  const evidence = task.extraction(t,{items:Array(10).fill({url:'same'})});
  assert.equal(evidence.unique,1);
  assert.equal(task.grade(t,evidence,{outcome:{choice:'MET'},check0:{choice:'MET'}}).status,'PARTIAL');
});
test('guidance, shopping and reading must not be interpreted as drawings',()=>{
  for (const input of ['Научи меня рисовать прямоугольник','Обведи кнопку Submit','Добавь одну чёрную футболку размера M в корзину','Найди лицо на фото','Как нарисовать лицо?']) assert.equal(scene.parse(input),null,input);
  assert.equal(scene.parse('Добавь лицу очки').kind,'glasses');
  assert.equal(scene.parse('Открой excalidraw.com и нарисуй улыбающееся лицо').kind,'face');
  assert.equal(scene.parse('Нарисуй лицо кота').kind,'scene');
  assert.equal(scene.parse('Нарисуй лицо в очках').kind,'scene');
  assert.equal(scene.parse('Нарисуй строго красное овальное лицо слева, грустное').kind,'face');
  assert.equal(scene.primitive('Нарисуй зелёный круг').steps[0].color,'#2f9e44');
  assert.equal(scene.parse('Нарисуй лицо и ракету').kind,'scene');
  assert.equal(scene.parse('Нарисуй ракету над морем').kind,'scene');
  assert.equal(task.control('Установи ползунок на 73').value,73);
  assert.equal(task.control('Не устанавливай ползунок на 73'),null);
});
const bounds = {x:90,y:120,width:910,height:440};
const box = {tool:'rectangle',label:'Корпус',points:[[10,10],[90,90]],color:'#1971c2'};
test('normalized scenes preserve aspect ratio and use local CSS coordinates',()=>{
  const {plan} = scene.compile({steps:[box,{...box,tool:'draw',points:[[0,0],[20,20],[50,15],[100,100]]}]},bounds,'board');
  const [a,b]=plan.steps[0].points;
  assert.ok(Math.abs((b.x-a.x)-(b.y-a.y))<1e-6);
  assert.ok(a.x>bounds.x && a.y>bounds.y && b.y<bounds.y+bounds.height);
  assert.equal(plan.boardKey,'board');
  assert.equal(scene.compile(scene.primitive('Нарисуй синий треугольник'),bounds,'board').plan.steps[0].color.hex,'#1971c2');
});
test('invalid actions, geometry and budgets reject the entire scene before execution',()=>{
  for (const patch of [{tool:'click'},{points:[[10,10],[101,10]]},{points:[[0,0],[NaN,10]]},{url:'https://example.org'},{points:[[5,5],[5,5]]},{color:'url(x)'},{tool:'draw'}]) {
    assert.equal(scene.compile({steps:[box,{...box,...patch}]},bounds,'b').ok,false);
  }
  assert.equal(scene.compile({steps:Array(17).fill(box)},bounds,'b').ok,false);
  assert.equal(scene.compile({steps:[box],code:'click()'},bounds,'b').ok,false);
});
