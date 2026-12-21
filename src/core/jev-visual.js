// Pure helpers for the visual circling package (VIS-01..VIS-03).
// Loaded three ways with the same file:
//   • background.js via importScripts (global JevVisual)
//   • MAIN world via content.js script tag / chrome.scripting files (global JevVisual)
//   • Node tests via module.exports (testing/visual-circling.test.js)
// No DOM access — everything here is deterministic and side-effect free.
(function(root) {
  'use strict';
  if (root && root.JevVisual) return; // idempotent re-injection

  const HANDDRAWN_DRAW_MS = 450;

  // ── Text helpers ──────────────────────────────────────────────────────
  function normText(s) {
    return String(s || '').toLowerCase().replace(/ё/g, 'е').replace(/\s+/g, ' ').trim();
  }

  // ── VIS-01: «обведи …» / «highlight …» / «circle …» intent detection ──
  // Anchored at the start so questions («где кнопка входа?») never hijack.
  // Bare «покажи»/«show» counts only when a concrete UI noun follows —
  // «покажи цены» stays a question, «покажи кнопку Войти» circles the button.
  const HL_UI_NOUN_RE = /(кнопк|ссылк|иконк|переключател|чекбокс|радио|ползунок|слайдер|выпадающ|дропдаун|таб\b|вкладк|форм[уеыы]|меню|блок|панел|поля\b|поле\b|элемент|картинк|логотип|заголовк|строку\b|input|button|field|link|icon|checkbox|toggle|slider|dropdown|tab\b|form|menu|panel|element|image|logo|heading|row\b)/i;
  const HL_ARROW_RE = /стрелк|обводк|круг|рамк|arrow|circle around|box around/i;

  function highlightIntent(goal) {
    const g = normText(goal);
    if (!g) return null;
    let arrow = false;
    let rest = null;
    // Russian circling verbs (verb may be followed by a comma+politeness)
    let m = g.match(/^(?:пожалуйста[,\s]+)?(?:обвед[а-яё]*|обводи[а-яё]*|окружи|выдели обводк(?:ой|ой линией)?|отметь рамк(?:ой)?)[,\s]+(.+)$/);
    if (m) {
      rest = m[1];
      arrow = HL_ARROW_RE.test(rest);
    }
    // English verbs
    if (rest === null) {
      m = g.match(/^(?:please[,\s]+)?(?:highlight|circle|circle around|frame|mark|box)(?:\s+around)?[,\s]+(.+)$/);
      if (m) {
        rest = m[1];
        arrow = HL_ARROW_RE.test(rest) || /circle|frame|box/.test(g.split(/\s+/)[0]);
      }
    }
    // «покажи/подчеркни» — only with a concrete UI noun (never hijacks questions)
    if (rest === null) {
      m = g.match(/^(?:пожалуйста[,\s]+)?(?:покажи|подчеркни|show|highlight)[,\s]+(.+)$/);
      if (m && HL_UI_NOUN_RE.test(m[1])) {
        rest = m[1];
        arrow = HL_ARROW_RE.test(rest);
      }
    }
    if (rest === null) return null;
    // Strip the politeness word wherever the user put it («обведи, пожалуйста, …»).
    rest = rest.replace(/^(?:пожалуйста|please)[,\s]+/i, '');
    // Strip the "with an arrow" framing word from the target phrase — the
    // arrow is a mode, not part of the element description.
    rest = rest
      .replace(/^(?:стрелк(?:ой|у|а)?|с\s+стрелк(?:ой)?|обводк(?:ой)?|с\s+обводк(?:ой)?|with (?:an? )?arrow|with (?:a )?box)\s+/i, '')
      .replace(/[.!?…]+$/, '')
      .trim();
    if (!rest) return null;
    return { phrase: rest, arrow };
  }

  // Target description for the resolver: the goal minus the circling verb.
  function highlightTargetPhrase(goal) {
    const intent = highlightIntent(goal);
    if (intent) return intent.phrase;
    // Guide-phrased goals («обведи кнопку Войти» hit JevTask.control first and
    // only fall here when its cues failed) — reuse the same verb stripping.
    const g = normText(goal).replace(/[.!?…]+$/, '');
    const stripped = g
      .replace(/^(?:пожалуйста[,\s]+)?(?:обвед|обводи|окружи|выдели обводк(?:ой)?|отметь рамк(?:ой)?|highlight|circle|circle around|frame|mark|box)(?:\s+around)?[а-яё]*\s+/i, '')
      .replace(/^(?:стрелк(?:ой|у|а)?|обводк(?:ой)?|with (?:an? )?arrow)\s+/i, '');
    return stripped || g;
  }

  // ── VIS-01: deterministic element matching over snapshot actions ──────
  // Stopwords absorb the grammatical dressing («обведи КНОПКУ войти») so the
  // real subject («войти») drives the score.
  const HL_STOPWORDS = new Set([
    'the', 'a', 'an', 'this', 'that', 'please',
    'кнопку', 'кнопка', 'кнопке', 'кнопки', 'поле', 'поля', 'поле?',
    'ссылку', 'ссылка', 'ссылке', 'иконку', 'иконка', 'иконке',
    'элемент', 'элементы', 'блок', 'панель', 'панель?', 'строку', 'строка',
    'форму', 'форма', 'вкладку', 'вкладка', 'меню', 'чекбокс', 'переключатель',
    'slider', 'sliders', 'button', 'buttons', 'field', 'fields', 'link', 'links',
    'icon', 'element', 'elements', 'box', 'panel', 'row', 'form', 'menu', 'tab',
    'checkbox', 'toggle', 'input', 'heading', 'image', 'logo',
    'на', 'в', 'во', 'с', 'со', 'и', 'у', 'по', 'для', 'of', 'to', 'on', 'in', 'for', 'with', 'me', 'my'
  ]);

  function hlTokens(phrase) {
    return normText(phrase)
      .split(/[^a-zа-яё0-9_-]+/i)
      .filter(t => t.length >= 2 && !HL_STOPWORDS.has(t))
      .slice(0, 8);
  }

  function tokenInText(token, text) {
    // JS \b ignores Cyrillic — custom boundary check instead.
    const re = new RegExp('(?:^|[^a-zа-яё0-9])' + token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?:[^a-zа-яё0-9]|$)', 'i');
    return re.test(text);
  }

  function scoreHighlightCandidate(tokens, phrase, action, segment) {
    if (!action || typeof action !== 'object') return -1;
    const label = normText(action.label);
    if (!label) return -1;
    const norm = normText(phrase);
    let score = 0;
    if (norm && label === norm) score += 100;
    else if (norm && norm.length >= 3 && label.includes(norm)) score += 80;
    let hits = 0;
    for (const token of tokens) {
      if (tokenInText(token, label)) { score += 25; hits++; }
      else if (segment && tokenInText(token, normText(segment).slice(0, 300))) { score += 6; hits++; }
    }
    // Require at least one real hit — a zero-hit candidate is noise.
    if (!hits) return -1;
    return score;
  }

  function pickHighlightCandidate(phrase, actions, guards) {
    const tokens = hlTokens(phrase);
    if (!tokens.length || !Array.isArray(actions)) return null;
    let best = null;
    const seen = new Set();
    for (const a of actions) {
      if (!a || a.node == null || seen.has(a.node)) continue;
      seen.add(a.node);
      const r = a.rect || {};
      if (![r.x, r.y, r.w, r.h].every(Number.isFinite) || r.w <= 0 || r.h <= 0) continue;
      const segment = guards && guards[a.node] && guards[a.node][13] ? String(guards[a.node][13]) : '';
      const score = scoreHighlightCandidate(tokens, phrase, a, segment);
      if (score <= 0) continue;
      // Deterministic tie-break: higher score, then larger element area (the
      // labeled widget, not an accidental substring), then lower node id.
      const area = r.w * r.h;
      if (!best || score > best.score ||
          (score === best.score && area > best.area) ||
          (score === best.score && area === best.area && a.node < best.node)) {
        best = { node: a.node, score, area, label: a.label, kind: a.kind,
                 rect: { x: r.x, y: r.y, width: r.w, height: r.h } };
      }
    }
    return best;
  }

  // ── VIS-03: region geometry ───────────────────────────────────────────
  // Ray-casting point-in-polygon. polygon = [{x,y}, ...] (closed implicitly).
  function pointInPolygon(pt, polygon) {
    if (!pt || !Array.isArray(polygon) || polygon.length < 3) return false;
    const x = Number(pt.x), y = Number(pt.y);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return false;
    let inside = false;
    for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
      const xi = Number(polygon[i]?.x), yi = Number(polygon[i]?.y);
      const xj = Number(polygon[j]?.x), yj = Number(polygon[j]?.y);
      if (!Number.isFinite(xi) || !Number.isFinite(yi) || !Number.isFinite(xj) || !Number.isFinite(yj)) continue;
      const intersects = ((yi > y) !== (yj > y)) &&
        (x < (xj - xi) * (y - yi) / ((yj - yi) || 1e-12) + xi);
      if (intersects) inside = !inside;
    }
    return inside;
  }

  function polygonBBox(points) {
    if (!Array.isArray(points) || points.length < 1) return null;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const p of points) {
      const x = Number(p?.x), y = Number(p?.y);
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
    if (!Number.isFinite(minX)) return null;
    return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
  }

  function segmentsIntersect(p1, p2, q1, q2) {
    const orient = (a, b, c) => Math.sign((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x));
    const onSeg = (a, b, c) => Math.min(a.x, b.x) - 1e-9 <= c.x && c.x <= Math.max(a.x, b.x) + 1e-9 &&
      Math.min(a.y, b.y) - 1e-9 <= c.y && c.y <= Math.max(a.y, b.y) + 1e-9;
    const o1 = orient(p1, p2, q1), o2 = orient(p1, p2, q2);
    const o3 = orient(q1, q2, p1), o4 = orient(q1, q2, p2);
    if (o1 !== o2 && o3 !== o4) return true;
    if (o1 === 0 && onSeg(p1, p2, q1)) return true;
    if (o2 === 0 && onSeg(p1, p2, q2)) return true;
    if (o3 === 0 && onSeg(q1, q2, p1)) return true;
    if (o4 === 0 && onSeg(q1, q2, p2)) return true;
    return false;
  }

  function segmentIntersectsRect(p, q, rect) {
    if (!rect) return false;
    const { x, y, w, h } = rect;
    const inside = (pt) => pt.x >= x && pt.x <= x + w && pt.y >= y && pt.y <= y + h;
    if (inside(p) || inside(q)) return true;
    const c1 = { x, y }, c2 = { x: x + w, y }, c3 = { x: x + w, y: y + h }, c4 = { x, y: y + h };
    return segmentsIntersect(p, q, c1, c2) || segmentsIntersect(p, q, c2, c3) ||
      segmentsIntersect(p, q, c3, c4) || segmentsIntersect(p, q, c4, c1);
  }

  function rectIntersectsPolygon(rect, polygon) {
    if (!rect || !Array.isArray(polygon) || polygon.length < 3) return false;
    const corners = [
      { x: rect.x, y: rect.y }, { x: rect.x + rect.w, y: rect.y },
      { x: rect.x + rect.w, y: rect.y + rect.h }, { x: rect.x, y: rect.y + rect.h }
    ];
    for (const c of corners) if (pointInPolygon(c, polygon)) return true;
    for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
      const a = polygon[i], b = polygon[j];
      if (pointInPolygon(a, rect)) return true; // polygon vertex inside rect
      if (segmentIntersectsRect(a, b, rect)) return true;
    }
    return false;
  }

  // Snapshot actions inside a lasso region: element center inside the polygon
  // or its rect touching the polygon (partially circled widgets count too).
  function regionElements(polygon, actions) {
    if (!Array.isArray(actions) || !Array.isArray(polygon) || polygon.length < 3) return [];
    const out = [];
    const seen = new Set();
    for (const a of actions) {
      if (!a || a.node == null || seen.has(a.node)) continue;
      const r = a.rect || {};
      if (![r.x, r.y, r.w, r.h].every(Number.isFinite) || r.w <= 0 || r.h <= 0) continue;
      const center = { x: r.x + r.w / 2, y: r.y + r.h / 2 };
      if (!pointInPolygon(center, polygon) && !rectIntersectsPolygon({ x: r.x, y: r.y, w: r.w, h: r.h }, polygon)) continue;
      seen.add(a.node);
      out.push({ node: a.node, kind: a.kind, label: a.label, rect: { x: r.x, y: r.y, w: r.w, h: r.h } });
    }
    return out;
  }

  // Compact context block appended to the task payload (TypeSafe state /
  // z.ai prompt) so the next chat message understands the circled area.
  function regionContextLines(region) {
    if (!region || typeof region !== 'object') return '';
    const parts = [];
    const bbox = region.bbox && Number.isFinite(region.bbox.x)
      ? `bbox (${Math.round(region.bbox.x)}, ${Math.round(region.bbox.y)}, ${Math.round(region.bbox.w || region.bbox.width || 0)}x${Math.round(region.bbox.h || region.bbox.height || 0)})`
      : null;
    if (bbox) parts.push(bbox);
    const els = Array.isArray(region.elements) ? region.elements : [];
    const labels = els.map(e => e && e.label ? `${e.tag || 'el'} "${String(e.label).slice(0, 60)}"` : null).filter(Boolean);
    if (labels.length) parts.push(`elements: ${labels.slice(0, 8).join(', ')}`);
    const text = String(region.text || '').replace(/\s+/g, ' ').trim();
    if (text) parts.push(`text: "${text.slice(0, 400)}"`);
    return parts.join(' · ');
  }

  function regionChipLabel(region) {
    const els = region && Array.isArray(region.elements) ? region.elements.length : 0;
    const chars = region && region.text ? String(region.text).length : 0;
    return `Область (${els} эл., ${chars} симв.)`;
  }

  // ── VIS-02: hand-drawn SVG outline paths ──────────────────────────────
  function mulberry32(seed) {
    let t = (seed >>> 0) || 1;
    return function () {
      t += 0x6D2B79F5;
      let r = Math.imul(t ^ (t >>> 15), 1 | t);
      r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
      return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
    };
  }

  function polylineLength(points) {
    let len = 0;
    for (let i = 1; i < points.length; i++) {
      len += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
    }
    return len;
  }

  // Smooth a point list into an SVG path (quadratic midpoint technique) with
  // a small overshoot past the start point — the "drawn by hand" closure.
  function smoothPathD(points, overshoot = true) {
    if (!Array.isArray(points) || points.length < 3) return '';
    const pts = points.slice();
    if (overshoot && pts.length >= 3) {
      const a = pts[pts.length - 2], b = pts[pts.length - 1];
      const dx = b.x - a.x, dy = b.y - a.y;
      const len = Math.hypot(dx, dy) || 1;
      pts.push({ x: b.x + (dx / len) * Math.min(10, len * 0.12), y: b.y + (dy / len) * Math.min(10, len * 0.12) });
    }
    let d = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
    for (let i = 1; i < pts.length - 1; i++) {
      const mx = (pts[i].x + pts[i + 1].x) / 2, my = (pts[i].y + pts[i + 1].y) / 2;
      d += ` Q ${pts[i].x.toFixed(1)} ${pts[i].y.toFixed(1)} ${mx.toFixed(1)} ${my.toFixed(1)}`;
    }
    const last = pts[pts.length - 1];
    d += ` L ${last.x.toFixed(1)} ${last.y.toFixed(1)}`;
    return d;
  }

  // Organic outline around a viewport rect. ellipse:true → live oval (circle
  // mode); otherwise a wobbly hand-drawn rectangle. Deterministic per seed so
  // tests (and repeated hints) are reproducible.
  function handdrawnOutline(rect, opts = {}) {
    const pad = Number.isFinite(opts.pad) ? opts.pad : 7;
    const seed = Number.isFinite(opts.seed) ? opts.seed : 7;
    const r = {
      x: Number(rect?.x) || 0,
      y: Number(rect?.y) || 0,
      w: Math.max(2, Number(rect?.w ?? rect?.width) || 0),
      h: Math.max(2, Number(rect?.h ?? rect?.height) || 0)
    };
    const rnd = mulberry32(seed);
    const jitter = v => (rnd() * 2 - 1) * v;
    const points = [];
    if (opts.ellipse) {
      const cx = r.x + r.w / 2, cy = r.y + r.h / 2;
      const rx = r.w / 2 + pad + 2, ry = r.h / 2 + pad + 2;
      const steps = Math.max(10, Math.min(18, Math.round((r.w + r.h) / 28)));
      const a0 = rnd() * Math.PI * 2;
      for (let i = 0; i < steps; i++) {
        const angle = a0 + (i / steps) * Math.PI * 2 + jitter(0.035);
        const wobble = 1 + jitter(0.055);
        points.push({ x: cx + Math.cos(angle) * rx * wobble, y: cy + Math.sin(angle) * ry * wobble });
      }
    } else {
      const x0 = r.x - pad, y0 = r.y - pad, x1 = r.x + r.w + pad, y1 = r.y + r.h + pad;
      const perimeter = 2 * (x1 - x0) + 2 * (y1 - y0);
      const step = Math.max(14, perimeter / 22);
      const side = (ax, ay, bx, by) => {
        const len = Math.hypot(bx - ax, by - ay);
        const n = Math.max(2, Math.round(len / step));
        const nx = -(by - ay) / (len || 1), ny = (bx - ax) / (len || 1);
        for (let i = 0; i < n; i++) {
          const t = i / n;
          points.push({
            x: ax + (bx - ax) * t + nx * jitter(1.7) + (bx - ax) * jitter(0.12) / n,
            y: ay + (by - ay) * t + ny * jitter(1.7) + (by - ay) * jitter(0.12) / n
          });
        }
      };
      side(x0, y0, x1, y0);
      side(x1, y0, x1, y1);
      side(x1, y1, x0, y1);
      side(x0, y1, x0, y0);
    }
    const d = smoothPathD(points, true);
    return { d, length: polylineLength(points), points };
  }

  const api = {
    normText, highlightIntent, highlightTargetPhrase,
    hlTokens, scoreHighlightCandidate, pickHighlightCandidate,
    pointInPolygon, polygonBBox, rectIntersectsPolygon, segmentIntersectsRect,
    regionElements, regionContextLines, regionChipLabel,
    handdrawnOutline, smoothPathD, polylineLength, mulberry32,
    HANDDRAWN_DRAW_MS
  };
  root.JevVisual = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(globalThis);
