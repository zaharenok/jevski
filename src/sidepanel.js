/**
 * Jevski — Side Panel Logic
 * Chat UI, settings management, message routing.
 */

(() => {
  'use strict';

  // ── DOM References ──
  const chatArea = document.getElementById('chat-area');
  const welcomeEl = document.getElementById('welcome');
  const userInput = document.getElementById('user-input');
  const sendBtn = document.getElementById('send-btn');
  const stopBtn = document.getElementById('stop-btn');
  const statusDot = document.getElementById('status-dot');
  const statusText = document.getElementById('status-text');
  const btnSettings = document.getElementById('btn-settings');
  const btnDom = document.getElementById('btn-dom');
  const btnAuto = document.getElementById('btn-auto');
  const btnSkills = document.getElementById('btn-skills');
  const skillsPanel = document.getElementById('skills-panel');
  const settingsOverlay = document.getElementById('settings-overlay');
  const btnSaveSettings = document.getElementById('btn-save-settings');
  const btnCloseSettings = document.getElementById('btn-close-settings');
  const btnClearHistory = document.getElementById('btn-clear-history');
  const settingsStatus = document.getElementById('settings-status');

  // Onboarding DOM
  const onboardingOverlay = document.getElementById('onboarding-overlay');
  const onboardingStepLabel = document.getElementById('ob-step-label');
  const onboardingProgress = document.querySelectorAll('#ob-progress span');
  const onboardingStatus = document.getElementById('ob-status');
  const welcomeHint = document.getElementById('welcome-hint');
  const ONBOARDING_VERSION = 1;
  const EARLY_ACCESS_URL = 'https://jevski.com/early-access/';

  // Settings inputs
  const inputJevskiKey = document.getElementById('input-jevski-key');
  const inputTypesafeKey = document.getElementById('input-typesafe-key');
  const inputZaiKey = document.getElementById('input-zai-key');
  const inputCmdKey = document.getElementById('input-cmd-key');
  const inputOcKey = document.getElementById('input-oc-key');
  const inputGeminiKey = document.getElementById('input-gemini-key');
  const inputOpenaiKey = document.getElementById('input-openai-key');
  const inputVoiceProvider = document.getElementById('input-voice-provider');
  const inputVoiceModel = document.getElementById('input-voice-model');
  const inputVoiceName = document.getElementById('input-voice-name');
  const inputVoiceLanguage = document.getElementById('input-voice-language');
  const inputVoiceInstruction = document.getElementById('input-voice-instruction');
  const inputVoiceWakeWord = document.getElementById('input-voice-wake-word');
  const inputSkillUpdates = document.getElementById('input-skill-updates');
  const inputLlmProvider = document.getElementById('input-llm-provider');
  const inputModel = document.getElementById('input-model');
  const inputEscalationModel = document.getElementById('input-escalation-model');
  const inputVisionModel = document.getElementById('input-vision-model');
  const inputApiBaseUrl = document.getElementById('input-api-base-url');
  const inputRelayUrl = document.getElementById('input-relay-url');
  const btnLoadModels = document.getElementById('btn-load-models');

  // Provider → default API base URL (v0.2.59: explicit provider, no auto;
  // switching the provider rewrites the URL field, VALIDATE + MODELS checks
  // the key against that provider and loads its models)
  const PROVIDER_URLS = { zai: 'https://api.z.ai/api/coding/paas/v4', commandcode: 'https://api.commandcode.ai/provider/v1', opencode: 'https://opencode.ai/inference/go', local: 'http://localhost:11434/v1' };
  const KEY_MASK = '••••••••';
  function providerUrlFor(provider, stored) {
    const known = Object.values(PROVIDER_URLS);
    if (stored && !known.includes(stored)) return stored; // custom URL — respect it
    return PROVIDER_URLS[provider] || PROVIDER_URLS.zai;
  }
  function providerKeyInput(provider) { return provider === 'commandcode' ? inputCmdKey : (provider === 'opencode' ? inputOcKey : inputZaiKey); }
  function providerLabel(provider) {
    if (provider === 'commandcode') return 'Command Code';
    if (provider === 'opencode') return 'OpenCode Go';
    if (provider === 'local') return 'Local model server';
    if (provider === 'jevski') return 'Jevski relay';
    return 'z.ai';
  }
  function selectedProvider() {
    const v = inputLlmProvider.value;
    if (v === 'commandcode' || v === 'opencode' || v === 'local') return v;
    return 'zai'; // zai + jevski (paid relay) both drive the z.ai/TypeSafe pair
  }

  // ── Dynamic key visibility (v0.2.130): the AI tab shows ONLY the key fields
  // of the selected provider; the Jevski key + relay live in the ADVANCED
  // details (auto-opened when the Jevski relay is picked).
  const PROVIDER_KEY_FIELDS = {
    commandcode: ['field-cmd-key'],
    opencode: ['field-oc-key'],
    zai: ['field-zai-key', 'field-typesafe-key'],
    local: [],
    jevski: []
  };
  function updateProviderKeyVisibility() {
    const active = PROVIDER_KEY_FIELDS[inputLlmProvider.value] || [];
    ['field-cmd-key', 'field-oc-key', 'field-zai-key', 'field-typesafe-key'].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.style.display = active.includes(id) ? '' : 'none';
    });
    const adv = document.getElementById('settings-advanced');
    if (adv && inputLlmProvider.value === 'jevski') adv.open = true;
  }
  // Voice tab mirrors the provider: only the relevant realtime key is shown
  function syncVoiceKeyVisibility(provider) {
    const p = provider || (inputVoiceProvider ? inputVoiceProvider.value : 'google');
    const gem = document.getElementById('field-gemini-key');
    const oai = document.getElementById('field-openai-key');
    if (gem) gem.style.display = p === 'openai' ? 'none' : '';
    if (oai) oai.style.display = p === 'openai' ? '' : 'none';
  }

  // ── Tabs Panel ──
  const tabsPanel = document.getElementById('tabs-panel');
  const tabsToggle = document.getElementById('tabs-toggle');
  const tabsCount = document.getElementById('tabs-count');
  const tabsList = document.getElementById('tabs-list');
  const btnRefreshTabs = document.getElementById('btn-refresh-tabs');
  const btnLockTab = document.getElementById('btn-lock-tab');
  const btnOpenTab = document.getElementById('btn-open-tab');

  // ── State ──
  let chatHistory = [];
  let isProcessing = false;
  let userStopped = false;
  let commandHistory = [];
  let historyIndex = -1;
  let stepStartTime = null;
  let totalStartTime = null;
  let sessions = [];
  let currentSessionId = null;
  let recordedActions = [];
  let currentUrl = '';
  let currentTabTitle = '';
  // VIS-03: the region the user circled on the page (bg relays the lasso
  // result); attached to the next chat message, cleared after sending.
  let selectedRegion = null;
  // 1-Click Saved Workflows (★ SAVE): the goal of the task currently running —
  // non-empty ⇒ completed result blocks carry the ★ SAVE button. Workflow
  // chips pre-set the effective goal (the stored one, not the "run <name>"
  // trigger) via pendingWorkflowGoal.
  let lastCompletedGoal = '';
  let pendingWorkflowGoal = '';

  // ── Utility: Send message to background ──
  function sendMessage(msg) {
    return new Promise((resolve, reject) => {
      chrome.runtime.sendMessage(msg, (response) => {
        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message));
        } else {
          resolve(response);
        }
      });
    });
  }

  // Same as sendMessage, but with a hard timeout. A background handler that
  // never answers used to freeze the caller forever: the voice overlay stayed
  // on «создаю сеанс…», voiceStarting stayed true, and every later 🎙 click
  // was silently ignored — exactly the «голосовое не сработало» report.
  function sendMessageTimeout(msg, ms, what) {
    return new Promise((resolve, reject) => {
      let settled = false;
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        reject(new Error(`${what}: фоновый сервис не ответил за ${Math.round(ms / 1000)} с — закрой панель, открой заново и повтори`));
      }, ms);
      chrome.runtime.sendMessage(msg, (response) => {
        const lastErr = chrome.runtime.lastError; // must be read or Chrome logs an unchecked error
        if (settled) return; // the timeout already reported this call
        settled = true;
        clearTimeout(timer);
        if (lastErr) reject(new Error(lastErr.message));
        else resolve(response);
      });
    });
  }

  // ── Utility: Escape HTML ──
  // Escapes for text nodes AND attribute values: besides & < > it escapes the
  // quotes too — the old textContent→innerHTML version never did, which left
  // every `title="${escapeHtml(...)}"` slot injectable (v0.3.6).
  function escapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  // ── Session History ──
  async function saveSession() {
    if (chatHistory.length < 2) return; // need at least user + response
    const data = await chrome.storage.local.get('sessions');
    sessions = data.sessions || [];

    const session = {
      id: 's_' + Date.now(),
      timestamp: Date.now(),
      title: chatHistory[0]?.content?.slice(0, 60) || 'Untitled',
      messages: [...chatHistory],
      actions: recordedActions.slice(),
      url: currentUrl || '',
      tabTitle: currentTabTitle || ''
    };

    sessions.unshift(session);
    if (sessions.length > 20) sessions = sessions.slice(0, 20);
    await chrome.storage.local.set({ sessions });
    currentSessionId = session.id;
  }

  // ── Utility: Format message text (simple markdown) ──
  function formatText(text) {
    if (!text) return '';
    return escapeHtml(text)
      .replace(/`([^`]+)`/g, '<code>$1</code>')
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      .replace(/\n/g, '<br>');
  }

  // ── UI: Set status ──
  function setStatus(state, text) {
    statusDot.className = 'dot';
    if (state === 'connected') statusDot.classList.add('connected');
    if (state === 'error') statusDot.classList.add('error');
    statusText.textContent = text;
  }

  // ── UI: Add message to chat ──
  function addMessage(role, content, extra = {}) {
    // Hide welcome
    if (welcomeEl) welcomeEl.style.display = 'none';

    const msgEl = document.createElement('div');
    msgEl.className = `message ${role}${extra.error ? ' error' : ''}${extra.thinking ? ' thinking' : ''}`;

    const roleLabel = role === 'user' ? '> you' : role === 'assistant' ? '> jevski' : `> ${role}`;

    let html = `<div class="role">${escapeHtml(roleLabel)}</div>`;

    // ⧉ copy button — assistant answers only, revealed on hover (v0.2.130)
    const canCopy = role === 'assistant' && !extra.thinking && content;
    if (canCopy) html += `<button class="msg-copy" type="button" title="Копировать ответ">⧉</button>`;

    if (extra.thinking) {
      html += `<div class="content"><div class="typing-indicator"><span></span><span></span><span></span></div></div>`;
    } else {
      html += `<div class="content">${formatText(content)}</div>`;
    }

    // Action card — compact
    if (extra.action && (extra.action.action || extra.action.kind)) {
      const typeSafe = extra.typeSafeResult;
      const op = extra.action.action || extra.action.kind || '?';
      const target = extra.action.targetId || extra.action.node || '?';
      const label = extra.action.label || '';
      const value = extra.action.value || '';
      const conf = typeSafe && typeSafe.confidence != null ? `${(typeSafe.confidence * 100).toFixed(0)}%` : '';
      const elapsed = extra.elapsed || '';

      let actionHtml = `
        <div class="action-card compact">
          <div class="action-line">
            <span class="action-op">${escapeHtml(op)}</span>
            <span class="action-target-compact">[${escapeHtml(String(target))}] ${escapeHtml(label)}</span>
            ${value ? `<span class="action-value-compact">= "${escapeHtml(value.slice(0, 40))}${value.length > 40 ? '…' : ''}"</span>` : ''}
          </div>
          <div class="action-footer">
            ${conf ? `<span class="action-conf">${conf}</span>` : ''}
            ${elapsed ? `<span class="action-time">⏱ ${elapsed}s</span>` : ''}
            <button class="action-execute">EXECUTE</button>
          </div>
        </div>`;
      html += actionHtml;
    }

    // DOM preview
    if (extra.domPreview) {
      html += `<div class="dom-preview">${escapeHtml(JSON.stringify(extra.domPreview, null, 2).substring(0, 500))}</div>`;
    }

    msgEl.innerHTML = html;
    chatArea.appendChild(msgEl);

    // Bind the copy button (raw markdown answer → clipboard)
    const copyBtn = msgEl.querySelector('.msg-copy');
    if (copyBtn) {
      copyBtn.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(content);
          copyBtn.textContent = '✓';
        } catch (_) {
          copyBtn.textContent = '✗';
        }
        setTimeout(() => { copyBtn.textContent = '⧉'; }, 1200);
      });
    }

    // Bind execute button
    const execBtn = msgEl.querySelector('.action-execute');
    if (execBtn) {
      // v0.3.6: the action carries page-controlled fields (label/value), so it
      // is assigned as text, never interpolated into HTML — a label with an
      // apostrophe used to break out of the single-quoted data-action
      // attribute (JSON.stringify does not escape quotes) and inject markup
      // into the extension panel.
      if (extra.action) execBtn.dataset.action = JSON.stringify(extra.action);
      execBtn.addEventListener('click', async () => {
        try {
          const action = JSON.parse(execBtn.dataset.action);
          // Fill always submits (Enter) — typing without submitting is never the goal
          if (action.kind === 'fill' && action.submit === undefined) action.submit = true;
          execBtn.textContent = 'EXECUTING...';
          execBtn.disabled = true;
          const result = await sendMessage({ type: 'EXECUTE_ACTION', action });
          if (result.success) {
            execBtn.textContent = '✓ DONE';
            execBtn.style.borderColor = '#00ff41';
            execBtn.style.color = '#00ff41';
            // Add NEXT button to get next action
            const nextBtn = document.createElement('button');
            nextBtn.className = 'action-execute';
            nextBtn.textContent = 'NEXT →';
            nextBtn.style.marginLeft = '4px';
            nextBtn.style.borderColor = '#00ff41';
            nextBtn.style.color = '#00ff41';
            nextBtn.addEventListener('click', () => {
              // Send the original task goal, not "continue"
              // The last user message contains the original intent
              const lastUserMsg = chatHistory.filter(m => m.role === 'user').pop();
              userInput.value = lastUserMsg ? lastUserMsg.content : 'continue';
              sendChatMessage();
            });
            execBtn.parentNode.appendChild(nextBtn);
          } else {
            execBtn.textContent = '✗ FAILED';
            execBtn.style.borderColor = '#ff3333';
            execBtn.style.color = '#ff3333';
          }
        } catch (err) {
          execBtn.textContent = '✗ ERROR';
          execBtn.style.borderColor = '#ff3333';
          execBtn.style.color = '#ff3333';
        }
      });
    }

    // ★ SAVE — 1-Click Saved Workflows: completed result blocks (assistant
    // answer / auto-run summary) can be saved as a named 1-click workflow.
    if (role === 'assistant' && !extra.thinking && content && lastCompletedGoal) {
      const saveBtn = document.createElement('button');
      saveBtn.className = 'btn-save-workflow';
      saveBtn.type = 'button';
      saveBtn.textContent = '★ SAVE';
      saveBtn.title = 'Save this task as a 1-click workflow';
      saveBtn.addEventListener('click', async () => {
        if (saveBtn.disabled) return;
        const defaultName = lastCompletedGoal.replace(/\s+/g, ' ').trim().slice(0, 40);
        const name = window.prompt('Workflow name:', defaultName);
        if (!name || !name.trim()) return; // cancelled or empty — keep ★ SAVE
        saveBtn.disabled = true;
        try {
          const res = await sendMessage({ type: 'SAVE_WORKFLOW', workflow: { name: name.trim(), goal: lastCompletedGoal, startUrl: currentUrl || '' } });
          if (res && res.success) {
            saveBtn.textContent = '★ SAVED';
            refreshWorkflowChips();
          } else {
            saveBtn.disabled = false;
          }
        } catch (_) {
          saveBtn.disabled = false;
        }
      });
      msgEl.appendChild(saveBtn);
    }

    // ⚑ REPORT — opens jevski.com/report#data=... with privacy-redacted logs
    if (role === 'assistant' && !extra.thinking && content) {
      const repBtn = document.createElement('button');
      repBtn.className = 'btn-report-bug';
      repBtn.type = 'button';
      repBtn.textContent = '⚑';
      repBtn.title = 'Report an issue with this result (passwords & keys are stripped)';
      repBtn.addEventListener('click', () => reportBugWith(repBtn, msgEl));
      msgEl.appendChild(repBtn);
    }

    // Scroll to bottom
    chatArea.scrollTop = chatArea.scrollHeight;

    return msgEl;
  }

  // ⚑ REPORT shared handler: one click → jevski.com/report with the redacted
  // log attached (passwords, keys, emails stripped server-side in the browser).
  // The extension never submits anything itself — it only opens the form, so
  // the panel must say exactly that: form opened (never "sent"), the exact
  // error when it did not open, and a manual GitHub issue as a fallback.
  const REPORT_GITHUB_NEW = 'https://github.com/zaharenok/jevski/issues/new';
  const REPORT_DEDUPE_MS = 60000;
  let lastReport = { key: '', at: 0, tabId: 0, githubUrl: '' };

  // Status line under the reported message: plain text + optional link.
  // Without a message element (⚑ in the LOGS overlay) the line goes to the
  // bottom of the chat and is reused, so repeats never stack up.
  let reportStatusFallback = null;
  function reportStatus(msgEl, text, linkUrl, linkLabel) {
    let el = msgEl ? msgEl.querySelector('.report-status') : null;
    if (!el && !msgEl && reportStatusFallback && reportStatusFallback.isConnected) {
      el = reportStatusFallback;
    }
    if (!el) {
      el = document.createElement('div');
      el.className = 'report-status';
      (msgEl || chatArea).appendChild(el);
      if (!msgEl) reportStatusFallback = el;
    }
    el.textContent = text;
    if (linkUrl) {
      el.appendChild(document.createTextNode(' '));
      const a = document.createElement('a');
      a.href = linkUrl;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.textContent = linkLabel || linkUrl;
      el.appendChild(a);
    }
    return el;
  }

  async function reportBugWith(btn, msgEl) {
    if (btn && btn.disabled) return;
    const btnLabel = btn ? btn.textContent : '';
    if (btn) { btn.disabled = true; btn.textContent = '…'; }
    const done = () => { if (btn) { btn.disabled = false; btn.textContent = btnLabel; } };

    try {
      const key = `${lastCompletedGoal || ''}|${currentUrl || ''}`;

      // Duplicate protection: the same report within a minute reuses the tab
      // that is already open instead of spawning an identical form (and later
      // an identical issue).
      if (key === lastReport.key && lastReport.tabId && Date.now() - lastReport.at < REPORT_DEDUPE_MS) {
        const reopened = await chrome.tabs.update(lastReport.tabId, { active: true }).catch(() => null);
        if (reopened) {
          reportStatus(msgEl, 'Эту же форму отчёта я уже открывал, вкладка с ней сейчас активна. Дубликат не нужен.', lastReport.githubUrl || REPORT_GITHUB_NEW, 'создать ишью на GitHub вручную');
          return;
        }
        lastReport = { key: '', at: 0, tabId: 0, githubUrl: '' }; // tab was closed
      }

      // Two attempts: the service worker can be mid-restart after Chrome
      // suspends it, and a dropped message must not eat the click.
      let res = null;
      let built = null;
      let lastError = '';
      for (let attempt = 0; attempt < 2 && !res; attempt++) {
        if (attempt) await new Promise((r) => setTimeout(r, 300));
        try {
          const out = await sendMessage({
            type: 'BUILD_BUG_REPORT',
            goal: lastCompletedGoal || '',
            url: currentUrl || '',
            userAgent: navigator.userAgent
          });
          if (out && out.success && out.reportUrl) { res = out; break; }
          if (out && out.githubIssueUrl) built = out;
          lastError = (out && out.error) || 'служба отчёта не ответила';
        } catch (err) {
          lastError = (err && err.message) || String(err);
        }
      }

      const ghUrl = (res && res.githubIssueUrl) || (built && built.githubIssueUrl) || REPORT_GITHUB_NEW;
      if (res) {
        try {
          const tab = await chrome.tabs.create({ url: res.reportUrl, active: true });
          lastReport = { key, at: Date.now(), tabId: (tab && tab.id) || 0, githubUrl: ghUrl };
          reportStatus(msgEl, 'Форма отчёта открыта на jevski.com/report, лог уже прикреплён. Осталось нажать «Send report».', ghUrl, 'или создать ишью на GitHub вручную');
          return;
        } catch (err) {
          lastError = (err && err.message) || String(err);
        }
      }

      reportStatus(msgEl, `Не смог открыть форму отчёта: ${lastError}.`, ghUrl, 'создать ишью на GitHub вручную');
    } catch (err) {
      reportStatus(msgEl, `Не смог открыть форму отчёта: ${(err && err.message) || String(err)}.`, REPORT_GITHUB_NEW, 'создать ишью на GitHub вручную');
    } finally {
      done();
    }
  }

  // ── UI: Show typing indicator ──
  function showTyping() {
    return addMessage('assistant', '', { thinking: true });
  }

  // ── UI: Remove element ──
  function removeElement(el) {
    if (el && el.parentNode) el.parentNode.removeChild(el);
  }

  // ── Auto-resize textarea ──
  function autoResize() {
    userInput.style.height = 'auto';
    userInput.style.height = Math.min(userInput.scrollHeight, 120) + 'px';
  }

  // ── Send chat message ──
  async function sendChatMessage() {
    const text = userInput.value.trim();
    if (!text || isProcessing) return;

    mainPredictor.reset();
    chipSuggestions = [];
    updateChipsVisibility();
    // VIS-03: attach the circled region (if any) to this message and clear the
    // chip — the context rides with the goal, one region per message.
    const regionPayload = selectedRegion;
    clearSelectedRegion();
    isProcessing = true;
    userStopped = false;
    sendBtn.disabled = true;
    stopBtn.style.display = 'block';
    sendBtn.style.display = 'none';
    userInput.value = '';
    autoResize();

    // Add user message to UI and history
    addMessage('user', text);
    chatHistory.push({ role: 'user', content: text });
    // ★ SAVE anchor: completed result blocks save this goal as a workflow
    // (workflow chips pre-set the stored goal, plain sends the typed text)
    lastCompletedGoal = pendingWorkflowGoal || text;
    pendingWorkflowGoal = '';
    // Reset total timer if this seems like a new task (first message or long gap)
    if (!totalStartTime || (Date.now() - totalStartTime > 60000)) {
      totalStartTime = Date.now();
    }
    stepStartTime = Date.now();
    // Add to command history (avoid duplicates of last entry)
    if (commandHistory.length === 0 || commandHistory[commandHistory.length - 1] !== text) {
      commandHistory.push(text);
    }
    historyIndex = -1;

    // Show typing
    const typingEl = showTyping();

    try {
      let response;
      if (isExtractionGoal(text)) {
        // Extraction: dedicated pipeline — plain-language goal, selectors derived
        // automatically (recipe / GLM). Works in both chat modes.
        response = await sendMessage({ type: 'EXTRACT_START', goal: text, ...(regionPayload ? { selectedRegion: regionPayload } : {}) });
      } else if (autoMode) {
        // Auto mode: run full autonomous loop, then report result
        autoProgressEl = null;
        autoProgressLines = [];
        blockClosedByAnswer = false;
        const autoResult = await sendMessage({ type: 'AUTO_EXECUTE_START', goal: text, maxSteps: 20, lock: true, history: chatHistory, ...(regionPayload ? { selectedRegion: regionPayload } : {}) });

        if (autoResult?.success) {
          // Poll for completion; the collapsed process block carries the summary,
          // so no separate "Done after N steps" bubble is added.
          response = await new Promise((resolve) => {
            const poll = setInterval(async () => {
              const status = await sendMessage({ type: 'AUTO_EXECUTE_STATUS' });
              if (status.success && !status.running) {
                clearInterval(poll);
                const last = status.lastAction;
                let statusText;
                if (userStopped) {
                  statusText = '⏹ остановлено';
                } else if (status.stopReason === 'quota_exceeded') {
                  statusText = '⚠ закончился лимит / баланс';
                } else if (status.stopReason === 'rate_limit') {
                  statusText = '⚠ лимит запросов — попробуй чуть позже';
                } else if (status.stopReason === 'auth_error') {
                  statusText = '⚠ ошибка API-ключа';
                } else if (status.stopReason && status.stopReason !== 'done') {
                  statusText = `⚠ ${status.stopReason}`;
                } else if (last?.done) {
                  const isLoop = /Loop detected|Oscillat/i.test(last.explanation || '');
                  statusText = isLoop ? '⚠ цикление' : '✓ готово';
                } else if (last?.error) {
                  statusText = `✗ ${last.error}`;
                } else {
                  statusText = '✓ готово';
                }
                const hadBlock = !!(autoProgressEl && autoProgressEl.isConnected);
                finalizeProcessBlock(statusText);
                if (hadBlock || blockClosedByAnswer) {
                  // Block closed (steps visible; if an ANSWER message closed
                  // it, the answer bubble is already in the chat — no echo).
                  resolve({ success: true, content: '', usage: null });
                } else {
                  // Zero-step run — no process block was created; keep the old bubble
                  const fallbackMsg = status.fatalError ? `⚠ ${status.fatalError}` : (status.stopReason ? statusText : `Готово за ${status.step} шагов.`);
                  resolve({ success: true, content: fallbackMsg, usage: null });
                }
              }
            }, 1000);
            // Safety timeout after 10 minutes — long runs are legitimate
            // (games, 20-step tasks, slow providers); the old 5-min cap put
            // «⏱ timeout» on runs that finished fine seconds later.
            setTimeout(() => { clearInterval(poll); finalizeProcessBlock('⏱ таймаут'); resolve({ success: true, content: 'Автозапуск остановлен — лимит 10 минут.' }); }, 600000);
          });
        } else {
          response = { success: false, error: autoResult?.error || 'Auto-execute failed to start' };
        }
      } else {
        // Manual mode: get decision card
        response = await sendMessage({
          type: 'CHAT_MESSAGE',
          userMessage: text,
          history: chatHistory.slice(-10), // Last 10 messages for context
          ...(regionPayload ? { selectedRegion: regionPayload } : {})
        });
      }

      removeElement(typingEl);

      if (response.success) {
        const elapsed = stepStartTime ? ((Date.now() - stepStartTime) / 1000).toFixed(2) : '?';
        const total = totalStartTime ? ((Date.now() - totalStartTime) / 1000).toFixed(1) : '?';
        // Auto runs with a process block resolve with empty content — the
        // collapsed block is the completion signal, no extra bubble.
        if (response.data) {
          addDataMessage(response.data, response.content);
          chatHistory.push({ role: 'assistant', content: response.content });
        } else if (response.content) {
          addMessage('assistant', response.content, {
            action: response.action,
            typeSafeResult: response.typeSafeResult,
            elapsed,
            total
          });
          chatHistory.push({ role: 'assistant', content: response.content });
        }

        // Record successful actions for replay
        if (response.action && (response.action.action || response.action.kind)) {
          recordedActions.push({
            operation: response.typeSafeResult?.operation || response.action.action || response.action.kind || 'unknown',
            target: response.action.targetId || response.action.node || '',
            value: response.action.value || null,
            explanation: response.content
          });
        }

        // TODO: remove in production — token counter in status bar
        if (response.usage) {
          setStatus('connected', `tokens: ${response.usage.total_tokens || '?'}`);
        }
      } else {
        addMessage('error', response.error || response.content || 'Unknown error');
        setStatus('error', 'request failed');
      }
    } catch (err) {
      removeElement(typingEl);
      addMessage('error', `Connection error: ${err.message}`);
      setStatus('error', err.message);
    }

    isProcessing = false;
    sendBtn.disabled = false;
    stopBtn.style.display = 'none';
    sendBtn.style.display = 'block';
    userInput.focus();
  }

  // ── Load settings into form ──
  async function loadSettingsForm() {
    try {
      const response = await sendMessage({ type: 'GET_KEYS' });
      if (response.success) {
        // Don't display actual keys — just show placeholder if set
        inputJevskiKey.value = response.keys.jevskiKey ? '••••••••' : '';
        inputJevskiKey.dataset.hasKey = response.keys.jevskiKey ? 'true' : 'false';
        inputTypesafeKey.value = response.keys.typesafeKey ? '••••••••' : '';
        inputTypesafeKey.dataset.hasKey = response.keys.typesafeKey ? 'true' : 'false';
        inputZaiKey.value = response.keys.zaiKey ? '••••••••' : '';
        inputZaiKey.dataset.hasKey = response.keys.zaiKey ? 'true' : 'false';
        inputCmdKey.value = response.keys.cmdKey ? '••••••••' : '';
        inputCmdKey.dataset.hasKey = response.keys.cmdKey ? 'true' : 'false';
        inputOcKey.value = response.keys.ocKey ? '••••••••' : '';
        inputOcKey.dataset.hasKey = response.keys.ocKey ? 'true' : 'false';
        inputGeminiKey.value = response.keys.geminiKey ? '••••••••' : '';
        inputGeminiKey.dataset.hasKey = response.keys.geminiKey ? 'true' : 'false';
        inputOpenaiKey.value = response.keys.openaiKey ? '••••••••' : '';
        inputOpenaiKey.dataset.hasKey = response.keys.openaiKey ? 'true' : 'false';
      }

      const settingsResp = await sendMessage({ type: 'GET_SETTINGS' });
      if (settingsResp.success) {
        const s = settingsResp.settings;
        inputModel.value = s.model || 'glm-5.3-flash';
        // Restore the STORED provider (v0.2.92 regression: reading the select's
        // own DOM value here never restored anything, so a saved
        // commandcode/opencode/local choice was rewritten back to zai on save).
        const prov = ['zai', 'commandcode', 'opencode', 'local'].includes(s.llmProvider) ? s.llmProvider : selectedProvider();
        inputLlmProvider.value = prov;
        inputApiBaseUrl.value = providerUrlFor(prov, s.apiBaseUrl || '');
        inputRelayUrl.value = s.relayUrl || '';
        // Escalation model (osmodive): stronger chat model for stuck auto runs
        if (inputEscalationModel) {
          const esc = s.escalationModel || '';
          if (esc && !inputEscalationModel.querySelector(`option[value="${CSS.escape(esc)}"]`)) {
            const opt = document.createElement('option');
            opt.value = esc;
            opt.textContent = esc;
            inputEscalationModel.appendChild(opt);
          }
          inputEscalationModel.value = esc;
        }
        // Vision model (v0.3.10): grounding/screenshots model override
        if (inputVisionModel) {
          const vis = s.visionModel || '';
          if (vis && !inputVisionModel.querySelector(`option[value="${CSS.escape(vis)}"]`)) {
            const opt = document.createElement('option');
            opt.value = vis;
            opt.textContent = vis;
            inputVisionModel.appendChild(opt);
          }
          inputVisionModel.value = vis;
        }
        // Voice settings (v0.2.93)
        if (inputVoiceProvider) {
          inputVoiceProvider.value = s.voiceProvider === 'openai' ? 'openai' : 'google';
          inputVoiceModel.value = s.voiceModel || '';
          inputVoiceName.value = s.voiceName || '';
          inputVoiceLanguage.value = s.voiceLanguage || '';
          inputVoiceInstruction.value = s.voiceInstruction || '';
          if (inputVoiceWakeWord) inputVoiceWakeWord.checked = s.voiceWakeWord === true;
        }
        // Vision header toggle follows jev_settings (default OFF)
        gestureVision = s.gestureVision === true;
        if (btnVisionToggle) btnVisionToggle.classList.toggle('on', gestureVision);
        // Skill update mode (v0.2.106)
        if (inputSkillUpdates) {
          inputSkillUpdates.value = s.skillUpdates === 'online' ? 'online' : 'bundled';
        }
        // Dynamic key visibility (v0.2.130): provider keys + voice key follow
        // the selected provider selects
        updateProviderKeyVisibility();
        syncVoiceKeyVisibility();
      }

      // Load MCP URL
      const mcpData = await chrome.storage.local.get('mcpUrl');
      const mcpUrlInput = document.getElementById('input-mcp-url');
      if (mcpData.mcpUrl && mcpUrlInput) {
        mcpUrlInput.value = mcpData.mcpUrl;
      }
    } catch (err) {
      console.error('[SidePanel] loadSettingsForm error:', err);
    }
  }

  // ── Save settings from form ──
  async function saveSettingsForm() {
    try {
      settingsStatus.textContent = 'Saving...';
      settingsStatus.style.color = '#00ff41';

      // Save keys (only if user typed new ones)
      const keys = {};
      if (inputJevskiKey.value && inputJevskiKey.value !== '••••••••') {
        keys.jevskiKey = inputJevskiKey.value.trim();
      }
      if (inputTypesafeKey.value && inputTypesafeKey.value !== '••••••••') {
        keys.typesafeKey = inputTypesafeKey.value.trim();
      }
      if (inputZaiKey.value && inputZaiKey.value !== '••••••••') {
        keys.zaiKey = inputZaiKey.value.trim();
      }
      if (inputCmdKey.value && inputCmdKey.value !== '••••••••') {
        keys.cmdKey = inputCmdKey.value.trim();
      }
      if (inputOcKey.value && inputOcKey.value !== '••••••••') {
        keys.ocKey = inputOcKey.value.trim();
      }
      if (inputGeminiKey.value && inputGeminiKey.value !== '••••••••') {
        keys.geminiKey = inputGeminiKey.value.trim();
      }
      if (inputOpenaiKey.value && inputOpenaiKey.value !== '••••••••') {
        keys.openaiKey = inputOpenaiKey.value.trim();
      }

      if (Object.keys(keys).length > 0) {
        await sendMessage({ type: 'SAVE_KEYS', keys });
      }

      // Save settings.
      // model is sent only when the select actually carries one (v0.3.7): a
      // failed VALIDATE or a provider switch empties the select, and saving
      // that verbatim persisted model:'' — every call then fell back to a
      // stale dead model id. Skipping the key keeps the stored model intact;
      // an empty model is restored to the provider default on read.
      const modelValue = String(inputModel.value || '').trim();
      await sendMessage({
        type: 'SAVE_SETTINGS',
        settings: {
          ...(modelValue ? { model: modelValue } : {}),
          apiBaseUrl: inputApiBaseUrl.value.trim(),
          relayUrl: inputRelayUrl.value.trim(),
          llmProvider: selectedProvider(), // no auto (v0.2.59)
          ...(inputEscalationModel ? { escalationModel: inputEscalationModel.value.trim() } : {}),
          ...(inputVisionModel ? { visionModel: inputVisionModel.value.trim() } : {}),
          ...(inputVoiceProvider ? {
            voiceProvider: inputVoiceProvider.value === 'openai' ? 'openai' : 'google',
            voiceModel: inputVoiceModel.value.trim(),
            voiceName: inputVoiceName.value.trim(),
            voiceLanguage: inputVoiceLanguage.value.trim(),
            voiceInstruction: inputVoiceInstruction.value.trim(),
            ...(inputVoiceWakeWord ? { voiceWakeWord: inputVoiceWakeWord.checked } : {})
          } : {}),
          ...(inputSkillUpdates ? { skillUpdates: inputSkillUpdates.value === 'online' ? 'online' : 'bundled' } : {})
        }
      });

      settingsStatus.textContent = '✓ Saved';
      settingsStatus.style.color = '#00ff41';

      const anyKey = !!(keys.zaiKey || keys.cmdKey || keys.ocKey || keys.typesafeKey || keys.jevskiKey ||
        inputZaiKey.dataset.hasKey === 'true' ||
        inputCmdKey.dataset.hasKey === 'true' ||
        inputOcKey.dataset.hasKey === 'true' ||
        inputTypesafeKey.dataset.hasKey === 'true' ||
        inputJevskiKey.dataset.hasKey === 'true');
      llmKeyPresent = anyKey;
      if (anyKey) {
        const onboardingState = await readOnboardingState();
        if (!onboardingState?.done) {
          await writeOnboardingState({
            done: true,
            version: ONBOARDING_VERSION,
            path: 'settings',
            completedAt: Date.now()
          });
        }
        if (welcomeHint) welcomeHint.textContent = 'Ready. Type a task.';
      }

      setTimeout(() => {
        settingsStatus.textContent = '';
        // Auto-close settings and return to chat
        settingsOverlay.classList.remove('visible');
        btnSettings.classList.remove('active');
        userInput.focus();
      }, 1000);

      // Auto-fetch models if an LLM key was saved (local needs none — its
      // VALIDATE + MODELS works against a bare localhost server)
      if (keys.zaiKey || inputZaiKey.value || keys.cmdKey || inputCmdKey.value || keys.ocKey || inputOcKey.value || inputLlmProvider.value === 'local') {
        fetchModels();
      }
    } catch (err) {
      settingsStatus.textContent = `✗ Error: ${err.message}`;
      settingsStatus.style.color = '#ff3333';
    }
  }

  // ── Onboarding ──
  function hasAnyKey(keys) {
    return !!(keys && (keys.cmdKey || keys.ocKey || keys.jevskiKey || keys.zaiKey || keys.typesafeKey));
  }

  async function readOnboardingState() {
    try {
      if (!chrome?.storage?.local) return null;
      const data = await chrome.storage.local.get('jev_onboarding');
      return data?.jev_onboarding || null;
    } catch {
      return null;
    }
  }

  async function writeOnboardingState(patch) {
    try {
      if (!chrome?.storage?.local) return null;
      const current = (await readOnboardingState()) || {};
      const next = { ...current, ...patch };
      await chrome.storage.local.set({ jev_onboarding: next });
      return next;
    } catch {
      return null;
    }
  }

  function setOnboardingStatus(text = '', kind = '') {
    if (!onboardingStatus) return;
    onboardingStatus.textContent = text;
    onboardingStatus.className = 'ob-status' + (kind ? ' ' + kind : '');
  }

  const OB_PHASES = {
    welcome: 1,
    choose: 2,
    byok: 2,
    commandcode: 3,
    zai: 3,
    jevski: 3,
    trial: 3,
    mcp: 3
  };
  const OB_LABELS = {
    welcome: '01 · RULES',
    choose: '02 · CHOOSE',
    byok: '02 · CHOOSE',
    commandcode: '03 · CONNECT',
    zai: '03 · CONNECT',
    jevski: '03 · CONNECT',
    trial: '03 · WAITLIST',
    mcp: '03 · CONNECT'
  };

  function showOnboardingStep(step) {
    if (!onboardingOverlay) return;
    onboardingOverlay.querySelectorAll('.ob-step').forEach(sec => {
      sec.classList.toggle('active', sec.dataset.obStep === step);
    });
    const phase = OB_PHASES[step] || 1;
    if (onboardingStepLabel) onboardingStepLabel.textContent = OB_LABELS[step] || '';
    onboardingProgress.forEach((bar, i) => {
      bar.classList.toggle('done', i + 1 < phase);
      bar.classList.toggle('current', i + 1 === phase);
    });
    setOnboardingStatus();
    onboardingOverlay.scrollTop = 0;
  }

  function showOnboarding(step = 'welcome') {
    if (!onboardingOverlay) return;
    settingsOverlay.classList.remove('visible');
    btnSettings.classList.remove('active');
    onboardingOverlay.classList.add('visible');
    showOnboardingStep(step);
  }

  function hideOnboarding() {
    onboardingOverlay?.classList.remove('visible');
  }

  async function completeOnboarding(path) {
    await writeOnboardingState({
      done: true,
      version: ONBOARDING_VERSION,
      path,
      completedAt: Date.now()
    });
    hideOnboarding();
    settingsOverlay.classList.remove('visible');
    btnSettings.classList.remove('active');
    if (welcomeHint) welcomeHint.textContent = 'Ready. Type a task.';
    userInput.focus();
  }

  async function maybeShowOnboarding(initKeys) {
    if (!chrome?.storage?.local) return; // test harness without storage
    const state = await readOnboardingState();
    if (state?.done) return;
    if (initKeys?.success && hasAnyKey(initKeys.keys)) {
      await writeOnboardingState({
        done: true,
        version: ONBOARDING_VERSION,
        path: 'existing',
        completedAt: Date.now()
      });
      return;
    }
    showOnboarding('welcome');
  }

  function preferredOnboardingModel(provider, models) {
    const preferred = provider === 'commandcode'
      ? ['z-ai/glm-5.3-flash']
      : provider === 'opencode'
        ? ['glm-5.3-flash', 'glm-5.3']
        : ['glm-5.3-flash', 'glm-4.7-flash'];
    for (const id of preferred) {
      if (models.some(m => m.id === id)) return id;
    }
    return models[0]?.id || '';
  }

  async function obCheckKey(provider, rawKey, selectEl, btn) {
    const label = btn.textContent;
    btn.disabled = true;
    btn.textContent = 'CHECKING...';
    setOnboardingStatus('Checking the key and loading models…', 'busy');
    try {
      const response = await sendMessage({
        type: 'FETCH_MODELS',
        provider,
        baseUrl: PROVIDER_URLS[provider],
        apiKey: rawKey
      });
      if (response?.success && response.models?.length) {
        const previous = selectEl.value;
        selectEl.innerHTML = '';
        for (const m of response.models) {
          const opt = document.createElement('option');
          opt.value = m.id;
          opt.textContent = m.id;
          selectEl.appendChild(opt);
        }
        selectEl.style.display = ''; // reveal the model list only after validation
        if (previous && response.models.some(m => m.id === previous)) {
          selectEl.value = previous;
        } else {
          selectEl.value = preferredOnboardingModel(provider, response.models);
        }
        selectEl.dataset.validatedKey = rawKey;
        setOnboardingStatus(
          `Key accepted — ${response.models.length} models loaded. Pick a model and press SAVE & START.`,
          'success'
        );
        return true;
      }
      setOnboardingStatus(
        response?.error || response?.content || 'The provider did not return models for this key.',
        'error'
      );
      return false;
    } catch (err) {
      setOnboardingStatus(`Could not check the key: ${err.message}`, 'error');
      return false;
    } finally {
      btn.disabled = false;
      btn.textContent = label;
    }
  }

  async function obSaveCredentials(keys, settings) {
    setOnboardingStatus('Saving…', 'busy');
    const keyResult = await sendMessage({ type: 'SAVE_KEYS', keys });
    if (!keyResult?.success) {
      throw new Error(keyResult?.error || 'Could not save keys');
    }
    const settingsResult = await sendMessage({ type: 'SAVE_SETTINGS', settings });
    if (!settingsResult?.success) {
      throw new Error(settingsResult?.error || 'Could not save settings');
    }
    await loadSettingsForm();
  }

  async function saveObCommandCode() {
    const keyInput = document.getElementById('ob-cmd-key');
    const modelSelect = document.getElementById('ob-cmd-model');
    const key = keyInput.value.trim();
    if (!key) {
      setOnboardingStatus('Paste your Command Code key first.', 'error');
      return;
    }
    if (modelSelect.dataset.validatedKey !== key) {
      const ok = await obCheckKey('commandcode', key, modelSelect, document.getElementById('btn-ob-validate-cmd'));
      if (!ok) return;
    }
    const model = modelSelect.value;
    if (!model) {
      setOnboardingStatus('Choose a model first.', 'error');
      return;
    }
    try {
      await obSaveCredentials({ cmdKey: key }, {
        llmProvider: 'commandcode',
        apiBaseUrl: PROVIDER_URLS.commandcode,
        model
      });
      await completeOnboarding('byok-commandcode');
    } catch (err) {
      setOnboardingStatus(`Save failed: ${err.message}`, 'error');
    }
  }

  async function saveObZai() {
    const zaiKey = document.getElementById('ob-zai-key').value.trim();
    const typesafeKey = document.getElementById('ob-typesafe-key').value.trim();
    const modelSelect = document.getElementById('ob-zai-model');
    if (!zaiKey) {
      setOnboardingStatus('Paste your z.ai API key first.', 'error');
      return;
    }
    if (!typesafeKey) {
      setOnboardingStatus('Paste your TypeSafe Jev key too — the chat needs both keys.', 'error');
      return;
    }
    if (modelSelect.dataset.validatedKey !== zaiKey) {
      const ok = await obCheckKey('zai', zaiKey, modelSelect, document.getElementById('btn-ob-validate-zai'));
      if (!ok) return;
    }
    const model = modelSelect.value;
    if (!model) {
      setOnboardingStatus('Choose a model first.', 'error');
      return;
    }
    try {
      await obSaveCredentials({ zaiKey, typesafeKey }, {
        llmProvider: 'zai',
        apiBaseUrl: PROVIDER_URLS.zai,
        model
      });
      await completeOnboarding('byok-zai');
    } catch (err) {
      setOnboardingStatus(`Save failed: ${err.message}`, 'error');
    }
  }

  async function saveObOpenCode() {
    const keyInput = document.getElementById('ob-oc-key');
    const modelSelect = document.getElementById('ob-oc-model');
    const key = keyInput.value.trim();
    if (!key) {
      setOnboardingStatus('Paste your OpenCode Console key first.', 'error');
      return;
    }
    if (modelSelect.dataset.validatedKey !== key) {
      const ok = await obCheckKey('opencode', key, modelSelect, document.getElementById('btn-ob-validate-oc'));
      if (!ok) return;
    }
    const model = modelSelect.value;
    if (!model) {
      setOnboardingStatus('Choose a model first.', 'error');
      return;
    }
    try {
      await obSaveCredentials({ ocKey: key }, {
        llmProvider: 'opencode',
        apiBaseUrl: PROVIDER_URLS.opencode,
        model
      });
      await completeOnboarding('byok-opencode');
    } catch (err) {
      setOnboardingStatus(`Save failed: ${err.message}`, 'error');
    }
  }

  async function saveObJevski() {
    const key = document.getElementById('ob-jevski-key').value.trim();
    const relay = document.getElementById('ob-relay-url').value.trim() || 'https://relay.jevski.com';
    if (!key) {
      setOnboardingStatus('Paste your Jevski access key first.', 'error');
      return;
    }
    try {
      await obSaveCredentials({ jevskiKey: key }, {
        relayUrl: relay,
        llmProvider: 'zai'
      });
      await completeOnboarding('jevski');
    } catch (err) {
      setOnboardingStatus(`Save failed: ${err.message}`, 'error');
    }
  }

  async function openEarlyAccessPage() {
    try {
      if (chrome?.tabs?.create) {
        await chrome.tabs.create({ url: EARLY_ACCESS_URL });
      } else {
        window.open(EARLY_ACCESS_URL, '_blank', 'noopener');
      }
      await writeOnboardingState({ path: 'early-access' });
      setOnboardingStatus('Early-access page opened in a new tab — leave your email there and wait for the launch.', 'success');
    } catch (err) {
      setOnboardingStatus(`Could not open the page: ${err.message}`, 'error');
    }
  }

  async function copyObMcpPrompt() {
    const text = document.getElementById('ob-mcp-prompt')?.textContent?.trim() || '';
    try {
      await navigator.clipboard.writeText(text);
      setOnboardingStatus('Prompt copied.', 'success');
    } catch {
      setOnboardingStatus('Could not copy — select the prompt and copy it manually.', 'error');
    }
  }

  // Onboarding event listeners
  document.getElementById('btn-ob-close')?.addEventListener('click', async () => {
    // ✕ dismisses setup entirely — same as finishing, reopenable via GUIDE
    await completeOnboarding('dismissed');
  });

  document.getElementById('btn-ob-start')?.addEventListener('click', () => showOnboardingStep('choose'));
  document.getElementById('btn-ob-settings')?.addEventListener('click', () => {
    hideOnboarding();
    loadSettingsForm();
    showSettingsTab('ai');
    settingsOverlay.classList.add('visible');
    btnSettings.classList.add('active');
  });
  onboardingOverlay?.querySelectorAll('.ob-back').forEach(btn => {
    btn.addEventListener('click', () => showOnboardingStep(btn.dataset.back));
  });
  onboardingOverlay?.querySelectorAll('[data-ob-path]').forEach(btn => {
    btn.addEventListener('click', () => showOnboardingStep(btn.dataset.obPath));
  });
  onboardingOverlay?.querySelectorAll('[data-ob-provider]').forEach(btn => {
    btn.addEventListener('click', () => showOnboardingStep(btn.dataset.obProvider));
  });
  document.getElementById('btn-ob-validate-cmd')?.addEventListener('click', () => {
    const key = document.getElementById('ob-cmd-key').value.trim();
    if (!key) { setOnboardingStatus('Paste your Command Code key first.', 'error'); return; }
    obCheckKey('commandcode', key, document.getElementById('ob-cmd-model'), document.getElementById('btn-ob-validate-cmd'));
  });
  document.getElementById('btn-ob-save-cmd')?.addEventListener('click', saveObCommandCode);

  document.getElementById('btn-ob-validate-oc')?.addEventListener('click', () => {
    const key = document.getElementById('ob-oc-key').value.trim();
    if (!key) { setOnboardingStatus('Paste your OpenCode Console key first.', 'error'); return; }
    obCheckKey('opencode', key, document.getElementById('ob-oc-model'), document.getElementById('btn-ob-validate-oc'));
  });
  document.getElementById('btn-ob-save-oc')?.addEventListener('click', saveObOpenCode);
  document.getElementById('ob-cmd-key')?.addEventListener('input', () => {
    const select = document.getElementById('ob-cmd-model');
    if (select.dataset.validatedKey) {
      select.dataset.validatedKey = '';
      select.innerHTML = '<option value="">— CHECK YOUR KEY —</option>';
    }
  });
  document.getElementById('btn-ob-validate-zai')?.addEventListener('click', () => {
    const key = document.getElementById('ob-zai-key').value.trim();
    if (!key) { setOnboardingStatus('Paste your z.ai API key first.', 'error'); return; }
    obCheckKey('zai', key, document.getElementById('ob-zai-model'), document.getElementById('btn-ob-validate-zai'));
  });
  document.getElementById('btn-ob-save-zai')?.addEventListener('click', saveObZai);
  document.getElementById('ob-zai-key')?.addEventListener('input', () => {
    const select = document.getElementById('ob-zai-model');
    if (select.dataset.validatedKey) {
      select.dataset.validatedKey = '';
      select.innerHTML = '<option value="">— CHECK YOUR KEY —</option>';
    }
  });
  document.getElementById('btn-ob-save-jevski')?.addEventListener('click', saveObJevski);
  document.getElementById('btn-ob-open-early')?.addEventListener('click', openEarlyAccessPage);
  const goObByokFromTrial = () => showOnboardingStep('byok');
  document.getElementById('btn-ob-trial-byok')?.addEventListener('click', goObByokFromTrial);
  document.getElementById('btn-ob-copy-mcp')?.addEventListener('click', copyObMcpPrompt);
  document.getElementById('btn-ob-mcp-byok')?.addEventListener('click', () => showOnboardingStep('byok'));
  document.getElementById('btn-ob-mcp-done')?.addEventListener('click', () => completeOnboarding('mcp'));

  // ── Get DOM snapshot ──
  async function getDOM() {
    const typingEl = addMessage('user', '[requesting DOM snapshot]');

    try {
      const response = await sendMessage({ type: 'GET_DOM' });
      removeElement(typingEl);

      if (!response) {
        addMessage('error', 'No response from background — try reloading the extension');
        return;
      }

      if (response.success && response.dom) {
        const dom = response.dom;
        currentUrl = dom.url || '';
        currentTabTitle = dom.title || '';
        const actionCount = dom.actions?.length || 0;
        const shortUrl = dom.url && dom.url.length > 120 ? dom.url.slice(0, 120) + '…' : (dom.url || '');
        const summary = `DOM captured: ${actionCount} elements on "${dom.title}"\nURL: ${shortUrl}`;
        addMessage('assistant', summary, { domPreview: dom });
        setStatus('connected', `DOM: ${actionCount} elements`);
      } else {
        addMessage('error', response.error || response.content || 'Failed to get DOM');
      }
    } catch (err) {
      removeElement(typingEl);
      addMessage('error', `DOM error: ${err.message}`);
    }
  }

  // ── Validate the selected provider's key + load its models (v0.2.59) ──
  // v0.3.8: the background answers with a `probe` verdict from ONE cheap chat
  // completion, rendered under the models select — a provider that validates
  // but cannot chat (dead model id, empty credits, outage) is learned here,
  // not mid-chat. A failed validation NEVER empties the select: that was the
  // bug behind the model:'' incident (one Save → dead fallback → 400 storms).
  const modelProbeStatus = document.getElementById('model-probe-status');
  function renderProbeLine(probe, fallbackText) {
    if (!modelProbeStatus) return;
    const verdict = window.JevProbeUI
      ? window.JevProbeUI.describeProbe(probe, fallbackText)
      : { text: String(fallbackText || probe?.message || ''), color: probe?.status === 'ok' ? '#00ff41' : '#ff3333' };
    modelProbeStatus.textContent = verdict.text;
    modelProbeStatus.style.color = verdict.color;
    modelProbeStatus.style.display = verdict.text ? '' : 'none';
  }
  async function fetchModels() {
    const prov = selectedProvider();
    const keyInput = providerKeyInput(prov);
    const typedKey = keyInput.value && keyInput.value !== KEY_MASK ? keyInput.value.trim() : '';
    if (modelProbeStatus) {
      modelProbeStatus.textContent = 'Проверяю ключ и модель…';
      modelProbeStatus.style.color = '#ffb347';
      modelProbeStatus.style.display = '';
    }
    try {
      btnLoadModels.textContent = 'CHECKING...';
      btnLoadModels.disabled = true;
      const response = await sendMessage({
        type: 'FETCH_MODELS',
        provider: prov,
        baseUrl: inputApiBaseUrl.value.trim(),
        apiKey: typedKey || null
      });
      if (response.success && response.models?.length > 0) {
        // Stored model = what the select carries now (loadSettingsForm put the
        // saved settings.model there). applyModelsToSelect re-selects it when
        // the provider still lists it, else preselects the first chat model —
        // selection only, never a save (Save stays an explicit press).
        const storedModel = inputModel.value;
        if (window.JevProbeUI) {
          window.JevProbeUI.applyModelsToSelect(inputModel, response.models, storedModel);
        } else {
          inputModel.innerHTML = '';
          for (const m of response.models) {
            const opt = document.createElement('option');
            opt.value = m.id;
            opt.textContent = m.id;
            inputModel.appendChild(opt);
          }
          if (storedModel && inputModel.querySelector(`option[value="${storedModel}"]`)) inputModel.value = storedModel;
          else if (response.models[0]) inputModel.value = response.models[0].id;
        }
        // Populate escalation model select from the same live provider list
        if (inputEscalationModel) {
          const prevEsc = inputEscalationModel.value;
          inputEscalationModel.innerHTML = '<option value="">Auto (provider default)</option>';
          for (const m of response.models) {
            const opt = document.createElement('option');
            opt.value = m.id;
            opt.textContent = m.id;
            inputEscalationModel.appendChild(opt);
          }
          if (prevEsc && inputEscalationModel.querySelector(`option[value="${CSS.escape(prevEsc)}"]`)) {
            inputEscalationModel.value = prevEsc;
          }
        }
        // Populate vision model select from the same live provider list
        if (inputVisionModel) {
          const prevVis = inputVisionModel.value;
          inputVisionModel.innerHTML = '<option value="">Auto (vision-capable model when the chat model can\'t see)</option>';
          for (const m of response.models) {
            const opt = document.createElement('option');
            opt.value = m.id;
            opt.textContent = m.id;
            inputVisionModel.appendChild(opt);
          }
          if (prevVis && inputVisionModel.querySelector(`option[value="${CSS.escape(prevVis)}"]`)) {
            inputVisionModel.value = prevVis;
          }
        }
        inputModel.style.display = ''; // reveal the list after a valid key
        const probeOk = response.probe?.status === 'ok';
        btnLoadModels.textContent = `${probeOk ? '✓' : '⚠'} ${response.models.length} MODELS`;
        renderProbeLine(response.probe, '');
        settingsStatus.textContent = `✓ ${providerLabel(prov)} key valid — ${response.models.length} models`;
        settingsStatus.style.color = probeOk ? '#00ff41' : '#ffb347';
        if (probeOk) setTimeout(() => { settingsStatus.textContent = ''; }, 2000);
      } else {
        // Key validation failed (or empty list): keep the select exactly as it
        // is — stored model stays selectable and visible when one was loaded.
        const keepsModel = window.JevProbeUI ? window.JevProbeUI.keepSelectOnFailure(inputModel) : false;
        inputModel.style.display = keepsModel ? '' : 'none';
        btnLoadModels.textContent = 'FAILED';
        renderProbeLine(response.probe, response.error || response.content || 'Ключ не прошёл проверку');
        settingsStatus.textContent = `✗ ${response.error || response.content || 'No models returned'}`;
        settingsStatus.style.color = '#ff3333';
      }
    } catch (err) {
      const keepsModel = window.JevProbeUI ? window.JevProbeUI.keepSelectOnFailure(inputModel) : false;
      inputModel.style.display = keepsModel ? '' : 'none';
      settingsStatus.textContent = `✗ ${err.message}`;
      settingsStatus.style.color = '#ff3333';
      btnLoadModels.textContent = 'FAILED';
      renderProbeLine(null, err.message);
    }
    btnLoadModels.disabled = false;
  }

  // ── Tabs Management ──
  async function refreshTabs() {
    try {
      const response = await sendMessage({ type: 'LIST_TABS' });
      if (response.success) {
        tabsList.innerHTML = '';
        tabsCount.textContent = response.tabs.length;
        for (const tab of response.tabs) {
          const isLocked = response.lockedTabId != null && tab.id === response.lockedTabId;
          const isControlled = !isLocked && response.controlledTabId != null && tab.id === response.controlledTabId;
          const badges = [
            tab.active ? '<span class="tab-badge active-badge">► ACTIVE</span>' : '',
            isLocked ? '<span class="tab-badge lock-badge">🔒 JEVSKI</span>' : '',
            isControlled ? '<span class="tab-badge control-badge">● JEVSKI</span>' : ''
          ].join(' ');
          const el = document.createElement('div');
          el.className = 'tab-item' + (tab.active ? ' active' : '') + (isLocked ? ' locked' : '') + (isControlled ? ' controlled' : '');
          const title = tab.title || tab.url || '(empty)';
          el.innerHTML = `
            <span class="tab-title" title="${escapeHtml(tab.url || '')}">${escapeHtml(title)}</span>
            ${badges}
            <span class="tab-close" data-tab-id="${tab.id}">✕</span>
          `;
          // Click to switch
          el.addEventListener('click', async (e) => {
            if (e.target.classList.contains('tab-close')) return;
            await sendMessage({ type: 'SWITCH_TAB', tabId: tab.id });
            refreshTabs();
          });
          // Close button
          el.querySelector('.tab-close').addEventListener('click', async (e) => {
            e.stopPropagation();
            await sendMessage({ type: 'CLOSE_TAB', tabId: tab.id });
            refreshTabs();
          });
          tabsList.appendChild(el);
        }
        // Scroll active tab into view
        const activeTabEl = tabsList.querySelector('.tab-item.active');
        if (activeTabEl) activeTabEl.scrollIntoView({ block: 'nearest' });
      }
    } catch (err) {
      console.error('[SidePanel] refreshTabs error:', err);
    }
  }

  // Toggle tabs panel
  tabsToggle.addEventListener('click', () => {
    tabsPanel.classList.toggle('tabs-collapsed');
    tabsPanel.classList.toggle('tabs-expanded');
    tabsToggle.textContent = tabsPanel.classList.contains('tabs-expanded') ? '▾ TABS' : '▸ TABS';
    if (tabsPanel.classList.contains('tabs-expanded')) refreshTabs();
  });

  btnRefreshTabs.addEventListener('click', (e) => {
    e.stopPropagation();
    refreshTabs();
  });

  // ── Lock Tab ──
  async function toggleLock() {
    try {
      const lockStatus = await sendMessage({ type: 'GET_LOCK' });
      if (lockStatus.lockedTabId) {
        await sendMessage({ type: 'UNLOCK_TAB' });
        btnLockTab.textContent = '🔓';
        btnLockTab.title = 'Lock tab';
        setStatus('connected', 'tab unlocked');
      } else {
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        if (tab?.id) {
          await sendMessage({ type: 'LOCK_TAB', tabId: tab.id });
          btnLockTab.textContent = '🔒';
          btnLockTab.title = 'Unlock tab';
          setStatus('connected', `locked to tab #${tab.id}`);
        }
      }
    } catch (err) {
      console.error('[SidePanel] toggleLock error:', err);
    }
  }
  btnLockTab.addEventListener('click', toggleLock);

  // ── Open Tab (inline URL input) ──
  const urlInputRow = document.getElementById('url-input-row');
  const urlInput = document.getElementById('url-input');
  const btnGo = document.getElementById('btn-go');

  btnOpenTab.addEventListener('click', (e) => {
    e.stopPropagation();
    const isVisible = urlInputRow.style.display !== 'none';
    urlInputRow.style.display = isVisible ? 'none' : 'flex';
    if (!isVisible) {
      urlInput.value = '';
      urlInput.focus();
    }
  });

  async function openUrl() {
    const url = urlInput.value.trim();
    if (!url) return;
    await sendMessage({ type: 'OPEN_TAB', url });
    urlInput.value = '';
    urlInputRow.style.display = 'none';
    refreshTabs();
  }

  btnGo.addEventListener('click', openUrl);
  urlInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      openUrl();
    }
    if (e.key === 'Escape') {
      urlInputRow.style.display = 'none';
    }
  });

  // ── Skills Panel (tab) ──
  let skillsUi = null;

  function toggleSkillsPanel() {
    if (!skillsPanel || !btnSkills || !window.JevSkillsUI) return;
    const show = skillsPanel.classList.contains('hidden');
    skillsPanel.classList.toggle('hidden', !show);
    btnSkills.classList.toggle('active', show);
    chatArea.classList.toggle('jev-hidden', show);
    const inputArea = document.getElementById('input-area');
    if (inputArea) inputArea.classList.toggle('jev-hidden', show);
    if (!show) return;
    if (!skillsUi) {
      skillsUi = window.JevSkillsUI.mount(skillsPanel, sendMessage);
    } else {
      skillsUi.refresh();
    }
  }

  btnSkills?.addEventListener('click', toggleSkillsPanel);

  // ── Initialize ──
  async function init() {
    console.log('[SidePanel] Initializing...');

    // Check background connection
    try {
      const ping = await sendMessage({ type: 'PING' });
      if (ping.success) {
        setStatus('connected', 'ready');
      }
    } catch (err) {
      setStatus('error', 'background not ready');
    }

    // Load settings
    await loadSettingsForm();

    // 1-Click Saved Workflows: populate the welcome-screen chips
    refreshWorkflowChips();

    // Load tabs
    refreshTabs();

    // Auto-fetch models if an LLM key is configured (direct or via Jevski paid key)
    const initKeys = await sendMessage({ type: 'GET_KEYS' });
    if (initKeys.success && (initKeys.keys?.zaiKey || initKeys.keys?.jevskiKey || initKeys.keys?.cmdKey)) {
      fetchModels();
      if (welcomeHint) welcomeHint.textContent = 'Ready. Type a task.';
    }

    await maybeShowOnboarding(initKeys);

    // Focus input when the guide is not covering the panel
    if (!onboardingOverlay?.classList.contains('visible')) userInput.focus();
  }

  // ── VIS-03: region selection (lasso chip above the input) ──
  const regionChipEl = document.getElementById('region-chip');
  const regionChipText = document.getElementById('region-chip-text');
  const regionChipClear = document.getElementById('region-chip-clear');
  const btnSelectRegion = document.getElementById('btn-select-region');

  function renderRegionChip() {
    if (!regionChipEl) return;
    if (!selectedRegion) {
      regionChipEl.classList.add('hidden');
      return;
    }
    const els = Array.isArray(selectedRegion.elements) ? selectedRegion.elements.length : 0;
    const chars = selectedRegion.text ? String(selectedRegion.text).length : 0;
    const bbox = selectedRegion.bbox;
    const dims = (bbox && bbox.w && bbox.h) ? `${Math.round(bbox.w)}×${Math.round(bbox.h)}px` : '';
    const parts = [];
    if (els > 0) parts.push(`${els} ${els === 1 ? 'element' : 'elements'}`);
    if (chars > 0) parts.push(`${chars} chars`);
    if (!parts.length && dims) parts.push(dims);
    if (regionChipText) regionChipText.textContent = `◎ Region (${parts.join(', ') || 'selected'})`;
    regionChipEl.classList.remove('hidden');
  }

  function clearSelectedRegion() {
    selectedRegion = null;
    renderRegionChip();
  }

  async function startRegionSelection() {
    if (!btnSelectRegion || btnSelectRegion.disabled) return;
    btnSelectRegion.disabled = true;
    btnSelectRegion.classList.add('active');
    setStatus('working', 'обведи область мышью…');
    try {
      const res = await sendMessage({ type: 'START_REGION_SELECT' });
      if (res && res.success && res.region) {
        selectedRegion = res.region;
        renderRegionChip();
        setStatus('connected', 'область выбрана');
        userInput.focus();
      } else if (res && res.cancelled) {
        setStatus('connected', currentUrl ? 'выбор отменён' : 'idle');
      } else {
        const err = (res && res.error) || 'Обводка не удалась';
        addMessage('error', err);
        setStatus('error', 'region failed');
      }
    } catch (err) {
      addMessage('error', `Region select error: ${err.message}`);
      setStatus('error', 'region failed');
    } finally {
      btnSelectRegion.disabled = false;
      btnSelectRegion.classList.remove('active');
    }
  }

  if (btnSelectRegion) btnSelectRegion.addEventListener('click', startRegionSelection);
  if (regionChipClear) regionChipClear.addEventListener('click', clearSelectedRegion);

  // ── Welcome quick-command chips (v0.2.130): fill the composer or start
  // the lasso. Bindings survive CLEAR HISTORY — the chips live inside #welcome.
  document.querySelectorAll('#welcome-chips .welcome-chip').forEach(chip => {
    chip.addEventListener('click', () => {
      if (chip.dataset.action === 'region') {
        startRegionSelection();
        return;
      }
      userInput.value = chip.dataset.cmd || chip.textContent.trim();
      userInput.dispatchEvent(new Event('input', { bubbles: true }));
      updateChipsVisibility();
      userInput.focus();
    });
  });

  // ── 1-Click Saved Workflows (★ SAVE): neon chips on the welcome screen.
  // Click runs the workflow ("run <name>" — the background expands it to the
  // stored goal + startUrl, zero LLM); the tiny × deletes it. The block lives
  // inside #welcome, so CLEAR HISTORY restores it with the welcome screen.
  const workflowChipsEl = document.getElementById('workflow-chips');
  let savedWorkflows = [];

  async function refreshWorkflowChips() {
    try {
      const res = await sendMessage({ type: 'GET_WORKFLOWS' });
      savedWorkflows = (res && res.success && Array.isArray(res.workflows)) ? res.workflows : [];
    } catch (_) {
      savedWorkflows = []; // background unreachable — keep the welcome clean
    }
    renderWorkflowChips();
  }

  function renderWorkflowChips() {
    if (!workflowChipsEl) return;
    workflowChipsEl.innerHTML = '';
    workflowChipsEl.style.display = savedWorkflows.length ? '' : 'none';
    savedWorkflows.forEach(wf => {
      if (!wf || !wf.name) return;
      const chip = document.createElement('div');
      chip.className = 'workflow-chip';
      const runBtn = document.createElement('button');
      runBtn.className = 'workflow-chip-run';
      runBtn.type = 'button';
      runBtn.textContent = `★ ${wf.name}`;
      runBtn.title = wf.goal || wf.name;
      runBtn.addEventListener('click', () => {
        // Pre-set the SAVE anchor to the stored goal (not the trigger text),
        // then run the trigger — the background expands it + opens startUrl.
        pendingWorkflowGoal = wf.goal || `run ${wf.name}`;
        userInput.value = `run ${wf.name}`;
        updateChipsVisibility();
        sendChatMessage();
      });
      const delBtn = document.createElement('button');
      delBtn.className = 'workflow-chip-del';
      delBtn.type = 'button';
      delBtn.textContent = '×';
      delBtn.title = 'Delete workflow';
      delBtn.addEventListener('click', async (e) => {
        e.stopPropagation();
        try { await sendMessage({ type: 'DELETE_WORKFLOW', id: wf.id, name: wf.name }); } catch (_) {}
        refreshWorkflowChips();
      });
      chip.appendChild(runBtn);
      chip.appendChild(delBtn);
      workflowChipsEl.appendChild(chip);
    });
  }

  // ── Event Listeners ──
  sendBtn.addEventListener('click', sendChatMessage);
  stopBtn.addEventListener('click', () => {
    userStopped = true;
    // Actually stop the background auto-execute loop (was UI-only before —
    // the loop kept clicking pages after the button reset the panel)
    sendMessage({ type: 'AUTO_EXECUTE_STOP' }).catch(() => {});
    if (autoMode) {
      toggleAutoMode(); // Turn off auto mode
    }
    // Stop any ongoing processing
    isProcessing = false;
    sendBtn.disabled = false;
    stopBtn.style.display = 'none';
    sendBtn.style.display = 'block';
    setStatus('connected', 'stopped');
  });

  // ── Emergency kill switch (Esc Esc < 500ms) ── double-tap Escape in the
  // panel stops an active run even when focus sits in the chat input; the
  // capture-phase listener on document wins over every target handler.
  let lastPanelEscAt = 0;
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    const now = Date.now();
    if (now - lastPanelEscAt <= 500) {
      lastPanelEscAt = 0;
      userStopped = true;
      sendMessage({ type: 'AUTO_EXECUTE_STOP', reason: 'esc_kill' }).catch(() => {});
      setStatus('connected', '⏹ STOPPED (Esc×2)');
    } else {
      lastPanelEscAt = now;
    }
  }, true);

  userInput.addEventListener('keydown', (e) => {
    // prompt prediction first: Tab/→ accept+cycle, Esc dismisses ghost only
    if (mainPredictor.onKeydown(e)) return;
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendChatMessage();
      return;
    }
    // Arrow up/down for command history
    if (e.key === 'ArrowUp' && !e.shiftKey && commandHistory.length > 0) {
      e.preventDefault();
      if (historyIndex === -1) {
        historyIndex = commandHistory.length - 1;
      } else if (historyIndex > 0) {
        historyIndex--;
      }
      userInput.value = commandHistory[historyIndex] || '';
      autoResize();
    }
    if (e.key === 'ArrowDown' && !e.shiftKey) {
      e.preventDefault();
      if (historyIndex === -1) return;
      if (historyIndex < commandHistory.length - 1) {
        historyIndex++;
        userInput.value = commandHistory[historyIndex] || '';
      } else {
        historyIndex = -1;
        userInput.value = '';
      }
      autoResize();
    }
    // Escape clears input
    if (e.key === 'Escape') {
      userInput.value = '';
      historyIndex = -1;
      autoResize();
    }
  });

  userInput.addEventListener('input', autoResize);

  // ── Settings tabs (v0.2.130): [ AI ][ VOICE ][ MCP ][ SYS ] ──
  const settingsTabBtns = Array.from(settingsOverlay.querySelectorAll('.settings-tab'));
  let currentSettingsTab = 'ai';
  function showSettingsTab(name) {
    currentSettingsTab = ['ai', 'voice', 'mcp', 'sys'].includes(name) ? name : 'ai';
    settingsTabBtns.forEach(b => b.classList.toggle('active', b.dataset.settingsTab === currentSettingsTab));
    settingsOverlay.querySelectorAll('.settings-pane').forEach(p => {
      p.classList.toggle('active', p.dataset.pane === currentSettingsTab);
    });
    settingsOverlay.scrollTop = 0;
  }
  settingsTabBtns.forEach(b => b.addEventListener('click', () => showSettingsTab(b.dataset.settingsTab)));

  btnSettings.addEventListener('click', () => {
    loadSettingsForm();
    showSettingsTab(currentSettingsTab);
    settingsOverlay.classList.add('visible');
    btnSettings.classList.add('active');
  });

  btnCloseSettings.addEventListener('click', () => {
    settingsOverlay.classList.remove('visible');
    btnSettings.classList.remove('active');
  });

  // ✕ in the settings header (v0.2.114) — same behavior as the bottom CLOSE
  document.getElementById('btn-settings-close')?.addEventListener('click', () => {
    settingsOverlay.classList.remove('visible');
    btnSettings.classList.remove('active');
  });

  document.getElementById('btn-open-guide')?.addEventListener('click', () => {
    settingsOverlay.classList.remove('visible');
    btnSettings.classList.remove('active');
    showOnboarding('welcome');
  });

  // SYS tab shortcuts (v0.2.130): close settings, then jump to the tool
  document.getElementById('btn-sys-logs')?.addEventListener('click', () => {
    settingsOverlay.classList.remove('visible');
    btnSettings.classList.remove('active');
    setLogsOverlay(true);
  });
  document.getElementById('btn-sys-dom')?.addEventListener('click', () => {
    settingsOverlay.classList.remove('visible');
    btnSettings.classList.remove('active');
    getDOM();
  });

  btnSaveSettings.addEventListener('click', saveSettingsForm);

  // ── Voice sessions (v0.2.93) ─────────────────────────────────────────
  // Duplex voice via WebRTC (voice.js). Voice INPUT is optional: sessions
  // start listen-only; MIC ON restarts the session with the mic (provider
  // VAD then handles barge-in). Typed prompts go over the DataChannel where
  // the model supports discrete text turns (NOT gemini-live-duplex-1).
  const btnVoice = document.getElementById('btn-voice');
  const voiceOverlay = document.getElementById('voice-overlay');
  const voiceDot = document.getElementById('voice-dot');
  const voiceStatusEl = document.getElementById('voice-status');
  const voiceSessionInfo = document.getElementById('voice-session-info');
  const voiceTranscriptEl = document.getElementById('voice-transcript');
  const voiceTextInput = document.getElementById('voice-text-input');
  const btnVoiceMic = document.getElementById('btn-voice-mic');
  const btnVoiceStop = document.getElementById('btn-voice-stop');
  const btnVoiceClose = document.getElementById('btn-voice-close');
  const btnVoiceSend = document.getElementById('btn-voice-send');
  let voiceMicWanted = false;   // restart-with-mic flag
  let voiceStarting = false;
  let voiceRun = null;          // active session handle from JevVoice.start()
  let voiceWakeWord = false;    // settings.voiceWakeWord — gate user utterances through JevVoice.stripWakeWord
  let wwBuf = '';               // user utterance accumulator while the wake-word gate is on

  const VOICE_PROVIDER_DEFAULTS = {
    google: { model: 'gemini-live-duplex-1', voice: 'Fola' },
    openai: { model: 'gpt-realtime-2.1', voice: 'alloy' }
  };

  function setVoiceStatus(status, text) {
    if (voiceStatusEl) voiceStatusEl.textContent = text || status;
    if (voiceDot) {
      voiceDot.className = 'dot ' + (
        status === 'connected' || status === 'idle' || status === 'completed' ? 'on'
          : status === 'listening' ? 'listening'
          : status === 'error' ? 'error'
          : status === 'starting' || status === 'connecting' || status === 'reconnecting' ? 'busy'
          : '');
      if (!voiceDot.classList.contains('on') && !voiceDot.classList.contains('busy')
        && !voiceDot.classList.contains('listening') && !voiceDot.classList.contains('error')) {
        voiceDot.classList.add(status === 'starting' || status === 'connecting' || status === 'reconnecting' ? 'busy' : 'on'); // default: on
      }
    }
  }

  function addVoiceLine(source, text, append) {
    if (!voiceTranscriptEl) return;
    if (append && voiceTranscriptEl.lastChild && voiceTranscriptEl.lastChild.dataset.append === '1') {
      voiceTranscriptEl.lastChild.querySelector('.voice-text').textContent += text;
      voiceTranscriptEl.scrollTop = voiceTranscriptEl.scrollHeight;
      return;
    }
    const div = document.createElement('div');
    div.className = 'voice-line ' + (source === 'user' ? 'user' : source === 'error' ? 'error' : 'model');
    const src = document.createElement('span');
    src.className = 'voice-src';
    src.textContent = source === 'user' ? 'YOU:' : source === 'error' ? 'ERR:' : 'JEVSKI:';
    const span = document.createElement('span');
    span.className = 'voice-text';
    span.textContent = text;
    div.appendChild(src);
    div.appendChild(span);
    // deltas keep appending until the next non-append line arrives
    div.dataset.append = append ? '1' : '0';
    voiceTranscriptEl.appendChild(div);
    voiceTranscriptEl.scrollTop = voiceTranscriptEl.scrollHeight;
  }

  async function startVoiceSession() {
    if (voiceStarting || (typeof JevVoice !== 'undefined' && JevVoice.isActive())) return;
    voiceStarting = true;
    let retryNoMic = false;   // mic denied → one clean retry without voice input
    try {
      btnVoiceMic.disabled = true;
      wwBuf = '';             // stale wake-word buffer from a dead session
      setVoiceStatus('starting', 'создаю сеанс…');
      // Wake word gate is read per session — the user may flip it in settings
      // between runs (default off: every utterance is a command)
      try {
        const wResp = await sendMessageTimeout({ type: 'GET_SETTINGS' }, 8000, 'Настройки');
        if (wResp && wResp.success) voiceWakeWord = wResp.settings.voiceWakeWord === true;
      } catch (_) { voiceWakeWord = false; }
      // Page context feeds the voice agent's system instruction (optional:
      // a slow tab must never block the whole session)
      let context = '';
      try {
        const domResp = await sendMessageTimeout({ type: 'GET_DOM' }, 12000, 'Снимок страницы');
        if (domResp && domResp.success && domResp.dom) {
          const d = domResp.dom;
          context = `${d.title || ''} — ${d.url || ''}` + (d.text ? '\n' + String(d.text).slice(0, 1200) : '');
        }
      } catch (_) { /* context is optional */ }

      const prep = await sendMessageTimeout({ type: 'VOICE_PREPARE', context }, 25000, 'Подготовка голосового сеанса');
      if (!prep || !prep.success) throw new Error((prep && prep.error) || 'Не удалось подготовить голосовой сеанс — подробности в 📜 логах');
      console.log('[SidePanel] VOICE_PREPARE ok:', prep.provider, prep.model);

      voiceSessionInfo.textContent = `${prep.provider} · ${prep.model} · voice "${prep.voice}" (${prep.language})${voiceWakeWord ? ' · wake word «джевски»' : ''}`;
      addVoiceLine('model', `Сеанс готов — ${prep.model}. Говори или напиши текст${voiceMicWanted ? '' : ' (микрофон выключен — нажми 🎙 МИК ВКЛ или Alt+Space для голоса)'}${voiceWakeWord ? '. Команды — с префиксом «Джевски».' : ''}.`);
      setVoiceStatus('connecting', 'подключаюсь (WebRTC)…');

      if (typeof JevVoice === 'undefined') throw new Error('Модуль голоса не загрузился — закрой панель и открой заново');

      // mic: voiceMicWanted → getUserMedia runs at session start (PTT hotkey /
      // MIC ON restarts); false keeps the session listen-only
      voiceRun = await JevVoice.start({ ...prep, mic: voiceMicWanted }, {
        // «в эфире» appears only when the DataChannel actually opens —
        // applying the SDP answer proves nothing about the audio path.
        onStatus: (s) => {
          if (s === 'connected') setVoiceStatus('connected', 'в эфире — дуплекс ' + prep.provider);
          else if (s === 'reconnecting') setVoiceStatus('reconnecting', 'переподключение…');
          else setVoiceStatus(s);
        },
        onTranscript: (source, text, append, done) => {
          // Wake-word gate: with voiceWakeWord on, user utterances are
          // buffered until the phrase completes, then stripWakeWord decides —
          // wake prefix stripped and rendered, or the line dropped silently
          // (plain dictation not meant for Jevski). Model lines pass through.
          if (source === 'user' && voiceWakeWord && typeof JevVoice !== 'undefined' && JevVoice.stripWakeWord) {
            wwBuf += text || '';
            if (!done) return; // keep buffering until the utterance completes
            const cmd = JevVoice.stripWakeWord(wwBuf);
            wwBuf = '';
            if (!cmd) return; // no wake prefix → ignore the phrase
            addVoiceLine('user', cmd, false);
            return;
          }
          if (done && !text) return; // stop marker without new text
          addVoiceLine(source, text, append);
        },
        onError: (err) => { addVoiceLine('error', err.message); setVoiceStatus('error', err.message); },
        onNotice: (msg) => addVoiceLine('model', '⚠ ' + msg),
        onEnded: (reason) => {
          wwBuf = '';
          if (reason === 'error') {
            // onError() already wrote the reason — keep it, don't clobber
            setVoiceStatus('error', (voiceStatusEl && voiceStatusEl.textContent) || 'сеанс прерван');
          } else {
            const ru = reason === 'stopped' ? 'сеанс остановлен'
              : reason === 'completed' ? 'сеанс завершён'
              : reason === 'cancelled' ? 'сеанс отменён'
              : `сеанс: ${reason}`;
            setVoiceStatus('idle', ru);
          }
          voiceRun = null;
          btnVoiceMic.disabled = false;
          btnVoiceMic.classList.remove('active');
          btnVoiceMic.textContent = '🎙 МИК ВЫКЛ';
          btnVoice.classList.remove('on');
        }
      });
      // Typed input unavailable on gemini-live-duplex-1 (no mid-session text turns)
      const textOk = voiceRun.supportsText;
      voiceTextInput.disabled = !textOk;
      btnVoiceSend.disabled = !textOk;
      voiceTextInput.placeholder = textOk ? 'Напиши вместо голоса…' : 'Эта модель не принимает текст — используй микрофон';
      if (voiceMicWanted) {
        const hasMic = voiceRun.setMic(true);
        if (hasMic) { btnVoiceMic.classList.add('active'); btnVoiceMic.textContent = '🎙 МИК ВКЛ'; }
        else { voiceMicWanted = false; }
      }
    } catch (err) {
      const msg = (err && err.message) || String(err);
      if (err && err.alreadyReported) {
        // the voice.js connection watchdog already put the reason on screen
        console.log('[SidePanel] voice session ended by the connection watchdog');
      } else if (err && err.micFailed && voiceMicWanted) {
        // Mic denied: don't strand the user on an error — the session starts
        // listen-only (typed input still works) and says so.
        voiceMicWanted = false;
        retryNoMic = true;
        addVoiceLine('model', 'Микрофон недоступен — включаю сеанс без голосового ввода, текст можно писать в поле снизу.');
        setVoiceStatus('starting', 'микрофон недоступен — включаю без голосового ввода');
      } else {
        addVoiceLine('error', msg);
        setVoiceStatus('error', msg);
        console.error('[SidePanel] voice session failed:', msg);
      }
      voiceRun = null;
    } finally {
      voiceStarting = false;
      btnVoiceMic.disabled = false;
    }
    // AFTER the flags are reset: the retry needs a clean voiceStarting.
    // voiceMicWanted is already false, so acquireMic won't run again → no loop.
    if (retryNoMic) await startVoiceSession();
  }

  async function stopVoiceSession() {
    try { await JevVoice.stop(); } catch (_) {}
    voiceRun = null;
    voiceMicWanted = false;
    btnVoiceMic.classList.remove('active');
    btnVoiceMic.textContent = '🎙 МИК ВЫКЛ';
    btnVoice.classList.remove('on');
  }

  if (btnVoice) {
    btnVoice.addEventListener('click', async () => {
      // Voice needs its own realtime key — chat keys (OpenCode/CC/z.ai) don't
      // carry audio. Missing key → straight to Settings, VOICE section, with a
      // hint, instead of opening a session that can only fail.
      try {
        const [sResp, kResp] = await Promise.all([
          sendMessageTimeout({ type: 'GET_SETTINGS' }, 8000, 'Настройки'),
          sendMessageTimeout({ type: 'GET_KEYS' }, 8000, 'Ключи')
        ]);
        const provider = sResp?.settings?.voiceProvider === 'openai' ? 'openai' : 'google';
        const k = kResp?.keys || {};
        const keyOk = provider === 'openai' ? !!k.openaiKey : !!k.geminiKey;
        if (!keyOk) {
          openSettingsForVoice(provider);
          return;
        }
      } catch (_) { /* pre-check is best-effort — the session errors with details */ }
      voiceOverlay.classList.toggle('visible');
      const voiceModuleReady = typeof JevVoice !== 'undefined';
      if (voiceOverlay.classList.contains('visible') && voiceModuleReady && !JevVoice.isActive() && !voiceStarting) {
        await startVoiceSession();
      } else if (voiceOverlay.classList.contains('visible') && !voiceModuleReady) {
        addVoiceLine('error', 'Модуль голоса не загрузился — закрой панель и открой заново.');
        setVoiceStatus('error', 'модуль голоса не загрузился');
      }
    });
  }

  // Open Settings on the VOICE tab with a transient highlight and a hint
  function openSettingsForVoice(provider) {
    loadSettingsForm();
    showSettingsTab('voice');
    settingsOverlay.classList.add('visible');
    btnSettings.classList.add('active');
    syncVoiceKeyVisibility(provider);
    const field = document.getElementById(provider === 'openai' ? 'field-openai-key' : 'field-gemini-key');
    if (field) {
      field.scrollIntoView({ block: 'center', behavior: 'smooth' });
      field.classList.add('voice-flash');
      setTimeout(() => field.classList.remove('voice-flash'), 4000);
    }
    settingsStatus.textContent = provider === 'openai'
      ? '🎙 Voice needs an OpenAI key (Realtime) — paste it in the highlighted VOICE field, then press 🎙 again.'
      : '🎙 Voice needs a Gemini key (Live) — paste it in the highlighted VOICE field, then press 🎙 again.';
    settingsStatus.style.color = '#ffb347';
    clearTimeout(openSettingsForVoice._t);
    openSettingsForVoice._t = setTimeout(() => { settingsStatus.textContent = ''; }, 8000);
  }
  if (btnVoiceStop) btnVoiceStop.addEventListener('click', stopVoiceSession);
  if (btnVoiceClose) btnVoiceClose.addEventListener('click', () => voiceOverlay.classList.remove('visible'));
  if (btnVoiceMic) {
    btnVoiceMic.addEventListener('click', async () => {
      // Mic needs a fresh getUserMedia: restart the session with voice input
      voiceMicWanted = !voiceMicWanted;
      if (voiceMicWanted) {
        await stopVoiceSession();
        voiceMicWanted = true;
        await startVoiceSession();
      } else {
        // Soft-mute without renegotiating
        if (voiceRun) voiceRun.setMic(false);
        btnVoiceMic.classList.remove('active');
        btnVoiceMic.textContent = '🎙 МИК ВЫКЛ';
      }
    });
  }

  // ── Push-to-Talk hotkey: Alt+Space ── works while the side panel is focused
  // (this document's keydown). No session yet → starts one with the mic right
  // away; a running session → same toggle as the 🎙 MIC button (mic on → soft
  // mute, mic off → restart with voice input).
  document.addEventListener('keydown', async (e) => {
    if (e.repeat || !(e.altKey && e.code === 'Space')) return;
    e.preventDefault(); // keep Space from scrolling / Alt+Space from the OS menu
    e.stopPropagation();
    if (!voiceOverlay || voiceStarting) return;
    if (!voiceOverlay.classList.contains('visible')) voiceOverlay.classList.add('visible');
    if (typeof JevVoice === 'undefined' || !JevVoice.isActive()) {
      voiceMicWanted = true; // start the session with voice input from the get-go
      await startVoiceSession();
    } else if (btnVoiceMic && !btnVoiceMic.disabled) {
      btnVoiceMic.click();
    }
  });
  async function sendVoiceText() {
    const text = voiceTextInput.value.trim();
    if (!text) return;
    if (!voiceRun) { await startVoiceSession(); }
    if (voiceRun && voiceRun.sendText(text)) {
      addVoiceLine('user', text, false);
      voiceTextInput.value = '';
      setVoiceStatus('busy', 'thinking…');
    } else {
      addVoiceLine('error', 'Typed input is not supported by this model/session — enable the mic and speak.');
    }
  }
  if (btnVoiceSend) btnVoiceSend.addEventListener('click', sendVoiceText);
  if (voiceTextInput) voiceTextInput.addEventListener('keydown', (e) => {
    if (voicePredictor && voicePredictor.onKeydown(e)) return;
    if (e.key === 'Enter') sendVoiceText();
  });

  // Voice model placeholder follows the selected voice provider
  if (inputVoiceProvider) {
    inputVoiceProvider.addEventListener('change', () => {
      const p = inputVoiceProvider.value === 'openai' ? 'openai' : 'google';
      const d = VOICE_PROVIDER_DEFAULTS[p] || VOICE_PROVIDER_DEFAULTS.google;
      const other = VOICE_PROVIDER_DEFAULTS[p === 'google' ? 'openai' : 'google'];
      // A field still holding the OTHER provider's default is not a user
      // choice — replace it. Otherwise switching to OpenAI kept
      // "gemini-live-duplex-1"/"Fola" (they are prefilled by GET_SETTINGS)
      // and every OpenAI session was created with a Gemini model + voice.
      if (!inputVoiceModel.value.trim() || inputVoiceModel.value.trim() === other.model) {
        inputVoiceModel.value = d.model;
      }
      if (!inputVoiceName.value.trim() || inputVoiceName.value.trim() === other.voice) {
        inputVoiceName.value = d.voice;
      }
      // only the selected provider's realtime key stays visible
      syncVoiceKeyVisibility();
    });
  }

  // Switching skill updates to online triggers an immediate forced refresh
  inputSkillUpdates?.addEventListener('change', () => {
    if (inputSkillUpdates.value === 'online') {
      settingsStatus.textContent = 'Refreshing the skill catalog…';
      settingsStatus.style.color = '#00ff41';
      sendMessage({ type: 'SKILLS_REFRESH_REMOTE' })
        .then(res => {
          if (res?.success && res.result?.ok) {
            settingsStatus.textContent = `✓ Catalog updated — ${res.result.count} remote skills`;
          } else if (res?.success) {
            settingsStatus.textContent = `Catalog not updated (${res.result?.skipped || res.result?.error || 'unknown'})`;
          } else {
            settingsStatus.textContent = `✗ ${res?.error || 'Refresh failed'}`;
          }
          settingsStatus.style.color = '#00ff41';
          setTimeout(() => { settingsStatus.textContent = ''; }, 3000);
        })
        .catch(() => {});
    }
  });

  // ── Prompt prediction (v0.2.94, Skydive-style) ───────────────────────
  // While typing: ghost-finish the sentence inline (Tab / → at end accepts,
  // Tab again cycles alternatives, Esc dismisses). Empty input: chips with
  // 3 things worth asking on THIS page. Background answers from the CACHED
  // snapshot only — no injection, no cursor flashes. Best-effort: failures
  // are silent. Toggle: ⚡ header button, persisted as settings.predictEnabled.
  const btnPredict = document.getElementById('btn-predict');
  const predictChipsEl = document.getElementById('predict-chips');
  let predictEnabled = true; // true until settings say otherwise
  let predictSeq = 0;
  let llmKeyPresent = null; // null = unknown; set from GET_KEYS/SAVE flows

  function requestPredictions(mode, input, cb) {
    if (!predictEnabled || llmKeyPresent === false) {
      cb([]);
      return;
    }
    const seq = ++predictSeq;
    const history = mode === 'complete'
      ? chatHistory.filter(m => m.role === 'user').slice(-6).map(m => m.content)
      : [];
    sendMessage({ type: 'PREDICT_INPUT', mode, input, history })
      .then(resp => {
        if (seq !== predictSeq) return; // superseded by newer keystrokes
        const sugs = resp && resp.success && Array.isArray(resp.suggestions) ? resp.suggestions : [];
        cb(sugs);
      })
      .catch(() => { /* predictions are garnish — stay quiet */ });
  }

  function createPredictor(target, opts = {}) {
    const isVoice = !!opts.voice;
    const ghost = document.createElement('div');
    ghost.className = 'predict-ghost' + (isVoice ? ' voice' : '');
    const typedSpan = document.createElement('span');
    const remSpan = document.createElement('span');
    remSpan.className = 'predict-remainder';
    ghost.appendChild(typedSpan);
    ghost.appendChild(remSpan);
    target.parentElement.insertBefore(ghost, target);

    let suggestions = [];
    let idx = 0;
    let currentCont = '';
    let debounceTimer = null;

    // Continuation contract (v0.2.113): the model returns the text AFTER the
    // typed prefix. If it echoes the prefix anyway (case differences etc.),
    // strip it case-insensitively — a ghost must always be an append.
    function continuationOf(s) {
      const typed = target.value;
      let t = String(s || '');
      if (!t) return '';
      if (typed && t.toLowerCase().startsWith(typed.toLowerCase())) t = t.slice(typed.length);
      return t;
    }

    function syncGhostBox() {
      const pr = target.parentElement.getBoundingClientRect();
      const tr = target.getBoundingClientRect();
      ghost.style.left = (tr.left - pr.left) + 'px';
      ghost.style.top = (tr.top - pr.top) + 'px';
      ghost.style.width = tr.width + 'px';
      ghost.style.height = tr.height + 'px';
      ghost.scrollTop = target.scrollTop;
    }
    function renderGhost() {
      syncGhostBox();
      typedSpan.textContent = target.value;
      currentCont = continuationOf(suggestions[idx]);
      remSpan.textContent = currentCont;
      ghost.style.display = currentCont ? 'block' : 'none';
    }
    function hideGhost() {
      suggestions = [];
      idx = 0;
      remSpan.textContent = '';
      ghost.style.display = 'none';
    }
    function accept() {
      const cont = continuationOf(suggestions[idx]);
      if (!cont) return false;
      target.value = target.value + cont;
      const v = target.value;
      target.dispatchEvent(new Event('input', { bubbles: true }));
      target.setSelectionRange(v.length, v.length);
      hideGhost();
      if (!isVoice) updateChipsVisibility();
      return true;
    }
    function schedule() {
      clearTimeout(debounceTimer);
      hideGhost();
      debounceTimer = setTimeout(() => {
        const val = target.value.trim();
        if (!predictEnabled) return;
        if (val.length >= 3) {
          requestPredictions('complete', val, (sugs) => {
            if (sugs.length && target.value.trim() === val) {
              suggestions = sugs;
              idx = 0;
              renderGhost();
            }
          });
        }
        if (!isVoice) maybeSuggestChips();
      }, 600);
    }
    function onKeydown(e) {
      if (!predictEnabled) return false;
      if (e.key === 'Tab') {
        if (!suggestions.length) return false;
        e.preventDefault();
        // the accepted ghost is fully merged into the input? → cycle to the next
        if (suggestions[idx] && continuationOf(suggestions[idx]) === '' && idx < suggestions.length - 1) {
          idx++;
          renderGhost();
          return true;
        }
        accept();
        return true;
      }
      if (e.key === 'ArrowRight') {
        const atEnd = target.selectionStart === target.value.length && target.selectionEnd === target.value.length;
        if (atEnd && suggestions.length && currentCont) {
          e.preventDefault();
          accept();
          return true;
        }
        return false;
      }
      if (e.key === 'Escape' && suggestions.length) {
        // first Esc dismisses the ghost; the existing clear-input Esc still
        // fires on a second press when the ghost is gone
        e.preventDefault();
        e.stopPropagation();
        hideGhost();
        if (!isVoice) updateChipsVisibility();
        return true;
      }
      return false;
    }
    function reset() {
      clearTimeout(debounceTimer);
      hideGhost();
    }
    target.addEventListener('input', schedule);
    target.addEventListener('scroll', syncGhostBox);
    window.addEventListener('resize', syncGhostBox);
    return { onKeydown, reset, hideGhost };
  }

  // chips: what to ask on this page when the input is empty
  let chipSuggestions = [];
  let chipUrl = '';
  let chipAt = 0;
  function updateChipsVisibility() {
    if (!predictChipsEl) return;
    const show = predictEnabled && chipSuggestions.length > 0 && userInput.value === '';
    predictChipsEl.classList.toggle('visible', show);
    if (!show) return;
    predictChipsEl.innerHTML = '';
    for (const s of chipSuggestions) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'predict-chip';
      b.textContent = s;
      b.title = s;
      b.addEventListener('click', () => {
        userInput.value = s;
        userInput.dispatchEvent(new Event('input', { bubbles: true }));
        userInput.focus();
        updateChipsVisibility();
      });
      predictChipsEl.appendChild(b);
    }
  }
  function maybeSuggestChips() {
    if (!predictEnabled || !predictChipsEl) return;
    if (userInput.value !== '') { updateChipsVisibility(); return; }
    const now = Date.now();
    if (currentUrl === chipUrl && now - chipAt < 20000) { updateChipsVisibility(); return; }
    chipUrl = currentUrl;
    chipAt = now;
    requestPredictions('suggest', '', (sugs) => {
      chipSuggestions = sugs;
      updateChipsVisibility();
    });
  }

  const voiceInputEl = document.getElementById('voice-text-input');
  const mainPredictor = createPredictor(userInput);
  const voicePredictor = voiceInputEl ? createPredictor(voiceInputEl, { voice: true }) : null;

  // ⚡ toggle — persisted in settings
  async function loadPredictToggle() {
    try {
      const resp = await sendMessage({ type: 'GET_SETTINGS' });
      if (resp && resp.success) {
        predictEnabled = resp.settings.predictEnabled !== false;
        btnPredict.classList.toggle('on', predictEnabled);
        if (!predictEnabled) {
          mainPredictor.reset();
          chipSuggestions = [];
          updateChipsVisibility();
        } else {
          maybeSuggestChips();
        }
      }
    } catch (_) { /* default stays on */ }
    // key-aware gating: don't call PREDICT_INPUT before any LLM key exists
    try {
      const resp = await sendMessage({ type: 'GET_KEYS' });
      if (resp && resp.success) {
        const k = resp.keys || {};
        llmKeyPresent = !!(k.zaiKey || k.cmdKey || k.ocKey || k.jevskiKey);
        if (!llmKeyPresent) { chipSuggestions = []; updateChipsVisibility(); }
      }
    } catch (_) { /* unknown → still try */ }
  }
  if (btnPredict) {
    btnPredict.addEventListener('click', async () => {
      predictEnabled = !predictEnabled;
      btnPredict.classList.toggle('on', predictEnabled);
      await sendMessage({ type: 'SAVE_SETTINGS', settings: { predictEnabled } }).catch(() => {});
      if (predictEnabled) maybeSuggestChips();
      else { mainPredictor.reset(); if (voicePredictor) voicePredictor.reset(); chipSuggestions = []; updateChipsVisibility(); }
    });
  }
  loadPredictToggle();

  // ── 👁 Vision toggle ── persisted header button next to AUTO. OFF by
  // default: the gesture pipeline verifies drawing steps from the DOM only
  // (token-cheap). ON lets assessDrawingWithVision send screenshot crops of
  // the stroke region to a vision-capable model (settings.gestureVision).
  const btnVisionToggle = document.getElementById('btn-vision-toggle');
  let gestureVision = false; // false until settings say otherwise

  async function loadVisionToggle() {
    try {
      const resp = await sendMessage({ type: 'GET_SETTINGS' });
      if (resp && resp.success) {
        gestureVision = resp.settings.gestureVision === true;
        if (btnVisionToggle) btnVisionToggle.classList.toggle('on', gestureVision);
      }
    } catch (_) { /* default stays off */ }
  }
  if (btnVisionToggle) {
    btnVisionToggle.addEventListener('click', async () => {
      gestureVision = !gestureVision;
      btnVisionToggle.classList.toggle('on', gestureVision);
      await sendMessage({ type: 'SAVE_SETTINGS', settings: { gestureVision } }).catch(() => {});
      if (gestureVision) {
        try {
          const resp = await sendMessage({ type: 'GET_SETTINGS' });
          const model = resp?.settings?.model || '';
          const looksTextOnly = /(?:glm-5(?:\.\d+)?-(?:flash|air|plus)|glm-4(?:\.\d+)?-(?:flash|air|plus|long)|deepseek-(?:chat|reasoner|r1|v3)|qwen[\d.]*-coder|codestral)/i.test(model)
            && !/(?:glm-[45](?:\.\d+)?v\b|vision|-vl\b)/i.test(model);
          if (looksTextOnly) {
            addMessage('system', `⚠ Current model (${model}) may not support screenshots/images. Switch to a vision model (e.g. glm-4.6v, gpt-4o, gemini, claude) in Settings → AI if visual steps fail.`);
          }
        } catch (_) {}
      }
    });
  }
  loadVisionToggle();

  // ── DRY toggle (guide mode) ── header button next to AUTO. OFF by default;
  // persisted as settings.dryRun. When ON, auto runs show the target with the
  // neon hand-drawn highlight instead of clicking — the run stops cleanly on
  // the first would-be action (stopReason 'dry_run'), the user stays in
  // 100% control.
  const btnDryToggle = document.getElementById('btn-dry-toggle');
  let dryRun = false; // false until settings say otherwise

  async function loadDryToggle() {
    try {
      const resp = await sendMessage({ type: 'GET_SETTINGS' });
      if (resp && resp.success) {
        dryRun = resp.settings.dryRun === true;
        if (btnDryToggle) btnDryToggle.classList.toggle('on', dryRun);
      }
    } catch (_) { /* default stays off */ }
  }
  if (btnDryToggle) {
    btnDryToggle.addEventListener('click', async () => {
      dryRun = !dryRun;
      btnDryToggle.classList.toggle('on', dryRun);
      await sendMessage({ type: 'SAVE_SETTINGS', settings: { dryRun } }).catch(() => {});
      setStatus('connected', dryRun ? 'guide mode ON (dry-run)' : 'guide mode OFF');
    });
  }
  loadDryToggle();

  // chips refresh on focus + after page context updates
  userInput.addEventListener('focus', maybeSuggestChips);

  // ── Logs overlay (v0.2.103) ── live view of the background's structured
  // execution log: decisions, clicks, API latency/tokens, navigation, stops.
  const btnLogs = document.getElementById('btn-logs');
  const logsOverlay = document.getElementById('logs-overlay');
  const logsView = document.getElementById('logs-view');
  const logsMeta = document.getElementById('logs-meta');
  let logsTimer = null;
  let logsSince = 0;
  let logsAll = [];

  function logsToText() {
    return logsAll.map(e =>
      `[${new Date(e.t).toISOString().slice(11, 23)}][${e.tag}]${e.level !== 'info' ? '[' + e.level.toUpperCase() + ']' : ''} ${e.msg}${e.data ? ' ' + e.data : ''}`
    ).join('\n');
  }
  function renderLogs() {
    if (!logsView) return;
    logsView.innerHTML = '';
    for (const e of logsAll.slice(-400)) {
      const div = document.createElement('div');
      div.className = 'log-line ' + (e.level === 'error' ? 'error' : e.level === 'warn' ? 'warn' : '');
      const t = document.createElement('span');
      t.className = 'log-t';
      t.textContent = new Date(e.t).toISOString().slice(11, 23) + ' ';
      const tag = document.createElement('span');
      tag.className = 'log-tag';
      tag.textContent = `[${e.tag}] `;
      div.appendChild(t);
      div.appendChild(tag);
      div.appendChild(document.createTextNode(e.msg + (e.data ? ' ' + e.data : '')));
      logsView.appendChild(div);
    }
    if (!logsAll.length) logsView.textContent = 'no entries yet — run a task';
    logsView.scrollTop = logsView.scrollHeight;
    if (logsMeta) logsMeta.textContent = `${logsAll.length} entries${logsTimer ? ' · live (1s)' : ''}`;
  }
  async function pollLogs() {
    try {
      const resp = await sendMessage({ type: 'GET_LOGS', since: logsSince });
      if (resp?.success && resp.entries?.length) {
        logsAll = logsAll.concat(resp.entries).slice(-800);
        logsSince = resp.entries[resp.entries.length - 1].t;
        renderLogs();
      } else if (!logsAll.length) {
        renderLogs();
      }
    } catch (_) { /* buffer lives in the worker; panel retries */ }
  }
  function stopLogsPolling() {
    if (logsTimer) { clearInterval(logsTimer); logsTimer = null; }
    btnLogs?.classList.remove('on');
  }
  // One switch for every entry point: header 📜, SYS tab button, ✕ (v0.2.130)
  function setLogsOverlay(open) {
    if (!logsOverlay) return;
    logsOverlay.classList.toggle('visible', open);
    btnLogs?.classList.toggle('on', open);
    if (open) {
      logsSince = 0; logsAll = [];
      pollLogs();
      if (logsTimer) clearInterval(logsTimer);
      logsTimer = setInterval(pollLogs, 1000);
    } else {
      stopLogsPolling();
    }
  }
  if (btnLogs) {
    btnLogs.addEventListener('click', () => {
      setLogsOverlay(!logsOverlay.classList.contains('visible'));
    });
  }
  document.getElementById('btn-logs-close')?.addEventListener('click', () => setLogsOverlay(false));
  document.getElementById('btn-logs-copy')?.addEventListener('click', async (e) => {
    try {
      await navigator.clipboard.writeText(logsToText());
      e.target.textContent = '✓ COPIED';
      setTimeout(() => { e.target.textContent = '⧉ COPY ALL'; }, 1500);
    } catch (err) {
      e.target.textContent = '✗ ' + err.message;
    }
  });
  document.getElementById('btn-logs-report')?.addEventListener('click', (e) => {
    reportBugWith(e.currentTarget);
  });
  // ⚑ in the composer toolbar (v0.3.11) — visible on every tab of the panel;
  // the old button lived only in the LOGS overlay and was hard to find.
  // Status line lands at the bottom of the chat (shared fallback).
  document.getElementById('btn-report')?.addEventListener('click', (e) => {
    e.preventDefault();
    reportBugWith(e.currentTarget, null);
  });
  document.getElementById('btn-logs-clear')?.addEventListener('click', async () => {
    try { await sendMessage({ type: 'CLEAR_LOGS' }); } catch (_) {}
    logsAll = []; logsSince = Date.now(); renderLogs();
  });

  // Provider switch rewrites the API base URL to that provider's default,
  // invalidates the model list until the key is re-validated (v0.2.59) and
  // shows only that provider's key fields (v0.2.130)
  inputLlmProvider.addEventListener('change', () => {
    const prov = selectedProvider();
    inputApiBaseUrl.value = PROVIDER_URLS[prov];
    inputModel.innerHTML = '<option value="">— validate the key to load models —</option>';
    inputModel.style.display = 'none';
    updateProviderKeyVisibility();
    settingsStatus.textContent = `${providerLabel(inputLlmProvider.value)} selected — URL updated, press VALIDATE KEY`;
    settingsStatus.style.color = '#00ff41';
  });

  async function startNewSession(fromSettings = false) {
    try { await sendMessage({ type: 'AUTO_EXECUTE_STOP' }); } catch (_) {}
    await saveSession();
    chatHistory = [];
    recordedActions = [];
    currentSessionId = null;
    lastCompletedGoal = '';
    autoProgressEl = null;
    autoProgressLines = [];
    chatArea.innerHTML = '';
    if (welcomeEl) {
      welcomeEl.style.display = '';
      chatArea.appendChild(welcomeEl);
    }
    try { refreshWorkflowChips(); } catch (_) {}
    setStatus('connected', 'new session');
    if (fromSettings) {
      settingsStatus.textContent = '✓ Session saved & cleared';
      settingsStatus.style.color = '#00ff41';
      setTimeout(() => { settingsStatus.textContent = ''; }, 2000);
    } else if (userInput) {
      userInput.focus();
    }
  }

  document.getElementById('btn-new-session')?.addEventListener('click', () => startNewSession(false));
  btnClearHistory.addEventListener('click', () => startNewSession(true));

  // MCP Connect & Tailscale bridge controls
  const mcpConnectBtn = document.getElementById('btn-mcp-connect');
  const mcpUrlInput = document.getElementById('input-mcp-url');
  const mcpStatus = document.getElementById('mcp-status');
  const chkMcpTailscale = document.getElementById('chk-mcp-tailscale');
  const mcpTailscaleFields = document.getElementById('mcp-tailscale-fields');
  const inputMcpTsUrl = document.getElementById('input-mcp-ts-url');
  const inputMcpKey = document.getElementById('input-mcp-key');

  function syncMcpTailscaleUi() {
    if (!chkMcpTailscale || !mcpTailscaleFields) return;
    const on = chkMcpTailscale.checked;
    mcpTailscaleFields.style.display = on ? 'flex' : 'none';
    if (mcpUrlInput) mcpUrlInput.disabled = on;
  }

  function activeMcpTargetUrl() {
    const raw = (chkMcpTailscale && chkMcpTailscale.checked && inputMcpTsUrl)
      ? inputMcpTsUrl.value.trim()
      : (mcpUrlInput ? mcpUrlInput.value.trim() : '');
    const clean = raw.replace(/\/+$/, '');
    if (!clean) return '';
    return /^https?:\/\//i.test(clean) ? clean : `http://${clean}`;
  }

  // Hydrate saved MCP / Tailscale settings
  chrome.storage.local.get(['mcpUrl', 'mcpLocalUrl', 'mcpTailscaleUrl', 'mcpUseTailscale', 'mcpKey']).then((s) => {
    if (mcpUrlInput && (s.mcpLocalUrl || (!s.mcpUseTailscale && s.mcpUrl))) {
      mcpUrlInput.value = s.mcpLocalUrl || s.mcpUrl;
    }
    if (inputMcpTsUrl && s.mcpTailscaleUrl) inputMcpTsUrl.value = s.mcpTailscaleUrl;
    if (inputMcpKey && s.mcpKey) inputMcpKey.value = s.mcpKey;
    if (chkMcpTailscale) {
      chkMcpTailscale.checked = !!s.mcpUseTailscale;
      syncMcpTailscaleUi();
    }
  }).catch(() => {});

  if (chkMcpTailscale) {
    chkMcpTailscale.addEventListener('change', async () => {
      syncMcpTailscaleUi();
      const useTs = chkMcpTailscale.checked;
      const tsUrl = inputMcpTsUrl ? inputMcpTsUrl.value.trim().replace(/\/+$/, '') : '';
      const localUrl = mcpUrlInput ? mcpUrlInput.value.trim().replace(/\/+$/, '') : 'http://localhost:8766';
      const target = useTs ? (tsUrl ? (/^https?:\/\//i.test(tsUrl) ? tsUrl : `http://${tsUrl}`) : '') : localUrl;
      if (target) {
        await chrome.storage.local.set({
          mcpUseTailscale: useTs,
          mcpLocalUrl: localUrl || 'http://localhost:8766',
          ...(tsUrl ? { mcpTailscaleUrl: /^https?:\/\//i.test(tsUrl) ? tsUrl : `http://${tsUrl}` } : {}),
          mcpUrl: target
        });
        if (mcpStatus) {
          mcpStatus.textContent = useTs ? `Tailscale target set: ${target} — click CONNECT to verify` : `Local target set: ${target}`;
          mcpStatus.style.color = 'var(--text-dim)';
        }
      }
    });
  }

  if (mcpConnectBtn) {
    mcpConnectBtn.addEventListener('click', async () => {
      const url = activeMcpTargetUrl();
      if (!url) {
        mcpStatus.textContent = '✗ Enter MCP URL first';
        mcpStatus.style.color = '#ff3333';
        return;
      }
      const useTs = !!(chkMcpTailscale && chkMcpTailscale.checked);
      const localUrl = (mcpUrlInput && mcpUrlInput.value.trim().replace(/\/+$/, '')) || 'http://localhost:8766';
      const mcpKey = inputMcpKey ? inputMcpKey.value.trim() : '';

      mcpConnectBtn.textContent = '...';
      mcpStatus.textContent = 'Connecting...';
      mcpStatus.style.color = 'var(--text-dim)';

      try {
        const resp = await fetch(`${url}/health`, { signal: AbortSignal.timeout(4000) });
        if (resp.ok) {
          const data = await resp.json();
          const tsTag = (useTs || /\.ts\.net\b|^https?:\/\/100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./i.test(url)) ? ' [Tailscale]' : '';
          // Persist active URL + key — background.js storage listener reconnects immediately
          await chrome.storage.local.set({
            mcpUrl: url,
            mcpLocalUrl: localUrl,
            mcpUseTailscale: useTs,
            ...(useTs ? { mcpTailscaleUrl: url } : {}),
            mcpKey
          });
          mcpStatus.textContent = `✓ Connected${tsTag} (${url}, queue: ${data.queue || 0})`;
          mcpStatus.style.color = '#00ff41';
          mcpConnectBtn.textContent = 'CONNECTED';
        } else {
          mcpStatus.textContent = `✗ Server responded ${resp.status}`;
          mcpStatus.style.color = '#ff3333';
          mcpConnectBtn.textContent = 'CONNECT';
        }
      } catch (e) {
        mcpStatus.textContent = e.message.includes('timeout')
          ? (useTs
            ? `✗ not reachable at ${url} — on remote host run: npx -y jevski-mcp --tailscale`
            : '✗ not reachable on :8766 — start it: npx -y jevski-mcp (port busy? lsof -ti :8766 | xargs kill)')
          : `✗ ${e.message}`;
        mcpStatus.style.color = '#ff3333';
        mcpConnectBtn.textContent = 'CONNECT';
      }
    });
  }

  // Copy MCP start command
  const btnCopyMcp = document.getElementById('btn-copy-mcp');
  if (btnCopyMcp) {
    btnCopyMcp.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(document.getElementById('mcp-prompt').textContent.trim());
        btnCopyMcp.textContent = '✓';
        setTimeout(() => { btnCopyMcp.textContent = 'COPY'; }, 1200);
      } catch {
        btnCopyMcp.textContent = '✗';
        setTimeout(() => { btnCopyMcp.textContent = 'COPY'; }, 1200);
      }
    });
  }

  btnDom.addEventListener('click', getDOM);
  btnLoadModels.addEventListener('click', fetchModels);

  // ── Session History Panel ──
  const historyBtn = document.getElementById('btn-history');
  const historyPanel = document.getElementById('history-panel');

  historyBtn.addEventListener('click', async () => {
    // Merge background auto-execute sessions with local chat sessions
    const bgData = await sendMessage({ type: 'LIST_SESSIONS' });
    const bgSessions = bgData?.sessions || [];
    const localData = await chrome.storage.local.get('sessions');
    const localSessions = (localData.sessions || []).map(s => ({
      ...s,
      source: 'chat',
      stepsCount: (s.actions || []).length,
      totalMs: null,
      finishedAt: s.timestamp || null
    })).map(s => ({ ...s, steps: undefined }));
    sessions = [
      ...bgSessions.map(s => ({ ...s, source: 'auto', stepsCount: (s.steps || []).length })),
      ...localSessions
    ].sort((a, b) => (b.finishedAt || 0) - (a.finishedAt || 0));
    renderHistory();
    historyPanel.classList.toggle('hidden');
  });

  document.getElementById('btn-close-history').addEventListener('click', () => {
    historyPanel.classList.add('hidden');
  });

  function renderHistory() {
    const list = document.getElementById('history-list');
    if (!sessions.length) {
      list.innerHTML = '<div style="color:var(--text-dim);padding:8px">No sessions yet</div>';
      return;
    }
    list.innerHTML = sessions.map(s => {
      const date = new Date(s.finishedAt || s.timestamp).toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
      const stepsCount = s.stepsCount || s.steps?.length || s.actions?.length || 0;
      const ms = s.totalMs ? ` · ${(s.totalMs / 1000).toFixed(1)}s` : '';
      const src = s.source === 'auto' ? '🤖' : '💬';
      const goal = (s.goal || s.title || '').slice(0, 50);
      return `
        <div class="history-item" data-id="${s.id}" data-source="${s.source || 'chat'}">
          <div class="history-title">${src} ${escapeHtml(goal)}</div>
          <div class="history-meta">${date} · ${stepsCount} steps${ms} · ${escapeHtml(s.url || s.tabTitle || '')}</div>
          <div class="history-actions">
            ${s.source === 'auto' ? `
              <button class="history-replay" data-id="${s.id}">▶ REPLAY</button>
              <button class="history-refresh" data-id="${s.id}">↻ REFRESH</button>
            ` : ''}
            <button class="history-delete" data-id="${s.id}" data-source="${s.source}">✕</button>
          </div>
        </div>`;
    }).join('');

    // Bind clicks
    list.querySelectorAll('.history-item').forEach(el => {
      el.addEventListener('click', (e) => {
        if (e.target.closest('.history-replay, .history-refresh, .history-delete')) return;
        loadSession(el.dataset.id);
      });
    });

    list.querySelectorAll('.history-replay').forEach(btn => {
      btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        btn.textContent = '...';
        const r = await sendMessage({ type: 'REPLAY_SESSION', sessionId: btn.dataset.id });
        if (r?.success) addMessage('assistant', '▶ Replay started');
        else addMessage('error', r?.error || 'Replay failed');
        historyPanel.classList.add('hidden');
      });
    });

    list.querySelectorAll('.history-refresh').forEach(btn => {
      btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        btn.textContent = '...';
        const r = await sendMessage({ type: 'REFRESH_SESSION', sessionId: btn.dataset.id });
        if (r?.success) addMessage('assistant', '↻ Refresh + replay started');
        else addMessage('error', r?.error || 'Refresh failed');
        historyPanel.classList.add('hidden');
      });
    });

    list.querySelectorAll('.history-delete').forEach(btn => {
      btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        if (btn.dataset.source === 'auto') {
          await sendMessage({ type: 'DELETE_SESSION', sessionId: btn.dataset.id });
        } else {
          sessions = sessions.filter(s => s.id !== btn.dataset.id);
          await chrome.storage.local.set({ sessions });
        }
        renderHistory();
      });
    });
  }

  async function loadSession(id) {
    const session = sessions.find(s => s.id === id);
    if (!session) return;

    chatHistory = [...(session.messages || [])];
    recordedActions = [...(session.actions || [])];
    currentSessionId = id;

    // Render all messages
    chatArea.innerHTML = '';
    chatHistory.forEach(msg => {
      addMessage(msg.role, msg.content, msg.extra || {});
    });

    historyPanel.classList.add('hidden');
    addMessage('assistant', `Loaded session: ${session.goal || session.title}`);
  }

  // Close settings on Escape
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && settingsOverlay.classList.contains('visible')) {
      settingsOverlay.classList.remove('visible');
      btnSettings.classList.remove('active');
    }
  });

  // ── Auto-Execute live step progress ──
  let autoProgressEl = null;
  let blockClosedByAnswer = false; // ANSWER handler closed the block — poll resolves silently
  let autoProgressLines = [];

  // Collapsible "process" block: one chat message holding all step lines of a run
  function addProcessBlock() {
    const el = addMessage('assistant', '');
    el.classList.add('process');
    el.querySelector('.content').innerHTML = `
      <details class="process-details" open>
        <summary><span class="process-status">⟳ running…</span><span class="process-meta"></span></summary>
        <div class="process-steps"></div>
      </details>`;
    return el;
  }

  // Data result message (extraction): summary + JSON preview + download link
  function addDataMessage(data, summary) {
    const el = addMessage('assistant', '');
    el.classList.add('data');
    const items = (data && data.items) || [];
    const count = (data && data.count != null) ? data.count : items.length;
    const blob = new Blob([JSON.stringify(items, null, 2)], { type: 'application/json' });
    const downloadUrl = URL.createObjectURL(blob);
    const preview = items.slice(0, 3).map(it => JSON.stringify(it)).join('\n') + (count > 3 ? '\n…' : '');
    el.querySelector('.content').innerHTML = `
      <details class="process-details" open>
        <summary><span class="process-status">${escapeHtml(summary || `✓ ${count} items`)}</span></summary>
        <div class="process-steps">${formatText(preview)}</div>
      </details>
      <a class="data-download" href="${downloadUrl}" download="jevski-extract.json">⬇ download json (${count})</a>`;
    chatArea.scrollTop = chatArea.scrollHeight;
    return el;
  }

  // Keep in sync with isExtractionGoal in background.js
  const EXTRACT_INTENT_RE = /(собери|собрать|спарси(?:ть)?|парсинг|вытащи(?:ть)?|скрапи(?:ть)?|(?:extract|collect|gather)\s+all|scrape)/i;
  const isExtractionGoal = g => {
    const s = String(g || '');
    if (/соб(?:ери|рать)\s+(?:\S+\s+){0,4}новост/iu.test(s) && !/(?:все\s|спарси|скрап|парсинг)/iu.test(s)) return false;
    if (/(и\s+ответ|\banswer\b|\btell\s+me\b)/i.test(s) && !/\ball\b|все\b|всё\b/i.test(s)) return false;
    return EXTRACT_INTENT_RE.test(s);
  };

  // Collapse + label the block; safe no-op when it's already gone
  function finalizeProcessBlock(statusText) {
    if (autoProgressEl && autoProgressEl.isConnected) {
      const details = autoProgressEl.querySelector('.process-details');
      if (details) details.open = false;
      const statusEl = autoProgressEl.querySelector('.process-status');
      if (statusEl) statusEl.textContent = statusText;
      const metaEl = autoProgressEl.querySelector('.process-meta');
      if (metaEl) metaEl.textContent = `${autoProgressLines.length} steps`;
      // ⚑ REPORT on every finished run block (v0.3.4) — success or failure. The
      // report button lives where the user sees the outcome: a failed run has no
      // answer bubble to carry one, and chrome://extensions errors have no path.
      if (!autoProgressEl.querySelector('.btn-report-bug')) {
        const repBtn = document.createElement('button');
        repBtn.className = 'btn-report-bug';
        repBtn.type = 'button';
        repBtn.textContent = '⚑ REPORT BUG';
        repBtn.title = 'Report an issue with this run (passwords & keys are stripped)';
        repBtn.addEventListener('click', () => reportBugWith(repBtn, autoProgressEl));
        const contentEl = autoProgressEl.querySelector('.content');
        if (contentEl) contentEl.appendChild(repBtn);
      }
    }
    autoProgressEl = null;
    autoProgressLines = [];
  }

  let lastVisionWarnModel = null;
  chrome.runtime.onMessage.addListener((msg, sender, respond) => {
    if (msg?.type === 'VISION_UNSUPPORTED') {
      const key = msg.model || 'unknown';
      if (lastVisionWarnModel !== key) {
        lastVisionWarnModel = key;
        addMessage('system', `⚠ ${msg.message || 'Current model does not support screenshots. Switch to a vision model in Settings → AI.'}`);
        setStatus('warning', 'Vision model required');
        chatArea.scrollTop = chatArea.scrollHeight;
      }
      return;
    }
    if (msg?.type === 'REQUEST_SUBMIT_CONFIRMATION') {
      if (sender.tab || sender.id !== chrome.runtime.id) return;
      chrome.windows.getCurrent().then(win => {
        if (win.id !== msg.windowId || !win.focused || document.hidden) return;
        respond({ approved: window.confirm([msg.origin, msg.summary, 'Подтвердить действие?'].join('\n')) });
      }).catch(() => respond({ approved: false }));
      return true;
    }
    if (msg?.type === 'AUTO_EXECUTE_STEP') {
      updateRunsBadge(); // parallel-run count may have changed
      // ANSWER: concrete answer as a standalone chat message (also lands in chatHistory)
      if (msg.operation === 'ANSWER') {
        addMessage('assistant', msg.explanation);
        chatHistory.push({ role: 'assistant', content: msg.explanation });
        if (autoProgressEl && autoProgressEl.isConnected) blockClosedByAnswer = true;
        finalizeProcessBlock('✓ ответ готов');
        setStatus('connected', 'ответ готов');
        chatArea.scrollTop = chatArea.scrollHeight;
        return;
      }

      // PLAN: full numbered decomposition, shown once at run start
      if (msg.operation === 'PLAN') {
        if (!autoProgressEl || !autoProgressEl.isConnected) {
          autoProgressEl = addProcessBlock();
          autoProgressLines = [];
        }
        autoProgressLines.push(`📋 ${msg.explanation}`);
        const stepsEl = autoProgressEl.querySelector('.process-steps');
        if (stepsEl) stepsEl.innerHTML = formatText(autoProgressLines.join('\n'));
        chatArea.scrollTop = chatArea.scrollHeight;
        return;
      }

      // SUBTASK: stage progress inside a decomposed run — meta line in the process block
      if (msg.operation === 'SUBTASK') {
        if (!autoProgressEl || !autoProgressEl.isConnected) {
          autoProgressEl = addProcessBlock();
          autoProgressLines = [];
        }
        autoProgressLines.push(`→ ${msg.explanation}`);
        const stepsEl = autoProgressEl.querySelector('.process-steps');
        if (stepsEl) stepsEl.innerHTML = autoProgressLines.map(l => formatText(l)).join('<br>');
        const statusEl = autoProgressEl.querySelector('.process-status');
        if (statusEl) statusEl.textContent = `⟳ ${msg.explanation}`;
        chatArea.scrollTop = chatArea.scrollHeight;
        return;
      }

      // AWAIT_AUTH / VISION_NOTICE: inline notice inside the process block
      if (msg.operation === 'AWAIT_AUTH' || msg.operation === 'VISION_NOTICE') {
        if (!autoProgressEl || !autoProgressEl.isConnected) {
          autoProgressEl = addProcessBlock();
          autoProgressLines = [];
        }
        const text = msg.operation === 'VISION_NOTICE' ? `⚠ ${msg.explanation}` : msg.explanation;
        autoProgressLines.push(text);
        const stepsEl = autoProgressEl.querySelector('.process-steps');
        if (stepsEl) stepsEl.innerHTML = autoProgressLines.map(l => formatText(l)).join('<br>');
        const statusEl = autoProgressEl.querySelector('.process-status');
        if (statusEl) statusEl.textContent = text;
        chatArea.scrollTop = chatArea.scrollHeight;
        return;
      }

      // EXTRACT: structured data result — its own data message with JSON download
      if (msg.operation === 'EXTRACT') {
        addDataMessage(msg.data, msg.explanation);
        if (msg.explanation) chatHistory.push({ role: 'assistant', content: msg.explanation });
        finalizeProcessBlock(msg.executed ? '✓ извлечено' : '✗ ошибка извлечения');
        setStatus('connected', msg.executed ? `извлечено: ${msg.data?.count ?? '?'}` : 'ошибка извлечения');
        chatArea.scrollTop = chatArea.scrollHeight;
        return;
      }

      if (!autoProgressEl || !autoProgressEl.isConnected) {
        autoProgressEl = addProcessBlock();
        autoProgressLines = [];
      }
      const mark = msg.executed ? '✓' : `✗ ${msg.error || 'failed'}`;
      const value = msg.operation === 'TYPE_TEXT' && msg.value ? ` = "${String(msg.value).slice(0, 40)}"` : '';
      const conf = msg.confidence != null ? ` (${(msg.confidence * 100).toFixed(0)}%)` : '';
      const secs = msg.durationMs != null ? ` [${(msg.durationMs / 1000).toFixed(1)}s]` : '';
      autoProgressLines.push(
        `▸ ${msg.step}. ${msg.operation}${msg.target ? ` [${msg.target}]` : ''} — ${msg.explanation || ''}${value} ${mark}${conf}${secs}`
      );
      const stepsEl = autoProgressEl.querySelector('.process-steps');
      if (stepsEl) stepsEl.innerHTML = autoProgressLines.map(l => formatText(l)).join('<br>');
      const statusEl = autoProgressEl.querySelector('.process-status');
      if (statusEl) statusEl.textContent = `⟳ step ${msg.step} — ${msg.operation}`;
      chatArea.scrollTop = chatArea.scrollHeight;
    }
  });

  // ── Parallel background runs badge (v0.2.130): `● N в фоне` next to the
  // status text while more than one run is queued/running in the pool.
  const runsBadge = document.getElementById('active-runs-badge');
  async function updateRunsBadge() {
    if (!runsBadge) return;
    try {
      const st = await sendMessage({ type: 'AUTO_EXECUTE_STATUS' });
      const n = Array.isArray(st?.activeRuns) ? st.activeRuns.length : 0;
      if (n > 1) {
        runsBadge.textContent = `● ${n} в фоне`;
        runsBadge.classList.add('visible');
      } else {
        runsBadge.classList.remove('visible');
      }
    } catch (_) { /* background unreachable — badge keeps its last state */ }
  }
  setInterval(updateRunsBadge, 5000);
  updateRunsBadge();

  // ── Auto-Execute Mode Toggle ──
  let autoMode = true;

  async function toggleAutoMode() {
    if (!autoMode) {
      autoMode = true;
      btnAuto.textContent = '■ AUTO';
      btnAuto.classList.add('running');
      setStatus('connected', 'auto mode ON (default)');
    } else {
      autoMode = false;
      // Turning auto mode off mid-run must stop the autonomous loop too
      sendMessage({ type: 'AUTO_EXECUTE_STOP' }).catch(() => {});
      btnAuto.textContent = '▶ AUTO';
      btnAuto.classList.remove('running');
      setStatus('connected', 'auto mode OFF');
    }
  }

  // Start in auto mode
  btnAuto.textContent = '■ AUTO';
  btnAuto.classList.add('running');

  btnAuto.addEventListener('click', toggleAutoMode);

  // ── Start ──
  init();
})();
