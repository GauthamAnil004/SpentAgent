'use strict';
// Date tests are pinned to India time (UTC+05:30) so results do not depend on the machine running them.
process.env.TZ = 'Asia/Kolkata';
// Loads the real frontend (index.html + app.js) into jsdom so its functions can be
// unit-tested directly. Nothing is mocked except fetch, timers and (optionally) the clock.
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

const FRONTEND = process.env.FRONTEND_DIR || path.resolve(__dirname, '..', '..', 'frontend');

function load({ now, fetchImpl } = {}) {
  let html = fs.readFileSync(path.join(FRONTEND, 'index.html'), 'utf8');
  html = html.replace(/<script[^>]*src=["']app\.js["'][^>]*><\/script>/i, '')
             .replace(/<link[^>]*stylesheet[^>]*>/gi, '');
  const appJs = fs.readFileSync(path.join(FRONTEND, 'app.js'), 'utf8');
  const dom = new JSDOM(html, { runScripts: 'dangerously', url: 'http://localhost/' });
  const w = dom.window;

  const calls = [];
  w.fetch = fetchImpl
    ? (...a) => { calls.push(a); return fetchImpl(...a); }
    : (...a) => { calls.push(a); return Promise.resolve({ ok: true, status: 200, json: async () => ({ expenses: [], records: [] }) }); };
  w.__calls = calls;

  const timers = [];
  w.setTimeout = (fn, ms) => { timers.push({ fn, ms }); return timers.length; };
  w.__timers = timers;

  if (now) {
    const RealDate = w.Date;
    w.Date = class extends RealDate {
      constructor(...a) { if (a.length === 0) super(now); else super(...a); }
      static now() { return new RealDate(now).getTime(); }
    };
  }

  const s = w.document.createElement('script');
  s.textContent = appJs;
  w.document.body.appendChild(s);
  w.document.dispatchEvent(new w.Event('DOMContentLoaded'));
  return w;
}

const $ = (w, id) => w.document.getElementById(id);
const has = (w, id, cls) => $(w, id).classList.contains(cls);
const tick = () => new Promise((r) => setImmediate(r));
const file = (w, name, type) => new w.File(['x'], name, { type });

module.exports = { load, $, has, tick, file };
