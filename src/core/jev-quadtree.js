// L2 Quadtree Visual Grounding — locate visual-only targets (canvas shapes,
// charts, maps, unnamed icons) by recursive sector narrowing over ONE image.
// Loaded two ways with the same file:
//   • background.js via importScripts (global JevQuadtree)
//   • Node tests via module.exports (testing/quadtree.test.js)
// Everything except cropAndOverlayGrid is pure geometry/parsing — deterministic
// and side-effect free, so the full convergence loop is unit-testable in Node
// with dependency-injected askSector/renderCrop (no images, no network).
(function(root) {
  'use strict';
  if (root && root.JevQuadtree) return; // idempotent re-injection

  // ── Pure geometry ─────────────────────────────────────────────────────
  // Split a box into grid×grid cells, reading order (row-major):
  // 2×2 → 1=TL, 2=TR, 3=BL, 4=BR; 3×3 → 1..9 left→right, top→bottom.
  function subdivideBox(box, grid = 2) {
    const g = Number.isInteger(grid) && grid >= 1 ? grid : 2;
    if (!box || typeof box !== 'object') return [];
    const x0 = Number(box.x), y0 = Number(box.y), w = Number(box.w), h = Number(box.h);
    if (![x0, y0, w, h].every(Number.isFinite) || w <= 0 || h <= 0) return [];
    const cw = w / g, ch = h / g;
    const cells = [];
    for (let r = 0; r < g; r++) {
      for (let c = 0; c < g; c++) {
        const cx0 = x0 + c * cw, cy0 = y0 + r * ch;
        cells.push({
          id: r * g + c + 1,
          x: cx0, y: cy0, w: cw, h: ch,
          cx: cx0 + cw / 2, cy: cy0 + ch / 2
        });
      }
    }
    return cells;
  }

  // Center of a box as integer pixels (final click mapping).
  function boxCenter(box) {
    return {
      x: Math.round(box.x + box.w / 2),
      y: Math.round(box.y + box.h / 2)
    };
  }

  // ── Reply parsing ─────────────────────────────────────────────────────
  // Extract the single sector digit from a noisy model reply:
  // '2', 'Sector 2', '[2]', '{"sector": 2}', '```3```' → { found: true, sector: n }
  // '0', 'none', '', 'not visible', out-of-range digits → { found: false, sector: 0 }
  // Digit tokens are scanned left→right; the first token inside 1..maxId wins,
  // out-of-range tokens are skipped (coordinate noise like '512, 384 — sector 2'
  // must still resolve to 2). A reply whose only digits are 0/out-of-range is
  // treated as "not found".
  function parseSectorChoice(rawText, maxId = 4) {
    const max = Number.isInteger(maxId) && maxId >= 1 ? maxId : 4;
    let text = String(rawText == null ? '' : rawText).trim();
    if (!text) return { found: false, sector: 0 };
    // Strip markdown fences before any other handling.
    text = text.replace(/```[a-zA-Z]*\s*/g, '').replace(/```/g, '').trim();
    if (!text) return { found: false, sector: 0 };

    const applyDigit = (n) => {
      if (!Number.isFinite(n)) return null;
      const i = Math.round(n);
      if (i >= 1 && i <= max) return { found: true, sector: i };
      return { found: false, sector: 0 }; // explicit 0 or out of range → not found
    };

    // Structured replies first: {"sector": 2}, {"answer": "3"}, …
    if (text.startsWith('{') || text.startsWith('[')) {
      try {
        const obj = JSON.parse(text);
        const val = obj && typeof obj === 'object'
          ? (obj.sector ?? obj.answer ?? obj.choice ?? obj.digit ?? obj.sector_id)
          : null;
        const n = typeof val === 'string' ? parseFloat(val) : val;
        const res = applyDigit(Number(n));
        if (res && res.found) return res;
        if (res && !res.found && Number.isFinite(Number(n))) return res; // explicit 0/bad number in JSON
      } catch { /* truncated/invalid JSON → fall through to token scan */ }
    }

    // Token scan over the raw text.
    const tokens = text.match(/\d+/g) || [];
    for (const tok of tokens) {
      const res = applyDigit(parseInt(tok, 10));
      if (res && res.found) return res;
    }
    // All digits 0/out-of-range (or none at all) → not found.
    return { found: false, sector: 0 };
  }

  // ── Prompt ────────────────────────────────────────────────────────────
  // Ultra-short (~40 tokens): the model must answer with a single digit.
  function buildQuadtreePrompt(targetDesc, depth, grid = 2) {
    const g = Number.isInteger(grid) && grid >= 1 ? grid : 2;
    const n = g * g;
    const target = String(targetDesc || '').trim() || 'the target';
    const level = Number.isFinite(depth) ? ` (level ${depth})` : '';
    return `Locate${level}: the image is split into ${n} sectors numbered 1-${n} (left to right, top to bottom). ` +
      `Which sector contains ${target}? Reply with ONLY that single digit (1-${n}), or 0 if not visible.`;
  }

  // ── Image helper (browser / MV3 service worker only) ──────────────────
  // Crop `box` from the in-memory ImageBitmap (no second screenshot), scale to
  // maxSide for fast vision inference, overlay a high-contrast neon grid with
  // corner + center badges, export a JPEG data URL.
  async function cropAndOverlayGrid(imageBitmapOrBlob, box, grid = 2, opts = {}) {
    if (typeof OffscreenCanvas !== 'function' || typeof createImageBitmap !== 'function') {
      throw new Error('cropAndOverlayGrid requires OffscreenCanvas + createImageBitmap (browser only)');
    }
    const cells = subdivideBox(box, grid);
    if (!cells.length) throw new Error('cropAndOverlayGrid: invalid box');
    const g = cells.length === 1 ? 1 : Math.round(Math.sqrt(cells.length));
    const maxSide = Number(opts.maxSide) > 0 ? Number(opts.maxSide) : 900;
    const quality = Number.isFinite(opts.quality) ? Math.min(1, Math.max(0, opts.quality)) : 0.65;

    let bitmap = imageBitmapOrBlob;
    let owned = false;
    try {
      if (typeof Blob !== 'undefined' && imageBitmapOrBlob instanceof Blob) {
        bitmap = await createImageBitmap(imageBitmapOrBlob);
        owned = true;
      }
      const scale = Math.min(1, maxSide / Math.max(box.w, box.h));
      const cw = Math.max(2, Math.round(box.w * scale));
      const ch = Math.max(2, Math.round(box.h * scale));
      const canvas = new OffscreenCanvas(cw, ch);
      const ctx = canvas.getContext('2d');
      // Source coords are bitmap pixels; box must sit inside the bitmap.
      const sx = Math.max(0, Math.min(bitmap.width - 1, Math.round(box.x)));
      const sy = Math.max(0, Math.min(bitmap.height - 1, Math.round(box.y)));
      const sw = Math.max(1, Math.min(bitmap.width - sx, Math.round(box.w)));
      const sh = Math.max(1, Math.min(bitmap.height - sy, Math.round(box.h)));
      ctx.drawImage(bitmap, sx, sy, sw, sh, 0, 0, cw, ch);

      // Grid lines: dark backing under a neon-green core → readable on any page.
      const lineW = Math.max(2, Math.round(Math.min(cw, ch) / 300));
      ctx.fillStyle = 'rgba(0,0,0,0.62)';
      for (let i = 1; i < g; i++) {
        const gx = Math.round((cw / g) * i), gy = Math.round((ch / g) * i);
        ctx.fillRect(gx - lineW, 0, lineW * 2, ch);
        ctx.fillRect(0, gy - lineW, cw, lineW * 2);
      }
      ctx.fillStyle = '#00ff41';
      for (let i = 1; i < g; i++) {
        const gx = Math.round((cw / g) * i), gy = Math.round((ch / g) * i);
        ctx.fillRect(gx - 1, 0, 2, ch);
        ctx.fillRect(0, gy - 1, cw, 2);
      }

      // Badges: bold digit at the cell's top-left corner and in the center.
      const fs = Math.max(16, Math.round(Math.min(cw, ch) / (g * 7)));
      const pad = Math.max(3, Math.round(fs / 5));
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (const cell of cells) {
        const bx = (cell.x - box.x) * scale, by = (cell.y - box.y) * scale;
        const bw = cell.w * scale, bh = cell.h * scale;
        const spots = [
          { x: bx + pad + fs / 2, y: by + pad + fs / 2 },                    // corner badge
          { x: bx + bw / 2, y: by + bh / 2, center: true }                   // center badge
        ];
        for (const s of spots) {
          const label = String(cell.id);
          const tw = fs * 0.62 * label.length;
          const boxW = tw + pad * 2, boxH = fs + pad * 2;
          const bx0 = Math.round(s.x - boxW / 2), by0 = Math.round(s.y - boxH / 2);
          // Dark chip backing (skip the corner chip of cell 1 at (0,0) edges — still fine overlapped).
          ctx.fillStyle = 'rgba(0,0,0,0.78)';
          ctx.fillRect(bx0, by0, Math.ceil(boxW), Math.ceil(boxH));
          ctx.fillStyle = s.center ? 'rgba(0,0,0,0.45)' : 'rgba(0,0,0,0.78)';
          ctx.fillRect(bx0 + 1, by0 + 1, Math.ceil(boxW) - 2, Math.ceil(boxH) - 2);
          ctx.fillStyle = '#00ff41';
          ctx.font = `bold ${fs}px monospace`;
          ctx.fillText(label, Math.round(s.x), Math.round(s.y) + 1);
        }
      }

      const out = await canvas.convertToBlob({ type: 'image/jpeg', quality });
      const bytes = new Uint8Array(await out.arrayBuffer());
      let binary = '';
      for (let i = 0; i < bytes.length; i += 32768) binary += String.fromCharCode(...bytes.subarray(i, i + 32768));
      return 'data:image/jpeg;base64,' + btoa(binary);
    } finally {
      if (owned) { try { bitmap.close(); } catch {} }
    }
  }

  // ── Orchestrator ──────────────────────────────────────────────────────
  // Recursive sector narrowing over ONE image. askSector(dataUrl, prompt, level)
  // and renderCrop(box, grid, level) are dependency-injected so the whole loop
  // is testable without images or network:
  //   level 1      grid 2        full image        → chosen quadrant
  //   level 2..d-1 grid 2        chosen quadrant   → sub-quadrant
  //   last level   grid=finalGrid (2 or 3)          → final cell
  // Results map back to CSS viewport pixels when dpr is provided (image px / dpr).
  async function locateTargetInImage(opts = {}) {
    const startedAt = Date.now();
    const iw = Number(opts.imageWidth), ih = Number(opts.imageHeight);
    if (!Number.isFinite(iw) || !Number.isFinite(ih) || iw <= 0 || ih <= 0) {
      throw new TypeError('imageWidth/imageHeight must be positive finite numbers');
    }
    const target = String(opts.target || '').trim();
    if (!target) throw new TypeError('target is required');
    if (typeof opts.askSector !== 'function') throw new TypeError('askSector(dataUrl, prompt, level) must be a function');
    if (typeof opts.renderCrop !== 'function') throw new TypeError('renderCrop(box, grid, level) must be a function');
    const depth = Math.min(3, Math.max(1, Number(opts.depth) > 0 ? Math.round(Number(opts.depth)) : 2));
    const finalGrid = Number(opts.finalGrid) === 3 ? 3 : 2;
    const dpr = Number.isFinite(opts.dpr) && opts.dpr > 0 ? Number(opts.dpr) : 1;

    const trace = [];
    const done = (found, level) => ({ found, trace, levelsRun: level, ms: Date.now() - startedAt });
    let box = { x: 0, y: 0, w: iw, h: ih };

    for (let level = 1; level <= depth; level++) {
      const grid = level === depth ? finalGrid : 2;
      const prompt = buildQuadtreePrompt(target, level, grid);
      const dataUrl = await opts.renderCrop(box, grid, level);
      const raw = await opts.askSector(dataUrl, prompt, level);
      const { found, sector } = parseSectorChoice(raw, grid * grid);
      trace.push({
        level, grid,
        box: { ...box },
        raw: String(raw == null ? '' : raw).trim().slice(0, 100),
        sector, found, prompt
      });
      if (!found) return { ...done(false, level), x: null, y: null };
      const cells = subdivideBox(box, grid);
      const cell = cells[sector - 1];
      if (!cell) return { ...done(false, level), x: null, y: null };
      box = { x: cell.x, y: cell.y, w: cell.w, h: cell.h };
    }

    const center = boxCenter(box);
    const r2 = (v) => Math.round(v * 100) / 100;
    return {
      found: true,
      x: r2(center.x / dpr),
      y: r2(center.y / dpr),
      box: { x: r2(box.x / dpr), y: r2(box.y / dpr), w: r2(box.w / dpr), h: r2(box.h / dpr) },
      boxImage: { ...box }, // pre-dpr image pixels, for debugging/traceability
      trace,
      levelsRun: depth,
      ms: Date.now() - startedAt
    };
  }

  // Detect provider errors indicating the active model is text-only and
  // cannot accept image_url / multimodal content blocks.
  const VISION_UNSUPPORTED_RE = /(?:does not support (?:image|images|vision|multimodal)|not support(?:ed)?.*(?:image|vision|multimodal)|image_url.*(?:not supported|invalid|unsupported)|unsupported.*image|vision.*not (?:supported|available|enabled)|not a (?:vision|multimodal) model|content must be a string|expected (?:a )?string.*content|unknown variant [`'"]image_url[`'"]|cannot process images|input image.*not supported|invalid content type.*image)/i;

  function isVisionUnsupportedError(errOrMsg) {
    const msg = typeof errOrMsg === 'string'
      ? errOrMsg
      : (errOrMsg && (errOrMsg.message || String(errOrMsg))) || '';
    return VISION_UNSUPPORTED_RE.test(msg);
  }

  // Best-effort heuristic for warning the user when toggling Vision on:
  // returns true (known vision), false (known text-only), or null (unknown).
  const KNOWN_VISION_RE = /(?:glm-4(?:\.\d+)?v\b|glm-5(?:\.\d+)?v\b|\bvision\b|-vl\b|vl-|gpt-4o|gpt-4\.1|gpt-4\.5|gpt-5|claude-3|claude-4|claude-(?:sonnet|opus|haiku)|gemini|pixtral|llava|minicpm-v|internvl|\bo[134](?:-mini|-pro)?\b|qwen[\d.]*-?vl)/i;
  const KNOWN_TEXT_ONLY_RE = /(?:glm-5(?:\.\d+)?-(?:flash|air|plus)|glm-4(?:\.\d+)?-(?:flash|air|plus|long)|deepseek-(?:chat|reasoner|r1|v3)|qwen[\d.]*-coder|codestral|starcoder|command-r)/i;

  function isKnownVisionModel(modelId) {
    const m = String(modelId || '').trim();
    if (!m) return null;
    if (KNOWN_VISION_RE.test(m)) return true;
    if (KNOWN_TEXT_ONLY_RE.test(m)) return false;
    return null;
  }

  function formatVisionUnsupportedNotice(modelName) {
    const label = String(modelName || 'current model').trim() || 'current model';
    return `Current model (${label}) does not support screenshots/images. Pick a vision-capable model (e.g. glm-4.6v, gpt-4o, gemini, claude) in Settings → AI → VISION MODEL to use visual grounding.`;
  }

  const api = {
    subdivideBox, boxCenter, parseSectorChoice, buildQuadtreePrompt,
    cropAndOverlayGrid, locateTargetInImage,
    isVisionUnsupportedError, isKnownVisionModel, formatVisionUnsupportedNotice
  };
  root.JevQuadtree = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(globalThis);
