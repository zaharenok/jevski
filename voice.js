// ── Jevski Voice (v0.2.93) ─────────────────────────────────────────────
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
// ───────────────────────────────────────────────────────────────────────
(function () {
  'use strict';

  const GEMINI_HTTP = 'https://generativelanguage.googleapis.com/v1beta';
  const OPENAI_RT = 'https://api.openai.com/v1/realtime';

  let active = null; // current session state or null

  function assertIdle() {
    if (active) throw new Error('A voice session is already running — stop it first');
  }

  // Mic is optional: without it we add a recvonly transceiver so the server
  // still streams audio to us (listen-only / text-driven session).
  async function acquireMic(wantMic) {
    if (!wantMic) return null;
    try {
      return await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }
      });
    } catch (err) {
      const e = new Error(`Microphone unavailable (${err.name}) — continuing WITHOUT voice input, type text instead`);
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
      audioEl.srcObject = e.streams[0];
      audioEl.play().catch(() => { /* autoplay guard — user gesture opened the session */ });
    };
    return audioEl;
  }

  // ── provider: Google Gemini Live Interactions (WebRTC) ──
  async function startGoogle(opts, h) {
    const pc = new RTCPeerConnection();
    const micStream = await acquireMic(opts.mic);
    if (micStream) micStream.getTracks().forEach(t => pc.addTrack(t, micStream));
    else pc.addTransceiver('audio', { direction: 'recvonly' });

    const audioEl = attachPlayback(pc, h);
    const dc = pc.createDataChannel('events');

    let stopped = false;
    const cleanup = () => {
      if (stopped) return;
      stopped = true;
      try { dc.close(); } catch (_) {}
      try { pc.close(); } catch (_) {}
      if (micStream) micStream.getTracks().forEach(t => t.stop());
      try { audioEl.pause(); audioEl.srcObject = null; } catch (_) {}
    };

    dc.onopen = () => h.onStatus('connected');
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
    const url = `${GEMINI_HTTP}/interactions/${encodeURIComponent(opts.interactionId)}:webrtc?auth_token=${encodeURIComponent(opts.authToken)}`;
    const resp = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ offer_sdp: pc.localDescription.sdp })
    });
    if (!resp.ok) {
      const body = await resp.text().catch(() => '');
      cleanup();
      throw new Error(`Gemini webrtc handshake failed (HTTP ${resp.status})${body ? ': ' + body.slice(0, 160) : ''}`);
    }
    const { answer_sdp } = await resp.json();
    await pc.setRemoteDescription({ type: 'answer', sdp: answer_sdp });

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
  }

  // ── provider: OpenAI Realtime (WebRTC) ──
  async function startOpenAI(opts, h) {
    const pc = new RTCPeerConnection();
    const micStream = await acquireMic(opts.mic);
    if (micStream) micStream.getTracks().forEach(t => pc.addTrack(t, micStream));
    else pc.addTransceiver('audio', { direction: 'recvonly' });

    const audioEl = attachPlayback(pc, h);
    const dc = pc.createDataChannel('realtime');

    let stopped = false;
    const cleanup = () => {
      if (stopped) return;
      stopped = true;
      try { dc.close(); } catch (_) {}
      try { pc.close(); } catch (_) {}
      if (micStream) micStream.getTracks().forEach(t => t.stop());
      try { audioEl.pause(); audioEl.srcObject = null; } catch (_) {}
    };

    dc.onopen = () => h.onStatus('connected');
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
    const resp = await fetch(`${OPENAI_RT}?model=${encodeURIComponent(opts.model)}`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${opts.clientSecret}`,
        'Content-Type': 'application/sdp'
      },
      body: pc.localDescription.sdp
    });
    if (!resp.ok) {
      const body = await resp.text().catch(() => '');
      cleanup();
      throw new Error(`OpenAI realtime handshake failed (HTTP ${resp.status})${body ? ': ' + body.slice(0, 160) : ''}`);
    }
    const answerSdp = await resp.text();
    await pc.setRemoteDescription({ type: 'answer', sdp: answerSdp });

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
  // handlers: {onStatus, onTranscript, onError, onEnded}
  async function start(opts, handlers) {
    assertIdle();
    if (!('RTCPeerConnection' in window)) throw new Error('WebRTC is not available in this context');
    const h = {
      onStatus: handlers.onStatus || (() => {}),
      onTranscript: handlers.onTranscript || (() => {}),
      onError: handlers.onError || (() => {}),
      onEnded: (reason) => { active = null; (handlers.onEnded || (() => {}))(reason); }
    };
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
