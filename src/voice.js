// ── Jevski Voice (v0.2.93 → v0.3.5) ────────────────────────────────────
// Duplex voice sessions over WebRTC, running directly in the side panel
// (a normal extension page — mic prompt, RTCPeerConnection and <audio>
// playback all work here; the service worker cannot do audio).
//
// Providers:
//   google — Gemini Live Interactions API (gemini-live-duplex-1 full-duplex,
//     gemini-live-1 turn-based). background.js creates the interaction and
//     mints an interaction-scoped ephemeral auth_token, so the long-lived
//     Gemini key never leaves the worker. Browser exchanges SDP via
//     POST /v1beta/interactions/{id}:webrtc?auth_token=... and talks JSON
//     events over the "events" DataChannel (transcripts, status, errors);
//     audio itself travels as native RTP tracks (pc.ontrack).
//   openai — Realtime API WebRTC. background.js mints an ephemeral client
//     secret (POST /v1/realtime/client_secrets); browser
//     POSTs the SDP offer to /v1/realtime?model=... with Bearer ek_... and
//     speaks JSON over the "realtime" DataChannel.
//
// Voice INPUT is optional: a session started without mic works listen-only
// (model audio out), and typed text is sent over the DataChannel where the
// model supports discrete text turns (gemini-live-1, openai — NOT
// gemini-live-duplex-1, which has no mid-session text turns).
//
// v0.3.5 hardening (the «голосовое не сработало» report): STUN is configured
// (without it a NAT'd client never connects to the provider's public media
// server), the handshake fetch has a hard timeout, and ICE/DTLS/DataChannel
// failures now surface as Russian error lines instead of a session that
// claims «в эфире» while producing no sound.
// ───────────────────────────────────────────────────────────────────────
(function () {
  'use strict';

  const GEMINI_HTTP = 'https://generativelanguage.googleapis.com/v1beta';
  const OPENAI_RT = 'https://api.openai.com/v1/realtime';

  // Public STUN — without it only host (LAN) candidates are gathered and the
  // peer connection to a public media server silently never connects.
  const RTC_CONFIG = { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] };
  const HANDSHAKE_TIMEOUT_MS = 15000;
  const DC_OPEN_TIMEOUT_S = 15;

  let active = null; // current session state or null

  function vlog(step, extra) {
    try { console.log('[Voice]', step, extra === undefined ? '' : extra); } catch (_) { /* logging is best-effort */ }
  }

  // fetch with a hard timeout and a Russian error naming the step — a hung
  // request must never leave the overlay on «WebRTC…» forever.
  function voiceFetch(url, opts, label) {
    const signal = (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function')
      ? AbortSignal.timeout(HANDSHAKE_TIMEOUT_MS) : undefined;
    return fetch(url, { ...opts, signal }).catch((err) => {
      const timedOut = err && (err.name === 'TimeoutError' || err.name === 'AbortError');
      throw new Error(timedOut
        ? `${label}: голосовой сервер не ответил за ${Math.round(HANDSHAKE_TIMEOUT_MS / 1000)} с — проверь сеть и повтори`
        : `${label}: ${err.message || String(err)}`);
    });
  }

  function voiceHttpError(label, status, body) {
    const detail = body ? ` — ${String(body).slice(0, 160)}` : '';
    if (status === 401 || status === 403) return new Error(`${label}: сервер отклонил данные доступа (HTTP ${status}) — запусти сеанс заново${detail}`);
    if (status === 429) return new Error(`${label}: превышен лимит запросов (HTTP 429) — подожди минуту и повтори${detail}`);
    if (status >= 500) return new Error(`${label}: голосовой сервер недоступен (HTTP ${status})${detail}`);
    return new Error(`${label}: запрос отклонён (HTTP ${status})${detail}`);
  }

  function assertIdle() {
    if (active) throw new Error('Голосовой сеанс уже запущен — останови его (■ STOP) и запусти заново');
  }

  // Mic is optional: without it we add a recvonly transceiver so the server
  // still streams audio to us (listen-only / text-driven session). A denied
  // mic throws with micFailed=true so the panel can fall back to a no-mic
  // session instead of stranding the user on an error line.
  async function acquireMic(wantMic) {
    if (!wantMic) return null;
    try {
      return await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }
      });
    } catch (err) {
      const name = (err && err.name) || 'Error';
      vlog('microphone unavailable:', name);
      const e = new Error(`Микрофон недоступен (${name}) — разреши доступ в настройках браузера или продолжи без голосового ввода`);
      e.micFailed = true;
      throw e;
    }
  }

  // Chrome may deliver the first candidates after createOffer() returns;
  // give ICE a short window so the offer SDP carries usable candidates.
  function waitIce(pc, ms = 2500) {
    if (pc.iceGatheringState === 'complete') return Promise.resolve();
    return new Promise(resolve => {
      const done = () => { pc.removeEventListener('icegatheringstatechange', onChange); clearTimeout(t); resolve(); };
      const onChange = () => { if (pc.iceGatheringState === 'complete') done(); };
      const t = setTimeout(done, ms);
      pc.addEventListener('icegatheringstatechange', onChange);
    });
  }

  function attachPlayback(pc, handlers) {
    const audioEl = new Audio();
    audioEl.autoplay = true;
    pc.ontrack = (e) => {
      vlog('remote track:', e.track && e.track.kind);
      audioEl.srcObject = e.streams[0];
      audioEl.play().catch((err) => {
        // Swallowed autoplay rejections made the session look dead: the model
        // spoke, the panel showed transcripts, but no sound reached the user.
        vlog('audio playback blocked:', err && err.name);
        if (handlers && handlers.onNotice) {
          handlers.onNotice('Звук не воспроизводится — браузер заблокировал автовоспроизведение. Кликни по панели, чтобы включить звук.');
        }
      });
    };
    return audioEl;
  }

  // Connection watchdog shared by both providers. A session that fails ICE
  // or whose DataChannel never opens now reports a Russian error and ends
  // instead of sitting in silence with the overlay saying «в эфире».
  function createSessionGuard(h, cleanup) {
    const guard = { stopped: false, dcWatch: 0 };
    guard.clearDcWatch = () => {
      if (guard.dcWatch) { clearTimeout(guard.dcWatch); guard.dcWatch = 0; }
    };
    guard.fail = (err) => {
      if (guard.stopped) return;
      vlog('session failed:', err.message);
      cleanup();
      h.onError(err);
      h.onEnded('error');
    };
    guard.armDcWatch = (dc) => {
      guard.clearDcWatch();
      guard.dcWatch = setTimeout(() => {
        if (!guard.stopped && dc.readyState !== 'open') {
          guard.fail(new Error(`Аудиоканал не открылся за ${DC_OPEN_TIMEOUT_S} с — голосовой сервер не отвечает. Проверь сеть и повтори.`));
        }
      }, DC_OPEN_TIMEOUT_S * 1000);
    };
    guard.watchConnection = (pc) => {
      pc.onconnectionstatechange = () => {
        const st = pc.connectionState;
        vlog('connectionState →', st);
        if (st === 'failed') guard.fail(new Error('Соединение с голосовым сервером не установилось (ICE failed) — проверь сеть, VPN или прокси и повтори.'));
        else if (st === 'disconnected') h.onStatus('reconnecting');
      };
      pc.oniceconnectionstatechange = () => {
        const st = pc.iceConnectionState;
        vlog('iceConnectionState →', st);
        if (st === 'failed') guard.fail(new Error('Не удалось подключиться к голосовому серверу (ICE failed) — проверь сеть, VPN или прокси и повтори.'));
      };
    };
    return guard;
  }

  // ── provider: Google Gemini Live Interactions (WebRTC) ──
  async function startGoogle(opts, h) {
    const pc = new RTCPeerConnection(RTC_CONFIG);
    let dc = null, micStream = null, audioEl = null;
    const cleanup = () => {
      if (guard.stopped) return;
      guard.stopped = true;
      guard.clearDcWatch();
      try { if (dc) dc.close(); } catch (_) {}
      try { pc.close(); } catch (_) {}
      if (micStream) micStream.getTracks().forEach(t => t.stop());
      if (audioEl) { try { audioEl.pause(); audioEl.srcObject = null; } catch (_) {} }
    };
    const guard = createSessionGuard(h, cleanup);

    try {
      vlog('starting google session', opts.model);
      micStream = await acquireMic(opts.mic);
      if (micStream) micStream.getTracks().forEach(t => pc.addTrack(t, micStream));
      else pc.addTransceiver('audio', { direction: 'recvonly' });
      guard.watchConnection(pc);

      audioEl = attachPlayback(pc, h);
      dc = pc.createDataChannel('events');
      dc.onopen = () => { vlog('events channel open'); guard.clearDcWatch(); h.onStatus('connected'); };
      dc.onerror = (e) => vlog('events channel error:', e && e.message);
      dc.onmessage = (e) => {
        let ev; try { ev = JSON.parse(e.data); } catch (_) { return; }
        const et = ev.event_type || '';
        if (et === 'interaction.connected') h.onStatus('connected');
        else if (et.startsWith('output.transcript.')) {
          // start/delta/stop keyed by transcript_id; source: user|model
          if (ev.transcription_type === 'interim') return;
          const text = ev.text || '';
          if (!text) return;
          if (et === 'output.transcript.start') h.onTranscript(ev.source || 'model', text, false);
          else if (et === 'output.transcript.delta') h.onTranscript(ev.source || 'model', text, true);
          else if (et === 'output.transcript.stop') h.onTranscript(ev.source || 'model', '', false, true);
        }
        else if (et === 'interaction.status_update' && ev.status) h.onStatus(ev.status);
        else if (et === 'interaction.completed' || et === 'interaction.cancelled') {
          cleanup(); h.onEnded(et === 'interaction.cancelled' ? 'cancelled' : 'completed');
        }
        else if (et === 'error') {
          const msg = ev.error?.message || JSON.stringify(ev.error || ev);
          h.onError(new Error(msg));
        }
      };

      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      await waitIce(pc);
      vlog('offer ready, iceGathering =', pc.iceGatheringState);
      const url = `${GEMINI_HTTP}/interactions/${encodeURIComponent(opts.interactionId)}:webrtc?auth_token=${encodeURIComponent(opts.authToken)}`;
      const resp = await voiceFetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ offer_sdp: pc.localDescription.sdp })
      }, 'Gemini: обмен SDP');
      if (!resp.ok) {
        const body = await resp.text().catch(() => '');
        throw voiceHttpError('Gemini: обмен SDP', resp.status, body);
      }
      const payload = await resp.json().catch(() => null);
      const answerSdp = payload && (payload.answer_sdp || payload.sdp);
      if (!answerSdp) throw new Error('Gemini: обмен SDP — в ответе нет answer_sdp, провайдер вернул неожиданный формат');
      await pc.setRemoteDescription({ type: 'answer', sdp: answerSdp });
      vlog('remote answer applied');
      guard.armDcWatch(dc);

      return {
        provider: 'google',
        supportsText: !String(opts.model || '').includes('duplex'), // duplex-1: no mid-session text turns
        setMic: (enabled) => {
          if (micStream) micStream.getTracks().forEach(t => { t.enabled = enabled; });
          return !!micStream;
        },
        sendText: (text) => {
          if (!dc || dc.readyState !== 'open') return false;
          dc.send(JSON.stringify({ event_type: 'input', content: { role: 'user', parts: [{ text }] } }));
          return true;
        },
        stop: async () => {
          // Best-effort server-side cancel, then tear the peer connection down.
          try { if (dc && dc.readyState === 'open') dc.send(JSON.stringify({ event_type: 'interaction.cancel' })); } catch (_) {}
          cleanup();
          h.onEnded('stopped');
        }
      };
    } catch (err) {
      cleanup(); // never leak the peer connection / mic track on a failed start
      throw err;
    }
  }

  // ── provider: OpenAI Realtime (WebRTC) ──
  async function startOpenAI(opts, h) {
    const pc = new RTCPeerConnection(RTC_CONFIG);
    let dc = null, micStream = null, audioEl = null;
    const cleanup = () => {
      if (guard.stopped) return;
      guard.stopped = true;
      guard.clearDcWatch();
      try { if (dc) dc.close(); } catch (_) {}
      try { pc.close(); } catch (_) {}
      if (micStream) micStream.getTracks().forEach(t => t.stop());
      if (audioEl) { try { audioEl.pause(); audioEl.srcObject = null; } catch (_) {} }
    };
    const guard = createSessionGuard(h, cleanup);

    try {
      vlog('starting openai session', opts.model);
      micStream = await acquireMic(opts.mic);
      if (micStream) micStream.getTracks().forEach(t => pc.addTrack(t, micStream));
      else pc.addTransceiver('audio', { direction: 'recvonly' });
      guard.watchConnection(pc);

      audioEl = attachPlayback(pc, h);
      dc = pc.createDataChannel('realtime');
      dc.onopen = () => { vlog('realtime channel open'); guard.clearDcWatch(); h.onStatus('connected'); };
      dc.onerror = (e) => vlog('realtime channel error:', e && e.message);
      dc.onmessage = (e) => {
        let ev; try { ev = JSON.parse(e.data); } catch (_) { return; }
        const t = ev.type || '';
        if (t === 'session.created') h.onStatus('connected');
        else if (t === 'response.audio_transcript.delta') h.onTranscript('model', ev.delta || '', true);
        else if (t === 'response.audio_transcript.done') h.onTranscript('model', '', false, true);
        else if (t === 'conversation.item.input_audio_transcription.completed') {
          if (ev.transcript) h.onTranscript('user', ev.transcript, false, true);
        }
        else if (t === 'input_audio_buffer.speech_started') h.onStatus('listening');
        else if (t === 'response.done') h.onStatus('idle');
        else if (t === 'error') {
          const msg = ev.error?.message || JSON.stringify(ev.error || ev);
          h.onError(new Error(msg));
        }
      };

      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      await waitIce(pc);
      vlog('offer ready, iceGathering =', pc.iceGatheringState);
      const resp = await voiceFetch(`${OPENAI_RT}?model=${encodeURIComponent(opts.model)}`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${opts.clientSecret}`,
          'Content-Type': 'application/sdp'
        },
        body: pc.localDescription.sdp
      }, 'OpenAI: обмен SDP');
      if (!resp.ok) {
        const body = await resp.text().catch(() => '');
        throw voiceHttpError('OpenAI: обмен SDP', resp.status, body);
      }
      const answerSdp = await resp.text();
      if (!answerSdp || !String(answerSdp).includes('v=')) {
        throw new Error('OpenAI: обмен SDP — в ответе нет SDP, провайдер вернул неожиданный формат');
      }
      await pc.setRemoteDescription({ type: 'answer', sdp: answerSdp });
      vlog('remote answer applied');
      guard.armDcWatch(dc);

      return {
        provider: 'openai',
        supportsText: true,
        setMic: (enabled) => {
          if (micStream) micStream.getTracks().forEach(t => { t.enabled = enabled; });
          return !!micStream;
        },
        sendText: (text) => {
          if (!dc || dc.readyState !== 'open') return false;
          dc.send(JSON.stringify({
            type: 'conversation.item.create',
            item: { type: 'message', role: 'user', content: [{ type: 'input_text', text }] }
          }));
          dc.send(JSON.stringify({ type: 'response.create' }));
          return true;
        },
        stop: async () => {
          cleanup();
          h.onEnded('stopped');
        }
      };
    } catch (err) {
      cleanup();
      throw err;
    }
  }

  // ── Wake word filter (pure, unit-testable) ────────────────────────────
  // When voiceWakeWord is enabled in settings, a spoken phrase is accepted as
  // a command only if it STARTS with the wake word — «джевски» / "jevski",
  // case-insensitive, optionally preceded by quotes/whitespace. The prefix
  // plus the punctuation/whitespace right after it is stripped and the clean
  // command is returned. Anything else → null: the utterance is ignored
  // (plain dictation not meant for Jevski must not reach the agent).
  //   'Джевски, открой YouTube' → 'открой YouTube'
  //   'jevski: open settings'   → 'open settings'
  //   'открой YouTube'          → null (no wake prefix)
  //   'скажи джевски привет'    → null (wake word not at the start)
  const WAKE_WORD_RE = /^(?:[\p{P}\p{Zs}\p{Cf}])*?(?:джевски|jevski)(?=[\p{P}\p{Zs}\p{Cf}]|$)[\p{P}\p{Zs}\p{Cf}]*/iu;

  function stripWakeWord(transcript) {
    const raw = String(transcript == null ? '' : transcript);
    const m = raw.match(WAKE_WORD_RE);
    if (!m) return null;
    const rest = raw.slice(m[0].length).trim();
    return rest || null; // a bare wake word without a command → ignore too
  }

  // ── public API ──
  // opts comes from the VOICE_PREPARE background response:
  //   google: {interactionId, authToken, model}
  //   openai: {clientSecret, model}
  // handlers: {onStatus, onTranscript, onError, onNotice, onEnded}
  async function start(opts, handlers) {
    assertIdle();
    if (!('RTCPeerConnection' in window)) throw new Error('WebRTC недоступно в этом контексте — закрой панель и открой заново');
    const h = {
      onStatus: handlers.onStatus || (() => {}),
      onTranscript: handlers.onTranscript || (() => {}),
      onError: handlers.onError || (() => {}),
      onNotice: handlers.onNotice || (() => {}),
      onEnded: (reason) => { active = null; (handlers.onEnded || (() => {}))(reason); }
    };
    vlog('start', `${opts.provider}/${opts.model || ''}`);
    active = opts.provider === 'openai'
      ? await startOpenAI(opts, h)
      : await startGoogle(opts, h);
    return active;
  }

  function get() { return active; }
  function isActive() { return !!active; }

  async function stop() {
    if (active) await active.stop();
  }

  window.JevVoice = { start, stop, get, isActive, stripWakeWord };
})();
