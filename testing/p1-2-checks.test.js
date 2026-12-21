'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const path = require('node:path');
const J = require(path.join(__dirname, '..', 'src', 'core', 'jev-p12-checks.js'));

test('price/duration/journey parsing (ÖBB text shapes)', () => {
  assert.equal(J.parsePrice('€ 29,90'), 29.9);
  assert.equal(J.parsePrice('ab EUR 1.299,00'), 1299);
  assert.equal(J.parsePrice('39.90 €'), 39.9);
  assert.equal(J.parsePrice('1,299.50'), 1299.5);
  assert.equal(J.parsePrice('from 30.000 EUR'), 30000);
  assert.equal(J.parsePrice('free'), null);
  assert.equal(J.parseDuration('2 Std. 15 Min'), 135);
  assert.equal(J.parseDuration('1h 05m'), 65);
  assert.equal(J.parseDuration('45 min'), 45);
  const j = J.parseJourneyText('Wien Hbf 08:14 → Praha hl.n. 12:42, direkt, ab € 39,90');
  assert.equal(j.price, 39.9);
  assert.equal(j.direct, true);
  assert.equal(j.depart, '08:14');
  assert.equal(j.arrive, '12:42');
  assert.equal(j.durationMin, 268);
  const ch = J.parseJourneyText('08:14 12:42 2 Umstiege 29,90');
  assert.equal(ch.direct, false);
  assert.equal(ch.price, 29.9);
});

test('filters and date verification', () => {
  const obs = {
    url: 'https://shop.oebbtickets.at/search',
    date: '2026-12-20',
    filters: { from: 'Wien Hbf', to: 'Praha hl.n.', class: '2', passengers: '1' },
    fields: [{ name: 'departureDate', label: 'Departure date', value: '20.12.2026', type: 'date' }]
  };
  const ok = J.verifySearchFilters(obs, { from: 'Wien Hbf', to: 'Praha hl.n.', passengers: 1, class: '2' });
  assert.equal(ok.ok, true);
  const bad = J.verifySearchFilters(obs, { to: 'Brno' });
  assert.equal(bad.ok, false);
  assert.match(bad.findings[0], /filter mismatch/);
  const d = J.verifySearchFilters({ date: '2026-12-21' }, { date: '20.12.2026' });
  assert.equal(d.ok, false);
  const noDate = J.verifySearchResults({ items: ['08:14 12:42 direkt € 39,90'] }, { date: '2026-12-20' });
  assert.equal(noDate.status, 'incomplete');
});

test('search results: cheapest direct, criteria, partial day scope, unpriced, empty', () => {
  const obs = {
    url: 'https://shop.oebbtickets.at/search',
    date: '2026-12-20',
    filters: { from: 'Wien Hbf', to: 'Praha hl.n.', passengers: '1', class: '2' },
    items: [
      '08:14 12:42, direkt, ab € 49,90',
      '09:14 13:42, 1 Umstieg, ab € 29,90',
      '10:14 14:20, direkt, ab € 39,90',
      '06:14 10:20, direkt, ab € 39,90'
    ],
    partialDay: true,
    loadedCount: 4,
    totalCount: 18
  };
  const res = J.verifySearchResults(obs, {
    date: '20.12.2026',
    filters: { from: 'Wien Hbf', to: 'Praha hl.n.', passengers: 1, class: 2 },
    directOnly: true
  });
  assert.equal(res.ok, true);
  assert.equal(res.status, 'verified');
  assert.equal(res.items.length, 3); // non-direct excluded
  assert.equal(res.cheapest.price, 39.9);
  assert.equal(res.cheapest.depart, '06:14'); // tie on price -> earlier/shortest duration? both 39.90, durations 246 vs 244
  assert.equal(res.cheapestVerified, true);
  assert.equal(res.viewedOnly, true);
  assert.equal(res.scope, 'viewed_only');
  assert.equal(res.complete, false);
  assert.ok(res.limitations.length === 1);
  assert.ok(res.excluded.every(e => e.reason === 'not_direct'));

  const wrongDate = J.verifySearchResults({
    date: '2026-12-21',
    items: ['08:14 12:42, direkt, € 39,90']
  }, { date: '2026-12-20' });
  assert.equal(wrongDate.status, 'filters_mismatch');
  assert.equal(wrongDate.ok, false);

  const outOfScopeItems = J.verifySearchResults({
    items: [
      { text: '08:14 12:42 direkt € 39,90', date: '2026-12-21' },
      { text: '09:14 13:42 direkt € 45,90', date: '2026-12-20' }
    ]
  }, { date: '2026-12-20' });
  assert.equal(outOfScopeItems.ok, true);
  assert.equal(outOfScopeItems.items.length, 1);
  assert.equal(outOfScopeItems.items[0].price, 45.9);
  assert.equal(outOfScopeItems.excluded[0].reason, 'date');

  const unpriced = J.verifySearchResults({
    date: '2026-12-20',
    items: ['08:14 12:42 direkt', '09:14 13:42 direkt € 39,90']
  }, { date: '2026-12-20', directOnly: true });
  assert.equal(unpriced.status, 'incomplete');
  assert.equal(unpriced.ok, false);
  assert.equal(unpriced.cheapestVerified, false);
  assert.equal(unpriced.cheapest.price, 39.9);

  const empty = J.verifySearchResults({ date: '2026-12-20', items: [] }, { date: '2026-12-20' });
  assert.equal(empty.status, 'empty');
  assert.equal(empty.ok, false);
});

test('compare five tabs retains source per price', () => {
  const entries = [
    { tabId: 1, seller: 'Shop A', url: 'https://a.example/x', product: 'Laptop 32GB', price: '€ 1.299,00' },
    { tabId: 2, seller: 'Shop B', url: 'https://b.example/x', product: 'Laptop 32GB', price: '1290.00 EUR' },
    { tabId: 3, url: 'https://c.example/x', product: 'Laptop 32GB', price: 1350 },
    { tabId: 4, seller: 'Shop D', product: 'Laptop 32GB', price: 1199 },
    { tabId: 5, seller: 'Shop E', url: 'https://e.example/x', product: 'Laptop 32GB', price: 1250 }
  ];
  const res = J.comparePriceTabs(entries, { expectedCount: 5, requireSameProduct: true });
  assert.equal(res.ok, true);
  assert.equal(res.count, 5);
  assert.equal(res.cheapest.price, 1199);
  assert.equal(res.cheapest.source, 'Shop D');
  assert.equal(res.entries[2].source, 'c.example');
  assert.ok(res.entries.every(e => e.source && typeof e.price === 'number'));

  const missing = J.comparePriceTabs([{ tabId: 1, price: 10 }, { tabId: 2, seller: 'B', price: 20 }, { tabId: 3, seller: 'C', price: null }], { expectedCount: 5 });
  assert.equal(missing.ok, false);
  assert.equal(missing.missingSource.length, 1);
  assert.equal(missing.missingPrice.length, 1);
  assert.equal(missing.status, 'source_missing');
});

test('form result re-finds fields after page change and verifies modal/title', () => {
  const before = {
    url: '/form', title: 'Practice Form',
    fields: [
      { name: 'firstName', id: 'firstName', type: 'text', label: 'First Name', value: '' },
      { name: 'lastName', id: 'lastName', type: 'text', label: 'Last Name', value: '' }
    ]
  };
  const after = {
    url: '/form', title: 'Practice Form',
    fields: [
      { name: 'lastName', id: 'lastName-2', type: 'text', label: 'Last Name', value: 'Doe' },
      { name: 'firstName', id: 'firstName-2', type: 'text', label: 'First Name', value: 'John' },
      { name: 'gender', id: 'gender', type: 'radio', label: 'Male', checked: true }
    ],
    messages: []
  };
  const chk = J.verifyFieldValues(after.fields, [
    { name: 'firstName', value: 'John' },
    { name: 'lastName', value: 'Doe' },
    { label: 'Male', type: 'radio', checked: true },
    { label: 'Email', value: 'x' }
  ]);
  assert.equal(chk.ok, false);
  assert.equal(chk.matched.length, 3);
  assert.equal(chk.missing[0].field, 'Email');
  assert.deepEqual(chk.refound[0], {
    name: 'firstName', id: 'firstName-2', label: 'First Name', ariaLabel: '', placeholder: '', type: 'text', formId: ''
  });

  const mismatch = J.verifyFormResult({
    before, after, submitted: true,
    expectedFields: [{ name: 'firstName', value: 'John' }, { name: 'lastName', value: 'Smith' }]
  });
  assert.equal(mismatch.ok, false);
  assert.equal(mismatch.status, 'mismatch');
  assert.equal(mismatch.mismatched, undefined);
  assert.equal(mismatch.resubmitForbidden, true);
  assert.match(mismatch.findings[0], /field value mismatch: lastName/);

  const modal = {
    open: true, title: 'Thanks for submitting the form',
    text: 'Student Name John Doe Student Email john@example.com Gender Male Mobile 1234567890 Date of Birth 01 January 1990 Subjects Maths Hobbies Sports Picture test.png Address Test street State NCR City Delhi'
  };
  const modalAfter = { url: '/form', title: 'Practice Form', fields: [], modal };
  const okModal = J.verifyFormResult({
    before, after: modalAfter, submitted: true,
    expectedModal: {
      'student name': 'John Doe',
      email: 'john@example.com',
      gender: 'Male',
      mobile: '1234567890',
      dob: '01 January 1990',
      city: 'Delhi'
    }
  });
  assert.equal(okModal.ok, true);
  assert.equal(okModal.status, 'verified');
  assert.equal(okModal.changed, true);
  assert.equal(okModal.resubmitForbidden, true);

  const badModal = J.verifyFormResult({
    before, after: { ...modalAfter, modal: { ...modal, text: 'Thanks John Doe' } }, submitted: true,
    expectedModal: { mobile: '1234567890' }
  });
  assert.equal(badModal.ok, false);
  assert.ok(badModal.findings.some(f => /result modal missing expected value/.test(f)));

  const noChange = J.verifyFormResult({ before, after: before, submitted: true });
  assert.equal(noChange.status, 'mismatch');
  assert.ok(noChange.findings.some(f => /no observable page change/.test(f)));

  const failed = J.verifyFormResult({ before, after, actionResult: { success: false, error: 'element gone' }, submitted: true });
  assert.equal(failed.status, 'action_failed');
  assert.equal(failed.resubmitForbidden, false);
});

test('modal dismissal (#48) and title check', () => {
  const before = { title: 'Entry Ad', modal: { open: true, title: 'Modal title', text: 'Welcome!' } };
  const closed = J.verifyModalDismissal({ before, after: { title: 'Entry Ad', modalOpen: false, modals: [] }, expectedTitle: 'Entry Ad' });
  assert.equal(closed.ok, true);
  assert.equal(closed.closed, true);
  assert.equal(closed.wasOpen, true);
  const stillOpen = J.verifyModalDismissal({ before, after: { title: 'Entry Ad', modalOpen: true, modals: [{ open: true, text: 'Welcome!' }] } });
  assert.equal(stillOpen.ok, false);
  assert.equal(stillOpen.status, 'modal_still_open');
  const wrongTitle = J.verifyModalDismissal({ before, after: { title: 'Something else', modalOpen: false } });
  assert.equal(wrongTitle.ok, true); // title not requested
  const titleCheck = J.verifyModalDismissal({ before, after: { title: 'Something else', modalOpen: false }, expectedTitle: 'Entry Ad' });
  assert.equal(titleCheck.status, 'title_mismatch');
});

test('table cells, formula sum recalculation (100 -> 105 -> 100)', () => {
  const cell = (value, formula) => ({ value, formula });
  const sheet = {
    cells: {
      A1: 'Item', B1: 'Amount',
      A2: 'Food', B2: 30,
      A3: 'Transport', B3: 10,
      A4: 'Housing', B4: 60,
      B5: cell(100, '=SUM(B2:B4)')
    }
  };
  const cells = J.verifyTableCells(sheet, { A2: 'Food', B2: 30, B4: 60, B5: 100 });
  assert.equal(cells.ok, true);
  const sum100 = J.verifyTableSum(sheet, { sumCell: 'B5', expected: 100, range: 'B2:B4', expectFormula: true });
  assert.equal(sum100.ok, true);
  assert.equal(sum100.computed, 100);
  assert.equal(sum100.formula, '=SUM(B2:B4)');

  const edited = JSON.parse(JSON.stringify(sheet));
  edited.cells.B2 = 35;
  edited.cells.B5 = cell(105, '=SUM(B2:B4)');
  const sum105 = J.verifyTableSum(edited, { sumCell: 'B5', expected: 105, range: 'B2:B4', expectFormula: true });
  assert.equal(sum105.ok, true);
  const stale = J.verifyTableSum(edited, { sumCell: 'B5', expected: 100, range: 'B2:B4' });
  assert.equal(stale.ok, false);
  assert.ok(stale.findings.some(f => /expected 100, got 105/.test(f)));

  const wrongFormula = J.verifyTableSum({ cells: { B2: 30, B3: 10, B4: 60, B5: cell(100, '=B2+B3') } }, { sumCell: 'B5', expected: 100, range: 'B2:B4', expectFormula: true });
  assert.equal(wrongFormula.ok, false);
  assert.ok(wrongFormula.findings.some(f => /does not reference range B2:B4/.test(f)));

  const grid = { grid: [[ 'Item', 'Amount' ], ['Food', 30], ['Transport', 10], ['Housing', 60], ['', '=bad'],] };
  const g = J.verifyTableCells(grid, { A2: 'Food', B2: 30 });
  assert.equal(g.ok, true);
});

test('chart verification: three labeled columns, no aggregate total', () => {
  const ok = J.verifyChart(
    { chart: { series: [{ label: 'Rent', value: 60 }, { label: 'Food', value: 30 }, { label: 'Transport', value: 10 }] } },
    { labels: ['Food', 'Transport', 'Rent'], values: [30, 10, 60], forbidTotal: true }
  );
  assert.equal(ok.ok, true);
  assert.equal(ok.status, 'verified');
  assert.equal(ok.series.length, 3);

  const withTotal = J.verifyChart(
    { chart: { series: [{ label: 'Food', value: 30 }, { label: 'Transport', value: 10 }, { label: 'Rent', value: 60 }, { label: 'Total', value: 100 }] } },
    { labels: ['Food', 'Transport', 'Rent'], values: [30, 10, 60], forbidTotal: true }
  );
  assert.equal(withTotal.ok, false);
  assert.equal(withTotal.totalFound, true);

  const wrongValue = J.verifyChart(
    { chart: { series: [{ label: 'Food', value: 35 }, { label: 'Transport', value: 10 }, { label: 'Rent', value: 60 }] } },
    { labels: ['Food', 'Transport', 'Rent'], values: [30, 10, 60] }
  );
  assert.equal(wrongValue.ok, false);
  assert.ok(wrongValue.findings.some(f => /expected 30, got 35/.test(f)));

  const unavailable = J.verifyChart({ chartTexts: ['Food', 'Transport', 'Rent', '30', '10', '60'] }, { labels: ['Food', 'Transport', 'Rent'], values: [30, 10, 60] });
  assert.equal(unavailable.status, 'incomplete');
  assert.equal(unavailable.ok, false);
});

test('sheet sort/filter verification (#35)', () => {
  const obs = {
    rows: [
      { label: 'Housing', amount: 60, visible: true },
      { label: 'Food', amount: 30, visible: true },
      { label: 'Transport', amount: 10, filtered: true }
    ]
  };
  const res = J.verifyTableFilter(obs, {
    sortDirection: 'desc',
    minAmount: 30,
    expectedVisible: [{ label: 'Housing', amount: 60 }, { label: 'Food', amount: 30 }],
    expectedHidden: [{ label: 'Transport', amount: 10 }]
  });
  assert.equal(res.ok, true);
  assert.deepEqual(res.visible.map(r => r.label), ['Housing', 'Food']);
  assert.deepEqual(res.hidden.map(r => r.label), ['Transport']);

  const wrongOrder = J.verifyTableFilter({ rows: [{ label: 'Food', amount: 30 }, { label: 'Housing', amount: 60 }, { label: 'Transport', amount: 10, hidden: true }] }, { sortDirection: 'desc', minAmount: 30 });
  assert.equal(wrongOrder.ok, false);
  assert.ok(wrongOrder.findings.some(f => /sort order violated/.test(f)));

  const filterLeak = J.verifyTableFilter({ rows: [{ label: 'Housing', amount: 60 }, { label: 'Food', amount: 30 }, { label: 'Transport', amount: 10 }, { label: 'Other', amount: 40 }] }, { sortDirection: 'desc', minAmount: 30 });
  assert.equal(filterLeak.ok, false);
  assert.ok(filterLeak.findings.some(f => /below filter minimum/.test(f)));

  const hiddenMeetsFilter = J.verifyTableFilter({ rows: [{ label: 'Housing', amount: 60 }, { label: 'Food', amount: 30, hidden: true }] }, { minAmount: 30 });
  assert.equal(hiddenMeetsFilter.ok, false);
  assert.ok(hiddenMeetsFilter.findings.some(f => /satisfies filter/.test(f)));

  const fromCells = J.verifyTableFilter({ cells: { A1: 'Item', B1: 'Amount', A2: 'Housing', B2: 60, A3: 'Food', B3: 30, A4: 'Transport', B4: 10 } }, {
    labelColumn: 'A', amountColumn: 'B', sortDirection: 'desc', minAmount: 30,
    expectedVisible: ['Housing', 'Food']
  });
  // Transport is present and visible with amount < 30, so the filter check fails.
  assert.equal(fromCells.ok, false);
});

test('submit guard: duplicate block, approve/refuse deferred send, expiry, release on failure', () => {
  let now = 1000;
  const guard = J.createSubmitGuard({ now: () => now, confirmTtlMs: 1000, duplicateTtlMs: 5000, recentFormMs: 200 });
  const fill = { kind: 'fill', value: 'hello@example.com', submit: true, formNode: 7, label: 'Email' };

  const publishDate = guard.beforeExecute(1, { kind: 'fill', value: '2026-12-20', submit: true, formNode: 99, label: 'Publish date' });
  assert.equal(publishDate.allowed, true);
  guard.afterExecute(publishDate.record, { success: true });

  const first = guard.beforeExecute(1, fill);
  assert.equal(first.allowed, true);
  assert.equal(first.submit, true);
  assert.equal(guard.afterExecute(first.record, { success: true }).status, 'submitted');

  const dup = guard.beforeExecute(1, fill);
  assert.equal(dup.allowed, false);
  assert.equal(dup.code, 'duplicate_submit');

  // clicking the form's submit button right after fill+submit is blocked
  const clickAfter = guard.beforeExecute(1, { kind: 'click', isSubmit: true, formNode: 7, label: 'Submit' });
  assert.equal(clickAfter.allowed, false);
  assert.equal(clickAfter.code, 'duplicate_submit');

  // a failed execution releases the in-flight record so a retry is possible
  const retryFill = { kind: 'fill', value: 'second@example.com', submit: true, formNode: 8 };
  const attempt = guard.beforeExecute(1, retryFill);
  assert.equal(attempt.allowed, true);
  assert.equal(guard.beforeExecute(1, retryFill).code, 'duplicate_submit');
  assert.equal(guard.afterExecute(attempt.record, { success: false, error: 'boom' }).status, 'failed_released');
  assert.equal(guard.beforeExecute(1, retryFill).allowed, true);
  guard.reset(1);

  // external send requires confirmation
  const send = { kind: 'click', isSubmit: true, formNode: 9, label: 'Send' };
  const need = guard.beforeExecute(2, send);
  assert.equal(need.allowed, false);
  assert.equal(need.code, 'confirmation_required');
  assert.ok(need.token);
  assert.match(need.summary, /Send/);
  assert.equal(guard.beforeExecute(2, send).code, 'confirmation_required'); // still not executed
  const pendingList = guard.listPending(2);
  assert.equal(pendingList.length >= 1, true);
  const token = need.token;

  // refusal cancels the deferred send; approving later fails
  const refused = guard.refuse(token);
  assert.equal(refused.ok, true);
  assert.equal(refused.cancelled, true);
  assert.equal(guard.approve(token).ok, false);
  assert.equal(guard.beforeExecute(2, { ...send, confirmToken: token }).code, 'confirmation_denied');

  // fresh request, approve, execute exactly once
  const need2 = guard.beforeExecute(2, send);
  const approved = guard.approve(need2.token);
  assert.equal(approved.ok, true);
  assert.equal(approved.tabId, 2);
  const approvedExec = guard.beforeExecute(2, { ...approved.action, confirmToken: need2.token });
  assert.equal(approvedExec.allowed, true);
  assert.equal(approvedExec.confirmed, true);
  assert.equal(guard.afterExecute(approvedExec.record, { success: true }).status, 'submitted');
  assert.equal(guard.beforeExecute(2, { ...send, confirmToken: need2.token }).code, 'duplicate_submit');

  // expired confirmation cannot be approved
  const need3 = guard.beforeExecute(3, send);
  now += 2000;
  assert.equal(guard.approve(need3.token).code, 'confirmation_expired');
  assert.equal(guard.beforeExecute(3, { ...send, confirmToken: need3.token }).code, 'confirmation_denied');

  // token bound to the exact form/payload
  const need4 = guard.beforeExecute(3, { ...send, formNode: 10 });
  guard.approve(need4.token);
  const wrongForm = guard.beforeExecute(3, { ...send, formNode: 11, confirmToken: need4.token });
  assert.equal(wrongForm.code, 'confirmation_mismatch');
});

test('guarded executor mock respects gesture contract and submit protection', async () => {
  // Other stages provide executeAction({kind:'gesture', ...}); here it is mocked.
  const calls = [];
  const executeAction = async (action) => {
    calls.push(action);
    if (action.kind === 'gesture') {
      return typeof action.points === 'object' ? { success: true } : { success: false, error: 'bad gesture' };
    }
    if (action.kind === 'fill' && action.submit) return { success: true };
    if (action.kind === 'click' && action.isSubmit) return { success: true };
    return { success: true };
  };
  let now = 5000;
  const guard = J.createSubmitGuard({ now: () => now });
  const run = async (tabId, action) => {
    const d = guard.beforeExecute(tabId, action);
    if (!d.allowed) return { success: false, error: d.error, code: d.code, confirmation: d.code === 'confirmation_required' ? { token: d.token } : undefined };
    const res = await executeAction(action);
    if (d.record) guard.afterExecute(d.record, res);
    return res;
  };

  const gesture = { kind: 'gesture', points: [{ x: 10, y: 20 }, { x: 30, y: 40 }], durationMs: 250 };
  assert.deepEqual(await run(1, gesture), { success: true });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].kind, 'gesture');

  const search = { kind: 'fill', value: 'vienna', submit: true, formNode: 1 };
  assert.equal((await run(1, search)).success, true);
  const dup = await run(1, search);
  assert.equal(dup.success, false);
  assert.equal(dup.code, 'duplicate_submit');
  assert.equal(calls.length, 2);

  const external = { kind: 'click', isSubmit: true, formNode: 2, label: 'Send' };
  const blocked = await run(1, external);
  assert.equal(blocked.code, 'confirmation_required');
  assert.equal(calls.length, 2);
  assert.ok(blocked.confirmation.token);
  const approved = guard.approve(blocked.confirmation.token);
  assert.equal(approved.ok, true);
  const ok = await run(1, { ...external, confirmToken: blocked.confirmation.token });
  assert.equal(ok.success, true);
  assert.equal(calls.length, 3);

  const blocked2 = await run(1, { ...external, formNode: 3, label: 'Send' });
  const refused = guard.refuse(blocked2.confirmation.token);
  assert.equal(refused.cancelled, true);
  assert.equal(guard.approve(blocked2.confirmation.token).ok, false);
  const afterRefusal = await run(1, { ...external, formNode: 3, label: 'Send', confirmToken: blocked2.confirmation.token });
  assert.equal(afterRefusal.success, false);
  assert.equal(calls.length, 3); // nothing executed after refusal
});

test('probeMainWorld collects fields (no password value), messages, modal, table, items', () => {
  class El {
    constructor(tag, attrs = {}, props = {}) {
      this.tagName = tag.toUpperCase();
      this.attrs = attrs;
      Object.assign(this, props);
    }
    getAttribute(k) { return Object.prototype.hasOwnProperty.call(this.attrs, k) ? this.attrs[k] : null; }
    closest() { return null; }
    checkVisibility() { return true; }
  }
  const label = new El('LABEL', {}, { textContent: 'First Name' });
  const field = new El('INPUT', { name: 'firstName', id: 'firstName', placeholder: 'First' }, {
    type: 'text', value: 'John', labels: [label], checked: false, disabled: false,
    readOnly: false, required: true, validity: { invalid: false }, form: { id: 'user-form' }
  });
  const pwd = new El('INPUT', { name: 'password' }, { type: 'password', value: 'secret123', labels: [], checked: false });
  const err = new El('DIV', { role: 'alert' }, { className: 'error', innerText: 'First Name is required' });
  const modalTitle = new El('H2', {}, { innerText: 'Thanks' });
  const modal = new El('DIV', { role: 'dialog', 'aria-label': 'Thanks modal' }, {
    innerText: 'Thanks John Doe', textContent: 'Thanks John Doe',
    querySelector(sel) { return /h1|h2|modal-title/.test(sel) ? modalTitle : null; }
  });
  const c1 = new El('TD', { 'aria-colindex': '1' }, { innerText: 'Food' });
  const c2 = new El('TD', { 'aria-colindex': '2' }, { innerText: '30' });
  const row = new El('TR', { 'aria-rowindex': '2' }, { innerText: 'Food 30' });
  row.querySelectorAll = (sel) => /th|td|gridcell/.test(sel) ? [c1, c2] : [];
  const table = new El('TABLE', {}, { innerText: 'Food 30' });
  table.querySelectorAll = (sel) => /tr|role="row"/.test(sel) ? [row] : [];
  const li = new El('LI', {}, { innerText: 'Journey 08:14 12:42', querySelector: () => null });
  const svgText = new El('TEXT', {}, { textContent: 'Food' });

  const all = [field, pwd, err, modal, table, li, svgText];
  const document = {
    title: 'Demo Page',
    getElementById: () => null,
    querySelectorAll(sel) {
      if (sel.includes('input,textarea,select')) return [field, pwd];
      if (sel.includes('role="alert"')) return [err];
      if (sel.includes('dialog[open]')) return [modal];
      if (sel === 'table,[role="table"],[role="grid"]') return [table];
      if (sel.includes('role="listitem"')) return [li];
      if (sel === 'svg text') return [svgText];
      return all.filter(() => false);
    }
  };
  const location = { href: 'https://example.test/form' };
  const context = { document, location, getComputedStyle: () => ({}), innerWidth: 1024, innerHeight: 768, scrollX: 0, scrollY: 0 };
  const obs = vm.runInNewContext(`(${J.probeMainWorld.toString()})()`, context);
  assert.equal(obs.url, 'https://example.test/form');
  assert.equal(obs.title, 'Demo Page');
  assert.equal(obs.fields.length, 2);
  const first = obs.fields.find(f => f.name === 'firstName');
  assert.equal(first.value, 'John');
  assert.equal(first.label, 'First Name');
  assert.equal(first.required, true);
  assert.equal(first.formId, 'user-form');
  const pass = obs.fields.find(f => f.name === 'password');
  assert.equal(pass.value, '');
  assert.equal(pass.redacted, true);
  assert.equal(obs.messages[0].text, 'First Name is required');
  assert.equal(obs.modalOpen, true);
  assert.equal(obs.modals[0].title, 'Thanks');
  assert.equal(obs.tables[0].rows.length, 1);
  assert.equal(obs.tables[0].rows[0].cells[0].text, 'Food');
  assert.equal(obs.tables[0].rows[0].cells[1].text, '30');
  assert.equal(obs.items[0].text, 'Journey 08:14 12:42');
  assert.deepEqual(Array.from(obs.chartTexts), ['Food']);
});
