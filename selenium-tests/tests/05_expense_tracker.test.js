'use strict';
// Personal Finance Tracker: form, validation, list rendering, delete and AI analysis.
const assert = require('assert');
const h = require('../lib/helpers');

const REQUIRED_TOAST = 'Amount and Date are required';
const CATEGORY_NAMES = ['Food', 'Transport', 'Shopping', 'Entertainment', 'Health', 'Education', 'Other'];
const SEED = [
  { id: 1, amount: 12.5, category: 'Food 🍔', description: 'Team lunch', date: '2026-01-10' },
  { id: 2, amount: 40, category: 'Transport 🚗', description: 'Monthly pass', date: '2026-01-11' },
  { id: 3, amount: 0.333, category: 'Other 💼', description: '', date: '2026-01-12' },
];
const money = (n) => `$${Number(n).toFixed(2)}`;
const sum = (rows) => rows.reduce((t, r) => t + r.amount, 0);

h.suite('Expense Tracker', (ctx) => {
  const load = (cfg) => h.open(ctx.driver, cfg);
  const openTracker = async (cfg) => { await load(cfg); await h.gotoScreen(ctx.driver, 'tracker'); };
  const cardCount = () => h.countCss(ctx.driver, '#expense-list .list-card');
  const waitCards = (n) => ctx.driver.wait(async () => (await cardCount()) === n, 8000, `expected ${n} expense cards`);
  const clickAdd = () => h.byId(ctx.driver, 'add-expense-btn').then((e) => e.click());
  const addCalls = () => h.callsTo(ctx.driver, 'POST', '/api/personal/add-expense');
  const categoryValues = () => h.optionValues(ctx.driver, 'expense-category');

  // ------------------------------------------------------------- form -----
  describe('Form fields', function () {
    ['expense-amount', 'expense-category', 'expense-desc', 'expense-date', 'add-expense-btn'].forEach((id) => {
      it(`shows #${id}`, async function () {
        await openTracker();
        assert.ok(await h.isDisplayed(ctx.driver, id));
      });
    });

    it('uses a numeric input for the amount', async function () {
      await openTracker();
      assert.strictEqual(await h.attr(ctx.driver, 'expense-amount', 'type'), 'number');
    });

    it('uses a date input for the date', async function () {
      await openTracker();
      assert.strictEqual(await h.attr(ctx.driver, 'expense-date', 'type'), 'date');
    });

    it('shows the amount placeholder', async function () {
      await openTracker();
      assert.strictEqual(await h.attr(ctx.driver, 'expense-amount', 'placeholder'), 'e.g. 15.50');
    });

    it('shows the description placeholder', async function () {
      await openTracker();
      assert.strictEqual(await h.attr(ctx.driver, 'expense-desc', 'placeholder'), 'e.g. Uber to work');
    });

    it('defaults the date to today', async function () {
      await openTracker();
      assert.strictEqual(await h.value(ctx.driver, 'expense-date'), await h.todayISO(ctx.driver));
    });

    it('starts with empty amount and description fields', async function () {
      await openTracker();
      assert.strictEqual(await h.value(ctx.driver, 'expense-amount'), '');
      assert.strictEqual(await h.value(ctx.driver, 'expense-desc'), '');
    });

    it('offers seven categories', async function () {
      await openTracker();
      assert.strictEqual((await categoryValues()).length, 7);
    });

    CATEGORY_NAMES.forEach((name, i) => {
      it(`lists the "${name}" category at position ${i + 1}`, async function () {
        await openTracker();
        const texts = await h.optionTexts(ctx.driver, 'expense-category');
        assert.ok(texts[i].startsWith(name), `option ${i + 1} was "${texts[i]}"`);
      });
    });

    it('selects the first category by default', async function () {
      await openTracker();
      const vals = await categoryValues();
      assert.strictEqual(await h.value(ctx.driver, 'expense-category'), vals[0]);
    });

    it('labels the add button "Add Expense"', async function () {
      await openTracker();
      assert.strictEqual(await h.text(ctx.driver, 'add-expense-btn'), 'Add Expense');
    });

    it('shows the "Total Spent This Month" summary', async function () {
      await openTracker();
      assert.ok((await h.text(ctx.driver, 'screen-tracker')).includes('Total Spent This Month'));
    });
  });

  // -------------------------------------------------------- validation -----
  describe('Validation', function () {
    it('requires an amount', async function () {
      await openTracker();
      await clickAdd();
      await h.waitToast(ctx.driver, REQUIRED_TOAST);
    });

    it('requires a date', async function () {
      await openTracker();
      await h.typeInto(ctx.driver, 'expense-amount', '10');
      await h.setValue(ctx.driver, 'expense-date', '');
      await clickAdd();
      await h.waitToast(ctx.driver, REQUIRED_TOAST);
    });

    it('requires both amount and date', async function () {
      await openTracker();
      await h.setValue(ctx.driver, 'expense-date', '');
      await clickAdd();
      await h.waitToast(ctx.driver, REQUIRED_TOAST);
    });

    ['abc', '$$$', '#!@'].forEach((junk) => {
      it(`treats non-numeric input "${junk}" as a missing amount`, async function () {
        await openTracker();
        await h.typeInto(ctx.driver, 'expense-amount', junk);
        await clickAdd();
        await h.waitToast(ctx.driver, REQUIRED_TOAST);
      });
    });

    it('sends no request when validation fails', async function () {
      await openTracker();
      await clickAdd();
      await h.waitToast(ctx.driver, REQUIRED_TOAST);
      assert.strictEqual((await addCalls()).length, 0);
    });

    it('does not require a description', async function () {
      await openTracker();
      await h.addExpenseViaUi(ctx.driver, { amount: '9.99' });
      await waitCards(1);
      assert.strictEqual((await addCalls())[0].body.description, '');
    });

    it('shows "No description" in the list when none was entered', async function () {
      await openTracker();
      await h.addExpenseViaUi(ctx.driver, { amount: '9.99' });
      await waitCards(1);
      const sub = (await h.textsCss(ctx.driver, '#expense-list .list-card-subtitle'))[0];
      assert.ok(sub.includes('No description'), sub);
    });
  });

  // ------------------------------------------------------- adding amounts ---
  describe('Adding expenses - amounts', function () {
    ['0.01', '1', '5', '15.5', '99.99', '100', '250.75', '1000', '12345.67'].forEach((amt) => {
      it(`records an expense of ${amt}`, async function () {
        await openTracker();
        const first = (await categoryValues())[0];
        await h.addExpenseViaUi(ctx.driver, { amount: amt, desc: 'amount test' });
        await waitCards(1);
        const body = (await addCalls())[0].body;
        assert.strictEqual(body.amount, parseFloat(amt));
        assert.strictEqual(body.category, first);
        const title = (await h.textsCss(ctx.driver, '#expense-list .list-card-title'))[0];
        assert.strictEqual(title, `${first} - ${money(amt)}`);
        assert.strictEqual(await h.text(ctx.driver, 'total-spent'), money(amt));
      });
    });
  });

  // ---------------------------------------------------- adding categories ---
  describe('Adding expenses - categories', function () {
    CATEGORY_NAMES.forEach((name, i) => {
      it(`records a "${name}" expense`, async function () {
        await openTracker();
        const vals = await categoryValues();
        await h.addExpenseViaUi(ctx.driver, { categoryIndex: i, amount: '10' });
        await waitCards(1);
        assert.strictEqual((await addCalls())[0].body.category, vals[i]);
        const title = (await h.textsCss(ctx.driver, '#expense-list .list-card-title'))[0];
        assert.ok(title.startsWith(name), title);
      });
    });
  });

  // -------------------------------------------------- adding descriptions ---
  describe('Adding expenses - descriptions', function () {
    [
      'Uber to work', 'x', 'Lunch & coffee', 'Émile café', '日本語のメモ',
      'a'.repeat(100), 'with "quotes"', "it's mine",
    ].forEach((desc) => {
      it(`stores the description "${desc.length > 24 ? desc.slice(0, 20) + '...' : desc}"`, async function () {
        await openTracker();
        await h.addExpenseViaUi(ctx.driver, { amount: '3', desc });
        await waitCards(1);
        assert.strictEqual((await addCalls())[0].body.description, desc);
        const sub = (await h.textsCss(ctx.driver, '#expense-list .list-card-subtitle'))[0];
        assert.ok(sub.includes(desc), sub);
      });
    });

    it('stores a description containing an emoji', async function () {
      await openTracker();
      await h.typeInto(ctx.driver, 'expense-amount', '3');
      await h.setValue(ctx.driver, 'expense-desc', 'Pizza 😀 night');
      await clickAdd();
      await waitCards(1);
      assert.strictEqual((await addCalls())[0].body.description, 'Pizza 😀 night');
    });
  });

  // ----------------------------------------------------------- dates -------
  describe('Adding expenses - dates', function () {
    ['2026-01-01', '2025-12-31', '2024-02-29', '2026-06-15'].forEach((date) => {
      it(`stores the date ${date}`, async function () {
        await openTracker();
        await h.addExpenseViaUi(ctx.driver, { amount: '4', date });
        await waitCards(1);
        assert.strictEqual((await addCalls())[0].body.date, date);
        const sub = (await h.textsCss(ctx.driver, '#expense-list .list-card-subtitle'))[0];
        assert.ok(sub.startsWith(date), sub);
      });
    });
  });

  // ------------------------------------------------------ after adding -----
  describe('State after adding', function () {
    it('clears the amount field', async function () {
      await openTracker();
      await h.addExpenseViaUi(ctx.driver, { amount: '8', desc: 'clear me' });
      await waitCards(1);
      assert.strictEqual(await h.value(ctx.driver, 'expense-amount'), '');
    });

    it('clears the description field', async function () {
      await openTracker();
      await h.addExpenseViaUi(ctx.driver, { amount: '8', desc: 'clear me' });
      await waitCards(1);
      assert.strictEqual(await h.value(ctx.driver, 'expense-desc'), '');
    });

    it('keeps the chosen date', async function () {
      await openTracker();
      await h.addExpenseViaUi(ctx.driver, { amount: '8', date: '2026-03-03' });
      await waitCards(1);
      assert.strictEqual(await h.value(ctx.driver, 'expense-date'), '2026-03-03');
    });

    it('keeps the chosen category', async function () {
      await openTracker();
      const vals = await categoryValues();
      await h.addExpenseViaUi(ctx.driver, { categoryIndex: 3, amount: '8' });
      await waitCards(1);
      assert.strictEqual(await h.value(ctx.driver, 'expense-category'), vals[3]);
    });

    it('shows no error toast after a successful add', async function () {
      await openTracker();
      await h.addExpenseViaUi(ctx.driver, { amount: '8' });
      await waitCards(1);
      await h.assertNoToast(ctx.driver, assert, 200);
    });

    it('accumulates several expenses and totals them', async function () {
      await openTracker();
      for (const [i, amt] of ['10.10', '20.20', '30.30'].entries()) {
        await h.addExpenseViaUi(ctx.driver, { amount: amt });
        await waitCards(i + 1);
      }
      assert.strictEqual(await h.text(ctx.driver, 'total-spent'), money(10.1 + 20.2 + 30.3));
    });
  });

  // ------------------------------------------------------- list render -----
  describe('Expense list', function () {
    it('shows a $0.00 total and no cards when there are no expenses', async function () {
      await openTracker();
      assert.strictEqual(await cardCount(), 0);
      assert.strictEqual(await h.text(ctx.driver, 'total-spent'), '$0.00');
    });

    it('renders one card per stored expense', async function () {
      await openTracker({ expenses: SEED });
      await waitCards(3);
    });

    it('formats each card title as "category - $amount"', async function () {
      await openTracker({ expenses: SEED });
      await waitCards(3);
      const titles = await h.textsCss(ctx.driver, '#expense-list .list-card-title');
      assert.deepStrictEqual(titles, SEED.map((e) => `${e.category} - ${money(e.amount)}`));
    });

    it('formats each subtitle as "date | description"', async function () {
      await openTracker({ expenses: SEED });
      await waitCards(3);
      const subs = await h.textsCss(ctx.driver, '#expense-list .list-card-subtitle');
      assert.strictEqual(subs[0], '2026-01-10 | Team lunch');
      assert.strictEqual(subs[1], '2026-01-11 | Monthly pass');
    });

    it('falls back to "No description" for empty descriptions', async function () {
      await openTracker({ expenses: SEED });
      await waitCards(3);
      const subs = await h.textsCss(ctx.driver, '#expense-list .list-card-subtitle');
      assert.strictEqual(subs[2], '2026-01-12 | No description');
    });

    it('shows the summed total', async function () {
      await openTracker({ expenses: SEED });
      await waitCards(3);
      assert.strictEqual(await h.text(ctx.driver, 'total-spent'), money(sum(SEED)));
    });

    it('always renders two decimal places', async function () {
      await openTracker({ expenses: SEED });
      await waitCards(3);
      const titles = await h.textsCss(ctx.driver, '#expense-list .list-card-title');
      assert.ok(titles[1].endsWith('$40.00'), titles[1]);
      assert.ok(titles[2].endsWith('$0.33'), titles[2]);
    });

    it('keeps the order returned by the server', async function () {
      await openTracker({ expenses: SEED });
      await waitCards(3);
      const titles = await h.textsCss(ctx.driver, '#expense-list .list-card-title');
      assert.ok(titles[0].startsWith('Food') && titles[1].startsWith('Transport') && titles[2].startsWith('Other'));
    });

    it('shows a Delete button on every card', async function () {
      await openTracker({ expenses: SEED });
      await waitCards(3);
      assert.strictEqual(await h.countCss(ctx.driver, '#expense-list .list-card .remove-btn'), 3);
    });

    it('renders a long list of twelve expenses', async function () {
      const many = Array.from({ length: 12 }, (_, i) => ({
        id: i + 1, amount: i + 1, category: 'Food 🍔', description: `item ${i + 1}`, date: '2026-02-01',
      }));
      await openTracker({ expenses: many });
      await waitCards(12);
      assert.strictEqual(await h.text(ctx.driver, 'total-spent'), money(sum(many)));
    });
  });

  // ------------------------------------------------------------ delete ----
  describe('Deleting expenses', function () {
    const deleteFirst = () => ctx.driver.findElement(h.By.css('#expense-list .list-card .remove-btn')).click();

    it('sends DELETE for the right expense id', async function () {
      await openTracker({ expenses: SEED });
      await waitCards(3);
      await deleteFirst();
      const call = await h.waitForCall(ctx.driver, 'DELETE', '/api/personal/expense/');
      assert.strictEqual(call.path, '/api/personal/expense/1');
    });

    it('removes the card from the list', async function () {
      await openTracker({ expenses: SEED });
      await waitCards(3);
      await deleteFirst();
      await waitCards(2);
    });

    it('updates the total after deletion', async function () {
      await openTracker({ expenses: SEED });
      await waitCards(3);
      await deleteFirst();
      await waitCards(2);
      assert.strictEqual(await h.text(ctx.driver, 'total-spent'), money(sum(SEED.slice(1))));
    });

    it('returns to a $0.00 total after deleting the last expense', async function () {
      await openTracker({ expenses: [SEED[0]] });
      await waitCards(1);
      await deleteFirst();
      await waitCards(0);
      assert.strictEqual(await h.text(ctx.driver, 'total-spent'), '$0.00');
    });

    it('deletes every expense one by one', async function () {
      await openTracker({ expenses: SEED });
      await waitCards(3);
      for (let left = 2; left >= 0; left--) {
        await deleteFirst();
        await waitCards(left);
      }
      assert.strictEqual(await cardCount(), 0);
    });

    it('reports a network failure while deleting', async function () {
      await openTracker({ expenses: SEED, overrides: { 'DELETE /api/personal/expense/*': { networkError: true } } });
      await waitCards(3);
      await deleteFirst();
      await h.waitToast(ctx.driver, 'Failed to delete expense');
    });
  });

  // ----------------------------------------------------------- errors -----
  describe('Request failures', function () {
    it('reports a failure to load expenses', async function () {
      await load({ overrides: { 'GET /api/personal/expenses': { networkError: true } } });
      await h.clickNav(ctx.driver, 'tracker');
      await h.waitToast(ctx.driver, 'Failed to load expenses');
    });

    it('reports a failure to add an expense', async function () {
      await openTracker({ overrides: { 'POST /api/personal/add-expense': { networkError: true } } });
      await h.addExpenseViaUi(ctx.driver, { amount: '15' });
      await h.waitToast(ctx.driver, 'Failed to add expense');
    });

    it('keeps the typed amount when adding fails', async function () {
      await openTracker({ overrides: { 'POST /api/personal/add-expense': { networkError: true } } });
      await h.addExpenseViaUi(ctx.driver, { amount: '15' });
      await h.waitToast(ctx.driver, 'Failed to add expense');
      assert.strictEqual(await h.value(ctx.driver, 'expense-amount'), '15');
    });
  });

  // ------------------------------------------------------ AI analysis -----
  describe('AI analysis', function () {
    const clickAnalysis = () => h.byId(ctx.driver, 'get-analysis-btn').then((e) => e.click());

    it('labels the button "Get AI Analysis"', async function () {
      await openTracker();
      assert.strictEqual(await h.text(ctx.driver, 'get-analysis-btn'), 'Get AI Analysis');
    });

    it('hides the analysis card initially', async function () {
      await openTracker();
      assert.ok(await h.isHiddenClass(ctx.driver, 'analysis-result'));
    });

    it('requests GET /api/personal/analyze', async function () {
      await openTracker();
      await clickAnalysis();
      const call = await h.waitForCall(ctx.driver, 'GET', '/api/personal/analyze');
      assert.strictEqual(call.path, '/api/personal/analyze');
    });

    it('shows the analysis text', async function () {
      await openTracker({ analysis: 'You spent most on food this month.' });
      await clickAnalysis();
      await ctx.driver.wait(async () => !(await h.isHiddenClass(ctx.driver, 'analysis-result')), 8000);
      assert.strictEqual(await h.text(ctx.driver, 'analysis-text'), 'You spent most on food this month.');
    });

    it('reveals the analysis card', async function () {
      await openTracker();
      await clickAnalysis();
      await ctx.driver.wait(async () => !(await h.isHiddenClass(ctx.driver, 'analysis-result')), 8000);
      assert.ok(await h.isDisplayed(ctx.driver, 'analysis-result'));
    });

    it('restores the button label after the analysis loads', async function () {
      await openTracker();
      await clickAnalysis();
      await ctx.driver.wait(async () => !(await h.isHiddenClass(ctx.driver, 'analysis-result')), 8000);
      await ctx.driver.wait(async () => (await h.text(ctx.driver, 'get-analysis-btn')) === 'Get AI Analysis', 5000);
    });

    it('shows "Analyzing..." while the request is pending', async function () {
      await openTracker({ overrides: { 'GET /api/personal/analyze': { hang: true } } });
      await clickAnalysis();
      await ctx.driver.wait(async () => (await h.text(ctx.driver, 'get-analysis-btn')) === 'Analyzing...', 5000);
    });

    it('disables the button while the request is pending', async function () {
      await openTracker({ overrides: { 'GET /api/personal/analyze': { hang: true } } });
      await clickAnalysis();
      await ctx.driver.wait(async () => (await h.attr(ctx.driver, 'get-analysis-btn', 'disabled')) !== null, 5000);
    });

    it('keeps the analysis card hidden while pending', async function () {
      await openTracker({ overrides: { 'GET /api/personal/analyze': { hang: true } } });
      await clickAnalysis();
      await ctx.driver.sleep(400);
      assert.ok(await h.isHiddenClass(ctx.driver, 'analysis-result'));
    });

    it('preserves line breaks in a multi-line analysis', async function () {
      await openTracker({ analysis: 'Line one\nLine two\nLine three' });
      await clickAnalysis();
      await ctx.driver.wait(async () => !(await h.isHiddenClass(ctx.driver, 'analysis-result')), 8000);
      assert.strictEqual(await h.text(ctx.driver, 'analysis-text'), 'Line one\nLine two\nLine three');
    });

    it('displays a long analysis in full', async function () {
      const long = 'Spending insight. '.repeat(60).trim();
      await openTracker({ analysis: long });
      await clickAnalysis();
      await ctx.driver.wait(async () => !(await h.isHiddenClass(ctx.driver, 'analysis-result')), 8000);
      assert.strictEqual(await h.text(ctx.driver, 'analysis-text'), long);
    });

    it('reports a failure to load the analysis', async function () {
      await openTracker({ overrides: { 'GET /api/personal/analyze': { networkError: true } } });
      await clickAnalysis();
      await h.waitToast(ctx.driver, 'Failed to load analysis');
    });

    it('re-enables the button after a failure', async function () {
      await openTracker({ overrides: { 'GET /api/personal/analyze': { networkError: true } } });
      await clickAnalysis();
      await h.waitToast(ctx.driver, 'Failed to load analysis');
      await ctx.driver.wait(async () => (await h.attr(ctx.driver, 'get-analysis-btn', 'disabled')) === null, 5000);
      assert.strictEqual(await h.text(ctx.driver, 'get-analysis-btn'), 'Get AI Analysis');
    });
  });
});
