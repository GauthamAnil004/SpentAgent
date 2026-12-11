'use strict';
// XAI Reasoning panel: verdict, confidence, policy citation and step trace.
const assert = require('assert');
const h = require('../lib/helpers');

const STEP = (n, obs, con) => ({ step_number: n, observation: obs, conclusion: con });
const BASE_XAI = {
  status: 'approved',
  confidence_score: 0.92,
  policy_citation: 'Section 4.2: Meals under $50 are reimbursable.',
  reasoning_steps: [STEP(1, 'Amount is $12.50', 'Within meal limit'), STEP(2, 'Merchant is a cafe', 'Eligible category')],
  reasoning: 'The receipt complies with the meal policy.',
};
const xai = (over = {}) => ({ xai: Object.assign({}, BASE_XAI, over) });

h.suite('XAI Reasoning Panel', (ctx) => {
  const load = (cfg) => h.open(ctx.driver, cfg);
  const openReasoning = async (cfg) => {
    await load(cfg);
    await h.goToReasoning(ctx.driver);
    await h.waitReasoningLoaded(ctx.driver);
  };

  describe('Verdict', function () {
    // The API only returns "approved" or "flagged" (D-11); any other verdict is
    // shown as "flagged" (needs human review) so the UI has no unreachable states.
    [
      ['approved', 'approved'],
      ['flagged', 'flagged'],
      ['rejected', 'flagged'],
    ].forEach(([status, shown]) => {
      it(`shows the "${status}" verdict as a "${shown}" badge`, async function () {
        await openReasoning(xai({ status }));
        assert.strictEqual(await h.text(ctx.driver, 'xai-badge'), shown);
        assert.ok(await h.hasClass(ctx.driver, 'xai-badge', shown));
        assert.ok(await h.hasClass(ctx.driver, 'xai-badge', 'large'));
      });
    });

    it('lower-cases an upper-case verdict', async function () {
      await openReasoning(xai({ status: 'FLAGGED' }));
      assert.strictEqual(await h.text(ctx.driver, 'xai-badge'), 'flagged');
    });
  });

  describe('Confidence', function () {
    [
      [0.923, '92%'], [0.5, '50%'], [1, '100%'], [0, '0%'],
      [0.999, '100%'], [0.874, '87%'], [0.126, '13%'],
    ].forEach(([score, label]) => {
      it(`rounds a confidence of ${score} to ${label}`, async function () {
        await openReasoning(xai({ confidence_score: score }));
        assert.strictEqual(await h.text(ctx.driver, 'xai-confidence-val'), label);
      });
    });

    [[0.92, '92%'], [0.5, '50%'], [1, '100%']].forEach(([score, width]) => {
      it(`animates the confidence bar to ${width}`, async function () {
        await openReasoning(xai({ confidence_score: score }));
        await ctx.driver.wait(async () => (await ctx.driver.executeScript(
          "return document.getElementById('xai-confidence-bar').style.width;")) === width, 4000,
        `bar width never reached ${width}`);
      });
    });
  });

  describe('Policy citation', function () {
    it('shows the cited policy text', async function () {
      await openReasoning(xai());
      assert.strictEqual(await h.text(ctx.driver, 'xai-policy'), BASE_XAI.policy_citation);
    });

    it('falls back when the citation is missing', async function () {
      await openReasoning(xai({ policy_citation: undefined }));
      assert.strictEqual(await h.text(ctx.driver, 'xai-policy'), 'No specific policy cited.');
    });

    it('falls back when the citation is empty', async function () {
      await openReasoning(xai({ policy_citation: '' }));
      assert.strictEqual(await h.text(ctx.driver, 'xai-policy'), 'No specific policy cited.');
    });
  });

  describe('Reasoning steps', function () {
    [1, 2, 4, 6].forEach((n) => {
      it(`renders ${n} step card${n === 1 ? '' : 's'}`, async function () {
        const steps = Array.from({ length: n }, (_, i) => STEP(i + 1, `obs ${i + 1}`, `con ${i + 1}`));
        await openReasoning(xai({ reasoning_steps: steps }));
        assert.strictEqual(await h.countCss(ctx.driver, '#xai-steps-container .step-card'), n);
      });
    });

    it('numbers each step header', async function () {
      await openReasoning(xai());
      const headers = await h.textsCss(ctx.driver, '#xai-steps-container .step-header');
      assert.deepStrictEqual(headers, ['Step 1', 'Step 2']);
    });

    it('shows each observation', async function () {
      await openReasoning(xai());
      const obs = await h.textsCss(ctx.driver, '#xai-steps-container .step-obs');
      assert.deepStrictEqual(obs, ['Observation: Amount is $12.50', 'Observation: Merchant is a cafe']);
    });

    it('shows each conclusion', async function () {
      await openReasoning(xai());
      const con = await h.textsCss(ctx.driver, '#xai-steps-container .step-con');
      assert.deepStrictEqual(con, ['Conclusion: Within meal limit', 'Conclusion: Eligible category']);
    });

    it('shows a placeholder when the step list is empty', async function () {
      await openReasoning(xai({ reasoning_steps: [] }));
      assert.strictEqual(await h.text(ctx.driver, 'xai-steps-container'), 'No step-by-step trace available.');
    });

    it('shows a placeholder when the step list is missing', async function () {
      await openReasoning(xai({ reasoning_steps: undefined }));
      assert.strictEqual(await h.text(ctx.driver, 'xai-steps-container'), 'No step-by-step trace available.');
    });
  });

  describe('Overall explanation', function () {
    it('shows the full reasoning text', async function () {
      await openReasoning(xai());
      assert.strictEqual(await h.text(ctx.driver, 'xai-full-text'), BASE_XAI.reasoning);
    });

    it('falls back when the explanation is missing', async function () {
      await openReasoning(xai({ reasoning: undefined }));
      assert.strictEqual(await h.text(ctx.driver, 'xai-full-text'), 'No overall explanation provided.');
    });
  });

  describe('Panel structure', function () {
    it('has the three section headings', async function () {
      await openReasoning(xai());
      const heads = await h.textsCss(ctx.driver, '#screen-reasoning h3');
      assert.ok(heads.includes('Policy Citation'), heads.join('|'));
      assert.ok(heads.includes('Step-by-Step Reasoning'), heads.join('|'));
      assert.ok(heads.includes('Overall Explanation'), heads.join('|'));
    });

    it('labels the verdict and confidence blocks', async function () {
      await openReasoning(xai());
      const labels = (await h.textsCss(ctx.driver, '#screen-reasoning .reasoning-summary .label')).join('|');
      assert.ok(labels.includes('Verdict'), labels);
      assert.ok(labels.includes('Confidence'), labels);
    });
  });

  describe('Loading and errors', function () {
    it('shows the loading skeleton while the trace is pending', async function () {
      await load({ overrides: { 'GET /api/get-xai-reasoning/*': { hang: true } } });
      await h.goToReasoning(ctx.driver);
      assert.ok(await h.isDisplayed(ctx.driver, 'reasoning-loading'));
    });

    it('hides the content while the trace is pending', async function () {
      await load({ overrides: { 'GET /api/get-xai-reasoning/*': { hang: true } } });
      await h.goToReasoning(ctx.driver);
      assert.ok(await h.isHiddenClass(ctx.driver, 'reasoning-content'));
    });

    it('shows the detail returned by a 404', async function () {
      await load({ overrides: { 'GET /api/get-xai-reasoning/*': { status: 404, body: { detail: 'Transaction not found' } } } });
      await h.goToReasoning(ctx.driver);
      await h.waitToast(ctx.driver, 'Could not load reasoning: Transaction not found');
    });

    it('falls back to the status code on a non-JSON error', async function () {
      await load({ overrides: { 'GET /api/get-xai-reasoning/*': { status: 500, raw: 'oops' } } });
      await h.goToReasoning(ctx.driver);
      await h.waitToast(ctx.driver, 'Could not load reasoning: Failed to fetch trace (500)');
    });

    it('reports a network failure', async function () {
      await load({ overrides: { 'GET /api/get-xai-reasoning/*': { networkError: true } } });
      await h.goToReasoning(ctx.driver);
      await h.waitToast(ctx.driver, 'Could not load reasoning: Failed to fetch');
    });

    it('hides the loading skeleton after an error', async function () {
      await load({ overrides: { 'GET /api/get-xai-reasoning/*': { status: 500, body: {} } } });
      await h.goToReasoning(ctx.driver);
      await h.waitToast(ctx.driver, 'Could not load reasoning');
      assert.ok(await h.isHiddenClass(ctx.driver, 'reasoning-loading'));
    });

    it('keeps the content hidden after an error', async function () {
      await load({ overrides: { 'GET /api/get-xai-reasoning/*': { status: 500, body: {} } } });
      await h.goToReasoning(ctx.driver);
      await h.waitToast(ctx.driver, 'Could not load reasoning');
      assert.ok(await h.isHiddenClass(ctx.driver, 'reasoning-content'));
    });
  });

  describe('Navigating away', function () {
    it('returns to the scanner with the Back button', async function () {
      await openReasoning();
      await ctx.driver.findElement(h.By.css('#screen-reasoning .back-btn')).click();
      await h.waitScreen(ctx.driver, 'scanner');
    });

    it('keeps the earlier audit result on the scanner after going back', async function () {
      await openReasoning();
      await ctx.driver.findElement(h.By.css('#screen-reasoning .back-btn')).click();
      await h.waitScreen(ctx.driver, 'scanner');
      assert.ok(await h.isDisplayed(ctx.driver, 'result-card'));
    });

    it('re-activates the Scanner nav button after going back', async function () {
      await openReasoning();
      await ctx.driver.findElement(h.By.css('#screen-reasoning .back-btn')).click();
      await h.waitScreen(ctx.driver, 'scanner');
      assert.deepStrictEqual(await h.activeNavs(ctx.driver), ['nav-scanner']);
    });

    it('leaves no nav button highlighted while the panel is open', async function () {
      await openReasoning();
      assert.deepStrictEqual(await h.activeNavs(ctx.driver), []);
    });

    it('can jump straight to the Tracker from the panel', async function () {
      await openReasoning();
      await h.gotoScreen(ctx.driver, 'tracker');
      assert.deepStrictEqual(await h.activeScreens(ctx.driver), ['screen-tracker']);
    });
  });
});
