/**
 * Jevski — Drawing plan (P0.2)
 * Pure, deterministic plan builder for the restricted drawing vocabulary:
 * a smiling/sad face (head, two eyes, mouth arc) and glasses (two frames +
 * bridge) on an existing face. No browser APIs: unit-testable in Node and
 * loaded in the service worker via importScripts.
 *
 * Coordinates in plan steps are CSS pixels in the viewport, matching the
 * shared gesture executor contract:
 *   executeAction({ kind: 'gesture', points: [{x, y}], durationMs })
 * Context stores eyes relative to the canvas work area, so a canvas move or
 * resize re-anchors them to the new bounds instead of drawing stale glasses.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.JevDrawingPlan = api;
})(typeof globalThis !== 'undefined' ? globalThis : (typeof self !== 'undefined' ? self : this), function () {
  'use strict';

  const LIMITS = Object.freeze({
    maxSteps: 16,
    maxPointsPerStroke: 128,
    minFreehandPoints: 4,
    maxTotalPoints: 512,
    maxGestureDurationMs: 10000,
    maxPlanDurationMs: 30000,
    minBoundsPx: 40,
    maxBoundsPx: 100000,
    safeMarginFraction: 0.06
  });

  const TOOLS = Object.freeze(['draw', 'ellipse', 'rectangle', 'line']);

  const COLORS = Object.freeze([
    { name: 'red', hex: '#e03131', stems: ['красн'], exact: ['red'] },
    { name: 'blue', hex: '#1971c2', stems: ['син'], exact: ['blue'] },
    { name: 'green', hex: '#2f9e44', stems: ['зелен'], exact: ['green'] },
    { name: 'yellow', hex: '#ffd43b', stems: ['желт'], exact: ['yellow'] },
    { name: 'orange', hex: '#f08c00', stems: ['оранжев'], exact: ['orange'] },
    { name: 'purple', hex: '#9c36b5', stems: ['фиолетов', 'сиренев'], exact: ['purple', 'violet'] },
    { name: 'gray', hex: '#868e96', stems: ['сер'], exact: ['gray', 'grey'] },
    { name: 'white', hex: '#ffffff', stems: ['бел'], exact: ['white'] },
    { name: 'black', hex: '#1e1e1e', stems: ['черн'], exact: ['black'] }
  ]);

  const DEFAULT_COLOR = Object.freeze({ name: 'black', hex: '#1e1e1e', explicit: false });

  function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }
  function round2(v) { return Math.round(v * 100) / 100; }
  function fail(code, error) { return { ok: false, code, error }; }

  function normalizeBounds(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const x = Number(raw.x);
    const y = Number(raw.y);
    const width = Number(raw.width !== undefined ? raw.width : raw.w);
    const height = Number(raw.height !== undefined ? raw.height : raw.h);
    if (![x, y, width, height].every(Number.isFinite)) return null;
    if (width < LIMITS.minBoundsPx || height < LIMITS.minBoundsPx) return null;
    if (width > LIMITS.maxBoundsPx || height > LIMITS.maxBoundsPx) return null;
    return { x, y, width, height };
  }

  function sameBounds(a, b, tolerance = 0.75) {
    if (!a || !b) return false;
    return Math.abs(a.x - b.x) <= tolerance &&
      Math.abs(a.y - b.y) <= tolerance &&
      Math.abs(a.width - b.width) <= tolerance &&
      Math.abs(a.height - b.height) <= tolerance;
  }

  function tokensOf(text) {
    return String(text || '')
      .toLowerCase()
      .replace(/ё/g, 'е')
      .replace(/[^a-zа-я0-9]+/gi, ' ')
      .trim()
      .split(/\s+/)
      .filter(Boolean);
  }

  function hasStem(tokens, stems, exact) {
    return tokens.some(t => stems.some(s => t.startsWith(s)) || (exact && exact.includes(t)));
  }

  function colorFromTokens(tokens) {
    for (const c of COLORS) {
      if (hasStem(tokens, c.stems, c.exact)) {
        return { name: c.name, hex: c.hex, explicit: true };
      }
    }
    return { ...DEFAULT_COLOR };
  }

  function parseAnchor(tokens) {
    const left = hasStem(tokens, ['слев', 'влев', 'лев'], ['left']);
    const right = hasStem(tokens, ['справ', 'вправ', 'прав'], ['right']);
    const top = hasStem(tokens, ['сверху', 'вверху', 'наверх', 'верх'], ['top', 'upper']);
    const bottom = hasStem(tokens, ['снизу', 'внизу', 'вниз', 'нижн'], ['bottom', 'lower']);
    // "в левом верхнем углу", "справа внизу" — direction words set the anchor;
    // explicit left/right win over a generic "в центре" mention elsewhere.
    return {
      x: left && !right ? 0.32 : right && !left ? 0.68 : 0.5,
      y: top && !bottom ? 0.32 : bottom && !top ? 0.68 : 0.5
    };
  }

  function parseCommand(text) {
    const raw = String(text || '').trim();
    if (!raw) return null;
    const norm = raw.toLowerCase().replace(/ё/g, 'е');
    const tokens = tokensOf(raw);

    const wantsGlasses = tokens.some(t => t.startsWith('очк')) ||
      /\b(glasses|spectacles|eyeglasses|eyewear)\b/i.test(norm);
    const wantsFace = tokens.some(t =>
      t.startsWith('лиц') || t.startsWith('мордоч') || t.startsWith('мордаш') ||
      t === 'смайл' || t === 'смайлик') ||
      /\b(face|smiley)\b/i.test(norm);
    if (!wantsGlasses && !wantsFace) return null;
    // "нарисуй лицо в очках" contains both — treat as the face command;
    // follow-up "добавь очки" has no face word.
    const kind = wantsGlasses && !wantsFace ? 'glasses' : 'face';
    const color = colorFromTokens(tokens);
    const conflict = COLORS.filter(c => hasStem(tokens,c.stems,c.exact)).length > 1 ||
      /(?:^|\s)(?:не|кроме|not|except)\s+(?:круг|овал|квадрат|красн|син|зелен|черн|рису|добав|red|blue|green|black|round|square|oval|draw)/i.test(norm) ||
      /(?:без|without) (?:улыб|глаз|рта|рот|smil|eyes|mouth)|(?:#[0-9a-f]{6}\b)|(?:\d+\s*(?:px|пиксел))/.test(norm);

    if (kind === 'face') {
      const square = hasStem(tokens, ['квадрат'], ['square']);
      const oval = hasStem(tokens, ['овал'], ['oval','elliptical']);
      const round = hasStem(tokens, ['кругл'], ['круг','round','circle','circular']);
      const sad = hasStem(tokens, ['грустн', 'печальн', 'frown'], ['sad']);
      const cyr = 'а-яa-z0-9';
      const bigFaceRe = new RegExp(`(?:больш[${cyr}]*|крупн[${cyr}]*|огромн[${cyr}]*)\\s+(?:[${cyr}]+\\s+){0,2}(?:лиц[${cyr}]*|морд[${cyr}]*|смайл[${cyr}]*)`, 'i');
      const smallFaceRe = new RegExp(`(?:маленьк[${cyr}]*|небольш[${cyr}]*)\\s+(?:[${cyr}]+\\s+){0,2}(?:лиц[${cyr}]*|морд[${cyr}]*|смайл[${cyr}]*)`, 'i');
      const big = (hasStem(tokens, ['больш', 'крупн', 'огромн'], ['big', 'large', 'huge']) && bigFaceRe.test(norm)) ||
        /\b(big|large|huge)\b/i.test(norm);
      const small = !big && (
        (hasStem(tokens, ['маленьк', 'небольш'], ['small', 'tiny', 'little']) && smallFaceRe.test(norm)) ||
        /\b(small|tiny|little)\b/i.test(norm));
      return {
        kind,
        conflict: conflict || [square,oval,round].filter(Boolean).length > 1 ||
          (wantsGlasses && !/без очк|without glasses/.test(norm)) ||
          (sad && /улыб|smiling/.test(norm)),
        shape: square ? 'square' : oval ? 'oval' : 'circle',
        shapeExplicit: square || oval || round,
        detailExplicit: sad || big || small || /улыб|центр|слева|справа|smil|center|left|right/.test(norm),
        expression: sad ? 'sad' : 'smile',
        anchor: parseAnchor(tokens),
        scale: big ? 1.12 : small ? 0.8 : 1,
        color,
        rawText: raw
      };
    }

    const round = hasStem(tokens, ['кругл', 'округл'], ['round', 'circular', 'circle', 'oval']);
    const rect = hasStem(tokens, ['квадрат', 'прямоуг'], ['square', 'rectangle', 'rectangular', 'box']);
    const noBridge = (tokens.includes('без') &&
      tokens.some(t => t.startsWith('перемыч') || t.startsWith('мостик'))) ||
      /\bno\s+bridge\b|\bwithout\s+(?:a\s+)?bridge\b/i.test(norm);
    return {
      kind,
      conflict: conflict || (round && rect),
      shapeExplicit: round || rect, detailExplicit: noBridge,
      frameShape: round && !rect ? 'round' : 'rect',
      bridge: !noBridge,
      color,
      rawText: raw
    };
  }

  function rectDragPoints(x1, y1, x2, y2) {
    return [
      { x: round2(Math.min(x1, x2)), y: round2(Math.min(y1, y2)) },
      { x: round2(Math.max(x1, x2)), y: round2(Math.max(y1, y2)) }
    ];
  }

  function mouthArcPoints(cx, cy, R, expression) {
    const sr = R * 0.5;
    const mcy = cy + (expression === 'sad' ? -R * 0.04 : R * 0.04);
    const count = 25;
    const points = [];
    for (let i = 0; i < count; i++) {
      const theta = (160 - 140 * (i / (count - 1))) * Math.PI / 180;
      const y = mcy + (expression === 'sad' ? -Math.sin(theta) : Math.sin(theta)) * sr;
      points.push({ x: round2(cx + Math.cos(theta) * sr), y: round2(y) });
    }
    return points;
  }

  function boundsToUv(rect, bounds) {
    return {
      u: (rect.x - bounds.x) / bounds.width,
      v: (rect.y - bounds.y) / bounds.height,
      w: rect.width / bounds.width,
      h: rect.height / bounds.height
    };
  }

  function uvRectToBounds(uv, bounds) {
    if (!uv || !bounds) return null;
    const vals = [uv.u, uv.v, uv.w, uv.h].map(Number);
    if (!vals.every(Number.isFinite)) return null;
    return {
      x: bounds.x + uv.u * bounds.width,
      y: bounds.y + uv.v * bounds.height,
      width: uv.w * bounds.width,
      height: uv.h * bounds.height
    };
  }

  function unionRects(...rects) {
    const valid = rects.filter(r => r && [r.x, r.y, r.width, r.height].every(Number.isFinite));
    if (!valid.length) return null;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const r of valid) {
      minX = Math.min(minX, r.x);
      minY = Math.min(minY, r.y);
      maxX = Math.max(maxX, r.x + r.width);
      maxY = Math.max(maxY, r.y + r.height);
    }
    return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
  }

  function eyesFromContext(context, bounds) {
    const b = normalizeBounds(bounds);
    if (!b || !context || !Array.isArray(context.eyes) || context.eyes.length < 2) return null;
    const minDim = Math.min(b.width, b.height);
    const out = [];
    for (const e of context.eyes.slice(0, 2)) {
      if (!e || ![e.u, e.v, e.r].every(Number.isFinite) || e.r <= 0) return null;
      out.push({
        x: b.x + e.u * b.width,
        y: b.y + e.v * b.height,
        r: e.r * minDim
      });
    }
    return out;
  }

  function statsFor(steps) {
    let totalPoints = 0;
    let totalDurationMs = 0;
    for (const s of steps) {
      totalPoints += s.points.length;
      totalDurationMs += s.durationMs;
    }
    return { steps: steps.length, totalPoints, totalDurationMs };
  }

  function colorLabel(color) {
    const map = {
      red: 'красные', blue: 'синие', green: 'зелёные', yellow: 'жёлтые',
      orange: 'оранжевые', purple: 'фиолетовые', gray: 'серые',
      white: 'белые', black: 'чёрные'
    };
    return map[color.name] || color.name;
  }

  function buildFacePlan(parsed, bounds, boardKey) {
    const { width: w, height: h } = bounds;
    const minDim = Math.min(w, h);
    const scale = clamp(Number(parsed.scale) || 1, 0.5, 1.5);
    const R = minDim * 0.24 * scale;
    const rx = parsed.shape === 'oval' ? R * 0.81 : R;
    const margin = Math.max(4, minDim * LIMITS.safeMarginFraction);
    const anchor = parsed.anchor || { x: 0.5, y: 0.5 };

    let cx = bounds.x + clamp(Number(anchor.x), 0, 1) * w;
    let cy = bounds.y + clamp(Number(anchor.y), 0, 1) * h;
    const minCx = bounds.x + margin + R, maxCx = bounds.x + w - margin - R;
    const minCy = bounds.y + margin + R, maxCy = bounds.y + h - margin - R;
    cx = minCx <= maxCx ? clamp(cx, minCx, maxCx) : bounds.x + w / 2;
    cy = minCy <= maxCy ? clamp(cy, minCy, maxCy) : bounds.y + h / 2;

    const eyeR = Math.max(1.5, R * 0.13);
    const eyeY = cy - R * 0.18;
    const leftEye = { x: cx - R * 0.36, y: eyeY, r: eyeR };
    const rightEye = { x: cx + R * 0.36, y: eyeY, r: eyeR };
    const color = parsed.color || { ...DEFAULT_COLOR };
    const expression = parsed.expression === 'sad' ? 'sad' : 'smile';

    const steps = [
      {
        id: 'head', role: 'head', label: 'голова', kind: 'gesture',
        tool: parsed.shape === 'square' ? 'rectangle' : 'ellipse', color,
        points: rectDragPoints(cx - rx, cy - R, cx + rx, cy + R),
        durationMs: 420
      },
      {
        id: 'eye-left', role: 'eye', label: 'левый глаз', kind: 'gesture',
        tool: 'ellipse', color,
        points: rectDragPoints(leftEye.x - eyeR, leftEye.y - eyeR, leftEye.x + eyeR, leftEye.y + eyeR),
        durationMs: 300
      },
      {
        id: 'eye-right', role: 'eye', label: 'правый глаз', kind: 'gesture',
        tool: 'ellipse', color,
        points: rectDragPoints(rightEye.x - eyeR, rightEye.y - eyeR, rightEye.x + eyeR, rightEye.y + eyeR),
        durationMs: 300
      },
      {
        id: expression === 'sad' ? 'frown' : 'smile', role: 'mouth',
        label: expression === 'sad' ? 'грустный рот' : 'улыбка',
        kind: 'gesture', tool: 'draw', color,
        points: mouthArcPoints(cx, cy, R, expression),
        durationMs: 900
      }
    ];

    const faceBounds = { x: cx - rx, y: cy - R, width: 2 * rx, height: 2 * R };
    const eyes = [leftEye, rightEye].map(e => ({
      u: (e.x - bounds.x) / w,
      v: (e.y - bounds.y) / h,
      r: e.r / minDim
    }));
    const nextContext = {
      boardKey,
      bounds: { ...bounds },
      faceBounds: { ...faceBounds },
      faceBoundsUv: boundsToUv(faceBounds, bounds),
      drawingBounds: { ...faceBounds },
      drawingBoundsUv: boundsToUv(faceBounds, bounds),
      eyes,
      expression,
      glasses: null,
      updatedAt: Date.now()
    };
    const summary = expression === 'sad'
      ? 'Грустное лицо: контур головы, два глаза и дуга рта'
      : 'Улыбающееся лицо: контур головы, два глаза и дуга улыбки';
    const plan = {
      version: 1,
      command: parsed,
      boardKey,
      bounds: { ...bounds },
      steps,
      nextContext,
      reanchored: false,
      summary
    };
    plan.stats = statsFor(steps);
    return { ok: true, plan };
  }

  function buildGlassesPlan(parsed, bounds, boardKey, context) {
    if (!context || typeof context !== 'object') {
      return fail('no_face_context', 'Сначала нарисуйте лицо на этой доске.');
    }
    if (String(context.boardKey) !== String(boardKey)) {
      return fail('no_face_context', 'Доска изменилась — координаты сброшены. Сначала нарисуйте лицо.');
    }
    const eyesPx = eyesFromContext(context, bounds);
    if (!eyesPx) return fail('no_face_context', 'В контексте доски нет сохранённых глаз — сначала нарисуйте лицо.');
    const reanchored = !sameBounds(context.bounds, bounds);
    const sorted = [...eyesPx].sort((a, b) => a.x - b.x);
    const color = parsed.color || { ...DEFAULT_COLOR };
    const shape = parsed.frameShape === 'round' ? 'round' : 'rect';
    const tool = shape === 'round' ? 'ellipse' : 'rectangle';
    const steps = [];
    const frameBoxes = [];

    sorted.forEach((eye, i) => {
      const hw = Math.max(4, eye.r * 1.75);
      const hh = Math.max(3, eye.r * 1.55);
      const box = { x: eye.x - hw, y: eye.y - hh, width: hw * 2, height: hh * 2 };
      frameBoxes.push(box);
      steps.push({
        id: i === 0 ? 'frame-left' : 'frame-right',
        role: 'frame',
        label: i === 0 ? 'левая оправа' : 'правая оправа',
        kind: 'gesture',
        tool,
        color,
        points: rectDragPoints(box.x, box.y, box.x + box.width, box.y + box.height),
        durationMs: 360
      });
    });

    let bridgeBox = null;
    if (parsed.bridge !== false) {
      const leftBox = frameBoxes[0];
      const rightBox = frameBoxes[1];
      const startX = leftBox.x + leftBox.width;
      const endX = rightBox.x;
      if (endX - startX > 1) {
        const y = (sorted[0].y + sorted[1].y) / 2;
        const p1 = { x: round2(startX), y: round2(y) };
        const p2 = { x: round2(endX), y: round2(y) };
        steps.push({
          id: 'bridge', role: 'bridge', label: 'перемычка', kind: 'gesture',
          tool: 'line', color, points: [p1, p2], durationMs: 240
        });
        bridgeBox = { x: p1.x, y: p1.y, width: Math.max(0, p2.x - p1.x), height: 0 };
      }
    }

    const faceBounds = (reanchored && uvRectToBounds(context.faceBoundsUv, bounds)) ||
      context.faceBounds || null;
    const prevDrawing = (reanchored && uvRectToBounds(context.drawingBoundsUv, bounds)) ||
      context.drawingBounds || faceBounds;
    const drawingBounds = unionRects(prevDrawing, faceBounds, ...frameBoxes, bridgeBox) ||
      frameBoxes[0];

    const nextContext = {
      boardKey,
      bounds: { ...bounds },
      eyes: context.eyes.map(e => ({ u: e.u, v: e.v, r: e.r })),
      expression: context.expression || 'smile',
      faceBounds: faceBounds ? { ...faceBounds } : null,
      faceBoundsUv: faceBounds ? boundsToUv(faceBounds, bounds) : null,
      drawingBounds: { ...drawingBounds },
      drawingBoundsUv: boundsToUv(drawingBounds, bounds),
      glasses: {
        frameShape: shape,
        color: { name: color.name, hex: color.hex, explicit: !!color.explicit },
        bridge: parsed.bridge !== false,
        reanchored
      },
      updatedAt: Date.now()
    };

    const shapeRu = shape === 'round' ? 'Круглые' : 'Прямоугольные';
    const bridgeRu = parsed.bridge !== false ? ' с перемычкой' : ' без перемычки';
    const summary = `${shapeRu} ${colorLabel(color)} очки${bridgeRu}: две оправы` +
      (parsed.bridge !== false ? ' и перемычка' : '');
    const plan = {
      version: 1,
      command: parsed,
      boardKey,
      bounds: { ...bounds },
      steps,
      nextContext,
      reanchored,
      summary
    };
    plan.stats = statsFor(steps);
    return { ok: true, plan };
  }

  function validatePlan(plan, limits = LIMITS) {
    if (!plan || typeof plan !== 'object') return fail('invalid_plan', 'План рисования отсутствует');
    const bounds = normalizeBounds(plan.bounds);
    if (!bounds) return fail('invalid_bounds', 'Некорректные границы рабочей области');
    if (!Array.isArray(plan.steps) || plan.steps.length === 0) {
      return fail('invalid_plan', 'План не содержит шагов');
    }
    if (plan.steps.length > limits.maxSteps) {
      return fail('plan_too_long', `Слишком много фигур в плане: ${plan.steps.length} > ${limits.maxSteps}`);
    }
    const minX = bounds.x - 0.01, maxX = bounds.x + bounds.width + 0.01;
    const minY = bounds.y - 0.01, maxY = bounds.y + bounds.height + 0.01;
    const ids = new Set();
    let totalPoints = 0;
    let totalDurationMs = 0;

    for (let i = 0; i < plan.steps.length; i++) {
      const step = plan.steps[i];
      if (!step || typeof step !== 'object') return fail('invalid_plan', `Шаг ${i + 1} некорректен`);
      if (step.kind !== 'gesture') return fail('invalid_plan', `Шаг ${i + 1}: неизвестный тип ${step.kind}`);
      if (!TOOLS.includes(step.tool)) return fail('invalid_plan', `Шаг ${i + 1}: неизвестный инструмент ${step.tool}`);
      if (!step.color || !/^#[0-9a-f]{6}$/i.test(String(step.color.hex || ''))) {
        return fail('invalid_plan', `Шаг ${i + 1}: некорректный цвет`);
      }
      const id = step.id || `s${i}`;
      if (ids.has(id)) return fail('invalid_plan', `Повторяющийся штрих: ${id}`);
      ids.add(id);
      if (!Array.isArray(step.points)) return fail('invalid_plan', `Шаг ${i + 1}: нет точек`);
      const n = step.points.length;
      if (n < 2) return fail('invalid_point_count', `Шаг ${i + 1}: слишком мало точек (${n})`);
      if (n > limits.maxPointsPerStroke) {
        return fail('invalid_point_count', `Шаг ${i + 1}: слишком много точек (${n} > ${limits.maxPointsPerStroke})`);
      }
      if (step.tool === 'draw') {
        if (n < limits.minFreehandPoints) {
          return fail('invalid_point_count', `Штрих ${id}: для свободной линии нужно минимум ${limits.minFreehandPoints} точки`);
        }
      } else if (n !== 2) {
        return fail('invalid_point_count', `Шаг ${i + 1}: фигура/линия ${step.tool} должна задаваться двумя точками, получено ${n}`);
      }
      for (let p = 0; p < n; p++) {
        const pt = step.points[p];
        if (!pt || !Number.isFinite(pt.x) || !Number.isFinite(pt.y)) {
          return fail('invalid_point', `Шаг ${i + 1}: точка ${p + 1} не является числом`);
        }
        if (pt.x < minX || pt.x > maxX || pt.y < minY || pt.y > maxY) {
          return fail('out_of_bounds', `Шаг ${i + 1}: точка ${p + 1} (${pt.x}, ${pt.y}) выходит за границы холста`);
        }
      }
      totalPoints += n;
      if (totalPoints > limits.maxTotalPoints) {
        return fail('too_many_points', `Слишком много точек в плане: ${totalPoints} > ${limits.maxTotalPoints}`);
      }
      const dur = Number(step.durationMs);
      if (!Number.isFinite(dur) || dur <= 0 || dur > limits.maxGestureDurationMs) {
        return fail('invalid_duration', `Шаг ${i + 1}: недопустимая длительность ${step.durationMs}`);
      }
      totalDurationMs += dur;
      if (totalDurationMs > limits.maxPlanDurationMs) {
        return fail('invalid_duration', `Слишком долгий план: ${totalDurationMs} мс > ${limits.maxPlanDurationMs}`);
      }
    }
    return { ok: true, stats: { steps: plan.steps.length, totalPoints, totalDurationMs } };
  }

  function planDrawing(input, options = {}) {
    const parsed = typeof input === 'string' ? parseCommand(input) : input;
    if (!parsed || typeof parsed !== 'object' || !['face', 'glasses'].includes(parsed.kind)) {
      return fail('unknown_command', 'Команда не относится к поддерживаемому рисованию');
    }
    const bounds = normalizeBounds(options.bounds);
    if (!bounds) return fail('bounds_unavailable', 'Не удалось определить видимые границы холста');
    const boardKey = options.boardKey != null && options.boardKey !== ''
      ? String(options.boardKey)
      : 'unknown';
    const result = parsed.kind === 'face'
      ? buildFacePlan(parsed, bounds, boardKey)
      : buildGlassesPlan(parsed, bounds, boardKey, options.context || null);
    if (!result.ok) return result;
    const checked = validatePlan(result.plan);
    if (!checked.ok) return fail(checked.code || 'invalid_plan', checked.error);
    return result;
  }

  return {
    LIMITS,
    TOOLS,
    COLORS,
    DEFAULT_COLOR,
    normalizeBounds,
    sameBounds,
    parseCommand,
    planDrawing,
    validatePlan,
    eyesFromContext
  };
});
