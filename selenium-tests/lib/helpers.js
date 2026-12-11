'use strict';
// Shared helpers for the SpendAgent Selenium suite.
//
// Design notes
// ------------
// * The frontend under test is the real, deployed HTML/CSS/JS.
// * The Render backend is free-tier (cold starts, rate limits), so every test
//   installs a small in-page fake of window.fetch right after the page loads.
//   The fake records every request (method, path, JSON body) and answers
//   with deterministic data, which makes the tests fast and repeatable while
//   still exercising 100% of the real frontend code.
// * Page text is read through textContent (not WebElement#getText) so CSS
//   such as text-transform cannot change what the assertions see.
// * ChromeDriver can only type BMP characters, so emoji / astral characters
//   are set through setValue() instead of sendKeys.

const { Builder, By, until, Key } = require('selenium-webdriver');
const chrome = require('selenium-webdriver/chrome');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { SITE_URL } = require('./config');

const TMP_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'spendagent-selenium-'));
const SCREENSHOT_DIR = path.resolve(__dirname, '..', 'screenshots');

// ---------------------------------------------------------------- driver ---
async function buildDriver(width = 1280, height = 900) {
  const options = new chrome.Options();
  const args = [
    '--no-sandbox',
    '--disable-dev-shm-usage',
    '--disable-gpu',
    '--lang=en-US',
    `--window-size=${width},${height}`,
  ];
  if (process.env.HEADED !== '1') args.unshift('--headless=new');
  options.addArguments(...args);
  // 'eager' returns once the DOM is ready, so a slow Google Fonts request
  // can never stall a test.
  options.setPageLoadStrategy('eager');
  if (process.env.CHROME_BIN) options.setChromeBinaryPath(process.env.CHROME_BIN);
  return new Builder().forBrowser('chrome').setChromeOptions(options).build();
}

async function setViewport(driver, width, height) {
  await driver.manage().window().setRect({ x: 0, y: 0, width, height });
}

// ---------------------------------------------------------- fake backend ---
// This function is serialised and executed INSIDE the page, so it must be
// fully self-contained (no references to Node variables).
function mockInstaller(cfg) {
  var db = {
    expenses: (cfg.expenses || []).map(function (e) { return Object.assign({}, e); }),
    ledger: (cfg.ledger || []).map(function (r) { return Object.assign({ status: 'pending' }, r); }),
    nextId: 1000,
  };
  window.__db = db;
  window.__calls = [];
  window.__overrides = cfg.overrides || {};

  function route(method, path, body) {
    var m;
    if (method === 'POST' && path === '/api/submit-receipt') {
      return { body: cfg.receipt || {
        transaction_id: 'txn-001', status: 'approved',
        extracted_data: { merchant: 'Test Cafe', amount: 12.5, date: '2026-01-15', description: 'Team lunch' },
      } };
    }
    if (method === 'GET' && (m = path.match(/^\/api\/get-xai-reasoning\/(.+)$/))) {
      return { body: cfg.xai || {
        status: 'approved', confidence_score: 0.92,
        policy_citation: 'Section 4.2: Meals under $50 are reimbursable.',
        reasoning_steps: [
          { step_number: 1, observation: 'Amount is $12.50', conclusion: 'Within meal limit' },
          { step_number: 2, observation: 'Merchant is a cafe', conclusion: 'Eligible category' },
        ],
        reasoning: 'The receipt complies with the meal policy.',
      } };
    }
    if (method === 'POST' && path === '/api/upload-policy') {
      return { body: cfg.policy || { message: 'Policy uploaded and indexed successfully.' } };
    }
    if (method === 'POST' && path === '/api/chat') {
      var reply = cfg.chatReply !== undefined ? cfg.chatReply : 'Echo: ' + (body && body.message);
      return { body: { response: reply } };
    }
    if (method === 'GET' && path === '/api/personal/expenses') {
      return { body: { expenses: db.expenses } };
    }
    if (method === 'POST' && path === '/api/personal/add-expense') {
      db.expenses.push({ id: db.nextId++, amount: body.amount, category: body.category, description: body.description, date: body.date });
      return { body: { message: 'Expense added' } };
    }
    if (method === 'DELETE' && (m = path.match(/^\/api\/personal\/expense\/(\d+)$/))) {
      db.expenses = db.expenses.filter(function (e) { return String(e.id) !== m[1]; });
      return { body: { message: 'Expense deleted' } };
    }
    if (method === 'GET' && path === '/api/personal/analyze') {
      return { body: { analysis: cfg.analysis !== undefined ? cfg.analysis : 'Mock AI analysis: most of your spending is on food.' } };
    }
    if (method === 'GET' && path === '/api/ledger/records') {
      return { body: { records: db.ledger } };
    }
    if (method === 'POST' && path === '/api/ledger/add') {
      db.ledger.push({
        id: db.nextId++, friend_name: body.friend_name, amount: body.amount, type: body.type,
        description: body.description, date: body.date, expected_return_date: body.expected_return_date, status: 'pending',
      });
      return { body: { message: 'Entry added' } };
    }
    if (method === 'PATCH' && (m = path.match(/^\/api\/ledger\/settle\/(\d+)$/))) {
      db.ledger.forEach(function (r) { if (String(r.id) === m[1]) r.status = 'settled'; });
      return { body: { message: 'Settled' } };
    }
    if (method === 'DELETE' && (m = path.match(/^\/api\/ledger\/delete\/(\d+)$/))) {
      db.ledger = db.ledger.filter(function (r) { return String(r.id) !== m[1]; });
      return { body: { message: 'Deleted' } };
    }
    return { status: 404, body: { detail: 'No mock route for ' + method + ' ' + path } };
  }

  window.fetch = function (url, opts) {
    opts = opts || {};
    var method = (opts.method || 'GET').toUpperCase();
    var path = String(url).replace(/^https?:\/\/[^\/]+/, '');
    var bodyJson = null;
    if (typeof opts.body === 'string') {
      try { bodyJson = JSON.parse(opts.body); } catch (e) { bodyJson = null; }
    } else if (opts.body && typeof opts.body.get === 'function') {
      var f = opts.body.get('file');
      bodyJson = f ? { fileName: f.name, fileType: f.type, fileSize: f.size } : {};
    }
    window.__calls.push({ method: method, path: path, body: bodyJson });

    var key = method + ' ' + path;
    var ov = window.__overrides[key];
    if (!ov) {
      Object.keys(window.__overrides).forEach(function (k) {
        if (!ov && k.charAt(k.length - 1) === '*' && key.indexOf(k.slice(0, -1)) === 0) ov = window.__overrides[k];
      });
    }
    var out = ov || route(method, path, bodyJson);

    return new Promise(function (resolve, reject) {
      if (out.hang) return; // never settles: lets tests observe loading states
      function settle() {
        if (out.networkError) return reject(new TypeError('Failed to fetch'));
        var text = out.raw !== undefined ? out.raw : JSON.stringify(out.body === undefined ? {} : out.body);
        resolve(new Response(text, { status: out.status || 200, headers: { 'Content-Type': 'application/json' } }));
      }
      if (out.delay) setTimeout(settle, out.delay); else settle();
    });
  };
}

// ----------------------------------------------------------- page opening ---
async function open(driver, cfg = {}) {
  await driver.get(SITE_URL);
  await driver.wait(until.elementLocated(By.id('expense-date')), 20000, 'site did not load');
  await driver.wait(async () => driver.executeScript(
    "var d=document.getElementById('expense-date');" +
    "return !!d && d.value !== '' && typeof window.navigate === 'function';"
  ), 20000, 'app.js did not initialise');
  await driver.executeScript(mockInstaller, cfg);
}

// ------------------------------------------------------------- DOM reads ---
const byId = (driver, id) => driver.findElement(By.id(id));

const text = (driver, id) => driver.executeScript(
  "var e=document.getElementById(arguments[0]); return e ? e.textContent.trim() : null;", id);

const value = (driver, id) => driver.executeScript(
  "var e=document.getElementById(arguments[0]); return e ? e.value : null;", id);

const attr = (driver, id, name) => driver.executeScript(
  "var e=document.getElementById(arguments[0]); return e ? e.getAttribute(arguments[1]) : null;", id, name);

const hasClass = (driver, id, cls) => driver.executeScript(
  "var e=document.getElementById(arguments[0]); return !!e && e.classList.contains(arguments[1]);", id, cls);

const isHiddenClass = (driver, id) => hasClass(driver, id, 'hidden');

const exists = (driver, id) => driver.executeScript(
  "return !!document.getElementById(arguments[0]);", id);

// "Displayed" = visible to the user: rendered (not display:none /
// visibility:hidden on the element or any ancestor, non-zero box) and faded in.
// Screens, the result card, the chat panel and tab content enter with CSS
// animations that start at opacity 0, so an element that is rendered but
// still fading in ('fading': effective opacity <= 0.9 while an animation runs
// on it or an ancestor) is polled until the fade finishes. An element that is
// not rendered returns false at once, so negative checks stay fast.
const VISIBILITY_STATE = `
  // arguments[0] is an element id or a WebElement (found with any locator).
  var el = typeof arguments[0] === 'string' ? document.getElementById(arguments[0]) : arguments[0];
  if (!el) return 'hidden';
  var opacity = 1, animating = false;
  for (var n = el; n && n.nodeType === 1; n = n.parentElement) {
    var cs = getComputedStyle(n);
    if (cs.display === 'none' || cs.visibility === 'hidden') return 'hidden';
    opacity *= parseFloat(cs.opacity);
    if (n.getAnimations().some(function (a) { return a.playState === 'running' || a.playState === 'pending'; })) animating = true;
  }
  var r = el.getBoundingClientRect();
  if (!(r.width > 0 && r.height > 0)) return 'hidden';
  return animating && opacity <= 0.9 ? 'fading' : 'visible';
`;

async function isDisplayed(driver, id, timeout = 3000) { // id: element id or WebElement
  let state = await driver.executeScript(VISIBILITY_STATE, id);
  if (state === 'fading') {
    await driver.wait(async () => (state = await driver.executeScript(VISIBILITY_STATE, id)) !== 'fading', timeout)
      .catch(() => { /* still fading after the timeout: report it as not displayed */ });
  }
  return state === 'visible';
}

const countCss = (driver, selector) => driver.executeScript(
  "return document.querySelectorAll(arguments[0]).length;", selector);

const textsCss = (driver, selector) => driver.executeScript(
  "return Array.prototype.map.call(document.querySelectorAll(arguments[0]), function(e){return e.textContent.trim();});",
  selector);

// Local calendar date (the app defaults its date fields to the user's local day, not the UTC day).
const todayISO = (driver) => driver.executeScript(
  "var d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');");

// ----------------------------------------------------------------- input ---
async function typeInto(driver, id, val) {
  const el = await byId(driver, id);
  await el.clear();
  if (val !== '' && val !== undefined && val !== null) await el.sendKeys(String(val));
}

// Sets a value directly (dates, emoji and other characters sendKeys cannot type).
async function setValue(driver, id, val) {
  await driver.executeScript(
    "var e=document.getElementById(arguments[0]); e.value=arguments[1];" +
    "e.dispatchEvent(new Event('input',{bubbles:true})); e.dispatchEvent(new Event('change',{bubbles:true}));",
    id, val);
}

async function selectOptionByIndex(driver, selectId, index) {
  await driver.findElement(By.css(`#${selectId} option:nth-child(${index + 1})`)).click();
}

async function selectOptionByValue(driver, selectId, val) {
  await driver.findElement(By.css(`#${selectId} option[value="${val}"]`)).click();
}

const optionValues = (driver, selectId) => driver.executeScript(
  "return Array.prototype.map.call(document.getElementById(arguments[0]).options, function(o){return o.value;});", selectId);

const optionTexts = (driver, selectId) => driver.executeScript(
  "return Array.prototype.map.call(document.getElementById(arguments[0]).options, function(o){return o.text.trim();});", selectId);

// ----------------------------------------------------------- navigation ----
const activeScreens = (driver) => driver.executeScript(
  "return Array.prototype.map.call(document.querySelectorAll('.screen.active'), function(e){return e.id;});");

const activeNavs = (driver) => driver.executeScript(
  "return Array.prototype.map.call(document.querySelectorAll('.nav-btn.active'), function(e){return e.id;});");

async function waitScreen(driver, name, timeout = 8000) {
  await driver.wait(async () => {
    const a = await activeScreens(driver);
    return a.length === 1 && a[0] === `screen-${name}`;
  }, timeout, `screen-${name} did not become the only active screen`);
}

async function clickNav(driver, name) {
  await byId(driver, `nav-${name}`).then((el) => el.click());
}

async function gotoScreen(driver, name) {
  await clickNav(driver, name);
  await waitScreen(driver, name);
  if (name === 'ledger') {
    await driver.wait(async () => !(await text(driver, 'ledger-list')).includes('Loading...'), 8000,
      'ledger list never finished loading');
  }
  if (name === 'tracker') {
    await driver.wait(async () => (await getCalls(driver)).some((c) => c.path === '/api/personal/expenses'), 8000);
    await driver.sleep(150);
  }
}

// ------------------------------------------------------------ request log ---
const getCalls = (driver) => driver.executeScript('return window.__calls || [];');

async function callsTo(driver, method, pathPrefix) {
  const calls = await getCalls(driver);
  return calls.filter((c) => c.method === method && c.path.startsWith(pathPrefix));
}

async function waitForCall(driver, method, pathPrefix, timeout = 8000) {
  await driver.wait(async () => (await callsTo(driver, method, pathPrefix)).length > 0, timeout,
    `no ${method} ${pathPrefix} request was made`);
  const calls = await callsTo(driver, method, pathPrefix);
  return calls[calls.length - 1];
}

// ----------------------------------------------------------------- toast ----
const toastText = (driver) => driver.executeScript(
  "var t=document.getElementById('error-toast');" +
  "return t.classList.contains('hidden') ? null : document.getElementById('error-message').textContent;");

async function waitToast(driver, expected, timeout = 8000) {
  let last = null;
  await driver.wait(async () => {
    last = await toastText(driver);
    return last !== null && last.includes(expected);
  }, timeout, `toast containing "${expected}" did not appear (last toast: ${JSON.stringify(last)})`);
}

async function assertNoToast(driver, assert, settleMs = 600) {
  await driver.sleep(settleMs);
  assert.strictEqual(await toastText(driver), null, 'no error toast should be visible');
}

// ----------------------------------------------------------------- files ----
// Smallest valid PNG; the bytes are irrelevant to the frontend, only the
// file name / MIME type (derived from the extension) matter.
const PNG_BYTES = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYGD4DwABBAEAHnOcQAAAAABJRU5ErkJggg==', 'base64');
const PDF_BYTES = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');

function makeFile(name, bytes) {
  const p = path.join(TMP_DIR, name);
  fs.writeFileSync(p, bytes !== undefined ? bytes : PNG_BYTES);
  return p;
}
const makeImage = (name) => makeFile(name, PNG_BYTES);
const makePdf = (name) => makeFile(name, PDF_BYTES);
const makeText = (name) => makeFile(name, Buffer.from('plain text content'));

// File inputs carry the `hidden` attribute, which Selenium refuses to type
// into. Reveal the input first, exactly as a user-facing file picker would be.
async function attachFile(driver, inputId, filePath) {
  await driver.executeScript(
    "var e=document.getElementById(arguments[0]); e.removeAttribute('hidden');" +
    "e.style.display='block'; e.style.visibility='visible'; e.style.opacity='1';" +
    "e.style.position='fixed'; e.style.top='0'; e.style.left='0'; e.style.width='20px'; e.style.height='20px';",
    inputId);
  await byId(driver, inputId).then((el) => el.sendKeys(filePath));
}

async function dropFile(driver, areaId, fileName, mime) {
  await driver.executeScript(function (areaId, name, mime) {
    var dt = new DataTransfer();
    dt.items.add(new File(['x'], name, { type: mime }));
    document.getElementById(areaId).dispatchEvent(
      new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
  }, areaId, fileName, mime);
}

async function fireDragEvent(driver, areaId, type) {
  await driver.executeScript(function (areaId, type) {
    document.getElementById(areaId).dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true }));
  }, areaId, type);
}

// ------------------------------------------------------- feature helpers ----
async function submitReceipt(driver, fileName = 'receipt.png') {
  await attachFile(driver, 'receipt-input', makeImage(fileName));
  await driver.wait(async () => !(await byId(driver, 'submit-receipt-btn').then((e) => e.getAttribute('disabled'))), 5000);
  await byId(driver, 'submit-receipt-btn').then((e) => e.click());
}

async function submitReceiptAndWait(driver, fileName) {
  await submitReceipt(driver, fileName);
  await driver.wait(async () => !(await isHiddenClass(driver, 'result-card')), 10000, 'result card never appeared');
}

async function goToReasoning(driver) {
  await submitReceiptAndWait(driver);
  await byId(driver, 'view-reasoning-btn').then((e) => e.click());
  await waitScreen(driver, 'reasoning');
}

async function waitReasoningLoaded(driver) {
  await driver.wait(async () => !(await isHiddenClass(driver, 'reasoning-content')), 10000, 'reasoning content never appeared');
}

async function addExpenseViaUi(driver, { amount, desc, date, categoryIndex } = {}) {
  if (categoryIndex !== undefined) await selectOptionByIndex(driver, 'expense-category', categoryIndex);
  if (amount !== undefined) await typeInto(driver, 'expense-amount', amount);
  if (desc !== undefined) await typeInto(driver, 'expense-desc', desc);
  if (date !== undefined) await setValue(driver, 'expense-date', date);
  await byId(driver, 'add-expense-btn').then((e) => e.click());
}

async function showLedgerAddTab(driver) {
  await driver.findElement(By.css('#screen-ledger .tabs .tab-btn:nth-child(1)')).then((e) => e.click());
  await driver.wait(async () => hasClass(driver, 'ledger-add', 'active'), 5000);
}

async function showLedgerViewTab(driver) {
  await driver.findElement(By.css('#screen-ledger .tabs .tab-btn:nth-child(2)')).then((e) => e.click());
  await driver.wait(async () => hasClass(driver, 'ledger-view', 'active'), 5000);
}

async function fillLedgerForm(driver, f = {}) {
  if (f.name !== undefined) await typeInto(driver, 'ledger-name', f.name);
  if (f.amount !== undefined) await typeInto(driver, 'ledger-amount', f.amount);
  if (f.type !== undefined) await selectOptionByValue(driver, 'ledger-type', f.type);
  if (f.desc !== undefined) await typeInto(driver, 'ledger-desc', f.desc);
  if (f.date !== undefined) await setValue(driver, 'ledger-date', f.date);
  if (f.returnDate !== undefined) await setValue(driver, 'ledger-return-date', f.returnDate);
}

async function openLedgerAddForm(driver) {
  await gotoScreen(driver, 'ledger');
  await showLedgerAddTab(driver);
}

async function submitLedgerForm(driver) {
  await byId(driver, 'add-ledger-btn').then((e) => e.click());
}

async function openChat(driver) {
  await byId(driver, 'chat-toggle-btn').then((e) => e.click());
  await driver.wait(async () => !(await isHiddenClass(driver, 'chat-panel')), 5000, 'chat panel did not open');
}

async function sendChat(driver, message, { viaEnter = false } = {}) {
  await typeInto(driver, 'chat-input', message);
  if (viaEnter) await byId(driver, 'chat-input').then((e) => e.sendKeys(Key.ENTER));
  else await byId(driver, 'send-chat-btn').then((e) => e.click());
}

const chatMessages = (driver) => driver.executeScript(
  "return Array.prototype.map.call(document.querySelectorAll('#chat-messages .chat-message'), function(e){" +
  "return {cls: e.className, text: e.textContent.trim()};});");

async function waitChatCount(driver, n, timeout = 8000) {
  let last = [];
  await driver.wait(async () => {
    last = await chatMessages(driver);
    return last.length >= n;
  }, timeout, `expected ${n} chat messages, saw ${last.length}`);
  return last;
}

// -------------------------------------------------------- mocha plumbing ----
// Saves a screenshot for every failed test to ./screenshots.
function screenshotOnFailure(getDriver) {
  afterEach(async function () {
    const t = this.currentTest;
    const d = getDriver();
    if (!t || t.state !== 'failed' || !d) return;
    try {
      fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
      const png = await d.takeScreenshot();
      const safe = t.fullTitle().replace(/[^a-z0-9]+/gi, '_').slice(0, 120);
      fs.writeFileSync(path.join(SCREENSHOT_DIR, `${safe}.png`), png, 'base64');
    } catch (e) { /* screenshots are best-effort */ }
  });
}

// Standard per-file scaffolding: one browser per file, a fresh page load
// (and fresh fake backend) per test.
function suite(title, body, { width = 1280, height = 900, cfg = {} } = {}) {
  describe(title, function () {
    this.timeout(60000);
    const ctx = { driver: null };
    before(async function () { ctx.driver = await buildDriver(width, height); });
    after(async function () { if (ctx.driver) await ctx.driver.quit(); });
    screenshotOnFailure(() => ctx.driver);
    body(ctx);
  });
}

module.exports = {
  By, until, Key, SITE_URL, TMP_DIR,
  buildDriver, setViewport, open, suite,
  byId, text, value, attr, hasClass, isHiddenClass, exists, isDisplayed, countCss, textsCss, todayISO,
  typeInto, setValue, selectOptionByIndex, selectOptionByValue, optionValues, optionTexts,
  activeScreens, activeNavs, waitScreen, clickNav, gotoScreen,
  getCalls, callsTo, waitForCall,
  toastText, waitToast, assertNoToast,
  makeFile, makeImage, makePdf, makeText, attachFile, dropFile, fireDragEvent,
  submitReceipt, submitReceiptAndWait, goToReasoning, waitReasoningLoaded,
  addExpenseViaUi, showLedgerAddTab, showLedgerViewTab, fillLedgerForm, openLedgerAddForm, submitLedgerForm,
  openChat, sendChat, chatMessages, waitChatCount,
};
