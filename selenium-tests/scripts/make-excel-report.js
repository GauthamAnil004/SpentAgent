'use strict';
// Turns mochawesome-report/report.json (written by `npm test`) into an Excel
// workbook: Executive Dashboard, Test Case Details and Module Analysis.
//
//   npm test
//   npm run report:excel
const fs = require('fs');
const path = require('path');
const ExcelJS = require('exceljs');
const { SITE_URL } = require('../lib/config');

const root = path.resolve(__dirname, '..');
const jsonPath = path.join(root, 'mochawesome-report', 'report.json');
if (!fs.existsSync(jsonPath)) {
  console.error(`No ${jsonPath} found. Run "npm test" first.`);
  process.exit(1);
}
const report = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));

// Flatten the nested suites into one row per test.
const rows = [];
function walk(suite, trail) {
  const here = suite.title ? trail.concat(suite.title) : trail;
  (suite.tests || []).forEach((t) => {
    rows.push({
      module: here[0] || '(root)',
      group: here.slice(1).join(' > '),
      name: t.title,
      status: t.state === 'passed' ? 'PASSED' : t.state === 'failed' ? 'FAILED' : 'SKIPPED',
      duration: t.duration || 0,
      error: t.err && t.err.message ? String(t.err.message).split('\n')[0] : '',
    });
  });
  (suite.suites || []).forEach((s) => walk(s, here));
}
(report.results || []).forEach((r) => walk(r, []));
rows.forEach((r, i) => { r.id = `TC_WEB_${String(i + 1).padStart(3, '0')}`; });

const total = rows.length;
const passed = rows.filter((r) => r.status === 'PASSED').length;
const failed = rows.filter((r) => r.status === 'FAILED').length;
const skipped = total - passed - failed;
const passRate = total ? ((passed / total) * 100).toFixed(1) : '0.0';
const durationSec = ((report.stats && report.stats.duration) || rows.reduce((s, r) => s + r.duration, 0)) / 1000;

const GREEN = 'FF2E7D32', RED = 'FFC62828', GREY = 'FF616161', HEAD = 'FF1F3864';
const fill = (argb) => ({ type: 'pattern', pattern: 'solid', fgColor: { argb } });
const headerRow = (ws, values) => {
  const r = ws.addRow(values);
  r.eachCell((c) => { c.font = { bold: true, color: { argb: 'FFFFFFFF' } }; c.fill = fill(HEAD); c.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true }; });
  return r;
};

(async () => {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'SpendAgent Selenium suite';

  // ---- Executive Dashboard
  const dash = wb.addWorksheet('Executive Dashboard', { views: [{ showGridLines: false }] });
  dash.columns = [{ width: 3 }, { width: 28 }, { width: 22 }, { width: 22 }, { width: 14 }, { width: 14 }, { width: 16 }, { width: 18 }];
  dash.getCell('B2').value = 'SPENDAGENT WEB - SELENIUM E2E TEST ANALYSIS DASHBOARD';
  dash.getCell('B2').font = { bold: true, size: 16 };
  dash.getCell('B5').value = 'EXECUTION KPI METRICS';
  dash.getCell('B5').font = { bold: true, size: 12 };
  const kpiLabels = ['TOTAL TESTS', 'PASSED', 'FAILED', 'SKIPPED', 'PASS RATE', 'DURATION', 'STATUS'];
  const status = failed === 0 && total > 0 ? 'ALL PASSED' : 'ACTION REQ.';
  const kpiValues = [total, passed, failed, skipped, `${passRate}%`, `${durationSec.toFixed(1)}s`, status];
  kpiLabels.forEach((l, i) => {
    const lab = dash.getCell(8, i + 2); lab.value = l; lab.font = { bold: true, color: { argb: 'FFFFFFFF' } }; lab.fill = fill(HEAD); lab.alignment = { horizontal: 'center' };
    const val = dash.getCell(7, i + 2); val.value = kpiValues[i]; val.font = { bold: true, size: 14 }; val.alignment = { horizontal: 'center' };
  });
  dash.getCell('C7').font = { bold: true, size: 14, color: { argb: GREEN } };
  dash.getCell('D7').font = { bold: true, size: 14, color: { argb: failed ? RED : GREY } };
  dash.getCell('H7').font = { bold: true, size: 14, color: { argb: failed ? RED : GREEN } };
  dash.getCell('B11').value = 'TEST ENVIRONMENT & CONFIGURATION';
  dash.getCell('B11').font = { bold: true, size: 12 };
  const env = [
    ['Target Application', 'SpendAgent web frontend (HTML/CSS/JS)'],
    ['Site Under Test', SITE_URL],
    ['Browser', 'Google Chrome (headless) via ChromeDriver'],
    ['Backend Handling', 'API stubbed in-page (window.fetch fake) for deterministic runs'],
    ['Execution Date & Time', new Date((report.stats && report.stats.start) || Date.now()).toLocaleString('en-IN')],
    ['Test Engine', 'Mocha + selenium-webdriver 4 + Mochawesome + ExcelJS'],
    ['Node.js', process.version],
  ];
  env.forEach(([k, v], i) => { dash.getCell(13 + i, 2).value = k; dash.getCell(13 + i, 2).font = { bold: true }; dash.getCell(13 + i, 3).value = v; });

  // ---- Test Case Details
  const det = wb.addWorksheet('Test Case Details', { views: [{ state: 'frozen', ySplit: 1 }] });
  det.columns = [{ width: 12 }, { width: 30 }, { width: 28 }, { width: 70 }, { width: 11 }, { width: 14 }, { width: 70 }];
  headerRow(det, ['TC ID', 'Module', 'Group', 'Test Case', 'Status', 'Duration (ms)', 'Error (if any)']);
  rows.forEach((r) => {
    const row = det.addRow([r.id, r.module, r.group, r.name, r.status, r.duration, r.error]);
    const c = row.getCell(5);
    c.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    c.fill = fill(r.status === 'PASSED' ? GREEN : r.status === 'FAILED' ? RED : GREY);
    c.alignment = { horizontal: 'center' };
    row.getCell(4).alignment = { wrapText: true, vertical: 'top' };
  });
  det.autoFilter = { from: 'A1', to: 'G1' };

  // ---- Module Analysis
  const mod = wb.addWorksheet('Module Analysis');
  mod.columns = [{ width: 34 }, { width: 10 }, { width: 10 }, { width: 10 }, { width: 12 }, { width: 18 }];
  headerRow(mod, ['Module', 'Total', 'Passed', 'Failed', 'Pass Rate', 'Avg Duration (ms)']);
  const byModule = new Map();
  rows.forEach((r) => {
    const m = byModule.get(r.module) || { total: 0, passed: 0, failed: 0, ms: 0 };
    m.total++; m.ms += r.duration;
    if (r.status === 'PASSED') m.passed++;
    if (r.status === 'FAILED') m.failed++;
    byModule.set(r.module, m);
  });
  byModule.forEach((m, name) => {
    mod.addRow([name, m.total, m.passed, m.failed, `${((m.passed / m.total) * 100).toFixed(1)}%`, Math.round(m.ms / m.total)]);
  });
  const tot = mod.addRow(['TOTAL', total, passed, failed, `${passRate}%`, total ? Math.round(rows.reduce((s, r) => s + r.duration, 0) / total) : 0]);
  tot.font = { bold: true };

  const argIdx = process.argv.indexOf('--out');
  const explicitOut = (argIdx !== -1 && process.argv[argIdx + 1]) || process.env.EXCEL_OUT;
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const out = explicitOut
    ? path.resolve(explicitOut)
    : path.join(root, 'mochawesome-report', `SpendAgent_Selenium_Test_Analysis_${stamp}.xlsx`);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  await wb.xlsx.writeFile(out);
  console.log(`Excel report written: ${out}`);
  console.log(`${passed}/${total} passed (${passRate}%), ${failed} failed, ${skipped} skipped`);
})();
