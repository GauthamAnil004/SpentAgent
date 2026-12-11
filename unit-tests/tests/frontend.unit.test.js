'use strict';
const assert = require('assert');
const { load, $, has, tick, file } = require('./helpers');

describe('Navigation (navigate)', () => {
  it('UT-FE-01 activates the target screen and its nav button', () => {
    const w = load(); w.navigate('tracker');
    assert.ok(has(w, 'screen-tracker', 'active'));
    assert.ok(has(w, 'nav-tracker', 'active'));
  });
  it('UT-FE-02 deactivates the previously active screen and nav button', () => {
    const w = load(); w.navigate('admin'); w.navigate('tracker');
    assert.ok(!has(w, 'screen-admin', 'active'));
    assert.ok(!has(w, 'nav-admin', 'active'));
  });
  it('UT-FE-03 leaves every nav button inactive for the reasoning screen (it has no nav button)', () => {
    const w = load(); w.navigate('reasoning');
    assert.ok(has(w, 'screen-reasoning', 'active'));
    assert.strictEqual(w.document.querySelectorAll('.nav-btn.active').length, 0);
  });
  it('UT-FE-04 keeps exactly one screen active after many navigations', () => {
    const w = load(); ['admin', 'ledger', 'tracker', 'scanner', 'admin'].forEach((s) => w.navigate(s));
    assert.strictEqual(w.document.querySelectorAll('.screen.active').length, 1);
  });
  it('UT-FE-05 loads ledger records when the ledger screen opens', () => {
    const w = load(); w.navigate('ledger');
    assert.ok(w.__calls.some((c) => String(c[0]).endsWith('/ledger/records')));
  });
});

describe('Error toast (showError / hideError)', () => {
  it('UT-FE-06 shows the message and reveals the toast', () => {
    const w = load(); w.showError('Boom');
    assert.strictEqual($(w, 'error-message').textContent, 'Boom');
    assert.ok(!has(w, 'error-toast', 'hidden'));
  });
  it('UT-FE-07 schedules an auto-hide after 5000 ms', () => {
    const w = load(); w.showError('x');
    assert.ok(w.__timers.some((t) => t.ms === 5000));
  });
  it('UT-FE-08 hideError hides the toast', () => {
    const w = load(); w.showError('x'); w.hideError();
    assert.ok(has(w, 'error-toast', 'hidden'));
  });
  it('UT-FE-09 shows the message as plain text, not HTML', () => {
    const w = load(); w.showError('<img src=x>');
    assert.strictEqual($(w, 'error-message').querySelector('img'), null);
  });
});

describe('Receipt selection (handleReceiptSelect / removeReceipt)', () => {
  it('UT-FE-10 rejects a non-image file with an error', () => {
    const w = load(); w.handleReceiptSelect(file(w, 'a.txt', 'text/plain'));
    assert.ok(/valid image/i.test($(w, 'error-message').textContent));
    assert.ok($(w, 'submit-receipt-btn').disabled);
  });
  it('UT-FE-11 accepts an image, shows its name and enables submit', () => {
    const w = load(); w.handleReceiptSelect(file(w, 'r.png', 'image/png'));
    assert.strictEqual($(w, 'receipt-filename').textContent, 'r.png');
    assert.ok(!$(w, 'submit-receipt-btn').disabled);
    assert.ok(has(w, 'receipt-upload-content', 'hidden'));
  });
  it('UT-FE-12 hides a previous result card when a new image is chosen', () => {
    const w = load(); $(w, 'result-card').classList.remove('hidden');
    w.handleReceiptSelect(file(w, 'r.jpg', 'image/jpeg'));
    assert.ok(has(w, 'result-card', 'hidden'));
  });
  it('UT-FE-13 removeReceipt restores the empty state and disables submit', () => {
    const w = load(); w.handleReceiptSelect(file(w, 'r.png', 'image/png'));
    w.removeReceipt({ stopPropagation() {} });
    assert.ok($(w, 'submit-receipt-btn').disabled);
    assert.ok(has(w, 'receipt-preview-container', 'hidden'));
    assert.ok(!has(w, 'receipt-upload-content', 'hidden'));
  });
});

describe('Policy selection (handlePolicySelect / removePolicy)', () => {
  it('UT-FE-14 accepts a PDF by MIME type', () => {
    const w = load(); w.handlePolicySelect(file(w, 'p.pdf', 'application/pdf'));
    assert.ok(!$(w, 'submit-policy-btn').disabled);
  });
  it('UT-FE-15 accepts an upper-case .PDF extension with no MIME type', () => {
    const w = load(); w.handlePolicySelect(file(w, 'POLICY.PDF', ''));
    assert.ok(!$(w, 'submit-policy-btn').disabled);
  });
  it('UT-FE-16 rejects a non-PDF file with an error', () => {
    const w = load(); w.handlePolicySelect(file(w, 'p.docx', 'application/msword'));
    assert.ok(/only pdf/i.test($(w, 'error-message').textContent));
    assert.ok($(w, 'submit-policy-btn').disabled);
  });
  it('UT-FE-17 rejects "policy.pdf.txt"', () => {
    const w = load(); w.handlePolicySelect(file(w, 'policy.pdf.txt', 'text/plain'));
    assert.ok($(w, 'submit-policy-btn').disabled);
  });
  it('UT-FE-18 removePolicy restores the empty state', () => {
    const w = load(); w.handlePolicySelect(file(w, 'p.pdf', 'application/pdf'));
    w.removePolicy({ stopPropagation() {} });
    assert.ok($(w, 'submit-policy-btn').disabled);
    assert.ok(!has(w, 'policy-upload-content', 'hidden'));
  });
});

describe('Chat and tabs (appendMessage / switchTab)', () => {
  it('UT-FE-19 appendMessage adds a bubble with the role class', () => {
    const w = load(); w.appendMessage('user', 'hi');
    const el = $(w, 'chat-messages').lastElementChild;
    assert.ok(el.classList.contains('chat-message') && el.classList.contains('user'));
    assert.strictEqual(el.textContent, 'hi');
  });
  it('UT-FE-20 appendMessage renders HTML as text (no injection)', () => {
    const w = load(); w.appendMessage('assistant', '<b>x</b><img src=x>');
    const el = $(w, 'chat-messages').lastElementChild;
    assert.strictEqual(el.querySelector('b'), null);
    assert.strictEqual(el.querySelector('img'), null);
  });
  it('UT-FE-21 appendMessage keeps messages in order', () => {
    const w = load(); w.appendMessage('user', '1'); w.appendMessage('assistant', '2'); w.appendMessage('user', '3');
    const t = [...$(w, 'chat-messages').children].slice(-3).map((e) => e.textContent);
    assert.deepStrictEqual(t, ['1', '2', '3']);
  });
  it('UT-FE-22 switchTab activates only the chosen tab content', () => {
    const w = load(); w.switchTab('ledger-add', null);
    assert.ok(has(w, 'ledger-add', 'active'));
    assert.ok(!has(w, 'ledger-view', 'active'));
  });
  it('UT-FE-23 showLedgerRecords shows the records tab and hides the add form', () => {
    const w = load(); w.showLedgerRecords();
    assert.ok(has(w, 'ledger-view', 'active'));
    assert.ok(!has(w, 'ledger-add', 'active'));
  });
});

describe('Default dates', () => {
  it('UT-FE-24 defaults the expense date to today (midday)', () => {
    const w = load({ now: new Date(2026, 11, 11, 12, 0, 0) });
    assert.strictEqual($(w, 'expense-date').value, '2026-12-11');
  });
  it('UT-FE-25 defaults the ledger date to today (midday)', () => {
    const w = load({ now: new Date(2026, 11, 11, 12, 0, 0) });
    assert.strictEqual($(w, 'ledger-date').value, '2026-12-11');
  });
  it('UT-FE-26 defaults to the user\'s LOCAL day just after local midnight', () => {
    // 00:30 local on 11 Dec. The app uses toISOString() (UTC), which is wrong for users east of UTC.
    const w = load({ now: new Date(2026, 11, 11, 0, 30, 0) });
    assert.strictEqual($(w, 'expense-date').value, '2026-12-11');
  });
});

describe('Tracker logic (addExpense / loadExpenses)', () => {
  it('UT-FE-27 addExpense with no amount shows an error and sends nothing', () => {
    const w = load(); $(w, 'expense-amount').value = '';
    w.addExpense();
    assert.ok(/required/i.test($(w, 'error-message').textContent));
    assert.ok(!w.__calls.some((c) => String(c[0]).includes('add-expense')));
  });
  it('UT-FE-28 addExpense posts a numeric amount as JSON', async () => {
    const w = load(); $(w, 'expense-amount').value = '12.5'; $(w, 'expense-desc').value = 'Lunch';
    await w.addExpense(); await tick();
    const c = w.__calls.find((x) => String(x[0]).includes('add-expense'));
    const body = JSON.parse(c[1].body);
    assert.strictEqual(body.amount, 12.5); assert.strictEqual(body.description, 'Lunch');
  });
  it('UT-FE-29 addExpense clears the amount and description after sending', async () => {
    const w = load(); $(w, 'expense-amount').value = '5'; $(w, 'expense-desc').value = 'x';
    await w.addExpense(); await tick();
    assert.strictEqual($(w, 'expense-amount').value, ''); assert.strictEqual($(w, 'expense-desc').value, '');
  });
  it('UT-FE-30 loadExpenses totals the amounts to two decimals', async () => {
    const w = load({ fetchImpl: async () => ({ ok: true, json: async () => ({ expenses: [
      { id: 1, amount: 10.1, category: 'Food', date: '2026-01-01', description: 'a' },
      { id: 2, amount: 20.25, category: 'Health', date: '2026-01-02', description: '' }] }) }) });
    await w.loadExpenses();
    assert.strictEqual($(w, 'total-spent').textContent, '$30.35');
    assert.strictEqual(w.document.querySelectorAll('#expense-list .list-card').length, 2);
  });
  it('UT-FE-31 loadExpenses shows "No description" for an empty description', async () => {
    const w = load({ fetchImpl: async () => ({ ok: true, json: async () => ({ expenses: [
      { id: 1, amount: 1, category: 'Food', date: '2026-01-01', description: '' }] }) }) });
    await w.loadExpenses();
    assert.ok($(w, 'expense-list').textContent.includes('No description'));
  });
  it('UT-FE-32 loadExpenses shows an error toast when the request fails', async () => {
    const w = load({ fetchImpl: async () => { throw new Error('down'); } });
    await w.loadExpenses();
    assert.ok(/failed to load expenses/i.test($(w, 'error-message').textContent));
  });
});

describe('Ledger logic (addLedgerEntry / loadLedgerRecords)', () => {
  it('UT-FE-33 addLedgerEntry with no name shows an error and sends nothing', () => {
    const w = load(); $(w, 'ledger-amount').value = '5';
    w.addLedgerEntry();
    assert.ok(/fill in/i.test($(w, 'error-message').textContent));
    assert.ok(!w.__calls.some((c) => String(c[0]).includes('ledger/add')));
  });
  it('UT-FE-34 addLedgerEntry trims the friend name and description', async () => {
    const w = load(); $(w, 'ledger-name').value = '  Sam  '; $(w, 'ledger-amount').value = '20'; $(w, 'ledger-desc').value = ' dinner ';
    await w.addLedgerEntry(); await tick();
    const body = JSON.parse(w.__calls.find((x) => String(x[0]).includes('ledger/add'))[1].body);
    assert.strictEqual(body.friend_name, 'Sam'); assert.strictEqual(body.description, 'dinner');
  });
  it('UT-FE-35 addLedgerEntry shows the server error detail', async () => {
    const w = load({ fetchImpl: async () => ({ ok: false, status: 400, json: async () => ({ detail: 'Nope' }) }) });
    $(w, 'ledger-name').value = 'Sam'; $(w, 'ledger-amount').value = '20';
    await w.addLedgerEntry();
    assert.strictEqual($(w, 'error-message').textContent, 'Nope');
  });
  it('UT-FE-36 loadLedgerRecords totals only pending records per direction', async () => {
    const recs = [
      { id: 1, friend_name: 'A', amount: 10, type: 'lent', status: 'pending', date: 'd' },
      { id: 2, friend_name: 'B', amount: 5, type: 'lent', status: 'settled', date: 'd' },
      { id: 3, friend_name: 'C', amount: 7.5, type: 'borrowed', status: 'pending', date: 'd' }];
    const w = load({ fetchImpl: async () => ({ ok: true, json: async () => ({ records: recs }) }) });
    await w.loadLedgerRecords();
    const txt = $(w, 'ledger-list').textContent;
    assert.ok(txt.includes('$10.00') && txt.includes('$7.50'));
  });
  it('UT-FE-37 loadLedgerRecords offers "Mark Settled" only for pending records', async () => {
    const recs = [
      { id: 1, friend_name: 'A', amount: 10, type: 'lent', status: 'pending', date: 'd' },
      { id: 2, friend_name: 'B', amount: 5, type: 'lent', status: 'settled', date: 'd' }];
    const w = load({ fetchImpl: async () => ({ ok: true, json: async () => ({ records: recs }) }) });
    await w.loadLedgerRecords();
    assert.strictEqual(($(w, 'ledger-list').textContent.match(/Mark Settled/g) || []).length, 1);
  });
  it('UT-FE-38 loadLedgerRecords shows the empty-state message', async () => {
    const w = load(); await w.loadLedgerRecords();
    assert.ok(/no ledger entries yet/i.test($(w, 'ledger-list').textContent));
  });
  it('UT-FE-39 loadLedgerRecords shows a failure message when the request fails', async () => {
    const w = load({ fetchImpl: async () => { throw new Error('offline'); } });
    await w.loadLedgerRecords();
    assert.ok(/failed to load records/i.test($(w, 'ledger-list').textContent));
  });
});

// ---- Input validation and safety rules the app SHOULD enforce.
// These describe expected behaviour; a failure here is a genuine defect in the app.
describe('Validation and safety rules', () => {
  it('UT-FE-40 rejects a zero expense amount', () => {
    const w = load(); $(w, 'expense-amount').value = '0';
    w.addExpense();
    assert.ok(!w.__calls.some((c) => String(c[0]).includes('add-expense')), 'a 0 expense was sent to the server');
  });
  it('UT-FE-41 rejects a negative expense amount', () => {
    const w = load(); $(w, 'expense-amount').value = '-50';
    w.addExpense();
    assert.ok(!w.__calls.some((c) => String(c[0]).includes('add-expense')), 'a negative expense was sent to the server');
  });
  it('UT-FE-42 rejects a negative ledger amount', () => {
    const w = load(); $(w, 'ledger-name').value = 'Sam'; $(w, 'ledger-amount').value = '-20';
    w.addLedgerEntry();
    assert.ok(!w.__calls.some((c) => String(c[0]).includes('ledger/add')), 'a negative ledger entry was sent to the server');
  });
  it('UT-FE-43 shows an error when adding an expense is rejected by the server (e.g. 401)', async () => {
    const w = load({ fetchImpl: async () => ({ ok: false, status: 401, json: async () => ({ detail: 'Not authenticated' }) }) });
    $(w, 'expense-amount').value = '9';
    await w.addExpense(); await tick();
    const msg = $(w, 'error-message').textContent;
    assert.ok(/add|authenticated|unauthor/i.test(msg), `no message about the failed add (toast says: "${msg}")`);
  });
  it('UT-FE-44 does not turn expense descriptions into HTML (XSS)', async () => {
    const w = load({ fetchImpl: async () => ({ ok: true, json: async () => ({ expenses: [
      { id: 1, amount: 1, category: 'Food', date: 'd', description: '<img src=x onerror=alert(1)>' }] }) }) });
    await w.loadExpenses();
    assert.strictEqual($(w, 'expense-list').querySelector('img'), null, 'description was injected as an <img> element');
  });
  it('UT-FE-45 does not turn ledger friend names into HTML (XSS)', async () => {
    const w = load({ fetchImpl: async () => ({ ok: true, json: async () => ({ records: [
      { id: 1, friend_name: '<img src=x onerror=alert(1)>', amount: 1, type: 'lent', status: 'pending', date: 'd' }] }) }) });
    await w.loadLedgerRecords();
    assert.strictEqual($(w, 'ledger-list').querySelector('img'), null, 'friend name was injected as an <img> element');
  });
});

// ---- Sign-in and verdicts (D-02, D-11)
describe('Authentication and verdicts', () => {
  const headerOf = (call) => ((call[1] || {}).headers || {}).Authorization;

  it('UT-FE-46 sends the stored token as a Bearer header on protected calls', async () => {
    const w = load(); w.localStorage.setItem('spendagent_token', 'tok-123');
    await w.loadExpenses();
    const c = w.__calls.find((x) => String(x[0]).endsWith('/personal/expenses'));
    assert.strictEqual(headerOf(c), 'Bearer tok-123');
  });
  it('UT-FE-47 sends no Authorization header when signed out', async () => {
    const w = load(); await w.loadLedgerRecords();
    const c = w.__calls.find((x) => String(x[0]).endsWith('/ledger/records'));
    assert.strictEqual(headerOf(c), undefined);
  });
  it('UT-FE-48 a 401 reply clears the stored session and opens the sign-in dialog', async () => {
    const w = load({ fetchImpl: async () => ({ ok: false, status: 401, json: async () => ({ detail: 'Invalid or expired token' }) }) });
    w.localStorage.setItem('spendagent_token', 'expired');
    await w.loadExpenses();
    assert.strictEqual(w.localStorage.getItem('spendagent_token'), null);
    assert.ok(!has(w, 'auth-modal', 'hidden'));
    assert.ok(/sign in/i.test($(w, 'expense-list').textContent));
  });
  it('UT-FE-49 signing in stores the token, shows the user and closes the dialog', async () => {
    const w = load({ fetchImpl: async (url) => String(url).endsWith('/auth/login')
      ? { ok: true, status: 200, json: async () => ({ access_token: 'new-tok', name: 'Alex' }) }
      : { ok: true, status: 200, json: async () => ({ expenses: [], records: [] }) } });
    w.openAuthModal('login');
    $(w, 'auth-email').value = 'alex@example.com'; $(w, 'auth-password').value = 'Secret@123';
    await w.submitAuth();
    assert.strictEqual(w.localStorage.getItem('spendagent_token'), 'new-tok');
    assert.strictEqual($(w, 'account-name').textContent, 'Alex');
    assert.strictEqual($(w, 'account-btn').textContent, 'Sign out');
    assert.ok(has(w, 'auth-modal', 'hidden'));
  });
  it('UT-FE-50 registration rejects a password shorter than 8 characters without calling the API', async () => {
    const w = load(); w.openAuthModal('register');
    $(w, 'auth-name').value = 'Alex'; $(w, 'auth-email').value = 'alex@example.com'; $(w, 'auth-password').value = 'short';
    await w.submitAuth();
    assert.ok(/at least 8/i.test($(w, 'auth-error').textContent));
    assert.ok(!w.__calls.some((c) => String(c[0]).includes('/auth/')));
  });
  it('UT-FE-51 a failed sign-in shows the server message in the dialog', async () => {
    const w = load({ fetchImpl: async () => ({ ok: false, status: 401, json: async () => ({ detail: 'Invalid email or password' }) }) });
    w.openAuthModal('login');
    $(w, 'auth-email').value = 'a@b.com'; $(w, 'auth-password').value = 'wrong-pass';
    await w.submitAuth();
    assert.strictEqual($(w, 'auth-error').textContent, 'Invalid email or password');
    assert.ok(!has(w, 'auth-modal', 'hidden'));
  });
  it('UT-FE-52 shows only the two verdicts the API can return', () => {
    const w = load();
    assert.deepStrictEqual(['approved', 'APPROVED', 'flagged', 'rejected', 'pending', 'manual_review', undefined].map(w.normalizeVerdict),
      ['approved', 'approved', 'flagged', 'flagged', 'flagged', 'flagged', 'flagged']);
  });
});
