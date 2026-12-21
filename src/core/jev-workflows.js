// 1-Click Saved Workflows (★ SAVE) — pure functions for the workflow store.
// A workflow = { id, name, goal, startUrl?, steps[], updatedAt }: a named goal
// the user can re-run by voice/text ("run <name>"), a welcome chip, or the
// ★ SAVE button on a completed result. Storage lives in chrome.storage.local
// under STORAGE_KEY; this module never touches chrome — background.js wires it.
(function(root) {
  'use strict';

  const MAX_WORKFLOWS = 20;
  const STORAGE_KEY = 'jev_workflows';
  const MAX_NAME_LEN = 48;
  const MAX_GOAL_LEN = 500;
  const MAX_STEPS = 12;
  const MAX_STEP_LEN = 120;

  // "run <name>" / "workflow <name>" — the rest must be the workflow name.
  const TRIGGER_RE = /^(?:run|workflow)\s+(.+?)[.!?]*$/i;

  function slugify(text) {
    return String(text || '')
      .toLowerCase()
      .replace(/[^a-z0-9\u0400-\u04ff]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 32);
  }

  function cleanName(raw) {
    return String(raw || '').replace(/\s+/g, ' ').trim();
  }

  function truncate(text, max) {
    const s = String(text || '');
    return s.length > max ? s.slice(0, max - 1).trim() + '…' : s;
  }

  // Compact step summary — objects ({operation/op, label/target}) or strings,
  // capped at MAX_STEPS lines of MAX_STEP_LEN chars each.
  function compactSteps(steps) {
    if (!Array.isArray(steps)) return [];
    return steps.slice(0, MAX_STEPS).map(step => {
      if (typeof step === 'string') return truncate(cleanName(step), MAX_STEP_LEN);
      const op = cleanName(step && (step.operation || step.op || step.kind));
      const label = cleanName(step && (step.label || step.target || step.explanation));
      return truncate([op, label].filter(Boolean).join(': '), MAX_STEP_LEN);
    }).filter(Boolean);
  }

  // Validate + shape one workflow. Returns null when there is no goal to run —
  // a workflow without a goal is meaningless, everything else has a fallback.
  function normalizeWorkflow(input) {
    const raw = input && typeof input === 'object' ? input : {};
    const goal = cleanName(raw.goal);
    if (!goal) return null;
    const goalCapped = truncate(goal, MAX_GOAL_LEN);
    const name = truncate(cleanName(raw.name) || goalCapped, MAX_NAME_LEN);
    const id = cleanName(raw.id) ||
      [slugify(name) || 'workflow', Date.now().toString(36)].filter(Boolean).join('-');
    const startUrl = cleanName(raw.startUrl);
    const item = {
      id,
      name,
      goal: goalCapped,
      startUrl,
      steps: compactSteps(raw.steps),
      updatedAt: Number(raw.updatedAt) > 0 ? Number(raw.updatedAt) : Date.now()
    };
    return item;
  }

  // Insert or update by case-insensitive name (or id). The merged entry moves
  // to the front — newest first — and the list caps at MAX_WORKFLOWS. Pure:
  // the input list is never mutated.
  function upsertWorkflow(list, item) {
    const src = Array.isArray(list) ? list : [];
    if (!item || !item.id) return src.slice(0, MAX_WORKFLOWS);
    const sameName = (a, b) => cleanName(a).toLowerCase() === cleanName(b).toLowerCase() && cleanName(a) !== '';
    const idx = src.findIndex(wf => wf && (wf.id === item.id || sameName(wf.name, item.name)));
    const merged = idx >= 0
      ? { ...src[idx], ...item, id: src[idx].id || item.id, updatedAt: item.updatedAt || Date.now() }
      : item;
    const rest = idx >= 0 ? src.filter((_, i) => i !== idx) : src.slice();
    return [merged, ...rest].slice(0, MAX_WORKFLOWS);
  }

  // Remove by id or (case-insensitive) name; unmatched key → unchanged copy.
  function removeWorkflow(list, idOrName) {
    const src = Array.isArray(list) ? list : [];
    const key = cleanName(idOrName).toLowerCase();
    if (!key) return src.slice();
    return src.filter(wf => cleanName(wf && wf.id).toLowerCase() !== key &&
      cleanName(wf && wf.name).toLowerCase() !== key);
  }

  // Match a saved workflow from a user command: "run <name>", "workflow <name>"
  // or the exact workflow name — case-insensitive, trailing punctuation
  // tolerated. Returns the workflow or null (anything else is a live goal).
  function matchWorkflowByGoal(list, text) {
    const src = Array.isArray(list) ? list : [];
    const raw = cleanName(text);
    if (!raw || !src.length) return null;
    const norm = s => cleanName(s).replace(/[.!?]+$/, '').toLowerCase();
    const trigger = raw.match(TRIGGER_RE);
    const wanted = norm(trigger ? trigger[1] : raw);
    if (!wanted) return null;
    return src.find(wf => norm(wf && wf.name) === wanted) || null;
  }

  root.JevWorkflows = {
    MAX_WORKFLOWS,
    STORAGE_KEY,
    normalizeWorkflow,
    upsertWorkflow,
    removeWorkflow,
    matchWorkflowByGoal
  };
  if (typeof module !== 'undefined') module.exports = root.JevWorkflows;
})(globalThis);
