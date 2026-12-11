'use strict';
// Admin Policy Upload screen: PDF validation, upload and feedback.
const assert = require('assert');
const h = require('../lib/helpers');

const PDF_ONLY_TOAST = 'Only PDF files are supported for policies.';
const PDF_NAMES = ['policy.pdf', 'My Expense Policy 2026.pdf', 'POLICY.PDF', 'expense_policy_v2.final.pdf'];
const NON_PDF_NAMES = ['policy.png', 'policy.txt', 'policy.docx', 'policy.csv', 'policy.jpg', 'policy.json', 'policy.pdf.txt'];

h.suite('Admin Policy Upload', (ctx) => {
  const load = (cfg) => h.open(ctx.driver, cfg);
  const openAdmin = async (cfg) => { await load(cfg); await h.gotoScreen(ctx.driver, 'admin'); };
  const submitDisabled = async () => (await h.attr(ctx.driver, 'submit-policy-btn', 'disabled')) !== null;
  const choosePdf = async (name = 'policy.pdf') => {
    await h.attachFile(ctx.driver, 'policy-input', h.makePdf(name));
    await ctx.driver.wait(async () => !(await submitDisabled()), 5000);
  };
  const uploadPdf = async (name) => {
    await choosePdf(name);
    await h.byId(ctx.driver, 'submit-policy-btn').then((e) => e.click());
  };

  describe('Initial state', function () {
    it('shows the policy upload area', async function () {
      await openAdmin();
      assert.ok(await h.isDisplayed(ctx.driver, 'policy-upload-area'));
    });

    it('explains the purpose of the page', async function () {
      await openAdmin();
      const t = await h.text(ctx.driver, 'screen-admin');
      assert.ok(t.includes('Upload a new PDF expense policy'), t);
    });

    it('shows the drag-and-drop prompt', async function () {
      await openAdmin();
      const t = await h.text(ctx.driver, 'policy-upload-content');
      assert.ok(t.includes('Drag & drop a PDF policy here'), t);
    });

    it('restricts the file picker to PDF', async function () {
      await openAdmin();
      assert.strictEqual(await h.attr(ctx.driver, 'policy-input', 'accept'), 'application/pdf');
    });

    it('disables the upload button until a file is chosen', async function () {
      await openAdmin();
      assert.ok(await submitDisabled());
    });

    it('labels the upload button "Upload Policy"', async function () {
      await openAdmin();
      assert.strictEqual(await h.text(ctx.driver, 'submit-policy-btn'), 'Upload Policy');
    });

    it('hides the preview, loader and success card', async function () {
      await openAdmin();
      assert.ok(await h.isHiddenClass(ctx.driver, 'policy-preview-container'));
      assert.ok(await h.isHiddenClass(ctx.driver, 'admin-loading'));
      assert.ok(await h.isHiddenClass(ctx.driver, 'admin-success'));
    });
  });

  describe('Choosing a PDF', function () {
    PDF_NAMES.forEach((name) => {
      it(`accepts "${name}"`, async function () {
        await openAdmin();
        await choosePdf(name);
        assert.strictEqual(await h.text(ctx.driver, 'policy-filename'), name);
        assert.strictEqual(await h.isHiddenClass(ctx.driver, 'policy-preview-container'), false);
        assert.strictEqual(await h.isHiddenClass(ctx.driver, 'policy-upload-content'), true);
        await h.assertNoToast(ctx.driver, assert, 200);
      });
    });

    NON_PDF_NAMES.forEach((name) => {
      it(`rejects "${name}"`, async function () {
        await openAdmin();
        await h.attachFile(ctx.driver, 'policy-input', h.makeText(name));
        await h.waitToast(ctx.driver, PDF_ONLY_TOAST);
        assert.ok(await submitDisabled(), 'upload must stay disabled');
        assert.ok(await h.isHiddenClass(ctx.driver, 'policy-preview-container'));
      });
    });
  });

  describe('Removing the chosen PDF', function () {
    const chooseThenRemove = async () => {
      await openAdmin();
      await choosePdf();
      await ctx.driver.findElement(h.By.css('#policy-preview-container .remove-btn')).click();
    };

    it('disables the upload button again', async function () {
      await chooseThenRemove();
      await ctx.driver.wait(submitDisabled, 5000);
    });

    it('hides the preview and restores the prompt', async function () {
      await chooseThenRemove();
      await ctx.driver.wait(async () => await h.isHiddenClass(ctx.driver, 'policy-preview-container'), 5000);
      assert.strictEqual(await h.isHiddenClass(ctx.driver, 'policy-upload-content'), false);
    });

    it('clears the underlying file input', async function () {
      await chooseThenRemove();
      await ctx.driver.wait(async () => (await h.value(ctx.driver, 'policy-input')) === '', 5000);
    });

    it('allows choosing a PDF again after removal', async function () {
      await chooseThenRemove();
      await choosePdf('second.pdf');
      assert.strictEqual(await h.text(ctx.driver, 'policy-filename'), 'second.pdf');
    });
  });

  describe('Drag and drop', function () {
    it('highlights the drop zone on dragover', async function () {
      await openAdmin();
      await h.fireDragEvent(ctx.driver, 'policy-upload-area', 'dragover');
      assert.ok(await h.hasClass(ctx.driver, 'policy-upload-area', 'dragover'));
    });

    it('removes the highlight on dragleave', async function () {
      await openAdmin();
      await h.fireDragEvent(ctx.driver, 'policy-upload-area', 'dragover');
      await h.fireDragEvent(ctx.driver, 'policy-upload-area', 'dragleave');
      assert.strictEqual(await h.hasClass(ctx.driver, 'policy-upload-area', 'dragover'), false);
    });

    it('accepts a dropped PDF', async function () {
      await openAdmin();
      await h.dropFile(ctx.driver, 'policy-upload-area', 'dropped.pdf', 'application/pdf');
      await ctx.driver.wait(async () => (await h.text(ctx.driver, 'policy-filename')) === 'dropped.pdf', 5000);
      assert.strictEqual(await submitDisabled(), false);
    });

    it('rejects a dropped image', async function () {
      await openAdmin();
      await h.dropFile(ctx.driver, 'policy-upload-area', 'pic.png', 'image/png');
      await h.waitToast(ctx.driver, PDF_ONLY_TOAST);
    });

    it('accepts a dropped file whose name ends in .pdf even without a MIME type', async function () {
      await openAdmin();
      await h.dropFile(ctx.driver, 'policy-upload-area', 'unknown-type.pdf', '');
      await ctx.driver.wait(async () => (await h.text(ctx.driver, 'policy-filename')) === 'unknown-type.pdf', 5000);
    });
  });

  describe('Uploading a policy', function () {
    it('posts the PDF to /api/upload-policy', async function () {
      await openAdmin();
      await uploadPdf('upload-me.pdf');
      const call = await h.waitForCall(ctx.driver, 'POST', '/api/upload-policy');
      assert.strictEqual(call.body.fileName, 'upload-me.pdf');
      assert.strictEqual(call.body.fileType, 'application/pdf');
    });

    it('shows the success card with the server message', async function () {
      await openAdmin({ policy: { message: 'Indexed 42 policy chunks.' } });
      await uploadPdf();
      await ctx.driver.wait(async () => !(await h.isHiddenClass(ctx.driver, 'admin-success')), 8000);
      assert.strictEqual(await h.text(ctx.driver, 'admin-success-msg'), 'Indexed 42 policy chunks.');
    });

    it('uses a default message when the server sends none', async function () {
      await openAdmin({ policy: {} });
      await uploadPdf();
      await ctx.driver.wait(async () => !(await h.isHiddenClass(ctx.driver, 'admin-success')), 8000);
      assert.strictEqual(await h.text(ctx.driver, 'admin-success-msg'), 'Policy uploaded successfully.');
    });

    it('hides the loader after a successful upload', async function () {
      await openAdmin();
      await uploadPdf();
      await ctx.driver.wait(async () => !(await h.isHiddenClass(ctx.driver, 'admin-success')), 8000);
      assert.ok(await h.isHiddenClass(ctx.driver, 'admin-loading'));
    });

    it('resets the file selection after a successful upload', async function () {
      await openAdmin();
      await uploadPdf();
      await ctx.driver.wait(async () => !(await h.isHiddenClass(ctx.driver, 'admin-success')), 8000);
      assert.ok(await submitDisabled());
      assert.ok(await h.isHiddenClass(ctx.driver, 'policy-preview-container'));
    });

    it('hides the success card when another PDF is chosen', async function () {
      await openAdmin();
      await uploadPdf();
      await ctx.driver.wait(async () => !(await h.isHiddenClass(ctx.driver, 'admin-success')), 8000);
      await h.attachFile(ctx.driver, 'policy-input', h.makePdf('next.pdf'));
      await ctx.driver.wait(async () => await h.isHiddenClass(ctx.driver, 'admin-success'), 5000);
    });

    it('shows the indexing loader while the upload is pending', async function () {
      await openAdmin({ overrides: { 'POST /api/upload-policy': { hang: true } } });
      await uploadPdf();
      await ctx.driver.wait(async () => !(await h.isHiddenClass(ctx.driver, 'admin-loading')), 5000);
      assert.ok(await h.isDisplayed(ctx.driver, 'admin-loading'));
    });

    it('disables the upload button while the upload is pending', async function () {
      await openAdmin({ overrides: { 'POST /api/upload-policy': { hang: true } } });
      await uploadPdf();
      await ctx.driver.wait(submitDisabled, 5000);
    });

    it('sends only one request even if the button is clicked again', async function () {
      await openAdmin({ overrides: { 'POST /api/upload-policy': { hang: true } } });
      await uploadPdf();
      await ctx.driver.sleep(300);
      await h.byId(ctx.driver, 'submit-policy-btn').then((e) => e.click()).catch(() => {});
      await ctx.driver.sleep(300);
      assert.strictEqual((await h.callsTo(ctx.driver, 'POST', '/api/upload-policy')).length, 1);
    });

    it('waits for a slow server and then shows success', async function () {
      await openAdmin({ overrides: { 'POST /api/upload-policy': { delay: 1500, body: { message: 'Slow but done.' } } } });
      await uploadPdf();
      await ctx.driver.wait(async () => !(await h.isHiddenClass(ctx.driver, 'admin-success')), 10000);
      assert.strictEqual(await h.text(ctx.driver, 'admin-success-msg'), 'Slow but done.');
    });
  });

  describe('Upload errors', function () {
    const failWith = (o) => ({ overrides: { 'POST /api/upload-policy': o } });

    it('shows the server-provided error detail', async function () {
      await openAdmin(failWith({ status: 400, body: { detail: 'Not a valid PDF' } }));
      await uploadPdf();
      await h.waitToast(ctx.driver, 'Failed to upload policy: Not a valid PDF');
    });

    it('falls back to the status code for a non-JSON error', async function () {
      await openAdmin(failWith({ status: 413, raw: 'Payload Too Large' }));
      await uploadPdf();
      await h.waitToast(ctx.driver, 'Failed to upload policy: Server Error (413)');
    });

    it('reports a network failure', async function () {
      await openAdmin(failWith({ networkError: true }));
      await uploadPdf();
      await h.waitToast(ctx.driver, 'Failed to upload policy: Failed to fetch');
    });

    it('re-enables the upload button so the user can retry', async function () {
      await openAdmin(failWith({ status: 500, body: { detail: 'x' } }));
      await uploadPdf();
      await h.waitToast(ctx.driver, 'Failed to upload policy');
      assert.strictEqual(await submitDisabled(), false);
    });

    it('hides the loader and success card after a failure', async function () {
      await openAdmin(failWith({ status: 500, body: { detail: 'x' } }));
      await uploadPdf();
      await h.waitToast(ctx.driver, 'Failed to upload policy');
      assert.ok(await h.isHiddenClass(ctx.driver, 'admin-loading'));
      assert.ok(await h.isHiddenClass(ctx.driver, 'admin-success'));
    });

    it('keeps the chosen file visible after a failure', async function () {
      await openAdmin(failWith({ status: 500, body: { detail: 'x' } }));
      await uploadPdf('keep-me.pdf');
      await h.waitToast(ctx.driver, 'Failed to upload policy');
      assert.strictEqual(await h.text(ctx.driver, 'policy-filename'), 'keep-me.pdf');
    });
  });
});
