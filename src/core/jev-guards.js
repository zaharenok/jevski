// Pure decision-space guards (v0.2.108). Kept side-effect free so the test
// suite can require() them directly; background.js consumes the same rules.
(function(root) {
  // KEYPRESS is offered only when the goal or the active subtask is keyboard-
  // shaped: explicit key words or game-move phrasing («сделай 5 ходов», «нажми
  // стрелку», "make 3 moves"). Click-centric tasks must not see the criterion.
  const KEYBOARD_GOAL_RE = /(стрелк|клавиш|клавиатур|свайп|swipe|keypress|keyboard|arrow\s*key|нажми\s*(?:клавиш|кнопк|стрелк|enter|энтер)|сдела[а-яё]*\s+(?:\d+|нескольк[а-яё]+|один|перв[а-яё]+|ещё|еще)[а-яё]*\s+ход|сдела[а-яё]*\s+ход[а-яё]*|ход[а-яё]*\s+(?:в\s+)?игр[а-яё]*|play\s+(?:\d+\s+)?moves?|make\s+(?:\d+\s+)?moves?)/i;
  // While the run is picking a Google organic result, SCROLL is noise: results
  // sit at the top of the SERP, and scrolling only pulls in more widgets.
  const GOOGLE_PICK_RE = /(выбрать|выбери|выбор|organic|органическ|результат|выдач|pick|search\s+results?|открыть\s+(?:сайт|страниц|перв))/i;
  const GOOGLE_HOST_RE = /(^|\.)(google)\.[a-z.]{2,}$/i;

  const KEY_CHOICES = {
    ArrowUp: 'Move focus / game object up',
    ArrowDown: 'Move focus / game object down',
    ArrowLeft: 'Move focus / game object left',
    ArrowRight: 'Move focus / game object right',
    Enter: 'Confirm, submit, start',
    Escape: 'Close dialog, cancel, pause',
    Tab: 'Move focus to the next control'
  };

  function shouldOfferKeypress(goal, subtask) {
    const text = `${String(goal || '')} ${String(subtask || '')}`;
    return KEYBOARD_GOAL_RE.test(text);
  }

  function shouldOfferScroll({ url, subtask, moreBelow }) {
    if (!moreBelow) return false;
    let host = '';
    try { host = new URL(String(url || '')).hostname.toLowerCase(); } catch { return true; }
    if (GOOGLE_HOST_RE.test(host) && GOOGLE_PICK_RE.test(String(subtask || ''))) return false;
    return true;
  }

  // Same operation + same node + same explanation = the model is stuck (the
  // label is embedded in the explanation, so a re-aim at a DIFFERENT element
  // that reused the node id no longer counts). SCROLL and KEYPRESS pairs are
  // exempt: repeating them is the normal pattern («scroll more», «5 moves»).
  function isRepeatedAction(prev, cur) {
    if (!prev || !cur) return false;
    if (!prev.executed) return false;
    if (prev.operation !== cur.operation) return false;
    if (prev.target !== cur.target) return false;
    if (String(prev.explanation || '') !== String(cur.explanation || '')) return false;
    if (cur.operation === 'SCROLL' || cur.operation === 'KEYPRESS') return false;
    return true;
  }

  // Model answers come back loosely-cased; map to the executor's canonical
  // names. Unknown keys return null → caller falls back to a safe default.
  const KEY_ALIASES = {
    arrowup: 'ArrowUp', arrowdown: 'ArrowDown', arrowleft: 'ArrowLeft', arrowright: 'ArrowRight',
    up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight',
    enter: 'Enter', esc: 'Escape', escape: 'Escape', tab: 'Tab'
  };
  function normalizeKey(raw) {
    return KEY_ALIASES[String(raw || '').trim().toLowerCase()] || null;
  }

  // Provider HTTP error normalization (v0.2.123): turns raw 401/402/403/429
  // responses (e.g. Command Code weekly usage limit, out of credits) into a
  // structured, user-readable error so the SW stops retrying, avoids
  // console.error spam in chrome://extensions, and tells the user why it
  // stopped (including reset time when provided).
  const PROVIDER_LABELS = {
    commandcode: 'Command Code',
    opencode: 'OpenCode',
    zai: 'z.ai',
    typesafe: 'TypeSafe',
    relay: 'Jevski Relay'
  };
  const PROVIDER_HINTS = {
    commandcode: 'commandcode.ai/studio',
    opencode: 'opencode.ai/console',
    zai: 'api.z.ai или open.bigmodel.cn',
    typesafe: 'typesafe.ai',
    relay: 'jevski.com'
  };
  const QUOTA_RE = /(weekly\s+usage\s+limit|usage\s+limit|quota|insufficient|balance|credit|billing|plan\s+limit|out\s+of\s+credits|subscription\s+required|limit\s+exceeded)/i;
  const RESET_AT_RE = /resets?\s+at\s+(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?Z?)/i;

  function formatResetAt(iso) {
    if (!iso) return '';
    const ms = Date.parse(iso);
    if (!Number.isFinite(ms)) return iso;
    const d = new Date(ms);
    const pad = n => String(n).padStart(2, '0');
    return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())} UTC`;
  }

  function parseProviderError(provider, status, errorBody) {
    const prov = String(provider || 'unknown').toLowerCase();
    const label = PROVIDER_LABELS[prov] || provider || 'API';
    const hint = PROVIDER_HINTS[prov] || '';
    const codeNum = Number(status) || 0;
    const rawText = typeof errorBody === 'string' ? errorBody : '';
    let detail = '';
    let bodyCode = '';
    try {
      const j = JSON.parse(rawText);
      detail = String(j?.error?.message || j?.message || j?.detail || '').trim();
      bodyCode = String(j?.error?.code || j?.code || '').toLowerCase();
    } catch {}
    const inspect = detail || rawText;
    const resetMatch = inspect.match(RESET_AT_RE);
    const resetAt = resetMatch ? resetMatch[1] : null;
    const resetHuman = resetAt ? formatResetAt(resetAt) : '';

    if (codeNum === 401) {
      return {
        provider: prov, status: 401, code: 'auth_error', fatal: true, resetAt: null,
        message: `${label}: неверный API-ключ (401) — проверь ключ в настройках.`
      };
    }
    if (codeNum === 402) {
      const where = hint ? ` (${hint})` : '';
      return {
        provider: prov, status: 402, code: 'quota_exceeded', fatal: true, resetAt,
        message: `${label}: закончился баланс/кредиты (402)${where}. Пополни баланс или смени провайдера в настройках.`
      };
    }
    if (codeNum === 403) {
      if (prov === 'opencode') {
        return {
          provider: prov, status: 403, code: 'auth_error', fatal: true, resetAt: null,
          message: 'OpenCode: модель недоступна (403) — нужна активная подписка Go (opencode.ai/console/go) или другой провайдер в настройках.'
        };
      }
      return {
        provider: prov, status: 403, code: 'auth_error', fatal: true, resetAt: null,
        message: `${label}: доступ запрещён (403) — проверь ключ и план в настройках.`
      };
    }
    if (codeNum === 429) {
      const isQuota = QUOTA_RE.test(inspect) || !!resetAt;
      const resetPart = resetHuman ? ` (сброс ${resetHuman})` : '';
      const where = hint ? ` (${hint})` : '';
      return {
        provider: prov, status: 429,
        code: isQuota ? 'quota_exceeded' : 'rate_limit',
        fatal: true, resetAt,
        message: isQuota
          ? `${label}: исчерпан лимит плана или баланс (429)${resetPart}${where}. Подожди сброса, обнови план или смени провайдера в настройках.`
          : `${label}: превышен лимит запросов (429)${resetPart} — попробуй чуть позже или смени провайдера в настройках.`
      };
    }
    // Model-id rejections (400/404): provider catalogs drift and escalation
    // defaults can name a model an endpoint doesn't carry ("z-ai/glm-5.4" on
    // Command Code). Callers fall back to the base model, so this is recoverable
    // — classified separately and logged as a warning, never as an error.
    if ((codeNum === 400 || codeNum === 404) && (
        bodyCode === 'unsupported_model' || bodyCode === 'model_not_found' ||
        /is not supported on this endpoint|unsupported[_ ]model|model_not_found|unknown model|no such model|model[^\n]{0,60}does not exist/i.test(inspect))) {
      return {
        provider: prov, status: codeNum, code: 'unsupported_model', fatal: false, resetAt: null,
        message: `${label}: модель не поддерживается этим эндпоинтом — ${detail || rawText.slice(0, 160)}`
      };
    }
    return {
      provider: prov, status: codeNum, code: 'api_error', fatal: false, resetAt: null,
      message: `${label} API error ${codeNum}: ${detail || rawText.slice(0, 240)}`
    };
  }

  function makeProviderError(provider, status, errorBody) {
    const info = parseProviderError(provider, status, errorBody);
    const err = new Error(info.message);
    err.status = info.status;
    err.provider = info.provider;
    err.code = info.code;
    err.fatal = info.fatal;
    err.resetAt = info.resetAt;
    return err;
  }

  function isFatalProviderError(err) {
    if (!err) return false;
    if (err.fatal === true) return true;
    if (err.status === 401 || err.status === 402 || err.status === 403 || err.status === 429) return true;
    if (err.code === 'quota_exceeded' || err.code === 'rate_limit' || err.code === 'auth_error') return true;
    const msg = String(err.message || err);
    return /\((?:401|402|403|429)\)|rate limit|usage limit|out of (?:credits|balance)|insufficient balance/i.test(msg);
  }

  root.JevGuards = {
    shouldOfferKeypress, shouldOfferScroll, isRepeatedAction, normalizeKey, KEY_CHOICES,
    parseProviderError, makeProviderError, isFatalProviderError
  };
  if (typeof module !== 'undefined') module.exports = root.JevGuards;
})(globalThis);
