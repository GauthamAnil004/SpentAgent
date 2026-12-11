'use strict';
// Homepage, layout and top-level navigation.
const assert = require('assert');
const h = require('../lib/helpers');

const NAVS = ['scanner', 'admin', 'tracker', 'ledger'];
const SCREENS = ['scanner', 'reasoning', 'admin', 'tracker', 'ledger'];

h.suite('Homepage & Navigation', (ctx) => {
  const load = (cfg) => h.open(ctx.driver, cfg);

  // ---------------------------------------------------------- page shell ---
  describe('Page shell', function () {
    it('has the page title "SpendAgent"', async function () {
      await load();
      assert.strictEqual(await ctx.driver.getTitle(), 'SpendAgent');
    });

    it('declares the document language as English', async function () {
      await load();
      const lang = await ctx.driver.executeScript('return document.documentElement.lang;');
      assert.strictEqual(lang, 'en');
    });

    it('declares a responsive viewport meta tag', async function () {
      await load();
      const content = await ctx.driver.executeScript(
        "var m=document.querySelector('meta[name=viewport]'); return m ? m.content : null;");
      assert.ok(content && content.includes('width=device-width'), `viewport meta was ${content}`);
    });

    it('declares UTF-8 character encoding', async function () {
      await load();
      const cs = await ctx.driver.executeScript('return document.characterSet;');
      assert.strictEqual(cs.toUpperCase(), 'UTF-8');
    });

    it('loads the application stylesheet', async function () {
      await load();
      const found = await ctx.driver.executeScript(
        "return Array.prototype.some.call(document.querySelectorAll('link[rel=stylesheet]'), function(l){return /styles\\.css/.test(l.href);});");
      assert.ok(found, 'styles.css link should be present');
    });

    it('loads the application script', async function () {
      await load();
      const found = await ctx.driver.executeScript(
        "return Array.prototype.some.call(document.scripts, function(s){return /app\\.js/.test(s.src);});");
      assert.ok(found, 'app.js script tag should be present');
    });

    it('applies CSS so only the active screen is rendered', async function () {
      await load();
      const display = await ctx.driver.executeScript(
        "return getComputedStyle(document.getElementById('screen-scanner')).display;");
      assert.strictEqual(display, 'block');
      const hiddenDisplay = await ctx.driver.executeScript(
        "return getComputedStyle(document.getElementById('screen-admin')).display;");
      assert.strictEqual(hiddenDisplay, 'none');
    });

    it('shows the SpendAgent logo in the navigation bar', async function () {
      await load();
      assert.strictEqual(await h.countCss(ctx.driver, '.navbar .logo'), 1);
      const t = (await h.textsCss(ctx.driver, '.navbar .logo'))[0];
      assert.strictEqual(t, 'SpendAgent');
    });

    it('shows the hero logo on the landing screen', async function () {
      await load();
      const hero = await ctx.driver.findElement(h.By.css('.hero-logo'));
      assert.ok(await h.isDisplayed(ctx.driver, hero));
      assert.strictEqual((await h.textsCss(ctx.driver, '.hero-logo'))[0], 'SpendAgent');
    });

    it('shows the hero tagline', async function () {
      await load();
      assert.strictEqual((await h.textsCss(ctx.driver, '.hero-tagline'))[0], 'Autonomous AI Expense Governance');
    });

    it('renders exactly four navigation buttons', async function () {
      await load();
      assert.strictEqual(await h.countCss(ctx.driver, '.nav-btn'), 4);
    });

    it('renders exactly five screen containers', async function () {
      await load();
      assert.strictEqual(await h.countCss(ctx.driver, '.screen'), 5);
    });

    it('starts with the error toast hidden', async function () {
      await load();
      assert.ok(await h.isHiddenClass(ctx.driver, 'error-toast'));
    });

    it('starts with the chat panel hidden', async function () {
      await load();
      assert.ok(await h.isHiddenClass(ctx.driver, 'chat-panel'));
    });

    it('starts with the audit result card hidden', async function () {
      await load();
      assert.ok(await h.isHiddenClass(ctx.driver, 'result-card'));
    });
  });

  // ------------------------------------------------------ nav button text ---
  describe('Navigation labels', function () {
    const labels = [
      ['nav-scanner', 'Scanner'],
      ['nav-admin', 'Admin Policy'],
      ['nav-tracker', 'Tracker'],
      ['nav-ledger', 'Friend Ledger'],
    ];
    labels.forEach(([id, expected]) => {
      it(`#${id} is labelled "${expected}"`, async function () {
        await load();
        const t = await h.text(ctx.driver, id);
        assert.ok(t.includes(expected), `label was "${t}"`);
      });
    });
    labels.forEach(([id]) => {
      it(`#${id} is visible and enabled`, async function () {
        await load();
        const el = await h.byId(ctx.driver, id);
        assert.ok(await h.isDisplayed(ctx.driver, el));
        assert.ok(await el.isEnabled());
      });
    });
  });

  // -------------------------------------------------------- initial state ---
  describe('Initial state', function () {
    it('has the scanner as the only active screen', async function () {
      await load();
      assert.deepStrictEqual(await h.activeScreens(ctx.driver), ['screen-scanner']);
    });

    NAVS.forEach((n) => {
      it(`marks #nav-${n} as ${n === 'scanner' ? 'active' : 'inactive'} on load`, async function () {
        await load();
        assert.strictEqual(await h.hasClass(ctx.driver, `nav-${n}`, 'active'), n === 'scanner');
      });
    });

    SCREENS.forEach((s) => {
      it(`contains the #screen-${s} container`, async function () {
        await load();
        assert.ok(await h.exists(ctx.driver, `screen-${s}`));
      });
    });

    ['reasoning', 'admin', 'tracker', 'ledger'].forEach((s) => {
      it(`keeps #screen-${s} hidden on load`, async function () {
        await load();
        assert.strictEqual(await h.isDisplayed(ctx.driver, `screen-${s}`), false);
      });
    });
  });

  // ------------------------------------------------- navigation transitions ---
  describe('Navigation transitions', function () {
    NAVS.forEach((from) => {
      NAVS.filter((to) => to !== from).forEach((to) => {
        it(`navigates ${from} -> ${to}`, async function () {
          await load();
          await h.gotoScreen(ctx.driver, from);
          await h.gotoScreen(ctx.driver, to);
          assert.deepStrictEqual(await h.activeScreens(ctx.driver), [`screen-${to}`]);
          assert.deepStrictEqual(await h.activeNavs(ctx.driver), [`nav-${to}`]);
        });
      });
    });

    NAVS.forEach((n) => {
      it(`clicking #nav-${n} twice keeps that screen active`, async function () {
        await load();
        await h.gotoScreen(ctx.driver, n);
        await h.gotoScreen(ctx.driver, n);
        assert.deepStrictEqual(await h.activeScreens(ctx.driver), [`screen-${n}`]);
        assert.deepStrictEqual(await h.activeNavs(ctx.driver), [`nav-${n}`]);
      });
    });

    it('survives a full forward cycle through every screen', async function () {
      await load();
      for (const n of NAVS) await h.gotoScreen(ctx.driver, n);
      assert.deepStrictEqual(await h.activeScreens(ctx.driver), ['screen-ledger']);
    });

    it('survives a full reverse cycle through every screen', async function () {
      await load();
      for (const n of [...NAVS].reverse()) await h.gotoScreen(ctx.driver, n);
      assert.deepStrictEqual(await h.activeScreens(ctx.driver), ['screen-scanner']);
    });

    it('survives repeated ping-pong between two screens', async function () {
      await load();
      for (let i = 0; i < 5; i++) {
        await h.gotoScreen(ctx.driver, 'tracker');
        await h.gotoScreen(ctx.driver, 'admin');
      }
      assert.deepStrictEqual(await h.activeScreens(ctx.driver), ['screen-admin']);
    });

    ['admin', 'tracker', 'ledger'].forEach((n) => {
      it(`a page refresh on the ${n} screen returns to the scanner`, async function () {
        await load();
        await h.gotoScreen(ctx.driver, n);
        await load();
        assert.deepStrictEqual(await h.activeScreens(ctx.driver), ['screen-scanner']);
        assert.ok(await h.hasClass(ctx.driver, 'nav-scanner', 'active'));
      });
    });

    it('opens the Friend Ledger on its "View Records" tab by default', async function () {
      await load();
      await h.gotoScreen(ctx.driver, 'ledger');
      assert.ok(await h.isDisplayed(ctx.driver, 'ledger-view'));
      assert.strictEqual(await h.isDisplayed(ctx.driver, 'ledger-add'), false);
    });
  });

  // ------------------------------------------------ data loading on nav -----
  describe('Data requests triggered by navigation', function () {
    it('opening the Tracker requests the expense list', async function () {
      await load();
      await h.gotoScreen(ctx.driver, 'tracker');
      const call = await h.waitForCall(ctx.driver, 'GET', '/api/personal/expenses');
      assert.strictEqual(call.method, 'GET');
    });

    it('opening the Friend Ledger requests the ledger records', async function () {
      await load();
      await h.gotoScreen(ctx.driver, 'ledger');
      const call = await h.waitForCall(ctx.driver, 'GET', '/api/ledger/records');
      assert.strictEqual(call.method, 'GET');
    });

    it('opening the Scanner makes no API request', async function () {
      await load();
      await h.gotoScreen(ctx.driver, 'tracker');
      await h.gotoScreen(ctx.driver, 'scanner');
      const before = (await h.getCalls(ctx.driver)).length;
      await ctx.driver.sleep(300);
      assert.strictEqual((await h.getCalls(ctx.driver)).length, before);
    });

    it('opening Admin Policy makes no API request', async function () {
      await load();
      await h.gotoScreen(ctx.driver, 'admin');
      await ctx.driver.sleep(300);
      assert.strictEqual((await h.getCalls(ctx.driver)).length, 0);
    });

    it('loading the home page itself makes no API request', async function () {
      await load();
      await ctx.driver.sleep(300);
      assert.strictEqual((await h.getCalls(ctx.driver)).length, 0);
    });
  });

  // ------------------------------------------------------ persistent chrome ---
  describe('Persistent UI chrome', function () {
    NAVS.forEach((n) => {
      it(`keeps the navbar visible on the ${n} screen`, async function () {
        await load();
        await h.gotoScreen(ctx.driver, n);
        const nav = await ctx.driver.findElement(h.By.css('.navbar'));
        assert.ok(await nav.isDisplayed());
      });
    });

    NAVS.forEach((n) => {
      it(`keeps the chat button visible on the ${n} screen`, async function () {
        await load();
        await h.gotoScreen(ctx.driver, n);
        assert.ok(await h.isDisplayed(ctx.driver, 'chat-toggle-btn'));
      });
    });
  });

  // --------------------------------------------------------- screen headings ---
  describe('Screen headings', function () {
    const headings = [
      ['admin', 'Admin Policy Upload'],
      ['tracker', 'Personal Finance Tracker'],
      ['ledger', 'Friend Ledger'],
    ];
    headings.forEach(([screen, expected]) => {
      it(`the ${screen} screen is titled "${expected}"`, async function () {
        await load();
        await h.gotoScreen(ctx.driver, screen);
        const t = (await h.textsCss(ctx.driver, `#screen-${screen} h1`))[0];
        assert.strictEqual(t, expected);
      });
    });

    it('the reasoning screen is titled "XAI Reasoning Panel"', async function () {
      await load();
      const t = (await h.textsCss(ctx.driver, '#screen-reasoning h1'))[0];
      assert.strictEqual(t, 'XAI Reasoning Panel');
    });
  });
});
