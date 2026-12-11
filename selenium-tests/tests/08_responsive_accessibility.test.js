'use strict';
// Responsive rendering across viewport sizes, plus keyboard / structure checks.
const assert = require('assert');
const h = require('../lib/helpers');
const { Key } = require('selenium-webdriver');

const VIEWPORTS = [
  ['small phone', 375, 667],
  ['large phone', 414, 896],
  ['tablet portrait', 768, 1024],
  ['tablet landscape', 1024, 768],
  ['laptop', 1366, 768],
  ['full HD desktop', 1920, 1080],
];

h.suite('Responsive Layout & Accessibility', (ctx) => {
  const load = (cfg) => h.open(ctx.driver, cfg);

  afterEach(async function () {
    try { await h.setViewport(ctx.driver, 1280, 900); } catch (e) { /* best effort */ }
  });

  // -------------------------------------------------------- viewports -----
  describe('Viewport sizes', function () {
    VIEWPORTS.forEach(([label, width, height]) => {
      it(`renders the navbar and all four nav buttons on a ${label} (${width}x${height})`, async function () {
        await h.setViewport(ctx.driver, width, height);
        await load();
        const nav = await ctx.driver.findElement(h.By.css('.navbar'));
        assert.ok(await nav.isDisplayed(), 'navbar should be visible');
        // "Rendered" = not display:none and has a real box. (On very narrow
        // phones the buttons may extend past the viewport edge, so we check
        // they are rendered rather than fully inside the viewport.)
        for (const n of ['scanner', 'admin', 'tracker', 'ledger']) {
          const box = await ctx.driver.executeScript(
            "var e=document.getElementById(arguments[0]);var r=e.getBoundingClientRect();" +
            "return {w:r.width,h:r.height,d:getComputedStyle(e).display};", `nav-${n}`);
          assert.ok(box.w > 0 && box.h > 0 && box.d !== 'none', `#nav-${n} should be rendered (${JSON.stringify(box)})`);
        }
      });

      it(`renders the hero and upload area on a ${label} (${width}x${height})`, async function () {
        await h.setViewport(ctx.driver, width, height);
        await load();
        assert.ok(await h.isDisplayed(ctx.driver, await ctx.driver.findElement(h.By.css('.hero-logo'))));
        assert.ok(await h.isDisplayed(ctx.driver, 'receipt-upload-area'));
      });

      it(`renders the chat button on a ${label} (${width}x${height})`, async function () {
        await h.setViewport(ctx.driver, width, height);
        await load();
        assert.ok(await h.isDisplayed(ctx.driver, 'chat-toggle-btn'));
      });
    });

    it('keeps navigation working after the window is resized', async function () {
      await load();
      await h.setViewport(ctx.driver, 1024, 768);
      await h.gotoScreen(ctx.driver, 'tracker');
      await h.setViewport(ctx.driver, 1366, 768);
      await h.gotoScreen(ctx.driver, 'ledger');
      assert.deepStrictEqual(await h.activeScreens(ctx.driver), ['screen-ledger']);
    });

    it('shows the tracker form on a tablet-sized window', async function () {
      await h.setViewport(ctx.driver, 768, 1024);
      await load();
      await h.gotoScreen(ctx.driver, 'tracker');
      assert.ok(await h.isDisplayed(ctx.driver, 'expense-amount'));
      assert.ok(await h.isDisplayed(ctx.driver, 'add-expense-btn'));
    });

    it('shows the ledger records on a tablet-sized window', async function () {
      await h.setViewport(ctx.driver, 768, 1024);
      await load();
      await h.gotoScreen(ctx.driver, 'ledger');
      assert.ok(await h.isDisplayed(ctx.driver, 'ledger-view'));
    });
  });

  // ------------------------------------------------- keyboard & structure ---
  describe('Keyboard and structure', function () {
    ['scanner', 'admin', 'tracker', 'ledger'].forEach((n) => {
      it(`renders #nav-${n} as a real <button>`, async function () {
        await load();
        const tag = await ctx.driver.executeScript(`return document.getElementById('nav-${n}').tagName;`);
        assert.strictEqual(tag, 'BUTTON');
      });
    });

    it('activates a nav button with the Enter key', async function () {
      await load();
      await ctx.driver.executeScript("document.getElementById('nav-admin').focus();");
      await h.byId(ctx.driver, 'nav-admin').then((e) => e.sendKeys(Key.ENTER));
      await h.waitScreen(ctx.driver, 'admin');
    });

    it('activates a nav button with the Space key', async function () {
      await load();
      await ctx.driver.executeScript("document.getElementById('nav-tracker').focus();");
      await h.byId(ctx.driver, 'nav-tracker').then((e) => e.sendKeys(Key.SPACE));
      await h.waitScreen(ctx.driver, 'tracker');
    });

    it('opens the chat panel with the keyboard', async function () {
      await load();
      await ctx.driver.executeScript("document.getElementById('chat-toggle-btn').focus();");
      await h.byId(ctx.driver, 'chat-toggle-btn').then((e) => e.sendKeys(Key.ENTER));
      await ctx.driver.wait(async () => !(await h.isHiddenClass(ctx.driver, 'chat-panel')), 5000);
    });

    it('gives every button visible text', async function () {
      await load();
      const empty = await ctx.driver.executeScript(
        "return Array.prototype.filter.call(document.querySelectorAll('button'), function(b){return b.textContent.trim()==='';}).length;");
      assert.strictEqual(empty, 0, 'every button needs visible text');
    });

    it('uses unique element ids throughout the page', async function () {
      await load();
      const dupes = await ctx.driver.executeScript(
        "var seen={},d=[];document.querySelectorAll('[id]').forEach(function(e){if(seen[e.id])d.push(e.id);seen[e.id]=1;});return d;");
      assert.deepStrictEqual(dupes, []);
    });

    it('has a single <nav> landmark', async function () {
      await load();
      assert.strictEqual(await h.countCss(ctx.driver, 'nav'), 1);
    });

    it('has a single <main> landmark', async function () {
      await load();
      assert.strictEqual(await h.countCss(ctx.driver, 'main'), 1);
    });

    it('has a label for each of the four tracker form fields', async function () {
      await load();
      const labelled = await ctx.driver.executeScript(
        "return document.querySelectorAll('#screen-tracker .form-group label').length;");
      assert.strictEqual(labelled, 4);
    });

    it('has a label for each of the six ledger form fields', async function () {
      await load();
      const labelled = await ctx.driver.executeScript(
        "return document.querySelectorAll('#ledger-add .form-group label').length;");
      assert.strictEqual(labelled, 6);
    });

    it('keeps text inputs editable (not read-only or disabled)', async function () {
      await load();
      const locked = await ctx.driver.executeScript(
        "return Array.prototype.filter.call(document.querySelectorAll('input[type=text], input[type=number], input[type=date]'), function(i){return i.readOnly || i.disabled;}).length;");
      assert.strictEqual(locked, 0);
    });
  });
});
