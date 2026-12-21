(() => {
  'use strict';
  if (window.__jevGestureReady) return;
  window.__jevGestureReady = true;

  // P1.1 — precise mouse gestures, keyboard keys/chords and non-blocking hints.
  // MAIN-world module. Public surface:
  //   window.__jevExecuteGesture(action) -> Promise<{success,error?,value?}>
  //   window.__jevExecuteDrag(action)    -> Promise<{success,error?,value?,verification?}>
  //   window.__jevExecuteSelect(action)  -> Promise<{success,error?,value?,verification?}>
  //   window.__jevExecuteKeys(action)    -> Promise<{success,error?}>
  //   window.__jevCancelInput()        -> boolean (aborts gesture + held keys)
  //   window.__jevHint.show(conf) / clear() / waitForAction(conf) / getState()
  //   window.__jevCancelHint()
  // All coordinates are CSS pixels in the viewport (clientX/clientY).
  //
  // Escape / cancel: __jevCancelInput covers BOTH gestures and keyboard runs —
  // cancelGesture() calls cancelKeysState(), which releases any held modifiers
  // and unblocks the in-flight executeKeys() promise with {success:false,
  // error:'cancelled'}. Hints are cancelled separately via __jevCancelHint().
  //
  // Hint safety: the host (#__jev-hint-host) carries data-jev-internal,
  // aria-hidden, inert and pointer-events:none (host + every shadow child), so
  // it never intercepts clicks, never takes focus and is excluded from DOM
  // snapshots (jev-snapshot.js skips [data-jev-internal] in actions and text).
  //
  // Learning mode: waitForAction({expected, hint, after|next|updateHint,
  // onAction, timeoutMs}) waits for a trusted user event matching `expected`
  // (key name, target selector or {kind,key,selector,...}), updates the hint
  // and resolves with the outcome {matched, kind, eventType, key, target,
  // hintUpdated}. Timeouts and clear() always tear down the listeners.

  const MAX_POINTS = 256;
  const MAX_DURATION_MS = 15000;
  const DEFAULT_DURATION_MS = 400;
  const GESTURE_STEP_MS = 16;
  const EXPECT_POLL_MS = 250;
  const HINT_HOST_ID = '__jev-hint-host';
  const SVG_NS = 'http://www.w3.org/2000/svg';

  const now = () => (typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now());
  const viewport = () => ({
    w: (typeof window.innerWidth === 'number' && window.innerWidth) || document.documentElement?.clientWidth || 0,
    h: (typeof window.innerHeight === 'number' && window.innerHeight) || document.documentElement?.clientHeight || 0
  });

  // ───────────────────────────── Gestures ─────────────────────────────

  let activeGesture = null;

  function fail(error) { return { success: false, error }; }

  function validateGesture(action) {
    const points = action?.points;
    if (!Array.isArray(points) || points.length < 2) return { error: 'Gesture requires at least 2 points' };
    if (points.length > MAX_POINTS) return { error: `Too many points in gesture (${points.length} > ${MAX_POINTS})` };
    const { w, h } = viewport();
    for (let i = 0; i < points.length; i++) {
      const p = points[i];
      if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y)) return { error: `Invalid point at index ${i}` };
      if (p.x < 0 || p.y < 0 || p.x >= w || p.y >= h) return { error: `Point ${i} (${p.x},${p.y}) outside viewport ${w}x${h}` };
    }
    const durationMs = action.durationMs === undefined ? DEFAULT_DURATION_MS : Number(action.durationMs);
    if (!Number.isFinite(durationMs) || durationMs < 0) return { error: 'durationMs must be a non-negative number' };
    if (durationMs > MAX_DURATION_MS) return { error: `durationMs too large (${durationMs} > ${MAX_DURATION_MS})` };
    return { points: points.map(p => ({ x: p.x, y: p.y })), durationMs };
  }

  function interpolate(points, dists, total, t) {
    if (t <= 0) return points[0];
    if (t >= 1 || total === 0) return points[points.length - 1];
    const target = total * t;
    let acc = 0;
    for (let i = 1; i < points.length; i++) {
      const d = dists[i - 1];
      if (acc + d >= target) {
        const f = d > 0 ? (target - acc) / d : 0;
        const a = points[i - 1], b = points[i];
        return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f };
      }
      acc += d;
    }
    return points[points.length - 1];
  }

  function targetAt(p) {
    let el = null;
    try {
      el = typeof document.elementFromPoint === 'function' ? document.elementFromPoint(p.x, p.y) : null;
    } catch { el = null; }
    return el || null;
  }

  function makeInputEvent(type, p, buttons) {
    const base = {
      bubbles: true, cancelable: true, composed: true, view: window,
      clientX: p.x, clientY: p.y, screenX: p.x, screenY: p.y,
      button: 0, buttons: buttons ? 1 : 0, detail: 1
    };
    const isPointer = type.startsWith('pointer');
    if (isPointer && typeof window.PointerEvent === 'function') {
      return new window.PointerEvent(type, {
        ...base, pointerId: 1, pointerType: 'mouse', isPrimary: true,
        width: 1, height: 1, pressure: buttons ? 0.5 : 0
      });
    }
    return new window.MouseEvent(type, base);
  }

  function dispatchInput(target, type, p, buttons) {
    target.dispatchEvent(makeInputEvent(type, p, buttons));
  }

  function findSliderControl(el) {
    if (!el) return null;
    let node = el.nodeType === 1 ? el : el.parentElement;
    for (let depth = 0; node && depth < 20; depth++, node = node.parentElement) {
      if (node.tagName === 'INPUT' && String(node.type || '').toLowerCase() === 'range') return node;
      if (node.getAttribute && node.getAttribute('role') === 'slider') return node;
    }
    return null;
  }

  function readControlValue(ctrl) {
    if (!ctrl) return undefined;
    if (ctrl.tagName === 'INPUT' && 'value' in ctrl) return String(ctrl.value);
    const ariaNow = ctrl.getAttribute && ctrl.getAttribute('aria-valuenow');
    if (ariaNow != null && ariaNow !== '') return String(ariaNow);
    const val = ctrl.getAttribute && ctrl.getAttribute('aria-valuetext');
    if (val != null && val !== '') return String(val);
    return undefined;
  }

  // ─────────────── Slider fallback (pure, unit-tested) ───────────────
  // Synthetic (untrusted) mouse events cannot move a native
  // input[type=range] thumb — Chrome handles thumb dragging in its
  // trusted-input pipeline. After a drag we set .value deterministically
  // (native inputs) or step with Arrow keydown events (role=slider).

  function normalizeSliderValue(value, min, max, step) {
    let v = Number(value);
    if (!Number.isFinite(v)) return null;
    const attrNum = x => {
      if (x === undefined || x === null || x === '') return null;
      const n = Number(x);
      return Number.isFinite(n) ? n : null;
    };
    const lo = attrNum(min);
    const hi = attrNum(max);
    const st = attrNum(step);
    const hasStep = st !== null && st > 0;
    if (hasStep) {
      const base = lo !== null ? lo : 0;
      const decimals = (String(st).split('.')[1] || '').length;
      v = Number((base + Math.round((v - base) / st) * st).toFixed(Math.min(12, decimals)));
    }
    if (lo !== null && v < lo) v = lo;
    if (hi !== null && v > hi) v = hi;
    return v;
  }

  function computeSliderTarget(action, current) {
    const has = x => x !== undefined && x !== null && x !== '';
    if (has(action?.expectValue)) {
      const n = Number(action.expectValue);
      return Number.isFinite(n) ? n : null;
    }
    if (has(action?.value)) {
      const n = Number(action.value);
      return Number.isFinite(n) ? n : null;
    }
    if (has(action?.delta)) {
      const d = Number(action.delta);
      const c = Number(current);
      if (Number.isFinite(d) && Number.isFinite(c)) return c + d;
    }
    return null;
  }

  function valueMatchesTarget(v, target) {
    if (v === undefined || v === null) return false;
    const n = Number(v);
    if (Number.isFinite(n) && Number.isFinite(target)) return Math.abs(n - target) < 1e-9;
    return String(v) === String(target);
  }

  function isNativeRange(ctrl) {
    return !!ctrl && ctrl.tagName === 'INPUT' && String(ctrl.type || '').toLowerCase() === 'range';
  }

  function readSliderRange(ctrl) {
    const attr = name => (ctrl && ctrl.getAttribute ? ctrl.getAttribute(name) : null);
    return {
      min: attr('min'),
      max: attr('max'),
      step: attr('step')
    };
  }

  // Direct .value set — native input[type=range] only.
  function applyNativeSliderValue(ctrl, target) {
    if (!isNativeRange(ctrl)) return false;
    const { min, max, step } = readSliderRange(ctrl);
    const v = normalizeSliderValue(target, min, max, step);
    if (v === null) return false;
    try { ctrl.focus(); } catch { /* best effort */ }
    ctrl.value = String(v);
    for (const type of ['input', 'change']) {
      try { ctrl.dispatchEvent(new Event(type, { bubbles: true, composed: true })); } catch { /* best effort */ }
    }
    return true;
  }

  // ArrowLeft/ArrowRight keydown stepping — for role=slider widgets (and as a
  // secondary path for native inputs where the direct set was blocked).
  function dispatchSliderArrow(ctrl, direction) {
    const key = direction > 0 ? 'ArrowRight' : 'ArrowLeft';
    const keyCode = direction > 0 ? 39 : 37;
    const init = { key, code: key, keyCode, which: keyCode, bubbles: true, cancelable: true, composed: true };
    try { ctrl.focus(); } catch { /* best effort */ }
    ctrl.dispatchEvent(new KeyboardEvent('keydown', init));
    ctrl.dispatchEvent(new KeyboardEvent('keyup', init));
  }

  const SLIDER_MAX_KEY_STEPS = 100;

  async function stepSliderToward(ctrl, target) {
    const { step } = readSliderRange(ctrl);
    const st = Number(step);
    for (let i = 0; i < SLIDER_MAX_KEY_STEPS; i++) {
      const current = Number(readControlValue(ctrl));
      if (!Number.isFinite(current)) return readControlValue(ctrl);
      if (valueMatchesTarget(current, target)) return String(current);
      const diff = target - current;
      const dir = diff > 0 ? 1 : -1;
      // Large gaps: key handlers often move one step per event — coarse keys
      // are not available, so batch by dispatching per-step events but bail
      // out if the control stops reacting.
      const stepsNeeded = Number.isFinite(st) && st > 0 ? Math.round(Math.abs(diff) / st) : 1;
      const bursts = Math.min(stepsNeeded, SLIDER_MAX_KEY_STEPS - i);
      let reacted = false;
      for (let b = 0; b < bursts; b++) {
        dispatchSliderArrow(ctrl, dir);
        await sleepUncancellable(5);
        const now2 = Number(readControlValue(ctrl));
        if (valueMatchesTarget(now2, target)) return String(now2);
        if (Number.isFinite(now2) && now2 !== current) reacted = true;
        if (!Number.isFinite(now2)) break;
        if (now2 === current && b > 0) break; // stopped reacting mid-burst
      }
      if (!reacted) break; // control ignores synthetic keys — give up cleanly
    }
    return readControlValue(ctrl);
  }

  // Nodeless kind:'slider' — no points, control located via node id or focus.
  function resolveSliderControl(action) {
    let el = null;
    if (action?.node != null && window.__jevFast?.nodes) {
      try { el = window.__jevFast.nodes.get(action.node) || null; } catch { el = null; }
    }
    if (!el) el = document.activeElement;
    return findSliderControl(el);
  }

  async function executeSliderFallback(action) {
    const ctrl = resolveSliderControl(action);
    if (!ctrl) return fail('Slider control not found (pass a snapshot node or focus the control)');
    const targetValue = computeSliderTarget(action, readControlValue(ctrl));
    if (targetValue === null) return fail('Slider action requires expectValue, value or delta');
    let value = readControlValue(ctrl);
    if (isNativeRange(ctrl)) {
      applyNativeSliderValue(ctrl, targetValue);
      value = readControlValue(ctrl);
    }
    if (!valueMatchesTarget(value, targetValue)) {
      value = await stepSliderToward(ctrl, targetValue);
    }
    if (!valueMatchesTarget(value, targetValue)) {
      const res = fail(`Slider value is ${value}, expected ${targetValue} (fallback failed)`);
      res.value = value;
      return res;
    }
    return { success: true, value };
  }

  function sleepUncancellable(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  function cancelGestureState() {
    if (!activeGesture) return false;
    activeGesture.cancelled = true;
    try { activeGesture.wake?.(); } catch { /* timer already gone */ }
    try { activeGesture.release?.(); } catch { /* best effort */ }
    return true;
  }

  async function executeGesture(action) {
    // Nodeless slider: no drag points — resolve the control directly and
    // apply the deterministic fallback (native .value set / arrow stepping).
    if (action?.kind === 'slider' && !(Array.isArray(action.points) && action.points.length >= 2)) {
      return executeSliderFallback(action);
    }
    const check = validateGesture(action);
    if (check.error) return fail(check.error);

    // A new gesture supersedes any previous in-flight gesture (cancel releases buttons).
    if (activeGesture) cancelGestureState();

    const { points, durationMs } = check;
    const dists = [];
    let total = 0;
    for (let i = 1; i < points.length; i++) {
      const d = Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
      dists.push(d);
      total += d;
    }

    const state = {
      cancelled: false,
      pressed: false,
      released: false,
      timer: null,
      wake: null,
      lastPoint: points[0],
      startTarget: null,
      lastTarget: null,
      release: null
    };
    activeGesture = state;

    const startTarget = targetAt(points[0]) || document.documentElement;
    state.startTarget = startTarget;
    state.lastTarget = startTarget;

    const currentTarget = p => {
      const t = targetAt(p) || state.lastTarget || state.startTarget || document.documentElement;
      state.lastTarget = t;
      return t;
    };

    const release = () => {
      if (!state.pressed || state.released) return;
      state.released = true;
      const p = state.lastPoint;
      const t = currentTarget(p);
      try { dispatchInput(t, 'pointerup', p, false); } catch { /* still release mouse */ }
      try { dispatchInput(t, 'mouseup', p, false); } catch { /* release is best effort */ }
    };
    state.release = release;

    const moveTo = (p, beforeDown) => {
      state.lastPoint = { x: p.x, y: p.y };
      const t = currentTarget(p);
      if (beforeDown) {
        // Hover move at the start point before pressing.
        dispatchInput(t, 'pointermove', p, false);
        dispatchInput(t, 'mousemove', p, false);
        return;
      }
      if (!state.pressed || state.cancelled) return;
      if (typeof window.PointerEvent === 'function') {
        try { dispatchInput(t, 'pointermove', p, true); } catch { /* mouse listeners still get move */ }
      }
      try { dispatchInput(t, 'mousemove', p, true); } catch { /* best effort */ }
      if (state.cancelled) release();
    };

    const wait = ms => new Promise(resolve => {
      state.wake = () => {
        if (state.timer !== null) { clearTimeout(state.timer); state.timer = null; }
        state.wake = null;
        resolve();
      };
      state.timer = setTimeout(() => {
        state.timer = null;
        state.wake = null;
        resolve();
      }, ms);
    });

    try {
      // Move to the start point, then press.
      moveTo(points[0], true);
      if (state.cancelled) return fail('cancelled');
      state.pressed = true;
      dispatchInput(startTarget, 'pointerdown', points[0], true);
      if (state.cancelled) { release(); return fail('cancelled'); }
      dispatchInput(startTarget, 'mousedown', points[0], true);
      if (state.cancelled) { release(); return fail('cancelled'); }

      if (durationMs > 0 && total > 0) {
        const t0 = now();
        let lastT = 0;
        while (!state.cancelled) {
          const elapsed = now() - t0;
          if (elapsed >= durationMs) break;
          await wait(Math.min(GESTURE_STEP_MS, Math.max(1, durationMs - elapsed)));
          if (state.cancelled) break;
          const t = Math.min(1, (now() - t0) / durationMs);
          if (t > lastT) {
            lastT = t;
            moveTo(interpolate(points, dists, total, t), false);
          }
        }
      }
      if (state.cancelled) { release(); return fail('cancelled'); }

      // Ensure the release point is the exact final point.
      const last = points[points.length - 1];
      if (state.lastPoint.x !== last.x || state.lastPoint.y !== last.y) {
        moveTo(last, false);
      }
      if (state.cancelled) { release(); return fail('cancelled'); }
      release();
      if (state.cancelled) return fail('cancelled');

      // Verify actual control value after release (slider drag).
      await sleepUncancellable(0);
      if (state.cancelled) return fail('cancelled');
      const endTarget = targetAt(last) || state.lastTarget || startTarget;
      const ctrl =
        findSliderControl(endTarget) ||
        findSliderControl(targetAt(last)) ||
        findSliderControl(startTarget);
      const hasExpect = action.expectValue !== undefined && action.expectValue !== null;
      const targetValue = computeSliderTarget(action, ctrl ? readControlValue(ctrl) : undefined);

      if (hasExpect && !ctrl) {
        return fail(`Expected slider value ${action.expectValue} but no slider control was found`);
      }
      if (ctrl && targetValue !== null) {
        let value = readControlValue(ctrl);
        // Poll briefly — a real (trusted) drag handler may still be settling.
        const t0 = now();
        while (!valueMatchesTarget(value, targetValue) && !state.cancelled) {
          if (now() - t0 >= EXPECT_POLL_MS) break;
          await sleepUncancellable(20);
          value = readControlValue(ctrl);
        }
        if (state.cancelled) return fail('cancelled');
        if (!valueMatchesTarget(value, targetValue)) {
          // Synthetic mouse events never move a native range thumb — fall back.
          if (isNativeRange(ctrl)) {
            applyNativeSliderValue(ctrl, targetValue);
            value = readControlValue(ctrl);
          }
          // role=slider: arrow-key stepping (secondary path also for native).
          if (!valueMatchesTarget(value, targetValue)) {
            value = await stepSliderToward(ctrl, targetValue);
          }
          if (state.cancelled) return fail('cancelled');
        }
        if (!valueMatchesTarget(value, targetValue)) {
          const res = fail(`Slider value is ${value}, expected ${targetValue} (drag and fallback both failed)`);
          res.value = value;
          return res;
        }
        return { success: true, value };
      }
      if (ctrl) {
        let value = readControlValue(ctrl);
        if (hasExpect) {
          const t0 = now();
          while (String(value) !== String(action.expectValue) && !state.cancelled) {
            if (now() - t0 >= EXPECT_POLL_MS) break;
            await sleepUncancellable(20);
            value = readControlValue(ctrl);
          }
          if (state.cancelled) return fail('cancelled');
          if (String(value) !== String(action.expectValue)) {
            const res = fail(`Slider value is ${value}, expected ${action.expectValue}`);
            res.value = value;
            return res;
          }
        }
        return { success: true, value };
      }
      return { success: true };
    } catch (err) {
      release();
      return fail(err?.message || String(err));
    } finally {
      release();
      if (state.timer !== null) { try { clearTimeout(state.timer); } catch { /* noop */ } }
      if (activeGesture === state) activeGesture = null;
    }
  }

  // ───────────────── Drag & drop / area selection (P1.1) ─────────────────
  // Synthetic mouse events do NOT trigger native HTML5 drag-and-drop, so
  // kind:'drag' implements the standard synthetic DnD protocol for
  // draggable=true sources (dragstart with a DataTransfer → dragenter/dragover
  // along the path → drop → dragend) and falls back to the mouse-gesture
  // pipeline for canvas/pointer-based drags (Excalidraw shapes, sliders, …).
  // kind:'select' is area selection: press at the start point, sweep the
  // rectangle corners, release, and report the resulting selection bounds.

  const DRAG_STEP_PX = 40;
  const DRAG_SETTLE_MS = 16;

  // Pure: intermediate points along a straight drag path. The start point is
  // excluded (dragstart already happened there); the end point is always
  // included; at least one point is returned even for a zero-length drag.
  function dragoverPathPoints(from, to, stepPx = DRAG_STEP_PX) {
    const dx = to.x - from.x, dy = to.y - from.y;
    const dist = Math.hypot(dx, dy);
    if (!(dist > 0)) return [{ x: to.x, y: to.y }];
    const step = Number.isFinite(stepPx) && stepPx > 0 ? stepPx : DRAG_STEP_PX;
    const count = Math.max(1, Math.min(256, Math.ceil(dist / step)));
    const pts = [];
    for (let i = 1; i <= count; i++) {
      const f = i / count;
      pts.push({ x: from.x + dx * f, y: from.y + dy * f });
    }
    return pts;
  }

  // Pure: element descriptor → decision of synthetic HTML5 DnD vs mouse drag.
  // mode 'html5'/'mouse' override; 'auto' (default/absent) decides by whether
  // the source element is HTML5-draggable.
  function shouldUseHtml5DnD(desc, mode) {
    if (mode === 'html5') return true;
    if (mode === 'mouse') return false;
    return !!(desc && desc.draggable === true);
  }

  // Pure: normalized from/to points for a drag action, or an error string.
  function normalizeDragPoints(action) {
    const from = action?.from, to = action?.to;
    if (!from || !to) return { error: 'Drag requires from:{x,y} and to:{x,y} (or fromNode/toNode)' };
    for (const [name, p] of [['from', from], ['to', to]]) {
      if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) return { error: `Drag ${name} point is invalid` };
    }
    return { from: { x: from.x, y: from.y }, to: { x: to.x, y: to.y } };
  }

  // Pure: rectangle corner path for area selection (press → corner → release).
  function rectPathPoints(from, to) {
    return [{ x: from.x, y: from.y }, { x: to.x, y: from.y }, { x: to.x, y: to.y }];
  }

  function elementDragDescriptor(el) {
    if (!el || el.nodeType !== 1) return { draggable: false, tag: null };
    let draggable = false;
    try { draggable = el.closest('[draggable="true"]') != null; } catch { draggable = false; }
    return { draggable, tag: el.tagName ? el.tagName.toLowerCase() : null };
  }

  function makeDataTransfer() {
    try { return new DataTransfer(); } catch { return null; }
  }

  function makeDragEvent(type, p, dt, dropEffect) {
    const init = {
      bubbles: true, cancelable: type !== 'dragend', composed: true, view: window,
      clientX: p.x, clientY: p.y, screenX: p.x, screenY: p.y, button: 0, buttons: type === 'dragend' ? 0 : 1, detail: 0
    };
    let ev;
    try { ev = new DragEvent(type, dt ? { ...init, dataTransfer: dt } : init); } catch { ev = new MouseEvent(type, init); }
    // Older engines / synthetic fallbacks leave dataTransfer null — monkey-patch it.
    if (dt && ev.dataTransfer !== dt) {
      try { Object.defineProperty(ev, 'dataTransfer', { value: dt, configurable: true }); } catch { /* best effort */ }
    }
    if (dropEffect && dt) {
      try { dt.dropEffect = dropEffect; } catch { /* best effort */ }
    }
    return ev;
  }

  function describeActiveElement() {
    const el = typeof document !== 'undefined' ? document.activeElement : null;
    if (!el || el === (typeof document !== 'undefined' ? document.body : null)) return null;
    return {
      tag: el.tagName ? el.tagName.toLowerCase() : null,
      id: el.id || null,
      value: el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable ? String(el.value ?? '') : undefined
    };
  }

  // Post-release verification shared by both drag modes: caller-provided
  // expectSelector (poll until present) plus observable side effects
  // (activeElement, whether the drop target accepted the drop).
  async function verifyDragOutcome(action, observed, isCancelled) {
    const verification = {
      status: 'unverified',
      droppedOn: observed.droppedOn || null,
      accepted: !!observed.accepted,
      activeElement: describeActiveElement()
    };
    let ok = true;
    let error = null;
    if (typeof action.expectSelector === 'string' && action.expectSelector) {
      let found = null;
      const t0 = now();
      while (!found && !isCancelled()) {
        try { found = document.querySelector(action.expectSelector); } catch { return { ok: false, error: `Invalid expectSelector: ${action.expectSelector}`, verification }; }
        if (found) break;
        if (now() - t0 >= EXPECT_POLL_MS) break;
        await sleepUncancellable(20);
      }
      if (isCancelled()) return { ok: false, error: 'cancelled', verification };
      verification.selectorFound = !!found;
      if (!found) {
        return { ok: false, error: `expectSelector not found after drop: ${action.expectSelector}`, verification };
      }
    }
    verification.status = ok ? 'verified' : 'unverified';
    return { ok, error, verification };
  }

  // HTML5 drag-and-drop protocol for draggable=true sources.
  async function executeHtml5Drag(from, to, action, state) {
    const source = targetAt(from);
    if (!source) return { ok: false, error: `No element at drag start point (${from.x},${from.y})` };
    const dt = makeDataTransfer();
    if (action.data && dt) {
      try { dt.setData('text/plain', String(action.data)); } catch { /* best effort */ }
    }

    const p0 = { x: from.x, y: from.y };
    const dragstart = makeDragEvent('dragstart', p0, dt);
    try { source.dispatchEvent(dragstart); } catch { /* listeners may throw */ }
    if (state.cancelled) return { cancelled: true };
    if (dragstart.defaultPrevented) return { ok: false, error: 'dragstart was prevented by the page' };

    let lastTarget = source;
    let accepted = false;
    let droppedOn = null;
    const step = async p => {
      if (state.cancelled) return;
      const t = targetAt(p) || lastTarget;
      if (t !== lastTarget) {
        try { lastTarget.dispatchEvent(makeDragEvent('dragleave', p, dt)); } catch { /* best effort */ }
        try { t.dispatchEvent(makeDragEvent('dragenter', p, dt)); } catch { /* best effort */ }
        lastTarget = t;
      }
      const over = makeDragEvent('dragover', p, dt);
      try { t.dispatchEvent(over); } catch { /* best effort */ }
      if (over.defaultPrevented) accepted = true;
      state.lastPoint = { x: p.x, y: p.y };
      if (DRAG_SETTLE_MS > 0) await sleepUncancellable(DRAG_SETTLE_MS);
    };

    try {
      for (const p of dragoverPathPoints(from, to)) {
        await step(p);
        if (state.cancelled) break;
      }
      if (state.cancelled) return { cancelled: true };

      const endTarget = targetAt(to) || lastTarget;
      if (accepted) {
        const drop = makeDragEvent('drop', to, dt, 'move');
        try { endTarget.dispatchEvent(drop); } catch { /* best effort */ }
        accepted = !drop.defaultPrevented;
        droppedOn = endTarget.tagName ? endTarget.tagName.toLowerCase() : null;
      }
      if (state.cancelled) return { cancelled: true };
      try { source.dispatchEvent(makeDragEvent('dragend', to, dt, accepted ? 'move' : 'none')); } catch { /* best effort */ }
      return { ok: true, droppedOn, accepted, value: dt && dt.getData ? safeGetData(dt) : undefined };
    } finally {
      // Cancel safety: dragend on the source is ALWAYS dispatched (mirrors the
      // browser, which fires dragend even for cancelled drags).
      try { if (state.cancelled) source.dispatchEvent(makeDragEvent('dragend', state.lastPoint || to, dt, 'none')); } catch { /* best effort */ }
      try { if (lastTarget && lastTarget !== source) lastTarget.dispatchEvent(makeDragEvent('dragleave', state.lastPoint || to, dt)); } catch { /* best effort */ }
    }
  }

  function safeGetData(dt) {
    try { return dt.getData('text/plain') || undefined; } catch { return undefined; }
  }

  async function executeDrag(action) {
    const norm = normalizeDragPoints(action);
    if (norm.error) return fail(norm.error);
    const { from, to } = norm;
    const durationMs = action.durationMs === undefined ? DEFAULT_DURATION_MS : Number(action.durationMs);
    if (!Number.isFinite(durationMs) || durationMs < 0 || durationMs > MAX_DURATION_MS) {
      return fail('durationMs must be a non-negative number');
    }

    if (activeGesture) cancelGestureState();
    const state = {
      cancelled: false, pressed: false, released: true, timer: null, wake: null,
      lastPoint: { ...from }, startTarget: null, lastTarget: null, release: null
    };
    activeGesture = state;

    try {
      const desc = elementDragDescriptor(targetAt(from));
      const useHtml5 = shouldUseHtml5DnD(desc, action.mode);
      let inner;
      if (useHtml5) {
        inner = await executeHtml5Drag(from, to, action, state);
        if (inner.cancelled) return fail('cancelled');
        if (!inner.ok) return fail(inner.error);
      } else {
        // Mouse-based drag (canvas objects, Excalidraw shapes, sliders):
        // reuse the gesture pipeline along the straight path.
        const res = await executeGesture({
          points: [from, ...dragoverPathPoints(from, to, 80), to],
          durationMs,
          expectValue: action.expectValue
        });
        if (!res.success) return res;
        inner = { ok: true, value: res.value, droppedOn: elementDragDescriptor(targetAt(to)).tag, accepted: true };
      }

      const { ok, error, verification } = await verifyDragOutcome(
        action,
        { droppedOn: inner.droppedOn, accepted: inner.accepted },
        () => state.cancelled
      );
      if (state.cancelled) return fail('cancelled');
      if (!ok) {
        const res = fail(error || 'Drag verification failed');
        res.verification = verification;
        return res;
      }
      const out = { success: true, verification };
      if (inner.value !== undefined) out.value = inner.value;
      return out;
    } catch (err) {
      return fail(err?.message || String(err));
    } finally {
      if (activeGesture === state) activeGesture = null;
    }
  }

  async function executeSelectArea(action) {
    let from, to;
    if (action.rect) {
      const r = action.rect;
      if (![r.x, r.y, r.width, r.height].every(Number.isFinite) || r.width <= 0 || r.height <= 0) {
        return fail('rect must be {x,y,width,height} with positive width/height');
      }
      from = { x: r.x, y: r.y };
      to = { x: r.x + r.width, y: r.y + r.height };
    } else {
      const norm = normalizeDragPoints(action);
      if (norm.error) return fail(norm.error.replace('Drag', 'Area selection'));
      ({ from, to } = norm);
    }
    const durationMs = action.durationMs === undefined ? DEFAULT_DURATION_MS : Number(action.durationMs);
    if (!Number.isFinite(durationMs) || durationMs < 0 || durationMs > MAX_DURATION_MS) {
      return fail('durationMs must be a non-negative number');
    }

    // Selection bounds are clipped to the viewport like any gesture point.
    const { w, h } = viewport();
    if (from.x < 0 || from.y < 0 || to.x >= w || to.y >= h) {
      return fail(`Selection rect outside viewport ${w}x${h}`);
    }

    const points = rectPathPoints(from, to);
    const res = await executeGesture({ points, durationMs, expectValue: action.expectValue });
    if (!res.success) return res;

    const selection = {
      x: Math.min(from.x, to.x), y: Math.min(from.y, to.y),
      width: Math.abs(to.x - from.x), height: Math.abs(to.y - from.y)
    };
    const { ok, error, verification } = await verifyDragOutcome(
      action,
      { droppedOn: elementDragDescriptor(targetAt(to)).tag, accepted: false },
      () => false
    );
    verification.selection = selection;
    if (!ok) {
      const out = fail(error || 'Selection verification failed');
      out.verification = verification;
      return out;
    }
    return { success: true, value: selection, verification };
  }

  window.__jevExecuteDrag = executeDrag;
  window.__jevExecuteSelect = executeSelectArea;
  window.__jevDragInternals = {
    dragoverPathPoints, shouldUseHtml5DnD, normalizeDragPoints, rectPathPoints,
    elementDragDescriptor, DRAG_STEP_PX
  };

  // ─────────────────────────────── Keys ───────────────────────────────

  const MODIFIER_ALIASES = {
    ctrl: 'Control', control: 'Control', shift: 'Shift', alt: 'Alt', option: 'Alt', opt: 'Alt',
    meta: 'Meta', cmd: 'Meta', command: 'Meta', win: 'Meta', super: 'Meta'
  };
  const MODIFIER_DEFS = {
    Control: { key: 'Control', code: 'ControlLeft', keyCode: 17, modifier: 'ctrlKey' },
    Shift: { key: 'Shift', code: 'ShiftLeft', keyCode: 16, modifier: 'shiftKey' },
    Alt: { key: 'Alt', code: 'AltLeft', keyCode: 18, modifier: 'altKey' },
    Meta: { key: 'Meta', code: 'MetaLeft', keyCode: 91, modifier: 'metaKey' }
  };
  const NAMED_KEYS = {
    enter: ['Enter', 'Enter', 13], return: ['Enter', 'Enter', 13],
    tab: ['Tab', 'Tab', 9],
    escape: ['Escape', 'Escape', 27], esc: ['Escape', 'Escape', 27],
    space: [' ', 'Space', 32], spacebar: [' ', 'Space', 32],
    arrowup: ['ArrowUp', 'ArrowUp', 38], up: ['ArrowUp', 'ArrowUp', 38],
    arrowdown: ['ArrowDown', 'ArrowDown', 40], down: ['ArrowDown', 'ArrowDown', 40],
    arrowleft: ['ArrowLeft', 'ArrowLeft', 37], left: ['ArrowLeft', 'ArrowLeft', 37],
    arrowright: ['ArrowRight', 'ArrowRight', 39], right: ['ArrowRight', 'ArrowRight', 39],
    backspace: ['Backspace', 'Backspace', 8],
    delete: ['Delete', 'Delete', 46], del: ['Delete', 'Delete', 46],
    home: ['Home', 'Home', 36], end: ['End', 'End', 35],
    pageup: ['PageUp', 'PageUp', 33], pagedown: ['PageDown', 'PageDown', 34],
    insert: ['Insert', 'Insert', 45]
  };
  const PUNCT_CODES = {
    '-': ['-', 'Minus', 189], '=': ['=', 'Equal', 187],
    '[': ['[', 'BracketLeft', 219], ']': [']', 'BracketRight', 221],
    '\\': ['\\', 'Backslash', 220], ';': [';', 'Semicolon', 186],
    "'": ["'", 'Quote', 222], ',': [',', 'Comma', 188],
    '.': ['.', 'Period', 190], '/': ['/', 'Slash', 191],
    '`': ['`', 'Backquote', 192],
    ' ': [' ', 'Space', 32]
  };

  function resolveKeyDef(raw) {
    if (typeof raw !== 'string') throw new Error(`Invalid key: ${String(raw)}`);
    if (raw === ' ') return { key: ' ', code: 'Space', keyCode: 32, printable: true };
    const name = raw.trim();
    if (!name) throw new Error('Empty key name');
    const lower = name.toLowerCase();
    if (MODIFIER_ALIASES[lower]) return MODIFIER_DEFS[MODIFIER_ALIASES[lower]];
    if (MODIFIER_DEFS[name]) return MODIFIER_DEFS[name];
    if (NAMED_KEYS[lower]) {
      const [key, code, keyCode] = NAMED_KEYS[lower];
      return { key, code, keyCode, printable: key.length === 1 };
    }
    const fnMatch = /^f([1-9]|1[0-2])$/.exec(lower);
    if (fnMatch) return { key: 'F' + fnMatch[1], code: 'F' + fnMatch[1], keyCode: 111 + Number(fnMatch[1]) };
    const codeMatch = /^key([a-z])$/i.exec(name);
    if (codeMatch && name.length === 4) {
      const ch = name.slice(3);
      return { key: ch, code: 'Key' + ch.toUpperCase(), keyCode: ch.toUpperCase().charCodeAt(0), printable: true };
    }
    const digitMatch = /^digit([0-9])$/.exec(lower);
    if (digitMatch && name.length === 6) {
      const ch = name.slice(5);
      return { key: ch, code: 'Digit' + ch, keyCode: ch.charCodeAt(0), printable: true };
    }
    if (name.length === 1) {
      const ch = name;
      if (ch === ' ') return { key: ' ', code: 'Space', keyCode: 32, printable: true };
      if (ch >= 'a' && ch <= 'z') {
        return { key: ch, code: 'Key' + ch.toUpperCase(), keyCode: ch.toUpperCase().charCodeAt(0), printable: true };
      }
      if (ch >= 'A' && ch <= 'Z') {
        return { key: ch, code: 'Key' + ch, keyCode: ch.charCodeAt(0), printable: true };
      }
      if (ch >= '0' && ch <= '9') {
        return { key: ch, code: 'Digit' + ch, keyCode: ch.charCodeAt(0), printable: true };
      }
      if (PUNCT_CODES[ch]) {
        const [key, code, keyCode] = PUNCT_CODES[ch];
        return { key, code, keyCode, printable: true };
      }
      const up = ch.toUpperCase();
      return { key: ch, code: '', keyCode: up.charCodeAt(0), printable: true };
    }
    throw new Error(`Unknown key: ${raw}`);
  }

  function parseChordItem(item) {
    let parts;
    if (Array.isArray(item)) {
      parts = item.map(v => String(v));
    } else if (typeof item === 'string') {
      const trimmed = item.trim();
      if (!trimmed) throw new Error('Empty key');
      parts = trimmed.includes('+') ? trimmed.split('+').map(s => s.trim()).filter(Boolean) : [trimmed];
    } else {
      throw new Error(`Invalid key spec: ${String(item)}`);
    }
    if (!parts.length) throw new Error('Empty key chord');
    if (parts.length > 6) throw new Error('Too many keys in chord');
    const defs = parts.map(resolveKeyDef);
    for (let i = 0; i < defs.length - 1; i++) {
      if (!defs[i].modifier) throw new Error(`Only modifiers may precede the main key in a chord: ${parts.join('+')}`);
    }
    return defs;
  }

  function isModifierName(v) {
    if (typeof v !== 'string') return false;
    const lower = v.trim().toLowerCase();
    return !!(MODIFIER_ALIASES[lower] || MODIFIER_DEFS[v.trim()]);
  }

  function normalizeKeyAction(action) {
    if (!action || typeof action !== 'object') throw new Error('Keys action required');
    const chords = [];
    if (action.combo !== undefined) {
      chords.push(parseChordItem(action.combo));
    } else if (action.sequence !== undefined) {
      if (!Array.isArray(action.sequence) || !action.sequence.length) throw new Error('sequence must be a non-empty array');
      if (action.sequence.length > 50) throw new Error('Too many keys in sequence');
      for (const item of action.sequence) chords.push(parseChordItem(item));
    } else if (action.modifiers !== undefined) {
      const mods = Array.isArray(action.modifiers) ? action.modifiers : [action.modifiers];
      if (action.key === undefined) throw new Error('modifiers require key');
      chords.push(parseChordItem([...mods, action.key]));
    } else if (action.key !== undefined) {
      chords.push(parseChordItem(action.key));
    } else if (action.keys !== undefined) {
      if (typeof action.keys === 'string') {
        chords.push(parseChordItem(action.keys));
      } else if (Array.isArray(action.keys)) {
        if (!action.keys.length) throw new Error('keys must not be empty');
        if (action.keys.length > 50) throw new Error('Too many keys in sequence');
        const allStrings = action.keys.every(k => typeof k === 'string');
        const isChord = allStrings && action.keys.length > 1 &&
          action.keys.slice(0, -1).every(isModifierName) && !isModifierName(action.keys[action.keys.length - 1]);
        if (isChord) chords.push(parseChordItem(action.keys));
        else for (const k of action.keys) chords.push(parseChordItem(k));
      } else throw new Error('keys must be a string or array');
    } else {
      throw new Error('Keys action requires key, keys, combo or sequence');
    }
    if (!chords.length) throw new Error('No keys provided');
    return chords;
  }

  function describeFocus(el) {
    if (!el) return 'none';
    const tag = (el.tagName || '?').toLowerCase();
    const id = el.id ? `#${el.id}` : '';
    const role = el.getAttribute ? el.getAttribute('role') : '';
    return `${tag}${id}${role ? `[role=${role}]` : ''}`;
  }

  function matchesSelectorSafe(el, selector) {
    try {
      if (typeof selector !== 'string' || !selector) return false;
      if (el.matches && el.matches(selector)) return true;
      return !!(el.closest && el.closest(selector));
    } catch {
      return false;
    }
  }

  function checkFocus(action) {
    const active = document.activeElement;
    const spec = action.focus;
    const requireNonBody = !!action.requireFocus;
    const isBody = !active || active === document.body || active === document.documentElement;
    if (spec === true) {
      if (isBody) return { error: 'Focus check failed: no element has focus' };
    } else if (typeof spec === 'string') {
      if (!matchesSelectorSafe(active, spec)) {
        return { error: `Focus check failed: focused ${describeFocus(active)} does not match ${spec}` };
      }
    } else if (spec && typeof spec === 'object') {
      if (spec.selector !== undefined && !matchesSelectorSafe(active, spec.selector)) {
        return { error: `Focus check failed: focused ${describeFocus(active)} does not match ${spec.selector}` };
      }
      if (spec.editable) {
        if (isBody) return { error: 'Focus check failed: no editable element has focus' };
        const tag = active.tagName;
        const editable = tag === 'INPUT' || tag === 'TEXTAREA' || active.isContentEditable || (tag === 'SELECT' && !active.disabled);
        if (!editable) return { error: `Focus check failed: focused ${describeFocus(active)} is not editable` };
      }
      if (spec.not && matchesSelectorSafe(active, spec.not)) {
        return { error: `Focus check failed: focused ${describeFocus(active)} matches forbidden ${spec.not}` };
      }
    }
    if (requireNonBody && isBody) {
      return { error: 'Focus check failed: no element has focus' };
    }
    return { active };
  }

  let activeKeys = null;

  function keyFlags(defs, main) {
    const flags = { ctrlKey: false, shiftKey: false, altKey: false, metaKey: false };
    for (const d of [...defs, main]) if (d && d.modifier) flags[d.modifier] = true;
    return flags;
  }

  function dispatchKeyboard(target, type, def, flags) {
    const init = {
      key: def.key, code: def.code || '', location: def.location || 0,
      bubbles: true, cancelable: true, composed: true, view: window,
      ctrlKey: !!flags.ctrlKey, shiftKey: !!flags.shiftKey,
      altKey: !!flags.altKey, metaKey: !!flags.metaKey,
      repeat: false, isComposing: false
    };
    let ev;
    if (type === 'keypress') {
      ev = new window.KeyboardEvent(type, init);
    } else {
      ev = new window.KeyboardEvent(type, { ...init, keyCode: def.keyCode, which: def.keyCode, charCode: 0 });
    }
    const legacy = (prop, value) => {
      try {
        if (ev[prop] !== value) Object.defineProperty(ev, prop, { value, configurable: true, enumerable: true });
      } catch { /* non-configurable in some engines */ }
    };
    legacy('keyCode', def.keyCode);
    legacy('which', def.keyCode);
    legacy('charCode', type === 'keypress' ? def.keyCode : 0);
    target.dispatchEvent(ev);
  }

  function releaseHeldKeys() {
    if (!activeKeys) return;
    const held = activeKeys.held.splice(0).reverse();
    for (const h of held) {
      try { dispatchKeyboard(h.target, 'keyup', h.def, h.flags); } catch { /* best effort */ }
    }
  }

  function cancelKeysState() {
    if (!activeKeys) return false;
    activeKeys.cancelled = true;
    try { activeKeys.wake?.(); } catch { /* noop */ }
    releaseHeldKeys();
    return true;
  }

  async function dispatchChordUi(chord) {
    const state = activeKeys;
    const target = document.activeElement || document.body || document.documentElement;
    if (!target) throw new Error('No keyboard event target');
    const hasMain = chord.length > 1 || !chord[0].modifier;
    const mods = hasMain ? chord.slice(0, -1) : chord;
    const main = hasMain ? chord[chord.length - 1] : null;
    const flags = keyFlags([], null);
    const hold = def => {
      state.held.push({ target, def, flags: { ...flags } });
    };
    for (const mod of mods) {
      if (state.cancelled) return;
      flags[mod.modifier] = true;
      hold(mod);
      dispatchKeyboard(target, 'keydown', mod, flags);
      if (state.cancelled) { releaseHeldKeys(); return; }
    }
    if (main) {
      if (state.cancelled) return;
      hold(main);
      dispatchKeyboard(target, 'keydown', main, flags);
      if (state.cancelled) { releaseHeldKeys(); return; }
      if (main.printable || main.key === 'Enter') {
        dispatchKeyboard(target, 'keypress', main, flags);
        if (state.cancelled) { releaseHeldKeys(); return; }
      }
      // Pop the main key and send its keyup (also removes it from held).
      const idx = state.held.findIndex(h => h.def === main && h.target === target);
      if (idx >= 0) state.held.splice(idx, 1);
      dispatchKeyboard(target, 'keyup', main, flags);
      if (state.cancelled) { releaseHeldKeys(); return; }
    }
    for (let i = mods.length - 1; i >= 0; i--) {
      const mod = mods[i];
      if (state.cancelled) return;
      const idx = state.held.findIndex(h => h.def === mod && h.target === target);
      if (idx >= 0) state.held.splice(idx, 1);
      dispatchKeyboard(target, 'keyup', mod, flags);
      flags[mod.modifier] = false;
    }
  }

  async function executeKeys(action) {
    let chords;
    try {
      chords = normalizeKeyAction(action);
    } catch (err) {
      return fail(err?.message || String(err));
    }
    const focusCheck = checkFocus(action);
    if (focusCheck.error) return fail(focusCheck.error);
    if (activeKeys) cancelKeysState();

    const state = { cancelled: false, held: [], wake: null, timer: null };
    activeKeys = state;
    try {
      for (let i = 0; i < chords.length; i++) {
        if (state.cancelled) return fail('cancelled');
        const again = checkFocus(action);
        if (again.error) return fail(again.error);
        await dispatchChordUi(chords[i]);
        if (state.cancelled) { releaseHeldKeys(); return fail('cancelled'); }
        const gap = Number(action.gapMs ?? action.delayMs ?? 0);
        if (i < chords.length - 1 && Number.isFinite(gap) && gap > 0) {
          await new Promise(resolve => {
            state.wake = () => {
              if (state.timer !== null) { clearTimeout(state.timer); state.timer = null; }
              state.wake = null;
              resolve();
            };
            state.timer = setTimeout(() => {
              state.timer = null;
              state.wake = null;
              resolve();
            }, Math.min(gap, 5000));
          });
        }
      }
      if (state.cancelled) return fail('cancelled');
      return { success: true };
    } catch (err) {
      releaseHeldKeys();
      return fail(err?.message || String(err));
    } finally {
      releaseHeldKeys();
      if (state.timer !== null) { try { clearTimeout(state.timer); } catch { /* noop */ } }
      if (activeKeys === state) activeKeys = null;
    }
  }

  // ────────────────────────────── Hints ───────────────────────────────

  const hintState = {
    host: null,
    shadow: null,
    visible: false,
    text: '',
    frameRect: null,
    arrow: null,
    waiters: new Set(),
    clearTimer: null,
    visual: null
  };

  const HINT_STYLE = `
    :host { all: initial !important; position: fixed !important; inset: 0 !important; z-index: 2147483646 !important;
      display: block !important; pointer-events: none !important; }
    .jev-hint-root { position: fixed; inset: 0; pointer-events: none; overflow: hidden;
      font-family: "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
    .jev-frame { position: absolute; box-sizing: border-box; pointer-events: none; border: 2px solid #00ff41;
      border-radius: 4px; box-shadow: 0 0 0 3px rgba(0,255,65,.22), 0 0 14px rgba(0,255,65,.55);
      background: rgba(0,255,65,.06); animation: jev-hint-pulse 1.6s ease-in-out infinite; }
    .jev-arrow { position: absolute; left: 0; top: 0; width: 100%; height: 100%; overflow: visible;
      pointer-events: none; filter: drop-shadow(0 0 4px rgba(0,255,65,.75)); }
    .jev-bubble { position: absolute; box-sizing: border-box; max-width: 280px; padding: 7px 10px;
      background: #0a0a0a; color: #00ff41; border: 1px solid #00ff41; border-radius: 4px;
      font-size: 12px; line-height: 1.45; white-space: pre-wrap; word-break: break-word;
      box-shadow: 0 0 12px rgba(0,255,65,.35); pointer-events: none; }
    @keyframes jev-hint-pulse {
      0%, 100% { box-shadow: 0 0 0 3px rgba(0,255,65,.22), 0 0 14px rgba(0,255,65,.55); }
      50% { box-shadow: 0 0 0 5px rgba(0,255,65,.10), 0 0 20px rgba(0,255,65,.75); }
    }
    /* VIS-02: live hand-drawn outline — draw-in via stroke-dashoffset (~450ms);
       prefers-reduced-motion paints it instantly. --jev-dlen is set inline
       per path (computed polyline length + headroom). */
    .jev-hand-svg { position: absolute; left: 0; top: 0; width: 100%; height: 100%;
      overflow: visible; pointer-events: none; }
    .jev-hand-path { fill: none; stroke: #00ff41; stroke-width: 2.5;
      stroke-linecap: round; stroke-linejoin: round;
      filter: drop-shadow(0 0 6px rgba(0,255,65,.6));
      stroke-dashoffset: var(--jev-dlen, 1200);
      animation: jev-draw 450ms ease-out forwards; }
    @keyframes jev-draw {
      from { stroke-dashoffset: var(--jev-dlen, 1200); }
      to { stroke-dashoffset: 0; }
    }
    @media (prefers-reduced-motion: reduce) {
      .jev-hand-path { animation: none; stroke-dashoffset: 0 !important; }
    }
  `;

  function ensureHintHost() {
    if (hintState.host && hintState.host.isConnected && hintState.shadow) return hintState.host;
    const old = document.getElementById ? document.getElementById(HINT_HOST_ID) : null;
    if (old && old.parentNode) old.parentNode.removeChild(old);
    const host = document.createElement('div');
    host.id = HINT_HOST_ID;
    host.setAttribute('aria-hidden', 'true');
    host.setAttribute('data-jev-internal', 'hint');
    host.setAttribute('tabindex', '-1');
    host.style.cssText =
      'position:fixed!important;inset:0!important;display:block!important;pointer-events:none!important;' +
      'z-index:2147483646!important;width:auto!important;height:auto!important;margin:0!important;padding:0!important;' +
      'border:0!important;background:none!important;overflow:visible!important;';
    try { host.inert = true; } catch { /* older engines */ }
    const shadow = host.attachShadow ? host.attachShadow({ mode: 'closed' }) : null;
    if (!shadow) return null;
    const style = document.createElement('style');
    style.textContent = HINT_STYLE;
    shadow.appendChild(style);
    const root = document.createElement('div');
    root.className = 'jev-hint-root';
    root.style.pointerEvents = 'none';
    shadow.appendChild(root);
    hintState.host = host;
    hintState.shadow = shadow;
    hintState.visual = { root, style, frame: null, arrow: null, bubble: null };
    (document.documentElement || document.body).appendChild(host);
    return host;
  }

  function resolveTargetRef(ref) {
    if (ref == null) return { error: 'Empty target' };
    if (typeof ref === 'string') {
      let el = null;
      try { el = document.querySelector(ref); } catch { return { error: `Invalid selector: ${ref}` }; }
      if (!el) return { error: `Target not found: ${ref}` };
      return { element: el, rect: elementToRect(el) };
    }
    if (typeof ref === 'object') {
      if (typeof ref.getBoundingClientRect === 'function') {
        return { element: ref, rect: elementToRect(ref) };
      }
      if (Number.isFinite(ref.x) && Number.isFinite(ref.y)) {
        if (Number.isFinite(ref.width) || Number.isFinite(ref.w) || Number.isFinite(ref.height) || Number.isFinite(ref.h)) {
          const rect = normalizeRect(ref);
          if (!rect) return { error: 'Invalid target rect' };
          return { rect };
        }
        return { point: { x: ref.x, y: ref.y } };
      }
    }
    return { error: 'Unsupported target reference' };
  }

  function normalizeRect(r) {
    if (!r) return null;
    const x = Number(r.x ?? r.left);
    const y = Number(r.y ?? r.top);
    const width = Number(r.width ?? r.w);
    const height = Number(r.height ?? r.h);
    if (![x, y, width, height].every(Number.isFinite) || width < 0 || height < 0) return null;
    return { x, y, width, height };
  }

  function elementToRect(el) {
    try {
      return normalizeRect(el.getBoundingClientRect());
    } catch { return null; }
  }

  function rectCenter(r) { return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }

  function clampPoint(p, vp, margin = 8) {
    return {
      x: Math.max(margin, Math.min(p.x, Math.max(margin, vp.w - margin))),
      y: Math.max(margin, Math.min(p.y, Math.max(margin, vp.h - margin)))
    };
  }

  function bubblePlacement(text, frameRect, arrowTo, vp) {
    const lines = String(text).split('\n');
    const longest = lines.reduce((m, l) => Math.max(m, l.length), 0);
    const width = Math.max(64, Math.min(280, longest * 7.5 + 24));
    const height = Math.max(26, lines.length * 17 + 16);
    let x, y;
    if (frameRect) {
      x = frameRect.x;
      y = frameRect.y + frameRect.height + 14;
      if (y + height > vp.h - 8) y = frameRect.y - height - 14;
    } else if (arrowTo) {
      x = arrowTo.x + 18;
      y = arrowTo.y - height - 18;
      if (y < 8) y = arrowTo.y + 18;
    } else {
      x = 16;
      y = 16;
    }
    x = Math.max(8, Math.min(x, Math.max(8, vp.w - width - 8)));
    y = Math.max(8, Math.min(y, Math.max(8, vp.h - height - 8)));
    return { x, y, width, height };
  }

  function rectEdgePoint(rect, toward) {
    const c = rectCenter(rect);
    const dx = toward.x - c.x, dy = toward.y - c.y;
    if (!dx && !dy) return { x: c.x, y: c.y };
    const sx = dx ? (rect.width / 2 + 8) / Math.abs(dx) : Infinity;
    const sy = dy ? (rect.height / 2 + 8) / Math.abs(dy) : Infinity;
    const s = Math.min(sx, sy);
    return { x: c.x + dx * s, y: c.y + dy * s };
  }

  function arrowGeometry(from, to) {
    const dx = to.x - from.x, dy = to.y - from.y;
    const dist = Math.hypot(dx, dy);
    if (dist < 2) return { line: null, head: [to, to, to], from, to };
    const ux = dx / dist, uy = dy / dist;
    const px = -uy, py = ux;
    const headLen = Math.min(18, dist * 0.5);
    const headW = Math.min(8, headLen * 0.45);
    const base = { x: to.x - ux * headLen, y: to.y - uy * headLen };
    const lineEnd = { x: to.x - ux * Math.min(headLen, Math.max(0, dist - 2)), y: to.y - uy * Math.min(headLen, Math.max(0, dist - 2)) };
    const head = [
      to,
      { x: base.x + px * headW, y: base.y + py * headW },
      { x: base.x - px * headW, y: base.y - py * headW }
    ];
    return { line: { x1: from.x, y1: from.y, x2: lineEnd.x, y2: lineEnd.y }, head, from, to };
  }

  function clearHintTimer() {
    if (hintState.clearTimer !== null) {
      try { clearTimeout(hintState.clearTimer); } catch { /* noop */ }
      hintState.clearTimer = null;
    }
  }

  function removeHintHost() {
    clearHintTimer();
    const host = hintState.host;
    hintState.host = null;
    hintState.shadow = null;
    hintState.visible = false;
    hintState.text = '';
    hintState.frameRect = null;
    hintState.arrow = null;
    hintState.visual = null;
    if (host && host.parentNode) {
      try { host.parentNode.removeChild(host); } catch { /* already detached */ }
    }
  }

  // VIS-02: outline generator — prefers the deterministic JevVisual paths
  // (organic wobble, reproducible per seed); falls back to a plain smooth
  // oval when the module did not load (fail-open, no hard dependency).
  function handdrawnOutlineFor(rect, opts = {}) {
    try {
      if (window.JevVisual && typeof window.JevVisual.handdrawnOutline === 'function') {
        return window.JevVisual.handdrawnOutline(rect, { ellipse: !!opts.ellipse, seed: 7 });
      }
    } catch { /* fall through to local fallback */ }
    try {
      return fallbackHanddrawnOutline(rect);
    } catch { return null; } // → caller draws the plain rect frame
  }

  function fallbackHanddrawnOutline(rect) {
    const pad = 7;
    const r = {
      x: Number(rect?.x) || 0,
      y: Number(rect?.y) || 0,
      w: Math.max(2, Number(rect?.width ?? rect?.w) || 0),
      h: Math.max(2, Number(rect?.height ?? rect?.h) || 0)
    };
    const cx = r.x + r.w / 2, cy = r.y + r.h / 2;
    const rx = r.w / 2 + pad + 2, ry = r.h / 2 + pad + 2;
    const points = [];
    const steps = 14;
    for (let i = 0; i < steps; i++) {
      const angle = (i / steps) * Math.PI * 2;
      points.push({ x: cx + Math.cos(angle) * rx, y: cy + Math.sin(angle) * ry });
    }
    let d = `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
    for (let i = 1; i < points.length; i++) {
      d += ` L ${points[i].x.toFixed(1)} ${points[i].y.toFixed(1)}`;
    }
    d += ' Z';
    return { d, length: fallbackPolylineLength(points), points };
  }

  function fallbackPolylineLength(points) {
    let len = 0;
    for (let i = 1; i < points.length; i++) {
      len += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
    }
    return len;
  }

  // Sharp-rect fallback used only when even the local outline generator fails.
  function handdrawnRectFallback(root, frameRect) {
    const f = document.createElement('div');
    f.className = 'jev-frame';
    f.style.cssText =
      `position:absolute;box-sizing:border-box;pointer-events:none;left:${frameRect.x}px;top:${frameRect.y}px;` +
      `width:${frameRect.width}px;height:${frameRect.height}px;`;
    root.appendChild(f);
  }

  function showHint(options = {}) {
    if (!options || typeof options !== 'object') return fail('Hint options required');
    const vp = viewport();
    const conf = options.hint && typeof options.hint === 'object' ? options.hint : options;
    const targetRef = conf.target !== undefined ? resolveTargetRef(conf.target) : null;
    if (targetRef?.error) return fail(targetRef.error);

    let frameRect = null;
    const frameConf = conf.frame !== undefined ? conf.frame : (conf.target !== undefined ? true : undefined);
    if (frameConf !== undefined && frameConf !== false && frameConf !== null) {
      if (frameConf === true) {
        if (targetRef?.rect) frameRect = targetRef.rect;
        else if (targetRef?.point) frameRect = { x: targetRef.point.x - 8, y: targetRef.point.y - 8, width: 16, height: 16 };
      } else {
        const ref = resolveTargetRef(frameConf);
        if (ref.error) return fail(ref.error);
        if (ref.rect) frameRect = ref.rect;
      }
    }
    if (frameRect) {
      frameRect = {
        x: frameRect.x - 4, y: frameRect.y - 4,
        width: frameRect.width + 8, height: frameRect.height + 8
      };
    }

    let arrowTo = null, arrowFrom = null;
    const arrowConf = conf.arrow;
    if (arrowConf !== undefined && arrowConf !== false && arrowConf !== null) {
      if (arrowConf === true) {
        if (frameRect) arrowTo = rectCenter(frameRect);
        else if (targetRef?.rect) arrowTo = rectCenter(targetRef.rect);
        else if (targetRef?.point) arrowTo = targetRef.point;
      } else if (typeof arrowConf === 'object' && (arrowConf.to !== undefined || arrowConf.from !== undefined)) {
        if (arrowConf.to !== undefined) {
          const ref = resolveTargetRef(arrowConf.to);
          if (ref.error) return fail(ref.error);
          arrowTo = ref.rect ? rectCenter(ref.rect) : ref.point;
        }
        if (arrowConf.from !== undefined) {
          const ref = resolveTargetRef(arrowConf.from);
          if (ref.error) return fail(ref.error);
          arrowFrom = ref.rect ? rectCenter(ref.rect) : ref.point;
        }
        if (!arrowTo) {
          if (frameRect) arrowTo = rectCenter(frameRect);
          else if (targetRef?.rect) arrowTo = rectCenter(targetRef.rect);
          else if (targetRef?.point) arrowTo = targetRef.point;
        }
      } else {
        const ref = resolveTargetRef(arrowConf);
        if (ref.error) return fail(ref.error);
        arrowTo = ref.rect ? rectCenter(ref.rect) : ref.point;
      }
    } else if (arrowConf === undefined && targetRef && frameRect) {
      arrowTo = targetRef.rect ? rectCenter(targetRef.rect) : targetRef.point;
    }
    if (arrowTo) arrowTo = clampPoint(arrowTo, vp);

    const text = conf.text !== undefined && conf.text !== null ? String(conf.text) : '';
    if (!text && !frameRect && !arrowTo) {
      clearHint();
      return { success: true };
    }

    const host = ensureHintHost();
    if (!host || !hintState.visual) return fail('Hint overlay unavailable');
    const { root } = hintState.visual;
    while (root.firstChild) root.removeChild(root.firstChild);

    // VIS-02: hand-drawn is the DEFAULT drawing for framed/circle hints
    // (style:'rect' opts back to the sharp CSS frame). circle:true shapes the
    // outline as an organic oval; otherwise it hugs the frame rect.
    const styleConf = String(conf.style || '').toLowerCase();
    const handdrawn = styleConf ? styleConf === 'handdrawn' : true;
    const ellipseShape = conf.circle === true || styleConf === 'circle';

    if (frameRect && handdrawn) {
      const outline = handdrawnOutlineFor(frameRect, { ellipse: ellipseShape });
      if (outline) {
        const svg = document.createElementNS(SVG_NS, 'svg');
        svg.setAttribute('class', 'jev-hand-svg');
        svg.setAttribute('width', String(vp.w || 1));
        svg.setAttribute('height', String(vp.h || 1));
        svg.style.cssText = 'position:absolute;left:0;top:0;width:100%;height:100%;overflow:visible;pointer-events:none;';
        const path = document.createElementNS(SVG_NS, 'path');
        path.setAttribute('class', 'jev-hand-path');
        path.setAttribute('d', outline.d);
        // Dash-draw needs the real path length; +8% headroom keeps the whole
        // stroke visible when smoothing shortens the rendered curve slightly.
        const dashLen = Math.ceil(outline.length * 1.08);
        path.style.strokeDasharray = String(dashLen);
        const reducedMotion = (() => {
          try { return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches); }
          catch { return false; }
        })();
        if (!reducedMotion) path.style.setProperty('--jev-dlen', String(dashLen));
        else path.style.strokeDashoffset = '0';
        path.style.pointerEvents = 'none';
        svg.appendChild(path);
        root.appendChild(svg);
      } else {
        handdrawnRectFallback(root, frameRect);
      }
    } else if (frameRect) {
      const f = document.createElement('div');
      f.className = 'jev-frame';
      f.style.cssText =
        `position:absolute;box-sizing:border-box;pointer-events:none;left:${frameRect.x}px;top:${frameRect.y}px;` +
        `width:${frameRect.width}px;height:${frameRect.height}px;`;
      root.appendChild(f);
    }

    const bubbleRect = text ? bubblePlacement(text, frameRect, arrowTo, vp) : null;
    let bubbleEl = null;
    if (text && bubbleRect) {
      bubbleEl = document.createElement('div');
      bubbleEl.className = 'jev-bubble';
      bubbleEl.style.cssText =
        `position:absolute;box-sizing:border-box;pointer-events:none;left:${bubbleRect.x}px;top:${bubbleRect.y}px;` +
        `width:${bubbleRect.width}px;max-width:280px;`;
      bubbleEl.textContent = text;
      root.appendChild(bubbleEl);
    }

    let arrowInfo = null;
    if (arrowTo) {
      let from = arrowFrom ? clampPoint(arrowFrom, vp) : null;
      if (!from) {
        if (bubbleRect) from = rectEdgePoint(bubbleRect, arrowTo);
        else {
          const angle = -Math.PI * 0.75;
          const d = Math.min(90, Math.max(40, vp.w * 0.08));
          from = clampPoint({ x: arrowTo.x + Math.cos(angle) * d, y: arrowTo.y + Math.sin(angle) * d }, vp);
        }
      }
      const geo = arrowGeometry(from, arrowTo);
      const svg = document.createElementNS(SVG_NS, 'svg');
      svg.setAttribute('class', 'jev-arrow');
      svg.setAttribute('width', String(vp.w || 1));
      svg.setAttribute('height', String(vp.h || 1));
      svg.style.cssText = 'position:absolute;left:0;top:0;width:100%;height:100%;overflow:visible;pointer-events:none;';
      if (geo.line) {
        const line = document.createElementNS(SVG_NS, 'line');
        line.setAttribute('x1', geo.line.x1.toFixed(1));
        line.setAttribute('y1', geo.line.y1.toFixed(1));
        line.setAttribute('x2', geo.line.x2.toFixed(1));
        line.setAttribute('y2', geo.line.y2.toFixed(1));
        line.setAttribute('stroke', '#00ff41');
        line.setAttribute('stroke-width', '3');
        line.setAttribute('stroke-linecap', 'round');
        line.style.pointerEvents = 'none';
        svg.appendChild(line);
      }
      const head = document.createElementNS(SVG_NS, 'polygon');
      head.setAttribute('points', geo.head.map(p => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' '));
      head.setAttribute('fill', '#00ff41');
      head.setAttribute('stroke', '#000');
      head.setAttribute('stroke-width', '1');
      head.style.pointerEvents = 'none';
      svg.appendChild(head);
      root.appendChild(svg);
      arrowInfo = { from: geo.from, to: geo.to };
    }

    hintState.visible = true;
    hintState.text = text;
    hintState.frameRect = frameRect;
    hintState.arrow = arrowInfo;
    hintState.visual.frame = frameRect;
    hintState.visual.arrow = arrowInfo;
    hintState.visual.bubble = bubbleEl;

    clearHintTimer();
    const durationMs = Number(conf.durationMs || 0);
    if (Number.isFinite(durationMs) && durationMs > 0) {
      hintState.clearTimer = setTimeout(() => {
        hintState.clearTimer = null;
        if (!hintState.waiters.size) removeHintHost();
      }, Math.min(durationMs, 60000));
    }
    return { success: true };
  }

  function clearHint(cancelWaiters = false) {
    clearHintTimer();
    if (cancelWaiters) cancelWaitersNow();
    removeHintHost();
  }

  function cancelWaitersNow() {
    const waiters = [...hintState.waiters];
    for (const w of waiters) {
      try { w.finish({ success: false, error: 'cancelled' }); } catch { /* noop */ }
    }
  }

  function describeEventTarget(el) {
    if (!el) return null;
    return {
      tag: String(el.tagName || '').toLowerCase(),
      id: el.id || '',
      role: el.getAttribute ? (el.getAttribute('role') || '') : ''
    };
  }

  function normalizeKeyForCompare(k) {
    if (k == null) return '';
    const s = String(k);
    const lower = s.toLowerCase();
    if (lower === 'spacebar' || s === ' ') return ' ';
    const named = { esc: 'Escape', return: 'Enter', up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight' };
    return named[lower] || s;
  }

  function eventKindOf(type) {
    if (type === 'keydown') return 'key';
    if (type === 'input' || type === 'change') return type;
    return 'pointer';
  }

  function targetMatchesSelector(target, selector) {
    try {
      if (!target) return false;
      if (target.closest && target.closest(selector)) return true;
      return !!(target.matches && target.matches(selector));
    } catch { return false; }
  }

  function expectedMatches(expected, event, kind) {
    if (expected === undefined || expected === null) return true;
    if (Array.isArray(expected)) return expected.some(e => expectedMatches(e, event, kind));
    if (typeof expected === 'function') {
      try { return !!expected(event); } catch { return false; }
    }
    if (typeof expected === 'string') {
      if (kind === 'key') return normalizeKeyForCompare(event.key) === normalizeKeyForCompare(expected);
      return targetMatchesSelector(event.target, expected);
    }
    if (typeof expected === 'object') {
      const ek = expected.kind;
      if (ek !== undefined) {
        const compatible = ek === kind ||
          (ek === 'click' && kind === 'pointer') ||
          (ek === 'pointer' && kind === 'pointer') ||
          (ek === 'pointerdown' && event.type === 'pointerdown') ||
          (ek === 'mousedown' && event.type === 'mousedown') ||
          (ek === 'click' && event.type === 'click') ||
          (ek === 'key' && kind === 'key') ||
          (ek === 'keydown' && kind === 'key') ||
          (ek === 'input' && kind === 'input') ||
          (ek === 'change' && kind === 'change');
        if (!compatible) return false;
      }
      if (expected.key !== undefined) {
        if (kind !== 'key' || normalizeKeyForCompare(event.key) !== normalizeKeyForCompare(expected.key)) return false;
      }
      if (expected.selector !== undefined && !targetMatchesSelector(event.target, expected.selector)) return false;
      if (expected.button !== undefined && event.button !== expected.button) return false;
      if (expected.ctrlKey !== undefined && !!event.ctrlKey !== !!expected.ctrlKey) return false;
      if (expected.shiftKey !== undefined && !!event.shiftKey !== !!expected.shiftKey) return false;
      if (expected.altKey !== undefined && !!event.altKey !== !!expected.altKey) return false;
      if (expected.metaKey !== undefined && !!event.metaKey !== !!expected.metaKey) return false;
      return true;
    }
    return false;
  }

  function waitForAction(options = {}) {
    if (!options || typeof options !== 'object') return Promise.resolve(fail('Options required'));
    const hasInlineHint = options.hint || options.text !== undefined || options.target !== undefined ||
      options.frame !== undefined || options.arrow !== undefined;
    if (options.hint) {
      const shown = showHint(options.hint);
      if (!shown.success) return Promise.resolve(shown);
    } else if (hasInlineHint) {
      const shown = showHint(options);
      if (!shown.success) return Promise.resolve(shown);
    }
    return new Promise(resolve => {
      const waiter = { finished: false, finish: null };
      const cleanup = () => {
        if (waiter.finished) return;
        waiter.finished = true;
        hintState.waiters.delete(waiter);
        if (waiter.timer !== null) { try { clearTimeout(waiter.timer); } catch { /* noop */ } }
        for (const [type, handler] of waiter.listeners) {
          try { window.removeEventListener(type, handler, true); } catch { /* noop */ }
        }
      };
      waiter.listeners = [];
      waiter.timer = null;
      waiter.finish = result => {
        if (waiter.finished) return;
        cleanup();
        resolve(result);
      };

      const kinds = ['pointerdown', 'mousedown', 'click', 'keydown', 'input', 'change'];
      const onUserEvent = event => {
        if (!event || event.isTrusted !== true) return;
        const type = event.type;
        const kind = eventKindOf(type);
        const matched = expectedMatches(options.expected, event, kind);
        const targetInfo = describeEventTarget(event.target);
        const info = {
          success: true, matched, kind, eventType: type,
          key: event.key !== undefined ? String(event.key) : undefined,
          target: targetInfo
        };
        let nextHint = null;
        if (typeof options.onAction === 'function') {
          try { nextHint = options.onAction(event, info); } catch { nextHint = null; }
        }
        if (!nextHint && options.after) nextHint = options.after;
        if (!nextHint && options.next) nextHint = options.next;
        cleanup();
        hintState.waiters.delete(waiter);
        let hintUpdated = false;
        if (nextHint && typeof nextHint === 'object') {
          const shown = showHint(nextHint);
          hintUpdated = !!shown.success;
          if (!shown.success) info.hintError = shown.error;
        } else if (typeof options.updateHint === 'function') {
          const txt = options.updateHint(event, info);
          if (typeof txt === 'string') {
            hintState.text = txt;
            if (hintState.visual?.bubble) hintState.visual.bubble.textContent = txt;
            hintUpdated = true;
          }
        }
        info.hintUpdated = hintUpdated;
        resolve(info);
      };
      for (const type of kinds) {
        const handler = e => onUserEvent(e);
        waiter.listeners.push([type, handler]);
        window.addEventListener(type, handler, true);
      }
      const timeoutMs = Number(options.timeoutMs || 0);
      if (Number.isFinite(timeoutMs) && timeoutMs > 0) {
        waiter.timer = setTimeout(() => {
          waiter.finish({ success: false, error: 'timeout', matched: false });
        }, Math.min(timeoutMs, 600000));
      }
      hintState.waiters.add(waiter);
    });
  }

  function cancelHint() {
    clearHintTimer();
    cancelWaitersNow();
    removeHintHost();
    return true;
  }

  function cancelGesture() {
    const a = cancelGestureState();
    const b = cancelKeysState();
    return a || b;
  }

  // ────────────────────── Region selection (VIS-03) ──────────────────────
  // Fullscreen transparent overlay the user draws a free lasso on. While
  // selecting, pointer-events:auto + cursor:crosshair (the only Jevski
  // overlay that takes the pointer); on pointerup it returns to
  // pointer-events:none, keeps a light outline for ~2s, then removes itself.
  // The host carries data-jev-internal, so the overlay never reaches a DOM
  // snapshot and never becomes a clickable element in one.

  const REGION_HOST_ID = '__jev-region-host';
  const REGION_MIN_BBOX = 12;
  const REGION_FADE_MS = 2200;
  const REGION_MAX_TEXT_CHARS = 1200;
  const REGION_MAX_ELEMENTS = 30;

  const REGION_STYLE = `
    :host { all: initial !important; position: fixed !important; inset: 0 !important; z-index: 2147483646 !important;
      display: block !important; }
    .jev-region-root { position: fixed; inset: 0; cursor: crosshair; touch-action: none;
      background: rgba(0,255,65,.02); }
    .jev-region-root.done { pointer-events: none; cursor: default; opacity: .85;
      transition: opacity .5s ease .6s; }
    .jev-region-svg { position: absolute; left: 0; top: 0; width: 100%; height: 100%;
      overflow: visible; pointer-events: none; }
    .jev-region-live { fill: rgba(0,255,65,.07); stroke: #00ff41; stroke-width: 2;
      stroke-linecap: round; stroke-linejoin: round;
      filter: drop-shadow(0 0 5px rgba(0,255,65,.55)); pointer-events: none; }
    .jev-region-final { fill: rgba(0,255,65,.05); stroke: #00ff41; stroke-width: 2;
      pointer-events: none; animation: jev-region-fade 1.6s ease .6s forwards; }
    .jev-region-bbox { fill: none; stroke: rgba(0,255,65,.45); stroke-width: 1;
      stroke-dasharray: 4 4; pointer-events: none; animation: jev-region-fade 1.6s ease .6s forwards; }
    .jev-region-label { position: absolute; top: 10px; left: 50%; transform: translateX(-50%);
      max-width: 460px; box-sizing: border-box; padding: 6px 10px; pointer-events: none;
      background: #0a0a0a; color: #00ff41; border: 1px solid #00ff41; border-radius: 4px;
      font-family: "JetBrains Mono", ui-monospace, Menlo, Consolas, monospace;
      font-size: 11px; line-height: 1.4; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
      box-shadow: 0 0 12px rgba(0,255,65,.35); }
    @keyframes jev-region-fade { to { opacity: 0; } }
    @media (prefers-reduced-motion: reduce) {
      .jev-region-final, .jev-region-bbox { animation: none; opacity: 1; }
      .jev-region-root.done { transition: none; }
    }
  `;

  let regionSession = null;

  function regionPointInPoly(p, polygon) {
    if (!p || !Array.isArray(polygon) || polygon.length < 3) return false;
    let inside = false;
    for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
      const xi = polygon[i].x, yi = polygon[i].y;
      const xj = polygon[j].x, yj = polygon[j].y;
      const intersects = ((yi > p.y) !== (yj > p.y)) &&
        (p.x < (xj - xi) * (p.y - yi) / ((yj - yi) || 1e-12) + xi);
      if (intersects) inside = !inside;
    }
    return inside;
  }

  function regionPolygonBBox(points) {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const p of points) {
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
    }
    return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
  }

  function polylineToPathD(points) {
    if (!Array.isArray(points) || !points.length) return '';
    let d = `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
    for (let i = 1; i < points.length; i++) {
      d += ` L ${points[i].x.toFixed(1)} ${points[i].y.toFixed(1)}`;
    }
    return d;
  }

  function ensureRegionHost() {
    if (regionSession && regionSession.host && regionSession.host.isConnected) return regionSession;
    const old = document.getElementById ? document.getElementById(REGION_HOST_ID) : null;
    if (old && old.parentNode) old.parentNode.removeChild(old);
    const host = document.createElement('div');
    host.id = REGION_HOST_ID;
    host.setAttribute('aria-hidden', 'true');
    host.setAttribute('data-jev-internal', 'region');
    host.setAttribute('tabindex', '-1');
    host.style.cssText =
      'position:fixed!important;inset:0!important;display:block!important;' +
      'z-index:2147483646!important;width:auto!important;height:auto!important;margin:0!important;padding:0!important;';
    const shadow = host.attachShadow ? host.attachShadow({ mode: 'closed' }) : null;
    if (!shadow) return null;
    const style = document.createElement('style');
    style.textContent = REGION_STYLE;
    shadow.appendChild(style);
    const root = document.createElement('div');
    root.className = 'jev-region-root';
    shadow.appendChild(root);
    (document.documentElement || document.body).appendChild(host);
    regionSession = { host, shadow, root, points: [], svg: null, livePath: null,
      done: null, timer: null, listeners: [], removed: false };
    return regionSession;
  }

  function teardownRegionSession(session) {
    if (!session) return;
    session.removed = true;
    for (const [target, type, handler, capture] of session.listeners) {
      try { target.removeEventListener(type, handler, capture); } catch { /* noop */ }
    }
    session.listeners = [];
    if (session.timer !== null) { try { clearTimeout(session.timer); } catch { /* noop */ } }
    if (session.host && session.host.parentNode) {
      try { session.host.parentNode.removeChild(session.host); } catch { /* already detached */ }
    }
    if (regionSession === session) regionSession = null;
  }

  function regionElementLabel(el) {
    const attr = name => { try { return el.getAttribute ? el.getAttribute(name) : null; } catch { return null; } };
    const svgTitle = el.tagName && String(el.tagName).toLowerCase() === 'svg'
      ? (el.querySelector && el.querySelector('title')?.textContent) || ''
      : '';
    let label = attr('aria-label') || attr('alt') || attr('data-emoji') || attr('title') || svgTitle || attr('placeholder') ||
      (el.type === 'submit' ? el.value : '') ||
      (el.tagName === 'INPUT' || el.tagName === 'SELECT' ? attr('name') || '' : '') ||
      (el.innerText || el.textContent || '');
    label = String(label || '').replace(/\s+/g, ' ').trim().slice(0, 80);
    if (!label && ['img', 'svg', 'canvas', 'video'].includes(String(el.tagName || '').toLowerCase())) {
      return String(el.tagName).toLowerCase();
    }
    return label;
  }

  function regionCollectElements(polygon, bbox) {
    const SEL = 'a[href],button,input:not([type=hidden]),textarea,select,summary,[contenteditable="true"],' +
      '[role="button"],[role="link"],[role="menuitem"],[role="tab"],[role="checkbox"],[role="radio"],' +
      '[role="switch"],[role="option"],[role="combobox"],[role="textbox"],[role="searchbox"],[role="slider"],' +
      '[onclick],img,svg,canvas,video,[role="img"]';
    let els = [];
    try { els = [...document.querySelectorAll(SEL)]; } catch { return []; }
    const box = bbox || regionPolygonBBox(polygon);
    const out = [];
    const seen = new Set();
    for (const el of els) {
      if (out.length >= REGION_MAX_ELEMENTS) break;
      if (el.closest && el.closest('[data-jev-internal]')) continue;
      let r;
      try { r = el.getBoundingClientRect(); } catch { continue; }
      if (!r || r.width <= 0 || r.height <= 0) continue;
      const center = { x: r.x + r.width / 2, y: r.y + r.height / 2 };
      const insidePoly = regionPointInPoly(center, polygon);
      const intersectsBbox = box && r.x < box.x + box.w && r.x + r.width > box.x &&
        r.y < box.y + box.h && r.y + r.height > box.y &&
        r.width <= box.w * 2.5 && r.height <= box.h * 2.5;
      if (!insidePoly && !intersectsBbox) continue;
      const label = regionElementLabel(el);
      if (!label) continue;
      const tag = String(el.tagName || '').toLowerCase();
      const key = tag + ':' + label.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ tag, label, role: (el.getAttribute && el.getAttribute('role')) || '' });
    }
    return out;
  }

  function regionCollectText(polygon, bbox) {
    if (!document.body || typeof document.createTreeWalker !== 'function') return '';
    // Cheap bbox filter first (per range rect), polygon not needed for text —
    // the user thinks in "what did I circle", bbox reads naturally.
    const walker = document.createTreeWalker(document.body, NodeFilter ? NodeFilter.SHOW_TEXT : 4, {
      acceptNode(node) {
        const parent = node.parentElement;
        if (!parent || parent.closest('[data-jev-internal]')) return 2; // REJECT
        const tag = parent.tagName;
        if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'NOSCRIPT' || tag === 'SVG') return 2;
        let visible = false;
        try { visible = !!(parent.checkVisibility ? parent.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) : true); } catch { visible = true; }
        return visible ? 1 : 2; // ACCEPT
      }
    });
    let text = '';
    let nodes = 0;
    let range = null;
    try { range = document.createRange(); } catch { return ''; }
    while (walker.nextNode() && nodes < 400 && text.length < REGION_MAX_TEXT_CHARS) {
      const node = walker.currentNode;
      if (!node || !node.textContent || !node.textContent.trim()) continue;
      let rects = null;
      try { range.selectNodeContents(node); rects = range.getClientRects(); } catch { continue; }
      let inRegion = false;
      for (const r of rects) {
        if (r.width <= 0 || r.height <= 0) continue;
        // Range rect vs region bbox intersection (polygon center check for
        // tall rects would be nicer, but bbox reads what the user circled).
        if (r.x < bbox.x + bbox.w && r.x + r.width > bbox.x &&
            r.y < bbox.y + bbox.h && r.y + r.height > bbox.y) { inRegion = true; break; }
      }
      if (!inRegion) continue;
      nodes++;
      const chunk = node.textContent.replace(/\s+/g, ' ').trim();
      if (chunk) text += (text ? ' ' : '') + chunk;
    }
    return text.slice(0, REGION_MAX_TEXT_CHARS);
  }

  function startRegionSelect(options = {}) {
    if (regionSession) return Promise.resolve(fail('Region selection already active'));
    // Stop any idle agent cursor animation so only the user's cursor is active
    try { if (typeof window.__jevCancelScan === 'function') window.__jevCancelScan(); } catch {}
    const session = ensureRegionHost();
    if (!session || !session.root) return Promise.resolve(fail('Region overlay unavailable'));
    const label = document.createElement('div');
    label.className = 'jev-region-label';
    label.textContent = '◎ Circle an area · Esc / Right-click to cancel';
    session.root.appendChild(label);
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('class', 'jev-region-svg');
    svg.setAttribute('width', String(viewport().w || 1));
    svg.setAttribute('height', String(viewport().h || 1));
    const livePath = document.createElementNS(SVG_NS, 'path');
    livePath.setAttribute('class', 'jev-region-live');
    livePath.setAttribute('fill', 'rgba(0,255,65,.07)');
    svg.appendChild(livePath);
    session.root.appendChild(svg);
    session.svg = svg;
    session.livePath = livePath;

    return new Promise(resolve => {
      const on = (target, type, handler, capture = false) => {
        target.addEventListener(type, handler, capture);
        session.listeners.push([target, type, handler, capture]);
      };
      const finish = result => {
        if (session.done) return;
        session.done = true;
        teardownRegionSession(session);
        resolve(result);
      };
      session.done = null;
      session.finish = finish;

      const pointFromEvent = e => ({ x: e.clientX, y: e.clientY });

      const onPointerDown = e => {
        if (!e.isTrusted || e.button !== 0) return;
        e.preventDefault();
        try { session.root.setPointerCapture && session.root.setPointerCapture(e.pointerId); } catch { /* noop */ }
        session.points = [pointFromEvent(e)];
        session.dragging = true;
      };
      const onPointerMove = e => {
        if (!session.dragging || !session.points.length) return;
        const p = pointFromEvent(e);
        const last = session.points[session.points.length - 1];
        if (Math.hypot(p.x - last.x, p.y - last.y) < 3) return; // throttle micro-moves
        session.points.push(p);
        livePath.setAttribute('d', polylineToPathD(session.points) + ' Z');
      };
      const onPointerUp = e => {
        if (!session.dragging) return;
        session.dragging = false;
        const points = session.points.slice();
        session.points = [];
        const bbox = points.length >= 3 ? regionPolygonBBox(points) : null;
        if (!bbox || bbox.w < REGION_MIN_BBOX || bbox.h < REGION_MIN_BBOX) {
          finish({ success: false, cancelled: true, error: 'too_small' });
          return;
        }
        try { session.root.releasePointerCapture && session.root.releasePointerCapture(e.pointerId); } catch { /* noop */ }
        // Selection over: overlay stops taking the pointer, light outline lingers.
        session.root.classList.add('done');
        try { session.host.inert = true; } catch { /* older engines */ }
        livePath.remove();
        const finalPath = document.createElementNS(SVG_NS, 'path');
        finalPath.setAttribute('class', 'jev-region-final');
        finalPath.setAttribute('d', polylineToPathD(points) + ' Z');
        finalPath.setAttribute('fill', 'rgba(0,255,65,.05)');
        svg.appendChild(finalPath);
        const bboxRect = document.createElementNS(SVG_NS, 'rect');
        bboxRect.setAttribute('class', 'jev-region-bbox');
        bboxRect.setAttribute('x', String(bbox.x));
        bboxRect.setAttribute('y', String(bbox.y));
        bboxRect.setAttribute('width', String(bbox.w));
        bboxRect.setAttribute('height', String(bbox.h));
        svg.appendChild(bboxRect);
        const elements = regionCollectElements(points, bbox);
        const text = regionCollectText(points, bbox);
        session.timer = setTimeout(() => {
          finish({
            success: true,
            region: {
              bbox,
              polygon: points.map(p => ({ x: Math.round(p.x), y: Math.round(p.y) })),
              elements,
              text,
              url: location.href,
              title: document.title || ''
            }
          });
        }, REGION_FADE_MS);
      };
      const onCancel = e => {
        if (e && e.type === 'contextmenu') { e.preventDefault(); }
        finish({ success: false, cancelled: true, error: 'cancelled' });
      };
      const onKeyDown = e => {
        if (e.key === 'Escape') finish({ success: false, cancelled: true, error: 'cancelled' });
      };
      const onTimeout = () => finish({ success: false, error: 'timeout' });

      on(session.root, 'pointerdown', onPointerDown);
      on(session.root, 'pointermove', onPointerMove);
      on(session.root, 'pointerup', onPointerUp);
      on(session.root, 'pointercancel', onCancel);
      on(session.root, 'contextmenu', onCancel);
      on(window, 'keydown', onKeyDown, true);
      const timeoutMs = Number(options.timeoutMs) > 0 ? Math.min(Number(options.timeoutMs), 300000) : 120000;
      session.timer = setTimeout(onTimeout, timeoutMs);
    });
  }

  function cancelRegionSelect() {
    if (!regionSession) return false;
    const session = regionSession;
    if (session.finish) session.finish({ success: false, cancelled: true, error: 'cancelled' });
    else teardownRegionSession(session);
    return true;
  }

  // Relay for the background↔content bridge (content.js posts these into the
  // page world with the same id-based request/response protocol as JEV_EXECUTE).
  // Guarded: minimal Node test harnesses stub window without addEventListener.
  if (typeof window.addEventListener === 'function') {
    window.addEventListener('message', (event) => {
      if (event.source !== window) return;
      const data = event.data;
      if (!data || data.source !== 'jev-content') return;
      if (data.type === 'JEV_REGION_SELECT') {
        startRegionSelect(data.options || {}).then(result => {
          window.postMessage({ source: 'jev-page', id: data.id, type: 'JEV_REGION_RESULT', data: result }, '*');
        });
      } else if (data.type === 'JEV_REGION_CANCEL') {
        cancelRegionSelect();
        window.postMessage({ source: 'jev-page', id: data.id, type: 'JEV_REGION_RESULT', data: { success: false, cancelled: true, error: 'cancelled' } }, '*');
      }
    });
  }

  window.__jevRegionSelect = {
    start: startRegionSelect,
    cancel: cancelRegionSelect,
    isActive: () => !!(regionSession && !regionSession.removed),
    HOST_ID: REGION_HOST_ID
  };


  // ─────────────────────────────── API ────────────────────────────────

  const hintApi = {
    show: showHint,
    clear: () => { clearHint(true); return { success: true }; },
    waitForAction,
    cancel: cancelHint,
    getState: () => ({
      visible: hintState.visible,
      text: hintState.text,
      frame: hintState.frameRect ? { ...hintState.frameRect } : null,
      arrow: hintState.arrow ? { from: { ...hintState.arrow.from }, to: { ...hintState.arrow.to } } : null,
      waiting: hintState.waiters.size
    })
  };

  window.__jevExecuteGesture = executeGesture;
  window.__jevExecuteKeys = executeKeys;
  window.__jevCancelInput = cancelGesture;
  window.__jevHint = hintApi;
  window.__jevCancelHint = cancelHint;
  window.__jevActionExt = {
    executeGesture,
    executeDrag,
    executeSelectArea,
    executeKeys,
    showHint: action => showHint(action)
  };
  window.__jevWaitForUserAction = waitForAction;

  // Node test export (browser: `module` is undefined) — pure slider math and
  // VIS helpers (handdrawn fallback outline, region point-in-polygon).
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { normalizeSliderValue, computeSliderTarget, valueMatchesTarget, readSliderRange,
      fallbackHanddrawnOutline, regionPointInPoly, REGION_HOST_ID };
  }
  // Test-only surface (Node harness sets window.__JEV_TEST__ before loading).
  if (window.__JEV_TEST__) {
    window.__jevKeysTestApi = {
      resolveKeyDef, parseChordItem, normalizeKeyAction, isModifierName,
      MODIFIER_ALIASES, NAMED_KEYS, PUNCT_CODES, HINT_HOST_ID
    };
    window.__jevVisualTestApi = {
      REGION_HOST_ID, regionPointInPoly, regionPolygonBBox, fallbackHanddrawnOutline,
      regionCollectElements, regionCollectText
    };
  }

  console.log('[Jev Gesture] Input/hints module ready');
})();
