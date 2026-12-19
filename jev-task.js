// Common contract for the DOM loop, answer, extraction and drawing adapters.
(function(root) {
  function normalize(s) {
    return String(s || '').toLowerCase().replace(/ё/g,'е').replace(/\s+/g,' ').replace(/[.!?]+$/,'').trim();
  }
  function brief(goal, analysis = {}) {
    const text = normalize(goal);
    const benchmark = root.JevBenchmark?.find(([,title])=>normalize(title) === text);
    const strict = /строго|точно по|без фантазии|дословно|exactly|strictly|verbatim/.test(text);
    const guide = /научи|(?:объясни|подскажи|покажи)[, ]+как|покажи стрелкой|обведи кнопку|teach me|show me how|guide me/.test(text);
    const strings = values => Array.isArray(values) ? values.filter(v=>typeof v==='string' && v.trim()).slice(0,12).map(v=>v.slice(0,240)) : [];
    const constraints = strings(analysis?.constraints).filter(v=>String(goal).includes(v));
    const checks = strings(analysis?.acceptance);
    if (benchmark) checks.unshift(benchmark[2]);
    return {
      goal, benchmark:benchmark?.[0] || null, strict, guide, constraints,
      choices: strict || guide ? [] : strings(analysis?.choices),
      acceptance: checks.length ? [...new Set(checks)] : [goal],
      stages: strings(analysis?.subtasks)
    };
  }
  function grade(task, evidence, answers) {
    const parts = task.acceptance.map((criterion,i)=>({
      criterion, status:root.JevGoal.verdict(answers?.['check'+i])
    }));
    const whole = root.JevGoal.verdict(answers?.outcome);
    const status = evidence.failed || whole==='PARTIAL' || parts.some(p=>p.status==='PARTIAL') ? 'PARTIAL'
      : evidence.observed && whole==='MET' && parts.every(p=>p.status==='MET') ? 'MET' : 'UNKNOWN';
    return {status,parts};
  }
  function questions(task) {
    return Object.fromEntries(task.acceptance.map((check,i)=>['check'+i,root.JevGoal.review(check)]));
  }
  function extraction(task, out) {
    const rows = Array.isArray(out?.items) ? out.items : [];
    const requested = task.benchmark === 28 ? 10 : Number(String(task.goal).match(/(?:собери|извлеки|extract|collect)\s+(\d{1,4})\b/i)?.[1] || 0);
    const unique = new Set(rows.map(r=>String(r?.url || r?.href || r?.link || JSON.stringify(r)))).size;
    return {observed:rows.length>0, failed:!rows.length || unique < requested, requested, returned:rows.length, unique,
      fields: Object.keys(rows[0] || {}).slice(0,20), truncated:!!out?.truncated};
  }
  function control(goal) {
    const g = normalize(goal);
    const range = g.match(/^(?:установи(?:ть)?|поставь|передвинь|set) (?:ползунок|слайдер|(?:the )?slider) (?:на |в |to )?(-?\d+(?:[.,]\d+)?)$/);
    if (range) return {kind:'range',value:Number(range[1].replace(',','.'))};
    if (!brief(goal).guide) return null;
    const teach = /научи|объясни|подскажи|покажи как|teach me|show me how|guide me/.test(g);
    const rectangle = /прямоугольник|rectangle/.test(g);
    const cues = rectangle ? ['прямоугольник','rectangle'] : /толщин|stroke width/.test(g)
      ? ['толщина линии','stroke width','толщина обводки'] :
      [g.replace(/^(?:обведи|покажи стрелкой)\s+(?:кнопку\s+)?/,'').replace(/[«»"]/g,'')];
    return {kind:'hint',cues,teach,rectangle,arrow:teach || /стрелк/.test(g)};
  }
  root.JevTask = {brief,grade,questions,extraction,control};
  if(typeof module!=='undefined') module.exports = root.JevTask;
})(globalThis);
