'use strict';
// Receipt Scanner screen: upload, validation, submission and result display.
const assert = require('assert');
const h = require('../lib/helpers');

const IMAGE_EXTENSIONS = ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp'];
const NON_IMAGE_EXTENSIONS = ['txt', 'csv', 'json', 'html', 'js', 'md', 'pdf', 'docx'];
const INVALID_RECEIPT_TOAST = 'Please select a valid image file for the receipt.';

h.suite('Receipt Scanner', (ctx) => {
  const load = (cfg) => h.open(ctx.driver, cfg);
  const fileState = async () => ({
    disabled: await h.attr(ctx.driver, 'submit-receipt-btn', 'disabled'),
    previewHidden: await h.isHiddenClass(ctx.driver, 'receipt-preview-container'),
    contentHidden: await h.isHiddenClass(ctx.driver, 'receipt-upload-content'),
    name: await h.text(ctx.driver, 'receipt-filename'),
  });

  // ---------------------------------------------------------- initial UI ---
  describe('Initial state', function () {
    it('shows the upload area', async function () {
      await load();
      assert.ok(await h.isDisplayed(ctx.driver, 'receipt-upload-area'));
    });

    it('shows the drag-and-drop prompt', async function () {
      await load();
      const t = await h.text(ctx.driver, 'receipt-upload-content');
      assert.ok(t.includes('Drag & drop a receipt image here'), t);
    });

    it('offers "click to browse" in the prompt', async function () {
      await load();
      const t = await h.text(ctx.driver, 'receipt-upload-content');
      assert.ok(t.includes('click to browse'), t);
    });

    it('restricts the file picker to images', async function () {
      await load();
      assert.strictEqual(await h.attr(ctx.driver, 'receipt-input', 'accept'), 'image/*');
    });

    it('disables the submit button until a file is chosen', async function () {
      await load();
      assert.ok(await h.attr(ctx.driver, 'submit-receipt-btn', 'disabled') !== null);
    });

    it('labels the submit button "Submit for Audit"', async function () {
      await load();
      assert.strictEqual(await h.text(ctx.driver, 'submit-receipt-btn'), 'Submit for Audit');
    });

    it('hides the file preview', async function () {
      await load();
      assert.ok(await h.isHiddenClass(ctx.driver, 'receipt-preview-container'));
    });

    it('hides the loading skeleton', async function () {
      await load();
      assert.ok(await h.isHiddenClass(ctx.driver, 'scanner-loading'));
    });

    it('labels the reasoning button "View Reasoning"', async function () {
      await load();
      assert.strictEqual(await h.text(ctx.driver, 'view-reasoning-btn'), 'View Reasoning');
    });
  });

  // --------------------------------------------------- choosing a file -----
  describe('Choosing an image', function () {
    IMAGE_EXTENSIONS.forEach((ext) => {
      it(`accepts a .${ext} image and enables submission`, async function () {
        await load();
        await h.attachFile(ctx.driver, 'receipt-input', h.makeImage(`receipt.${ext}`));
        await ctx.driver.wait(async () => (await fileState()).disabled === null, 5000);
        const s = await fileState();
        assert.strictEqual(s.disabled, null, 'submit should be enabled');
        assert.strictEqual(s.previewHidden, false, 'preview should be visible');
        assert.strictEqual(s.contentHidden, true, 'upload prompt should be hidden');
        assert.strictEqual(s.name, `receipt.${ext}`);
        await h.assertNoToast(ctx.driver, assert, 200);
      });
    });

    [
      'my receipt.png',
      'receipt.final.v2.png',
      'ÉCOLE_reçu.png',
      '日本語レシート.png',
      `${'a'.repeat(80)}.png`,
    ].forEach((name) => {
      it(`shows the file name "${name.length > 30 ? name.slice(0, 12) + '...' : name}"`, async function () {
        await load();
        await h.attachFile(ctx.driver, 'receipt-input', h.makeImage(name));
        await ctx.driver.wait(async () => (await h.text(ctx.driver, 'receipt-filename')) === name, 5000);
        assert.strictEqual(await h.text(ctx.driver, 'receipt-filename'), name);
      });
    });

    it('replaces the preview when a second image is chosen', async function () {
      await load();
      await h.attachFile(ctx.driver, 'receipt-input', h.makeImage('first.png'));
      await ctx.driver.wait(async () => (await h.text(ctx.driver, 'receipt-filename')) === 'first.png', 5000);
      await h.attachFile(ctx.driver, 'receipt-input', h.makeImage('second.png'));
      await ctx.driver.wait(async () => (await h.text(ctx.driver, 'receipt-filename')) === 'second.png', 5000);
    });
  });

  // ------------------------------------------------ rejecting non-images ---
  describe('Rejecting non-image files', function () {
    NON_IMAGE_EXTENSIONS.forEach((ext) => {
      it(`rejects a .${ext} file with an error toast`, async function () {
        await load();
        await h.attachFile(ctx.driver, 'receipt-input', h.makeText(`notes.${ext}`));
        await h.waitToast(ctx.driver, INVALID_RECEIPT_TOAST);
        const s = await fileState();
        assert.notStrictEqual(s.disabled, null, 'submit must stay disabled');
        assert.strictEqual(s.previewHidden, true, 'preview must stay hidden');
      });
    });
  });

  // ---------------------------------------------------- removing a file ----
  describe('Removing the chosen file', function () {
    async function chooseThenRemove() {
      await load();
      await h.attachFile(ctx.driver, 'receipt-input', h.makeImage('remove-me.png'));
      await ctx.driver.wait(async () => (await fileState()).disabled === null, 5000);
      await ctx.driver.findElement(h.By.css('#receipt-preview-container .remove-btn')).click();
    }

    it('disables the submit button again', async function () {
      await chooseThenRemove();
      await ctx.driver.wait(async () => (await fileState()).disabled !== null, 5000);
    });

    it('hides the preview again', async function () {
      await chooseThenRemove();
      await ctx.driver.wait(async () => (await fileState()).previewHidden === true, 5000);
    });

    it('shows the upload prompt again', async function () {
      await chooseThenRemove();
      await ctx.driver.wait(async () => (await fileState()).contentHidden === false, 5000);
    });

    it('clears the underlying file input', async function () {
      await chooseThenRemove();
      await ctx.driver.wait(async () => (await h.value(ctx.driver, 'receipt-input')) === '', 5000);
    });

    it('allows choosing the same file again after removal', async function () {
      await chooseThenRemove();
      await ctx.driver.wait(async () => (await fileState()).disabled !== null, 5000);
      await h.attachFile(ctx.driver, 'receipt-input', h.makeImage('remove-me.png'));
      await ctx.driver.wait(async () => (await fileState()).disabled === null, 5000);
    });
  });

  // ------------------------------------------------------ drag and drop ----
  describe('Drag and drop', function () {
    it('highlights the drop zone on dragover', async function () {
      await load();
      await h.fireDragEvent(ctx.driver, 'receipt-upload-area', 'dragover');
      assert.ok(await h.hasClass(ctx.driver, 'receipt-upload-area', 'dragover'));
    });

    it('removes the highlight on dragleave', async function () {
      await load();
      await h.fireDragEvent(ctx.driver, 'receipt-upload-area', 'dragover');
      await h.fireDragEvent(ctx.driver, 'receipt-upload-area', 'dragleave');
      assert.strictEqual(await h.hasClass(ctx.driver, 'receipt-upload-area', 'dragover'), false);
    });

    it('removes the highlight after a drop', async function () {
      await load();
      await h.fireDragEvent(ctx.driver, 'receipt-upload-area', 'dragover');
      await h.dropFile(ctx.driver, 'receipt-upload-area', 'dropped.png', 'image/png');
      assert.strictEqual(await h.hasClass(ctx.driver, 'receipt-upload-area', 'dragover'), false);
    });

    it('accepts a dropped PNG', async function () {
      await load();
      await h.dropFile(ctx.driver, 'receipt-upload-area', 'dropped.png', 'image/png');
      await ctx.driver.wait(async () => (await h.text(ctx.driver, 'receipt-filename')) === 'dropped.png', 5000);
      assert.strictEqual((await fileState()).disabled, null);
    });

    it('accepts a dropped JPEG', async function () {
      await load();
      await h.dropFile(ctx.driver, 'receipt-upload-area', 'photo.jpg', 'image/jpeg');
      await ctx.driver.wait(async () => (await h.text(ctx.driver, 'receipt-filename')) === 'photo.jpg', 5000);
    });

    it('rejects a dropped text file', async function () {
      await load();
      await h.dropFile(ctx.driver, 'receipt-upload-area', 'notes.txt', 'text/plain');
      await h.waitToast(ctx.driver, INVALID_RECEIPT_TOAST);
    });

    it('rejects a dropped PDF', async function () {
      await load();
      await h.dropFile(ctx.driver, 'receipt-upload-area', 'doc.pdf', 'application/pdf');
      await h.waitToast(ctx.driver, INVALID_RECEIPT_TOAST);
    });
  });

  // ------------------------------------------------------- submission -----
  describe('Submitting a receipt', function () {
    it('sends the chosen file to POST /api/submit-receipt', async function () {
      await load();
      await h.submitReceiptAndWait(ctx.driver, 'upload-me.png');
      const call = (await h.callsTo(ctx.driver, 'POST', '/api/submit-receipt'))[0];
      assert.ok(call, 'expected a submit-receipt request');
      assert.strictEqual(call.body.fileName, 'upload-me.png');
      assert.strictEqual(call.body.fileType, 'image/png');
    });

    it('sends exactly one request per submission', async function () {
      await load();
      await h.submitReceiptAndWait(ctx.driver);
      assert.strictEqual((await h.callsTo(ctx.driver, 'POST', '/api/submit-receipt')).length, 1);
    });

    it('reveals the audit result card on success', async function () {
      await load();
      await h.submitReceiptAndWait(ctx.driver);
      assert.ok(await h.isDisplayed(ctx.driver, 'result-card'));
    });

    it('hides the loading skeleton after success', async function () {
      await load();
      await h.submitReceiptAndWait(ctx.driver);
      assert.ok(await h.isHiddenClass(ctx.driver, 'scanner-loading'));
    });

    it('shows the loading skeleton while the request is pending', async function () {
      await load({ overrides: { 'POST /api/submit-receipt': { hang: true } } });
      await h.submitReceipt(ctx.driver);
      await ctx.driver.wait(async () => !(await h.isHiddenClass(ctx.driver, 'scanner-loading')), 5000);
      assert.ok(await h.isDisplayed(ctx.driver, 'scanner-loading'));
    });

    it('disables the submit button while the request is pending', async function () {
      await load({ overrides: { 'POST /api/submit-receipt': { hang: true } } });
      await h.submitReceipt(ctx.driver);
      await ctx.driver.wait(async () => (await h.attr(ctx.driver, 'submit-receipt-btn', 'disabled')) !== null, 5000);
    });

    it('keeps the result card hidden while the request is pending', async function () {
      await load({ overrides: { 'POST /api/submit-receipt': { hang: true } } });
      await h.submitReceipt(ctx.driver);
      await ctx.driver.sleep(400);
      assert.ok(await h.isHiddenClass(ctx.driver, 'result-card'));
    });

    it('ignores a second click while a request is pending', async function () {
      await load({ overrides: { 'POST /api/submit-receipt': { hang: true } } });
      await h.submitReceipt(ctx.driver);
      await ctx.driver.sleep(300);
      await h.byId(ctx.driver, 'submit-receipt-btn').then((e) => e.click()).catch(() => {});
      await ctx.driver.sleep(300);
      assert.strictEqual((await h.callsTo(ctx.driver, 'POST', '/api/submit-receipt')).length, 1);
    });

    it('waits for a slow response and then shows the result', async function () {
      await load({ overrides: { 'POST /api/submit-receipt': { delay: 1500, body: {
        transaction_id: 'slow-1', status: 'approved',
        extracted_data: { merchant: 'Slow Cafe', amount: 5, date: '2026-02-02', description: 'Coffee' } } } } });
      await h.submitReceiptAndWait(ctx.driver);
      assert.strictEqual(await h.text(ctx.driver, 'res-merchant'), 'Slow Cafe');
    });

    it('hides a previous result when a new file is chosen', async function () {
      await load();
      await h.submitReceiptAndWait(ctx.driver);
      await h.attachFile(ctx.driver, 'receipt-input', h.makeImage('another.png'));
      await ctx.driver.wait(async () => await h.isHiddenClass(ctx.driver, 'result-card'), 5000);
    });
  });

  // ------------------------------------------------------- result card -----
  describe('Audit result', function () {
    const resultFor = (extracted, extra = {}) => ({
      receipt: Object.assign({ transaction_id: 'txn-001', status: 'approved', extracted_data: extracted }, extra),
    });

    // The API only returns "approved" or "flagged" (D-11); any other verdict is
    // shown as "flagged" (needs human review) so the UI has no unreachable states.
    [
      ['approved', 'approved'],
      ['flagged', 'flagged'],
      ['rejected', 'flagged'],
      ['pending', 'flagged'],
      ['manual_review', 'flagged'],
    ].forEach(([status, shown]) => {
      it(`shows the "${status}" verdict as a "${shown}" badge`, async function () {
        await load(resultFor({ merchant: 'M', amount: 1, date: '2026-01-01', description: 'd' }, { status }));
        await h.submitReceiptAndWait(ctx.driver);
        assert.strictEqual(await h.text(ctx.driver, 'result-badge'), shown);
        assert.ok(await h.hasClass(ctx.driver, 'result-badge', shown), 'badge should carry the status class');
      });
    });

    it('lower-cases an upper-case status from the server', async function () {
      await load(resultFor({ merchant: 'M', amount: 1, date: '2026-01-01', description: 'd' }, { status: 'APPROVED' }));
      await h.submitReceiptAndWait(ctx.driver);
      assert.strictEqual(await h.text(ctx.driver, 'result-badge'), 'approved');
    });

    it('shows the extracted merchant', async function () {
      await load(resultFor({ merchant: 'Blue Bottle Coffee', amount: 4.5, date: '2026-03-03', description: 'Latte' }));
      await h.submitReceiptAndWait(ctx.driver);
      assert.strictEqual(await h.text(ctx.driver, 'res-merchant'), 'Blue Bottle Coffee');
    });

    it('shows the extracted date', async function () {
      await load(resultFor({ merchant: 'M', amount: 4.5, date: '2026-03-03', description: 'Latte' }));
      await h.submitReceiptAndWait(ctx.driver);
      assert.strictEqual(await h.text(ctx.driver, 'res-date'), '2026-03-03');
    });

    it('shows the extracted description', async function () {
      await load(resultFor({ merchant: 'M', amount: 4.5, date: '2026-03-03', description: 'Latte and muffin' }));
      await h.submitReceiptAndWait(ctx.driver);
      assert.strictEqual(await h.text(ctx.driver, 'res-desc'), 'Latte and muffin');
    });

    [
      [12.5, '$12.50'],
      [100, '$100.00'],
      ['45.678', '$45.68'],
      [0.1, '$0.10'],
      [1234.5, '$1234.50'],
    ].forEach(([raw, expected]) => {
      it(`formats an amount of ${JSON.stringify(raw)} as ${expected}`, async function () {
        await load(resultFor({ merchant: 'M', amount: raw, date: '2026-01-01', description: 'd' }));
        await h.submitReceiptAndWait(ctx.driver);
        assert.strictEqual(await h.text(ctx.driver, 'res-amount'), expected);
      });
    });

    [[null, 'a null'], [0, 'a zero']].forEach(([raw, label]) => {
      it(`shows N/A for ${label} amount`, async function () {
        await load(resultFor({ merchant: 'M', amount: raw, date: '2026-01-01', description: 'd' }));
        await h.submitReceiptAndWait(ctx.driver);
        assert.strictEqual(await h.text(ctx.driver, 'res-amount'), 'N/A');
      });
    });

    [
      ['res-merchant', { amount: 1, date: '2026-01-01', description: 'd' }],
      ['res-date', { merchant: 'M', amount: 1, description: 'd' }],
      ['res-desc', { merchant: 'M', amount: 1, date: '2026-01-01' }],
    ].forEach(([fieldId, extracted]) => {
      it(`shows "Unknown" when ${fieldId.replace('res-', '')} is missing`, async function () {
        await load(resultFor(extracted));
        await h.submitReceiptAndWait(ctx.driver);
        assert.strictEqual(await h.text(ctx.driver, fieldId), 'Unknown');
      });
    });

    it('still shows the result card when no extracted data is returned', async function () {
      await load({ receipt: { transaction_id: 'txn-009', status: 'flagged' } });
      await h.submitReceiptAndWait(ctx.driver);
      assert.strictEqual(await h.text(ctx.driver, 'result-badge'), 'flagged');
    });
  });

  // ------------------------------------------------------- error paths -----
  describe('Submission errors', function () {
    const failWith = (override) => ({ overrides: { 'POST /api/submit-receipt': override } });

    it('shows the server-provided error detail', async function () {
      await load(failWith({ status: 500, body: { detail: 'OCR engine unavailable' } }));
      await h.submitReceipt(ctx.driver);
      await h.waitToast(ctx.driver, 'Failed to process receipt: OCR engine unavailable');
    });

    it('shows a validation detail from a 422 response', async function () {
      await load(failWith({ status: 422, body: { detail: 'Unsupported image' } }));
      await h.submitReceipt(ctx.driver);
      await h.waitToast(ctx.driver, 'Failed to process receipt: Unsupported image');
    });

    it('falls back to the status code when the body is not JSON', async function () {
      await load(failWith({ status: 503, raw: 'Service Unavailable' }));
      await h.submitReceipt(ctx.driver);
      await h.waitToast(ctx.driver, 'Failed to process receipt: Server Error (503)');
    });

    it('falls back to the status code when the JSON has no detail', async function () {
      await load(failWith({ status: 500, body: {} }));
      await h.submitReceipt(ctx.driver);
      await h.waitToast(ctx.driver, 'Server Error (500)');
    });

    it('reports a network failure', async function () {
      await load(failWith({ networkError: true }));
      await h.submitReceipt(ctx.driver);
      await h.waitToast(ctx.driver, 'Failed to process receipt: Failed to fetch');
    });

    it('re-enables the submit button after a failure so the user can retry', async function () {
      await load(failWith({ status: 500, body: { detail: 'x' } }));
      await h.submitReceipt(ctx.driver);
      await h.waitToast(ctx.driver, 'Failed to process receipt');
      assert.strictEqual(await h.attr(ctx.driver, 'submit-receipt-btn', 'disabled'), null);
    });

    it('hides the loading skeleton after a failure', async function () {
      await load(failWith({ status: 500, body: { detail: 'x' } }));
      await h.submitReceipt(ctx.driver);
      await h.waitToast(ctx.driver, 'Failed to process receipt');
      assert.ok(await h.isHiddenClass(ctx.driver, 'scanner-loading'));
    });

    it('does not show a result card after a failure', async function () {
      await load(failWith({ status: 500, body: { detail: 'x' } }));
      await h.submitReceipt(ctx.driver);
      await h.waitToast(ctx.driver, 'Failed to process receipt');
      assert.ok(await h.isHiddenClass(ctx.driver, 'result-card'));
    });

    it('lets the user dismiss the error toast with the close button', async function () {
      await load(failWith({ status: 500, body: { detail: 'x' } }));
      await h.submitReceipt(ctx.driver);
      await h.waitToast(ctx.driver, 'Failed to process receipt');
      await ctx.driver.findElement(h.By.css('#error-toast .close-error')).click();
      assert.ok(await h.isHiddenClass(ctx.driver, 'error-toast'));
    });

    it('auto-hides the error toast after about five seconds', async function () {
      await load(failWith({ status: 500, body: { detail: 'x' } }));
      await h.submitReceipt(ctx.driver);
      await h.waitToast(ctx.driver, 'Failed to process receipt');
      await ctx.driver.wait(async () => (await h.toastText(ctx.driver)) === null, 8000, 'toast did not auto-hide');
    });

    it('succeeds on retry after an earlier failure', async function () {
      await load(failWith({ status: 500, body: { detail: 'x' } }));
      await h.submitReceipt(ctx.driver);
      await h.waitToast(ctx.driver, 'Failed to process receipt');
      await ctx.driver.executeScript("delete window.__overrides['POST /api/submit-receipt'];");
      await h.byId(ctx.driver, 'submit-receipt-btn').then((e) => e.click());
      await ctx.driver.wait(async () => !(await h.isHiddenClass(ctx.driver, 'result-card')), 8000);
    });
  });

  // ----------------------------------------------- hand-off to reasoning ----
  describe('View Reasoning hand-off', function () {
    it('opens the XAI reasoning screen', async function () {
      await load();
      await h.goToReasoning(ctx.driver);
      assert.deepStrictEqual(await h.activeScreens(ctx.driver), ['screen-reasoning']);
    });

    it('requests the trace for the returned transaction id', async function () {
      await load({ receipt: { transaction_id: 'abc-123', status: 'approved',
        extracted_data: { merchant: 'M', amount: 1, date: '2026-01-01', description: 'd' } } });
      await h.goToReasoning(ctx.driver);
      const call = await h.waitForCall(ctx.driver, 'GET', '/api/get-xai-reasoning/');
      assert.strictEqual(call.path, '/api/get-xai-reasoning/abc-123');
    });
  });
});
