'use strict';
// Friend Ledger: tabs, add-entry form, validation, record list, settle and delete.
const assert = require('assert');
const h = require('../lib/helpers');

const FILL_TOAST = 'Please fill in Friend Name, Amount and Date.';
const money = (n) => `$${Number(n).toFixed(2)}`;
const LEDGER = [
  { id: 1, friend_name: 'Alice', amount: 50, type: 'lent', description: 'Dinner', date: '2026-01-05', expected_return_date: '2026-02-05', status: 'pending' },
  { id: 2, friend_name: 'Bob', amount: 20.5, type: 'borrowed', description: 'Taxi', date: '2026-01-06', expected_return_date: '', status: 'pending' },
  { id: 3, friend_name: 'Carol', amount: 75, type: 'lent', description: '', date: '2026-01-07', expected_return_date: '2026-03-01', status: 'settled' },
  { id: 4, friend_name: 'Dave', amount: 10, type: 'borrowed', description: 'Coffee', date: '2026-01-08', expected_return_date: null, status: 'settled' },
];

h.suite('Friend Ledger', (ctx) => {
  const load = (cfg) => h.open(ctx.driver, cfg);
  const openView = async (cfg) => { await load(cfg); await h.gotoScreen(ctx.driver, 'ledger'); };
  const openAdd = async (cfg) => { await load(cfg); await h.openLedgerAddForm(ctx.driver); };

  const tabActive = (i) => ctx.driver.executeScript(
    "return document.querySelector('#screen-ledger .tabs .tab-btn:nth-child(' + arguments[0] + ')').classList.contains('active');", i);
  const records = async () => (await h.textsCss(ctx.driver, '#ledger-list > div')).slice(1);
  const totals = () => h.textsCss(ctx.driver, '#ledger-list > div:first-child > div');
  const countSpans = (label) => ctx.driver.executeScript(
    "var l=arguments[0]; return Array.prototype.filter.call(document.querySelectorAll('#ledger-list span'), function(s){return s.textContent.trim()===l;}).length;", label);
  const countButtons = (label) => ctx.driver.executeScript(
    "var l=arguments[0]; return Array.prototype.filter.call(document.querySelectorAll('#ledger-list button'), function(b){return b.textContent.trim()===l;}).length;", label);
  const clickButton = (label, nth = 0) => ctx.driver.findElements(
    h.By.xpath(`//div[@id='ledger-list']//button[normalize-space()='${label}']`)).then((els) => els[nth].click());
  const waitRecords = (n) => ctx.driver.wait(async () => (await records()).length === n, 8000, `expected ${n} ledger records`);
  const waitListIncludes = (s) => ctx.driver.wait(async () => (await h.text(ctx.driver, 'ledger-list')).includes(s), 8000, `ledger list never showed "${s}"`);
  const addCalls = () => h.callsTo(ctx.driver, 'POST', '/api/ledger/add');
  const validForm = (extra = {}) => Object.assign({ name: 'Zed', amount: '25' }, extra);

  // ------------------------------------------------------------- tabs -----
  describe('Tabs', function () {
    it('labels the first tab "Add Entry"', async function () {
      await openView();
      const t = (await h.textsCss(ctx.driver, '#screen-ledger .tabs .tab-btn'))[0];
      assert.ok(t.includes('Add Entry'), t);
    });

    it('labels the second tab "View Records"', async function () {
      await openView();
      const t = (await h.textsCss(ctx.driver, '#screen-ledger .tabs .tab-btn'))[1];
      assert.ok(t.includes('View Records'), t);
    });

    it('lands on the records tab when opened from the navbar', async function () {
      await openView();
      assert.ok(await h.isDisplayed(ctx.driver, 'ledger-view'));
      assert.ok(await tabActive(2));
    });

    it('shows the add form when "Add Entry" is clicked', async function () {
      await openView();
      await h.showLedgerAddTab(ctx.driver);
      assert.ok(await h.isDisplayed(ctx.driver, 'ledger-add'));
      assert.strictEqual(await h.isDisplayed(ctx.driver, 'ledger-view'), false);
    });

    it('highlights the "Add Entry" tab button when selected', async function () {
      await openView();
      await h.showLedgerAddTab(ctx.driver);
      assert.ok(await tabActive(1));
      assert.strictEqual(await tabActive(2), false);
    });

    it('returns to the records when "View Records" is clicked', async function () {
      await openView();
      await h.showLedgerAddTab(ctx.driver);
      await h.showLedgerViewTab(ctx.driver);
      assert.ok(await h.isDisplayed(ctx.driver, 'ledger-view'));
      assert.strictEqual(await h.isDisplayed(ctx.driver, 'ledger-add'), false);
    });

    it('refreshes the records when "View Records" is clicked', async function () {
      await openView();
      await h.showLedgerAddTab(ctx.driver);
      const before = (await h.callsTo(ctx.driver, 'GET', '/api/ledger/records')).length;
      await h.showLedgerViewTab(ctx.driver);
      await ctx.driver.wait(async () => (await h.callsTo(ctx.driver, 'GET', '/api/ledger/records')).length > before, 5000);
    });

    it('survives repeated tab switching', async function () {
      await openView();
      for (let i = 0; i < 4; i++) {
        await h.showLedgerAddTab(ctx.driver);
        await h.showLedgerViewTab(ctx.driver);
      }
      assert.ok(await h.isDisplayed(ctx.driver, 'ledger-view'));
    });

    it('returns to the records tab after leaving and re-entering the screen', async function () {
      await openView();
      await h.showLedgerAddTab(ctx.driver);
      await h.gotoScreen(ctx.driver, 'tracker');
      await h.gotoScreen(ctx.driver, 'ledger');
      assert.ok(await h.isDisplayed(ctx.driver, 'ledger-view'));
    });
  });

  // ----------------------------------------------------------- form -------
  describe('Add form', function () {
    ['ledger-name', 'ledger-amount', 'ledger-type', 'ledger-desc', 'ledger-date', 'ledger-return-date', 'add-ledger-btn'].forEach((id) => {
      it(`shows #${id}`, async function () {
        await openAdd();
        assert.ok(await h.isDisplayed(ctx.driver, id));
      });
    });

    [
      ['ledger-name', 'e.g. John Doe'],
      ['ledger-amount', 'e.g. 50.00'],
      ['ledger-desc', 'e.g. Dinner split'],
    ].forEach(([id, placeholder]) => {
      it(`shows the placeholder "${placeholder}" on #${id}`, async function () {
        await openAdd();
        assert.strictEqual(await h.attr(ctx.driver, id, 'placeholder'), placeholder);
      });
    });

    it('offers "lent" and "borrowed" types', async function () {
      await openAdd();
      assert.deepStrictEqual(await h.optionValues(ctx.driver, 'ledger-type'), ['lent', 'borrowed']);
    });

    it('describes the two types in plain language', async function () {
      await openAdd();
      assert.deepStrictEqual(await h.optionTexts(ctx.driver, 'ledger-type'), ['I lent them money', 'I borrowed money']);
    });

    it('defaults the type to "lent"', async function () {
      await openAdd();
      assert.strictEqual(await h.value(ctx.driver, 'ledger-type'), 'lent');
    });

    it('defaults the date to today', async function () {
      await openAdd();
      assert.strictEqual(await h.value(ctx.driver, 'ledger-date'), await h.todayISO(ctx.driver));
    });

    it('leaves the expected return date empty', async function () {
      await openAdd();
      assert.strictEqual(await h.value(ctx.driver, 'ledger-return-date'), '');
    });

    it('uses numeric and date input types', async function () {
      await openAdd();
      assert.strictEqual(await h.attr(ctx.driver, 'ledger-amount', 'type'), 'number');
      assert.strictEqual(await h.attr(ctx.driver, 'ledger-date', 'type'), 'date');
      assert.strictEqual(await h.attr(ctx.driver, 'ledger-return-date', 'type'), 'date');
    });
  });

  // ------------------------------------------------------ validation ------
  describe('Validation', function () {
    const cases = [
      ['a missing friend name', { amount: '10' }],
      ['a whitespace-only friend name', { name: '   ', amount: '10' }],
      ['a missing amount', { name: 'Zed' }],
      ['a zero amount', { name: 'Zed', amount: '0' }],
      ['a non-numeric amount', { name: 'Zed', amount: 'abc' }],
      ['a missing date', { name: 'Zed', amount: '10', date: '' }],
      ['both name and amount missing', {}],
      ['every field cleared', { date: '' }],
    ];
    cases.forEach(([label, form]) => {
      it(`rejects ${label}`, async function () {
        await openAdd();
        await h.fillLedgerForm(ctx.driver, form);
        await h.submitLedgerForm(ctx.driver);
        await h.waitToast(ctx.driver, FILL_TOAST);
        assert.strictEqual((await addCalls()).length, 0, 'no request should be sent');
      });
    });

    it('stays on the add tab after a validation error', async function () {
      await openAdd();
      await h.submitLedgerForm(ctx.driver);
      await h.waitToast(ctx.driver, FILL_TOAST);
      assert.ok(await h.isDisplayed(ctx.driver, 'ledger-add'));
    });

    it('does not require a description', async function () {
      await openAdd();
      await h.fillLedgerForm(ctx.driver, validForm());
      await h.submitLedgerForm(ctx.driver);
      await h.waitForCall(ctx.driver, 'POST', '/api/ledger/add');
      await h.assertNoToast(ctx.driver, assert, 200);
    });

    it('does not require an expected return date', async function () {
      await openAdd();
      await h.fillLedgerForm(ctx.driver, validForm());
      await h.submitLedgerForm(ctx.driver);
      const call = await h.waitForCall(ctx.driver, 'POST', '/api/ledger/add');
      assert.strictEqual(call.body.expected_return_date, '');
    });
  });

  // ---------------------------------------------------- add: types x amounts ---
  describe('Adding entries - type and amount', function () {
    ['lent', 'borrowed'].forEach((type) => {
      ['1', '12.5', '50', '100', '999.99'].forEach((amt) => {
        it(`records a ${type} entry of ${amt}`, async function () {
          await openAdd();
          const name = `Friend ${type} ${amt}`;
          await h.fillLedgerForm(ctx.driver, { name, amount: amt, type, desc: 'type matrix' });
          await h.submitLedgerForm(ctx.driver);
          const call = await h.waitForCall(ctx.driver, 'POST', '/api/ledger/add');
          assert.strictEqual(call.body.friend_name, name);
          assert.strictEqual(call.body.amount, parseFloat(amt));
          assert.strictEqual(call.body.type, type);
          await waitListIncludes(name);
          const rec = (await records())[0];
          assert.ok(rec.includes(money(amt)), rec);
          assert.ok(rec.includes(type === 'lent' ? 'LENT' : 'BORROWED'), rec);
          assert.ok(rec.includes('PENDING'), rec);
        });
      });
    });
  });

  // ----------------------------------------------------- add: other fields ---
  describe('Adding entries - names, descriptions and dates', function () {
    ['John Doe', 'A', 'María José', '李雷', "O'Brien", '  Padded  ', 'x'.repeat(50)].forEach((name) => {
      it(`sends the friend name "${name.length > 24 ? name.slice(0, 12) + '...' : name}" trimmed`, async function () {
        await openAdd();
        await h.fillLedgerForm(ctx.driver, validForm({ name }));
        await h.submitLedgerForm(ctx.driver);
        const call = await h.waitForCall(ctx.driver, 'POST', '/api/ledger/add');
        assert.strictEqual(call.body.friend_name, name.trim());
      });
    });

    it('sends an empty description when none is typed', async function () {
      await openAdd();
      await h.fillLedgerForm(ctx.driver, validForm());
      await h.submitLedgerForm(ctx.driver);
      assert.strictEqual((await h.waitForCall(ctx.driver, 'POST', '/api/ledger/add')).body.description, '');
    });

    it('trims whitespace around the description', async function () {
      await openAdd();
      await h.fillLedgerForm(ctx.driver, validForm({ desc: '  Dinner split  ' }));
      await h.submitLedgerForm(ctx.driver);
      assert.strictEqual((await h.waitForCall(ctx.driver, 'POST', '/api/ledger/add')).body.description, 'Dinner split');
    });

    it('shows the description in the new record', async function () {
      await openAdd();
      await h.fillLedgerForm(ctx.driver, validForm({ desc: 'Concert tickets' }));
      await h.submitLedgerForm(ctx.driver);
      await waitListIncludes('Concert tickets');
    });

    it('shows "No description" in the new record when none was typed', async function () {
      await openAdd();
      await h.fillLedgerForm(ctx.driver, validForm());
      await h.submitLedgerForm(ctx.driver);
      await waitListIncludes('No description');
    });

    it('sends the chosen entry date', async function () {
      await openAdd();
      await h.fillLedgerForm(ctx.driver, validForm({ date: '2026-05-05' }));
      await h.submitLedgerForm(ctx.driver);
      assert.strictEqual((await h.waitForCall(ctx.driver, 'POST', '/api/ledger/add')).body.date, '2026-05-05');
    });

    it('sends the expected return date', async function () {
      await openAdd();
      await h.fillLedgerForm(ctx.driver, validForm({ returnDate: '2026-12-31' }));
      await h.submitLedgerForm(ctx.driver);
      assert.strictEqual((await h.waitForCall(ctx.driver, 'POST', '/api/ledger/add')).body.expected_return_date, '2026-12-31');
    });

    it('shows the expected return date in the new record', async function () {
      await openAdd();
      await h.fillLedgerForm(ctx.driver, validForm({ returnDate: '2026-12-31' }));
      await h.submitLedgerForm(ctx.driver);
      await waitListIncludes('Expected: 2026-12-31');
    });

    it('shows "Expected: N/A" when no return date was given', async function () {
      await openAdd();
      await h.fillLedgerForm(ctx.driver, validForm());
      await h.submitLedgerForm(ctx.driver);
      await waitListIncludes('Expected: N/A');
    });
  });

  // ------------------------------------------------------ after adding -----
  describe('State after a successful add', function () {
    const addOne = async () => {
      await openAdd();
      await h.fillLedgerForm(ctx.driver, validForm({ desc: 'to be cleared' }));
      await h.submitLedgerForm(ctx.driver);
      await h.waitForCall(ctx.driver, 'POST', '/api/ledger/add');
      await waitListIncludes('Zed');
    };

    it('switches to the records view', async function () {
      await addOne();
      assert.ok(await h.isDisplayed(ctx.driver, 'ledger-view'));
      assert.strictEqual(await h.isDisplayed(ctx.driver, 'ledger-add'), false);
    });

    it('clears the friend name', async function () {
      await addOne();
      assert.strictEqual(await h.value(ctx.driver, 'ledger-name'), '');
    });

    it('clears the amount', async function () {
      await addOne();
      assert.strictEqual(await h.value(ctx.driver, 'ledger-amount'), '');
    });

    it('clears the description', async function () {
      await addOne();
      assert.strictEqual(await h.value(ctx.driver, 'ledger-desc'), '');
    });

    it('sends exactly one add request', async function () {
      await addOne();
      assert.strictEqual((await addCalls()).length, 1);
    });

    it('shows no error toast', async function () {
      await addOne();
      await h.assertNoToast(ctx.driver, assert, 200);
    });
  });

  // ---------------------------------------------------- add: failures ------
  describe('Add failures', function () {
    const failWith = (o) => ({ overrides: { 'POST /api/ledger/add': o } });
    const submitValid = async () => {
      await h.fillLedgerForm(ctx.driver, validForm());
      await h.submitLedgerForm(ctx.driver);
    };

    it('shows the server-provided error detail', async function () {
      await openAdd(failWith({ status: 400, body: { detail: 'Amount too large' } }));
      await submitValid();
      await h.waitToast(ctx.driver, 'Amount too large');
    });

    it('falls back to a generic message when no detail is given', async function () {
      await openAdd(failWith({ status: 500, body: {} }));
      await submitValid();
      await h.waitToast(ctx.driver, 'Failed to add entry.');
    });

    it('reports a network failure', async function () {
      await openAdd(failWith({ networkError: true }));
      await submitValid();
      await h.waitToast(ctx.driver, 'Failed to add entry: Failed to fetch');
    });

    it('keeps the typed values after a failure', async function () {
      await openAdd(failWith({ status: 400, body: { detail: 'nope' } }));
      await submitValid();
      await h.waitToast(ctx.driver, 'nope');
      assert.strictEqual(await h.value(ctx.driver, 'ledger-name'), 'Zed');
      assert.strictEqual(await h.value(ctx.driver, 'ledger-amount'), '25');
    });

    it('stays on the add tab after a failure', async function () {
      await openAdd(failWith({ status: 400, body: { detail: 'nope' } }));
      await submitValid();
      await h.waitToast(ctx.driver, 'nope');
      assert.ok(await h.isDisplayed(ctx.driver, 'ledger-add'));
    });
  });

  // ---------------------------------------------------- record rendering ---
  describe('Record list', function () {
    it('shows the empty-state message when there are no records', async function () {
      await openView();
      assert.ok((await h.text(ctx.driver, 'ledger-list')).includes('No ledger entries yet. Add your first entry above.'));
    });

    it('shows zero totals when there are no records', async function () {
      await openView();
      assert.deepStrictEqual(await totals(), ['Total Owed to You$0.00', 'Total You Owe$0.00']);
    });

    it('renders one card per record', async function () {
      await openView({ ledger: LEDGER });
      await waitRecords(4);
    });

    it('lists the friends in the order returned', async function () {
      await openView({ ledger: LEDGER });
      await waitRecords(4);
      const recs = await records();
      ['Alice', 'Bob', 'Carol', 'Dave'].forEach((n, i) => assert.ok(recs[i].includes(n), `record ${i}: ${recs[i]}`));
    });

    it('formats amounts with two decimals', async function () {
      await openView({ ledger: LEDGER });
      await waitRecords(4);
      const recs = await records();
      assert.ok(recs[0].includes('$50.00'), recs[0]);
      assert.ok(recs[1].includes('$20.50'), recs[1]);
    });

    it('totals only pending "lent" records as owed to you', async function () {
      await openView({ ledger: LEDGER });
      await waitRecords(4);
      assert.strictEqual((await totals())[0], 'Total Owed to You$50.00');
    });

    it('totals only pending "borrowed" records as owed by you', async function () {
      await openView({ ledger: LEDGER });
      await waitRecords(4);
      assert.strictEqual((await totals())[1], 'Total You Owe$20.50');
    });

    it('shows a LENT badge for each lent record', async function () {
      await openView({ ledger: LEDGER });
      await waitRecords(4);
      assert.strictEqual(await countSpans('LENT'), 2);
    });

    it('shows a BORROWED badge for each borrowed record', async function () {
      await openView({ ledger: LEDGER });
      await waitRecords(4);
      assert.strictEqual(await countSpans('BORROWED'), 2);
    });

    it('shows a PENDING badge for each pending record', async function () {
      await openView({ ledger: LEDGER });
      await waitRecords(4);
      assert.strictEqual(await countSpans('PENDING'), 2);
    });

    it('shows a SETTLED badge for each settled record', async function () {
      await openView({ ledger: LEDGER });
      await waitRecords(4);
      assert.strictEqual(await countSpans('SETTLED'), 2);
    });

    it('offers "Mark Settled" only on pending records', async function () {
      await openView({ ledger: LEDGER });
      await waitRecords(4);
      assert.strictEqual(await countButtons('Mark Settled'), 2);
    });

    it('offers "Delete" on every record', async function () {
      await openView({ ledger: LEDGER });
      await waitRecords(4);
      assert.strictEqual(await countButtons('Delete'), 4);
    });

    it('shows "No description" for a record without a description', async function () {
      await openView({ ledger: LEDGER });
      await waitRecords(4);
      assert.ok((await records())[2].includes('No description'));
    });

    it('shows the expected return date when present', async function () {
      await openView({ ledger: LEDGER });
      await waitRecords(4);
      const alice = (await records())[0];
      assert.ok(alice.includes('2026-01-05') && alice.includes('Expected: 2026-02-05'), alice);
    });

    it('shows "N/A" for an empty or missing expected return date', async function () {
      await openView({ ledger: LEDGER });
      await waitRecords(4);
      const recs = await records();
      assert.ok(recs[1].includes('Expected: N/A'), recs[1]);
      assert.ok(recs[3].includes('Expected: N/A'), recs[3]);
    });

    it('renders a long list of twelve records', async function () {
      const many = Array.from({ length: 12 }, (_, i) => ({
        id: i + 1, friend_name: `Friend ${i + 1}`, amount: i + 1, type: i % 2 ? 'borrowed' : 'lent',
        description: `n${i + 1}`, date: '2026-02-01', expected_return_date: '', status: 'pending',
      }));
      await openView({ ledger: many });
      await waitRecords(12);
    });

    it('shows a loading placeholder while the request is pending', async function () {
      await load({ overrides: { 'GET /api/ledger/records': { hang: true } } });
      await h.clickNav(ctx.driver, 'ledger');
      await h.waitScreen(ctx.driver, 'ledger');
      await ctx.driver.wait(async () => (await h.text(ctx.driver, 'ledger-list')).includes('Loading...'), 5000);
    });

    it('reports a failure to load the records', async function () {
      await load({ overrides: { 'GET /api/ledger/records': { networkError: true } } });
      await h.clickNav(ctx.driver, 'ledger');
      await ctx.driver.wait(async () => (await h.text(ctx.driver, 'ledger-list')).includes('Failed to load records: Failed to fetch'), 5000);
    });

    it('still shows the records after leaving and returning', async function () {
      await openView({ ledger: LEDGER });
      await waitRecords(4);
      await h.gotoScreen(ctx.driver, 'tracker');
      await h.gotoScreen(ctx.driver, 'ledger');
      await waitRecords(4);
    });
  });

  // ------------------------------------------------- settle and delete -----
  describe('Settling and deleting', function () {
    it('sends PATCH for the right record when "Mark Settled" is clicked', async function () {
      await openView({ ledger: LEDGER });
      await waitRecords(4);
      await clickButton('Mark Settled', 0);
      const call = await h.waitForCall(ctx.driver, 'PATCH', '/api/ledger/settle/');
      assert.strictEqual(call.path, '/api/ledger/settle/1');
    });

    it('marks the record as SETTLED', async function () {
      await openView({ ledger: LEDGER });
      await waitRecords(4);
      await clickButton('Mark Settled', 0);
      await ctx.driver.wait(async () => (await countSpans('SETTLED')) === 3, 8000);
    });

    it('removes the "Mark Settled" button from the settled record', async function () {
      await openView({ ledger: LEDGER });
      await waitRecords(4);
      await clickButton('Mark Settled', 0);
      await ctx.driver.wait(async () => (await countButtons('Mark Settled')) === 1, 8000);
    });

    it('recalculates the totals after settling', async function () {
      await openView({ ledger: LEDGER });
      await waitRecords(4);
      await clickButton('Mark Settled', 0);
      await ctx.driver.wait(async () => (await totals())[0] === 'Total Owed to You$0.00', 8000);
    });

    it('can settle the borrowed record too', async function () {
      await openView({ ledger: LEDGER });
      await waitRecords(4);
      await clickButton('Mark Settled', 1);
      await ctx.driver.wait(async () => (await totals())[1] === 'Total You Owe$0.00', 8000);
    });

    it('sends DELETE for the right record', async function () {
      await openView({ ledger: LEDGER });
      await waitRecords(4);
      await clickButton('Delete', 1);
      const call = await h.waitForCall(ctx.driver, 'DELETE', '/api/ledger/delete/');
      assert.strictEqual(call.path, '/api/ledger/delete/2');
    });

    it('removes the deleted record from the list', async function () {
      await openView({ ledger: LEDGER });
      await waitRecords(4);
      await clickButton('Delete', 0);
      await waitRecords(3);
    });

    it('recalculates the totals after deleting a pending record', async function () {
      await openView({ ledger: LEDGER });
      await waitRecords(4);
      await clickButton('Delete', 0);
      await ctx.driver.wait(async () => (await totals())[0] === 'Total Owed to You$0.00', 8000);
    });

    it('shows the empty state after deleting every record', async function () {
      await openView({ ledger: [LEDGER[0]] });
      await waitRecords(1);
      await clickButton('Delete', 0);
      await waitListIncludes('No ledger entries yet');
    });
  });
});
