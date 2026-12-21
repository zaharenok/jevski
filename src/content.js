(() => {
  'use strict';
  if (window.__jevContentLoaded) return;
  window.__jevContentLoaded = true;
  console.log('[Jev Content] Loaded on:', window.location.href);

  // ── MAIN world script injection (primarily done by background.js via chrome.scripting) ──
  // Fallback: if background didn't inject, try script tag
  if (!window.__jevSnapshotReady) {
    const script = document.createElement('script');
    script.src = chrome.runtime.getURL('src/core/jev-snapshot.js');
    script.onload = () => { script.remove(); console.log('[Jev Content] snapshot.js injected (fallback)'); };
    script.onerror = () => { console.warn('[Jev Content] snapshot.js injection blocked by CSP'); };
    (document.head || document.documentElement).appendChild(script);
  }
  // jev-visual.js — pure helpers (handdrawn outlines, region geometry) used by
  // jev-gesture.js; injected first so it is defined before the gesture module.
  if (!window.__jevVisualLoaded) {
    window.__jevVisualLoaded = true;
    const visual = document.createElement('script');
    visual.src = chrome.runtime.getURL('src/core/jev-visual.js');
    visual.onload = visual.onerror = () => visual.remove();
    (document.head || document.documentElement).appendChild(visual);
  }

  const inputScript = document.createElement('script');
  inputScript.src = chrome.runtime.getURL('src/core/jev-gesture.js');
  inputScript.onload = inputScript.onerror = () => inputScript.remove();
  (document.head || document.documentElement).appendChild(inputScript);

  // ── Bridge: postMessage to/from page world ──
  let messageCounter = 0;
  const pending = new Map();

  function callPageWorld(type, data = {}, timeoutMs = 5000) {
    return new Promise((resolve, reject) => {
      const id = ++messageCounter;
      const timeout = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`Page world timeout for ${type}`));
      }, timeoutMs);

      pending.set(id, { resolve, timeout });
      window.postMessage({ source: 'jev-content', id, type, ...data }, '*');
    });
  }

  window.addEventListener('message', (event) => {
    if (event.source !== window) return;
    if (!event.data || event.data.source !== 'jev-page') return;

    const entry = pending.get(event.data.id);
    if (entry) {
      clearTimeout(entry.timeout);
      pending.delete(event.data.id);
      entry.resolve(event.data.data);
    }
  });

  // ── Message listener from background ──
  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message.type === 'SERIALIZE_DOM') {
      callPageWorld('JEV_SNAPSHOT', { options: message.options || {} })
        .then(snapshot => sendResponse({ success: true, dom: snapshot }))
        .catch(err => sendResponse({ success: false, error: err.message }));
      return true; // async
    }

    if (message.type === 'EXECUTE_ACTION') {
      // A gesture holds the button for its full durationMs — the 5s default
      // would report a false timeout while the stroke is still in flight.
      // kind:'gestures' holds it for every stroke + pause of the whole scene.
      let gestureMs = 0;
      if (['gesture', 'drag', 'slider'].includes(message.action?.kind)) {
        gestureMs = Number(message.action.durationMs) || 0;
      } else if (message.action?.kind === 'gestures' && Array.isArray(message.action.strokes)) {
        gestureMs = message.action.strokes.reduce(
          (t, s) => t + (Number(s?.durationMs) || 400) + (Number(s?.pauseMs) || 40), 0);
      }
      const keyDelay = ['keys', 'key'].includes(message.action?.kind)
        ? Math.min(5000, Math.max(0, Number(message.action.gapMs ?? message.action.delayMs) || 0)) * 49 : 0;
      const timeoutMs = 5000 + Math.max(keyDelay, Math.min(120000, gestureMs), 0);
      callPageWorld('JEV_EXECUTE', { action: message.action }, timeoutMs)
        .then(result => sendResponse(result))
        .catch(err => sendResponse({ success: false, error: err.message }));
      return true; // async
    }

    if (message.type === 'REGION_SELECT') {
      // User-driven: the overlay waits for the lasso + the ~2s fade, so the
      // relay timeout is far longer than the 5s default (VIS-03).
      callPageWorld('JEV_REGION_SELECT', { options: message.options || {} }, 150000)
        .then(result => sendResponse(result))
        .catch(err => sendResponse({ success: false, error: err.message }));
      return true; // async
    }

    if (message.type === 'REGION_CANCEL') {
      callPageWorld('JEV_REGION_CANCEL', {}, 2000)
        .then(result => sendResponse(result))
        .catch(err => sendResponse({ success: false, error: err.message }));
      return true; // async
    }

    if (message.type === 'PING') {
      callPageWorld('JEV_SNAPSHOT')
        .then(snapshot => sendResponse({ success: true, ready: !!snapshot }))
        .catch(() => sendResponse({ success: true, ready: false }));
      return true;
    }
  });

  // ── Emergency kill switch (Esc Esc < 500ms) ── double-tap Escape anywhere
  // on the page stops an active auto run, even when the side panel is closed.
  // Capture phase so a page handler or the gesture overlay cannot swallow the
  // key; every error is swallowed silently (an inactive service worker just
  // means there is nothing to stop).
  let lastEscAt = 0;
  window.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    const now = Date.now();
    if (now - lastEscAt <= 500) {
      lastEscAt = 0;
      console.log('[Jev Content] Esc×2 — emergency kill switch');
      try {
        const p = chrome.runtime.sendMessage({ type: 'AUTO_EXECUTE_STOP', reason: 'esc_kill' });
        if (p && typeof p.catch === 'function') p.catch(() => {});
      } catch (_) { /* service worker inactive — nothing to stop */ }
    } else {
      lastEscAt = now;
    }
  }, true);

  console.log('[Jev Content] Bridge ready');
})();
