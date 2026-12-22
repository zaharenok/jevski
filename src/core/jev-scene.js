// Model output is geometry only. It never supplies browser actions or absolute screen coordinates.
(function(root) {
  const tools = ['line','rectangle','ellipse','draw'];
  function parse(text) {
    const rawText = String(text || '').trim();
    const g = rawText.toLowerCase().replace(/ё/g,'е');
    if (!g || root.JevTask.brief(g).guide || /(?:^|\s)(не рисуй|не нарисуй|не добавляй|как нарисовать|how to draw|do not draw|don't draw)|подсказкам игры/.test(g)) return null;
    // Board-TEXT tasks («напиши текстом …», «добавь текст …») belong to the
    // board-text flow — a scene cannot contain text (its prompt forbids it).
    if (/(?:напиши|надпиши|впиши|напечатай|добавь)\s+текст/i.test(g) || /напиши\s+текстом/i.test(g)) return null;
    const followup = /^(?:добавь|надень|дорисуй) (?:к )?(?:этому )?лицу .*очк/.test(g);
    const template = root.JevDrawingPlan.parseCommand(followup ? g.replace('лицу','ему') : rawText);
    if (template) template.rawText = rawText;
    // нари[су] covers нарисуй/нарисовать AND the dropped-letter typo «нариуй»
    // (н-а-р-и-у-й) — but not нарицательный/наричать (ц/ч are not intents).
    const draw = /(?:^|[\s,.!?])(?:нари[су]|изобраз|начерти|рисуй|дорису|надень|добавь|add glasses|исполни рисунок|draw\b|sketch\b|paint\b|illustrate\b)/i.test(g);
    if (!draw && !hasClearIntent(g) && !/^(?:лицо|смайлик|очки|face|glasses)[.! ]*$/.test(g)) return null;
    const subject = g.replace(/^.*?(?:нарисуй|нарисовать|изобрази|начерти|draw\b|sketch\b)\s+/,'');
    // Reserve the fixed renderer for instructions it can fully express.
    const simple = subject.split(/[^а-яa-z0-9]+/).filter(Boolean).every(word =>
      /^(?:в|на|по|с|ему|лицу|к|этому|добавь|дорисуй|надень|строго|без|excalidraw|com|a|an|the|on|in|add|no|without|strictly|face|smiley|smiling|sad|square|oval|round|circle|glasses|bridge|rectangular|left|right|center|top|bottom|small|large|big)$/.test(word) ||
      /^(?:лицо$|смайл|мордоч|улыб|грустн|печальн|овал|квадрат|кругл|прямоугольн|больш|маленьк|крупн|небольш|центр|слева|справа|сверху|снизу|верхн|нижн|левом|правом|углу|холсте|очки$|перемыч|мостик)/.test(word) ||
      root.JevDrawingPlan.COLORS.some(c=>c.exact.includes(word)||c.stems.some(stem=>word.startsWith(stem))));
    if (template && simple && !(template.kind==='face' && /очк|glasses/.test(subject))) return template;
    if (!draw) {
      // «удали рисунок» / «очисти холст» without a draw verb: a board-clear
      // task — but only with a drawing-ish object (never «удали строку»).
      if (hasClearIntent(g)) return {kind:'clear',rawText};
      return null;
    }
    if (/добавь (?:в |товар|одну|ссылк|запись|строк)|(?:в корзину|в избранное)/.test(g)) return null;
    // Strip the navigation clause, then the clear clause; a detected clear
    // intent rides to the executor as clearBoard (board wiped before strokes).
    let task = stripNavClause(rawText).trim() || rawText;
    const clearBoard = hasClearIntent(task);
    if (clearBoard) task = stripClearClauses(task) || task;
    return clearBoard ? {kind:'scene',rawText:task,clearBoard:true} : {kind:'scene',rawText:task};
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
  // Composite goal «открой excalidraw и нарисуй деревцо»: the scene task is
  // the part AFTER the navigation clause — the model must never see "open
  // excalidraw" as drawing content. The site token must look like a place
  // (board name / domain) unless a real connector follows.
  function stripNavClause(text) {
    const m = String(text || '').match(/^(?:открой|открыть|зайди|зайти|перейди|перейти|open|go\s+to|visit)\s+(?:на\s+)?([^\s,;!?]+)(?:\s*,\s*|\s+и\s+потом\s+|\s+и\s+|\s+затем\s+|\s+потом\s+|\s+)?/i);
    if (!m) return text;
    const token = m[1] || '';
    const looksPlace = /excalidraw|jspaint|paint|canvas|tldraw|whiteboard|доск|холст/i.test(token) || /\.[a-z]{2,}$/i.test(token);
    const hadConnector = !!(m[2] && /\S/.test(m[2]));
    return (looksPlace || hadConnector) ? text.slice(m[0].length) : text;
  }
  // Clear-the-board intent inside a drawing task («удали рисунок и нарисуй
  // цветок»). The object must be drawing-ish so «удали строку» in a sheet
  // never hijacks the flow; negated forms («не удали») never count.
  const CLEAR_VERB = '(?:удали|удалить|очисти|очистить|сотри|стереть|erase|clear|wipe)';
  const CLEAR_OBJ = '(?:вс[её]|рисун[а-яё]*|доск[а-яё]*|холст[а-яё]*|надпис[а-яё]*|набросо[а-яё]*|sketch|drawing|canvas|board|everything|all|it|это|их)';
  function hasClearIntent(text) {
    const t = String(text || '');
    if (new RegExp('(?:не|not)\\s+' + CLEAR_VERB, 'i').test(t)) return false;
    return new RegExp('(?:^|[^а-яё])' + CLEAR_VERB + '\\s+' + CLEAR_OBJ, 'i').test(t);
  }
  function stripClearClauses(text) {
    return String(text || '')
      .replace(new RegExp('^' + CLEAR_VERB + '\\s+' + CLEAR_OBJ + '[а-яёa-z]*\\s*(?:,\\s*)?(?:и\\s+потом\\s+|и\\s+|затем\\s+|потом\\s+)?', 'i'), '')
      .replace(new RegExp('[,\\s]*(?:и\\s+потом\\s+|и\\s+|затем\\s+|потом\\s+)?' + CLEAR_VERB + '\\s+' + CLEAR_OBJ + '[а-яёa-z]*\\s*[.!?]*\\s*$', 'i'), '')
      .trim();
  }
  // Repairs common model deviations so a slightly-off scene still renders
  // instead of dying in clarify: nested wrappers, tool synonyms, named colors,
  // {x,y} points, wrong stroke arity, over-limit counts. Returns a clean
  // {steps:[…]} scene or null.
  function coerce(raw) {
    let steps = null;
    if (raw && typeof raw === 'object') {
      if (Array.isArray(raw.steps)) steps = raw.steps;
      else if (Array.isArray(raw.scene && raw.scene.steps)) steps = raw.scene.steps;
      else if (Array.isArray(raw.drawing && raw.drawing.steps)) steps = raw.drawing.steps;
      else if (Array.isArray(raw.plan && raw.plan.steps)) steps = raw.plan.steps;
    }
    if (!steps) return null;
    const toolMap = { draw:'draw', polyline:'draw', path:'draw', pencil:'draw', pen:'draw', curve:'draw', freehand:'draw',
      circle:'ellipse', oval:'ellipse', ellipse:'ellipse', rect:'rectangle', box:'rectangle', square:'rectangle',
      rectangle:'rectangle', line:'line', stroke:'line' };
    const colorOf = v => {
      if (typeof v !== 'string') return null;
      const s = v.trim().toLowerCase();
      let m = s.match(/^#([0-9a-f]{6})$/);
      if (m) return '#' + m[1];
      m = s.match(/^#([0-9a-f]{3})$/);
      if (m) return '#' + m[1].split('').map(ch => ch + ch).join('');
      const word = s.replace(/[^a-zа-яё]/gi, '');
      const c = root.JevDrawingPlan.COLORS.find(c => c.exact.includes(word) || c.stems.some(st => word.startsWith(st)));
      return c ? c.hex : null;
    };
    const clampPoint = p => {
      let x, y;
      if (Array.isArray(p) && p.length === 2) { x = p[0]; y = p[1]; }
      else if (p && typeof p === 'object') { x = p.x; y = p.y; }
      if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
      // Square coordinates are 0..100 — clamp outliers from an overeager model.
      return [Math.min(100, Math.max(0, Math.round(x * 10) / 10)), Math.min(100, Math.max(0, Math.round(y * 10) / 10))];
    };
    const out = [];
    let total = 0;
    for (const s of steps.slice(0, 16)) {
      if (!s || typeof s !== 'object') continue;
      let tool = toolMap[String(s.tool || s.type || '').toLowerCase()] || null;
      let pts = Array.isArray(s.points) ? s.points.map(clampPoint).filter(Boolean) : [];
      if (!tool || !pts.length) continue;
      if (tool === 'ellipse' || tool === 'rectangle') {
        if (pts.length === 1) {
          // a lone center point → a small shape around it, not a drop
          const [cx, cy] = pts[0];
          pts = [[Math.max(0, cx - 8), Math.max(0, cy - 8)], [Math.min(100, cx + 8), Math.min(100, cy + 8)]];
        } else {
          const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
          pts = [[Math.min(...xs), Math.min(...ys)], [Math.max(...xs), Math.max(...ys)]];
        }
      } else if (tool === 'line') {
        if (pts.length < 2) continue;
        pts = [pts[0], pts[pts.length - 1]];
      } else if (pts.length < 4) { // 'draw' needs a polyline — 2-3 points are a line
        tool = 'line'; pts = [pts[0], pts[pts.length - 1]];
      }
      // points budget: a stroke that cannot fit its minimum arity is dropped
      const minPts = tool === 'draw' ? 4 : 2;
      if (total + pts.length > 512) pts = pts.slice(0, 512 - total);
      if (pts.length < minPts) continue;
      total += pts.length;
      let label = String(s.label || '').replace(/[<>\x00-\x1f]/g, '').trim().slice(0, 80) || tool;
      const color = colorOf(s.color) || '#1e1e1e';
      out.push({ tool, label, color, points: pts });
    }
    return out.length ? { steps: out } : null;
  }
  root.JevScene={parse,compile,primitive,prompt,coerce};
  if(typeof module!=='undefined') module.exports=root.JevScene;
})(globalThis);
