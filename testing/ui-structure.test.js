/**
 * UI structure guard (v0.2.130) — the sidepanel redesign must never break a
 * handler: every element id that sidepanel.js references must exist in
 * sidepanel.html, the settings overlay must keep its 4-tab / sticky-footer
 * contract, and tab panes must contain the fields the save flow reads.
 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'src', 'sidepanel.html'), 'utf8');
const js = fs.readFileSync(path.join(root, 'src', 'sidepanel.js'), 'utf8');

const htmlIds = () => new Set([...html.matchAll(/id="([^"]+)"/g)].map(m => m[1]));

test('every getElementById target of sidepanel.js exists in sidepanel.html', () => {
  const ids = htmlIds();
  // ids created at runtime by sidepanel.js itself are exempt
  const dynamic = new Set([
    'history-list', // renderHistory reads it, html ships the wrapper only
  ]);
  const refs = [...js.matchAll(/getElementById\((['"])((?:(?!\1).)*)\1\)/g)].map(m => m[2]);
  const missing = [...new Set(refs)].filter(id => !ids.has(id) && !dynamic.has(id));
  assert.deepStrictEqual(missing, [], 'ids referenced in JS but absent in HTML');
});

test('no duplicate ids in sidepanel.html', () => {
  const ids = [...html.matchAll(/id="([^"]+)"/g)].map(m => m[1]);
  const dup = ids.filter((id, i) => ids.indexOf(id) !== i);
  assert.deepStrictEqual(dup, []);
});

test('settings overlay: 4 tabs, matching panes, AI active by default', () => {
  const tabs = [...html.matchAll(/class="settings-tab[^"]*" data-settings-tab="([^"]+)"/g)].map(m => m[1]);
  assert.deepStrictEqual(tabs, ['ai', 'voice', 'mcp', 'sys']);
  const panes = [...html.matchAll(/class="settings-pane[^"]*" data-pane="([^"]+)"/g)].map(m => m[1]);
  assert.deepStrictEqual(panes, ['ai', 'voice', 'mcp', 'sys']);
  assert.match(html, /class="settings-pane active" data-pane="ai"/);
  assert.match(html, /class="settings-tab active" data-settings-tab="ai"/);
});

test('sticky footer keeps SAVE + CLOSE + status always visible', () => {
  const footer = html.match(/<div id="settings-footer">([\s\S]*?)<\/div>\s*<\/div>\s*<\/div>/);
  assert.ok(footer, 'settings-footer block found');
  const inner = footer[1];
  assert.match(inner, /id="btn-save-settings"/);
  assert.match(inner, /id="btn-close-settings"/);
  assert.match(inner, /id="settings-status"/);
});

test('AI pane: provider-first order + dynamic key fields + ADVANCED details', () => {
  const ai = html.match(/data-pane="ai"([\s\S]*?)data-pane="voice"/);
  assert.ok(ai, 'ai pane block found');
  const pane = ai[1];
  const providerPos = pane.indexOf('id="input-llm-provider"');
  assert.ok(providerPos >= 0, 'LLM PROVIDER select present');
  for (const id of ['field-cmd-key', 'field-oc-key', 'field-zai-key', 'field-typesafe-key']) {
    const pos = pane.indexOf(`id="${id}"`);
    assert.ok(pos > providerPos, `${id} lives after the provider select (dynamic keys)`);
  }
  const modelPos = pane.indexOf('id="input-model"');
  assert.ok(modelPos > providerPos, 'MODEL follows the provider select');
  assert.match(pane, /id="btn-load-models"/, 'VALIDATE KEY button next to MODEL');
  assert.match(pane, /<summary>ADVANCED<\/summary>/, 'collapsible ADVANCED block');
  for (const id of ['input-api-base-url', 'input-escalation-model', 'input-relay-url', 'input-jevski-key']) {
    assert.match(pane, new RegExp(`id="${id}"`), `${id} stays inside ADVANCED`);
  }
});

test('VOICE pane: provider decides the visible key, instruction collapsed', () => {
  const voice = html.match(/data-pane="voice"([\s\S]*?)data-pane="mcp"/);
  assert.ok(voice, 'voice pane block found');
  const pane = voice[1];
  const provPos = pane.indexOf('id="input-voice-provider"');
  assert.ok(provPos >= 0, 'VOICE PROVIDER first');
  assert.ok(pane.indexOf('id="field-gemini-key"') > provPos, 'gemini key after provider');
  assert.ok(pane.indexOf('id="field-openai-key"') > provPos, 'openai key after provider');
  for (const id of ['input-voice-model', 'input-voice-name', 'input-voice-language', 'input-voice-wake-word']) {
    assert.match(pane, new RegExp(`id="${id}"`), `${id} present`);
  }
  assert.match(pane, /<summary>VOICE INSTRUCTION<\/summary>/);
  assert.match(pane, /id="input-voice-instruction"/);
});

test('MCP pane: server+connect, tailscale, prompt collapsed into details', () => {
  const mcp = html.match(/data-pane="mcp"([\s\S]*?)data-pane="sys"/);
  assert.ok(mcp, 'mcp pane block found');
  const pane = mcp[1];
  for (const id of ['input-mcp-url', 'btn-mcp-connect', 'chk-mcp-tailscale', 'mcp-tailscale-fields', 'mcp-status']) {
    assert.match(pane, new RegExp(`id="${id}"`), `${id} present`);
  }
  assert.match(pane, /<summary>AGENT SETUP PROMPT<\/summary>/);
  for (const id of ['mcp-start', 'mcp-prompt', 'btn-copy-mcp']) {
    assert.match(pane, new RegExp(`id="${id}"`), `${id} inside the details`);
  }
});

test('SYS pane: skill updates + guide/logs/dom/history launchers', () => {
  const sys = html.match(/data-pane="sys"([\s\S]*?)id="settings-footer"/);
  assert.ok(sys, 'sys pane block found');
  const pane = sys[1];
  assert.match(pane, /id="input-skill-updates"/);
  for (const id of ['btn-open-guide', 'btn-sys-logs', 'btn-sys-dom', 'btn-clear-history']) {
    assert.match(pane, new RegExp(`id="${id}"`), `${id} present`);
  }
});

test('header keeps AUTO/SKILLS/history/logs/DOM/settings; composer owns vision/voice/predict/region', () => {
  const header = html.match(/<div id="header">([\s\S]*?)<\/div>\s*<\/div>/);
  assert.ok(header, 'header found');
  const h = header[1];
  for (const id of ['btn-auto', 'btn-skills', 'btn-history', 'btn-logs', 'btn-dom', 'btn-settings']) {
    assert.match(h, new RegExp(`id="${id}"`), `${id} stays in the header`);
  }
  assert.doesNotMatch(h, /btn-vision-toggle|btn-predict|btn-voice|btn-select-region/, 'context buttons moved to the composer');
  const composer = html.match(/<div id="composer-toolbar">([\s\S]*?)<\/div>\s*<\/div>/);
  assert.ok(composer, 'composer toolbar found');
  const c = composer[1];
  for (const id of ['btn-select-region', 'btn-vision-toggle', 'btn-voice', 'btn-predict', 'send-btn', 'stop-btn']) {
    assert.match(c, new RegExp(`id="${id}"`), `${id} lives in the composer`);
  }
});

test('status bar carries the parallel-runs badge', () => {
  const barPos = html.indexOf('<div id="status-bar">');
  const chatPos = html.indexOf('<!-- Tabs Panel');
  assert.ok(barPos >= 0 && chatPos > barPos, 'status-bar block found');
  const segment = html.slice(barPos, chatPos);
  assert.match(segment, /id="active-runs-badge"/, 'active-runs-badge present');
  assert.match(js, /updateRunsBadge/, 'sidepanel.js drives the badge');
});

test('welcome screen carries the quick-command chips', () => {
  const welcomePos = html.indexOf('<div id="welcome">');
  const inputPos = html.indexOf('<!-- Input Area');
  assert.ok(welcomePos >= 0 && inputPos > welcomePos, 'welcome block found');
  const segment = html.slice(welcomePos, inputPos);
  assert.match(segment, /id="welcome-chips"/, 'welcome-chips present');
  assert.match(js, /#welcome-chips \.welcome-chip/, 'chips are wired in sidepanel.js');
});

test('brutalist tokens unchanged: neon accent + mono + thin soft borders', () => {
  const css = fs.readFileSync(path.join(root, 'src', 'style.css'), 'utf8');
  assert.match(css, /--accent: #00ff41/);
  assert.match(css, /--bg: #0a0a0a/);
  assert.match(css, /JetBrains Mono/);
  assert.match(css, /--border-soft: #242424/);
  // the composer / chat / settings must not regress to heavy 2px #333 frames
  assert.doesNotMatch(css, /border:\s*2px solid #333/);
  assert.match(css, /#settings-footer[^}]*position: sticky/, 'footer is sticky');
});

test('every finished run block carries a ⚑ REPORT BUG button (success or failure)', () => {
  const pos = js.indexOf('function finalizeProcessBlock');
  assert.ok(pos > 0, 'the run-block finalizer exists');
  const finalize = js.slice(pos, pos + 1400);
  assert.match(finalize, /⚑ REPORT BUG/, 'the finalizer appends the report button');
  assert.match(finalize, /reportBugWith/, 'shared one-click redacted report handler');
  // the same handler serves the per-answer ⚑ and the logs-overlay button
  assert.match(js, /function reportBugWith/, 'handler is defined once');
  assert.equal((js.match(/reportBugWith\(/g) || []).length >= 3, true,
    'wired to answer ⚑, run blocks and the logs overlay');
});
