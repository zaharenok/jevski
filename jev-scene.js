// Model output is geometry only. It never supplies browser actions or absolute screen coordinates.
(function(root) {
  const tools = ['line','rectangle','ellipse','draw'];
  function parse(text) {
    const rawText = String(text || '').trim();
    const g = rawText.toLowerCase().replace(/ё/g,'е');
    if (!g || root.JevTask.brief(g).guide || /(?:^|\s)(не рисуй|не нарисуй|не добавляй|как нарисовать|how to draw|do not draw|don't draw)|подсказкам игры/.test(g)) return null;
    const followup = /^(?:добавь|надень|дорисуй) (?:к )?(?:этому )?лицу .*очк/.test(g);
    const template = root.JevDrawingPlan.parseCommand(followup ? g.replace('лицу','ему') : rawText);
    if (template) template.rawText = rawText;
    const draw = /(?:^|[\s,.!?])(?:нарису|нарисова|изобраз|начерти|рисуй|дорису|надень|добавь|add glasses|исполни рисунок|draw\b|sketch\b|paint\b|illustrate\b)/i.test(g);
    if (!draw && !/^(?:лицо|смайлик|очки|face|glasses)[.! ]*$/.test(g)) return null;
    const subject = g.replace(/^.*?(?:нарисуй|нарисовать|изобрази|начерти|draw\b|sketch\b)\s+/,'');
    // Reserve the fixed renderer for instructions it can fully express.
    const simple = subject.split(/[^а-яa-z0-9]+/).filter(Boolean).every(word =>
      /^(?:в|на|по|с|ему|лицу|к|этому|добавь|дорисуй|надень|строго|без|excalidraw|com|a|an|the|on|in|add|no|without|strictly|face|smiley|smiling|sad|square|oval|round|circle|glasses|bridge|rectangular|left|right|center|top|bottom|small|large|big)$/.test(word) ||
      /^(?:лицо$|смайл|мордоч|улыб|грустн|печальн|овал|квадрат|кругл|прямоугольн|больш|маленьк|крупн|небольш|центр|слева|справа|сверху|снизу|верхн|нижн|левом|правом|углу|холсте|очки$|перемыч|мостик)/.test(word) ||
      root.JevDrawingPlan.COLORS.some(c=>c.exact.includes(word)||c.stems.some(stem=>word.startsWith(stem))));
    if (template && simple && !(template.kind==='face' && /очк|glasses/.test(subject))) return template;
    if (!draw || /добавь (?:в |товар|одну|ссылк|запись|строк)|(?:в корзину|в избранное)/.test(g)) return null;
    return {kind:'scene',rawText};
  }
  const prompt = 'Plan any requested drawing as JSON only {"steps":[{"label":"roof","tool":"draw","color":"#1971c2","points":[[12,50],[30,22],[48,50],[12,50]]}]}. Square coordinates 0..100, y down. No other keys. Use 1-16 strokes, <=512 points total. line, rectangle and ellipse use exactly two corners/endpoints. draw uses 4-128 points as a continuous polyline, close outlines by repeating the first point. Use hex RGB. No text, fill or external actions. Honor all explicit counts, colors, positions, proportions. Compose all subjects with padding. Vary only unspecified design details. If impossible output {"steps":[]}.';
  function primitive(raw) {
    const g = raw.toLowerCase().replace(/ё/g,'е').trim().replace(/[.!?]+$/,'');
    const m = g.match(/^(?:нарисуй|начерти|draw)\s+(?:(?:a|an)\s+)?(?:(красн\S*|син\S*|зелен\S*|ч[её]рн\S*|red|blue|green|black)\s+)?(круг|овал|квадрат|прямоугольник|линию|треугольник|circle|oval|square|rectangle|line|triangle)$/i);
    if (!m) return null;
    const label=m[2], tool=/круг|овал|circle|oval/.test(label)?'ellipse':/квадрат|прямоугольник|square|rectangle/.test(label)?'rectangle':/треугольник|triangle/.test(label)?'draw':'line';
    const color = root.JevDrawingPlan.parseCommand('лицо '+(m[1]||'')).color.hex;
    const points = tool==='draw'?[[15,80],[50,15],[85,80],[15,80]]:/овал|oval|rectangle|прямоугольник/.test(label)?[[10,25],[90,75]]:[[15,15],[85,85]];
    return {steps:[{tool,label,color,points}]};
  }
  function compile(scene,bounds,boardKey) {
    const bad = {ok:false,code:'invalid_scene',error:'План рисунка не прошёл проверку геометрии.'};
    const b = root.JevDrawingPlan.normalizeBounds(bounds);
    if (!b || !scene || Object.keys(scene).some(k=>k!=='steps') || !Array.isArray(scene?.steps) || !scene.steps.length || scene.steps.length>16) return bad;
    const side = Math.min(b.width,b.height)*0.88;
    const steps=[];
    for (const s of scene.steps) {
      if (!tools.includes(s?.tool) || !Array.isArray(s.points) || s.points.length>128 ||
          typeof s.color!=='string' || !/^#[0-9a-f]{6}$/i.test(s.color) ||
          typeof s.label!=='string' || !s.label.trim() || s.label.length>80 || /[<>\x00-\x1f]/.test(s.label) ||
          Object.keys(s).some(k=>!['label','tool','color','points'].includes(k))) return bad;
      const points=[];
      for (const p of s.points) {
        if (!Array.isArray(p) || p.length!==2 || !p.every(n=>Number.isFinite(n) && n>=0 && n<=100)) return bad;
        points.push({x:b.x+b.width/2+(p[0]-50)*side/100,y:b.y+b.height/2+(p[1]-50)*side/100});
      }
      const dx = Math.max(...points.map(p=>p.x))-Math.min(...points.map(p=>p.x));
      const dy = Math.max(...points.map(p=>p.y))-Math.min(...points.map(p=>p.y));
      if (Math.max(dx,dy)<2 || (['ellipse','rectangle'].includes(s.tool) && Math.min(dx,dy)<2)) return bad;
      const hex = s.color.toLowerCase();
      steps.push({id:'stroke-'+(steps.length+1),role:'scene',kind:'gesture',label:s.label,tool:s.tool,points,
        color:{hex,name:root.JevDrawingPlan.COLORS.find(c=>c.hex===hex)?.name || hex,explicit:true},
        durationMs:s.tool==='draw'?Math.min(1800,400+points.length*25):380});
    }
    const plan={steps,bounds:b,boardKey,summary:steps.map(s=>s.label).join(', '),nextContext:{boardKey,bounds:b},reanchored:false};
    return root.JevDrawingPlan.validatePlan(plan).ok ? {ok:true,plan} : bad;
  }
  root.JevScene={parse,compile,primitive,prompt};
  if(typeof module!=='undefined') module.exports=root.JevScene;
})(globalThis);
