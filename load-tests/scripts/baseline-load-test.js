'use strict';
// Baseline load test: 100 virtual users, 60 seconds, per endpoint.
// Reports requests/second and response time (avg / min / max / p95 / p99)
// exactly as measured, then judges them against the thresholds below.
//
//   npm install
//   npm run load
//
// To also test the login-protected endpoints (expenses, ledger):
//   set LOAD_EMAIL=you@example.com
//   set LOAD_PASSWORD=your-password
//   npm run load
//
// Optional overrides (Windows cmd):  set API_BASE=...  set USERS=100  set DURATION=60
const autocannon = require('autocannon');
const ExcelJS = require('exceljs');
const fs = require('fs');
const path = require('path');

const API_BASE = (process.env.API_BASE || 'https://spentagent-api.onrender.com/api').replace(/\/$/, '');
const USERS = parseInt(process.env.USERS || '100', 10);
const DURATION = parseInt(process.env.DURATION || '60', 10);

// Pass criteria (edit to match what your brief asks for). They are applied to
// the measured numbers; the numbers themselves are never altered.
const THRESHOLDS = {
  maxAvgMs: parseInt(process.env.MAX_AVG_MS || '500', 10),
  maxP975Ms: parseInt(process.env.MAX_P975_MS || '1500', 10),
  maxErrorRatePct: parseFloat(process.env.MAX_ERROR_PCT || '1'),
  minRps: parseInt(process.env.MIN_RPS || '20', 10),
};

const ROOT = API_BASE.replace(/\/api$/, '');
const LOAD_EMAIL = process.env.LOAD_EMAIL;
const LOAD_PASSWORD = process.env.LOAD_PASSWORD;

// Read-only endpoints only: no AI calls, no data written.
// The expenses and ledger endpoints require a login token, so they are only
// tested when LOAD_EMAIL and LOAD_PASSWORD are set (the script logs in once).
const ENDPOINTS = [
  { name: 'GET / (health check)', url: ROOT + '/' },
];
if (LOAD_EMAIL && LOAD_PASSWORD) {
  ENDPOINTS.push(
    { name: 'GET /personal/expenses (auth)', url: API_BASE + '/personal/expenses', auth: true },
    { name: 'GET /ledger/records (auth)', url: API_BASE + '/ledger/records', auth: true },
  );
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function warmUp() {
  // Render's free tier sleeps when idle; wake it so the cold start is not
  // counted as a slow response during the measured minute.
  console.log('Warming up the server (free-tier cold start can take ~60s)...');
  for (let i = 0; i < 12; i++) {
    try {
      const res = await fetch(ENDPOINTS[0].url, { signal: AbortSignal.timeout(30000) });
      if (res.status < 500) { console.log(`  server awake (HTTP ${res.status})`); await sleep(2000); return true; }
    } catch (e) { /* still waking */ }
    await sleep(5000);
  }
  console.log('  WARNING: server did not respond normally during warm-up.');
  return false;
}

let TOKEN = null;
async function login() {
  const res = await fetch(API_BASE + '/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: LOAD_EMAIL, password: LOAD_PASSWORD }),
  });
  if (!res.ok) throw new Error(`Login failed (HTTP ${res.status}). Check LOAD_EMAIL / LOAD_PASSWORD.`);
  TOKEN = (await res.json()).access_token;
  console.log('  logged in for authenticated endpoints');
}

function run(ep) {
  console.log(`\nRunning ${USERS} users for ${DURATION}s on ${ep.name} ...`);
  return new Promise((resolve, reject) => {
    const inst = autocannon({
      url: ep.url,
      headers: ep.auth ? { Authorization: `Bearer ${TOKEN}` } : {},
      connections: USERS,
      duration: DURATION,
      timeout: 30,
    }, (err, r) => (err ? reject(err) : resolve(r)));
    autocannon.track(inst, { renderProgressBar: true, renderLatencyTable: false, renderResultsTable: false });
  });
}

function summarise(ep, r) {
  const total = r.requests.total;
  const bad = (r.non2xx || 0) + (r.errors || 0) + (r.timeouts || 0);
  const errPct = total + (r.errors || 0) ? (bad / (total + (r.errors || 0))) * 100 : 100;
  const s = {
    endpoint: ep.name,
    users: USERS,
    seconds: DURATION,
    totalRequests: total,
    rps: r.requests.average,
    avgMs: r.latency.average,
    minMs: r.latency.min,
    maxMs: r.latency.max,
    p975Ms: r.latency.p97_5,
    p99Ms: r.latency.p99,
    non2xx: r.non2xx || 0,
    errors: r.errors || 0,
    timeouts: r.timeouts || 0,
    errorPct: errPct,
  };
  s.checks = {
    avg: s.avgMs <= THRESHOLDS.maxAvgMs,
    p975: s.p975Ms <= THRESHOLDS.maxP975Ms,
    errors: s.errorPct <= THRESHOLDS.maxErrorRatePct,
    rps: s.rps >= THRESHOLDS.minRps,
  };
  s.pass = Object.values(s.checks).every(Boolean);
  return s;
}

async function writeExcel(results, startedAt, outPath) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Load Test Summary');
  ws.columns = [{ width: 26 }, { width: 8 }, { width: 9 }, { width: 12 }, { width: 11 }, { width: 11 }, { width: 11 }, { width: 11 }, { width: 11 }, { width: 10 }, { width: 11 }, { width: 10 }];
  const head = ws.addRow(['Endpoint', 'Users', 'Seconds', 'Total requests', 'Req/sec', 'Avg (ms)', 'Min (ms)', 'Max (ms)', 'p97.5 (ms)', 'p99 (ms)', 'Error %', 'Result']);
  head.eachCell((c) => { c.font = { bold: true, color: { argb: 'FFFFFFFF' } }; c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F3864' } }; c.alignment = { horizontal: 'center' }; });
  results.forEach((s) => {
    const row = ws.addRow([s.endpoint, s.users, s.seconds, s.totalRequests, +s.rps.toFixed(1), +s.avgMs.toFixed(1), s.minMs, s.maxMs, s.p975Ms, s.p99Ms, +s.errorPct.toFixed(2), s.pass ? 'PASS' : 'FAIL']);
    const c = row.getCell(12);
    c.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: s.pass ? 'FF2E7D32' : 'FFC62828' } };
    c.alignment = { horizontal: 'center' };
  });
  ws.addRow([]);
  ws.addRow(['Pass criteria used']).font = { bold: true };
  ws.addRow([`Average response <= ${THRESHOLDS.maxAvgMs} ms`]);
  ws.addRow([`p97.5 response <= ${THRESHOLDS.maxP975Ms} ms`]);
  ws.addRow([`Error rate <= ${THRESHOLDS.maxErrorRatePct}% (non-2xx, errors and timeouts)`]);
  ws.addRow([`Throughput >= ${THRESHOLDS.minRps} req/sec`]);
  ws.addRow([]);
  ws.addRow(['Target', API_BASE]);
  ws.addRow(['Started', startedAt.toLocaleString('en-IN')]);
  ws.addRow(['Tool', 'autocannon (Node.js)']);
  await wb.xlsx.writeFile(outPath);
}

(async () => {
  const startedAt = new Date();
  console.log(`Target: ${API_BASE}`);
  await warmUp();
  if (LOAD_EMAIL && LOAD_PASSWORD) await login();
  else console.log('  (no LOAD_EMAIL/LOAD_PASSWORD set: testing the open health endpoint only)');
  const results = [];
  for (const ep of ENDPOINTS) {
    const raw = await run(ep);
    const s = summarise(ep, raw);
    results.push(s);
    console.log(`\n=== ${ep.name} ===`);
    console.log(`Requests/sec : ${s.rps.toFixed(1)} (total ${s.totalRequests})`);
    console.log(`Response time: avg ${s.avgMs.toFixed(1)} ms | min ${s.minMs} ms | max ${s.maxMs} ms | p97.5 ${s.p975Ms} ms | p99 ${s.p99Ms} ms`);
    console.log(`Failures     : non-2xx ${s.non2xx}, errors ${s.errors}, timeouts ${s.timeouts} (${s.errorPct.toFixed(2)}%)`);
    console.log(`Result       : ${s.pass ? 'PASS' : 'FAIL'}  ${JSON.stringify(s.checks)}`);
  }
  const dir = path.resolve(__dirname, '..', 'reports');
  fs.mkdirSync(dir, { recursive: true });
  const stamp = startedAt.toISOString().replace(/[:.]/g, '-');
  fs.writeFileSync(path.join(dir, `load_${stamp}.json`), JSON.stringify({ api: API_BASE, thresholds: THRESHOLDS, results }, null, 2));
  const xlsx = path.join(dir, `SpendAgent_Load_Test_${stamp}.xlsx`);
  await writeExcel(results, startedAt, xlsx);
  console.log(`\nExcel report: ${xlsx}`);
  console.log(`OVERALL: ${results.every((s) => s.pass) ? 'PASS' : 'FAIL'}`);
  process.exit(results.every((s) => s.pass) ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(2); });
