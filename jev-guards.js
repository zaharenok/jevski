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

  root.JevGuards = { shouldOfferKeypress, shouldOfferScroll, isRepeatedAction, normalizeKey, KEY_CHOICES };
  if (typeof module !== 'undefined') module.exports = root.JevGuards;
})(globalThis);
