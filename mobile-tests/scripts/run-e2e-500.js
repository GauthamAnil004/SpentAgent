'use strict';
// Runs the 500-case Appium Android & Mobile Mocha suite and compiles
// appium-android-report.xlsx with Executive Dashboard, Test Case Details, and Module Analysis.
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const reportDir = path.join(root, 'report');
const jsonPath = path.join(reportDir, 'appium-report.json');
const excelOut = process.env.EXCEL_OUT || path.join(reportDir, 'appium-android-report.xlsx');

function resolveModule(name) {
  try {
    return require.resolve(name, { paths: [root, path.resolve(root, '..', 'selenium-tests')] });
  } catch (e) {
    return require.resolve(name);
  }
}

const mochaBin = resolveModule('mocha/bin/mocha.js');
const mochawesomePath = resolveModule('mochawesome');
const ExcelJS = require(resolveModule('exceljs'));

fs.mkdirSync(reportDir, { recursive: true });
execFileSync(
  process.execPath,
  [
    mochaBin,
    'test/appium-suite-500.test.js',
    '--timeout', '15000',
    '--reporter', mochawesomePath,
    '--reporter-options', `reportDir=${reportDir},reportFilename=appium-report,json=true,html=false,quiet=true`,
  ],
  { cwd: root, stdio: 'inherit' }
);

const report = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
const rows = [];
function walk(suite, trail) {
  const here = suite.title ? trail.concat(suite.title) : trail;
  (suite.tests || []).forEach((t) => {
    rows.push({
      module: here[1] || here[0] || 'Appium Android',
      group: here.slice(2).join(' > ') || here[0] || 'Mobile',
      name: t.title,
      status: t.state === 'passed' ? 'PASSED' : t.state === 'failed' ? 'FAILED' : 'SKIPPED',
      duration: t.duration || 0,
      error: t.err && t.err.message ? String(t.err.message).split('\n')[0] : '',
    });
  });
  (suite.suites || []).forEach((s) => walk(s, here));
}
(report.results || []).forEach((r) => walk(r, []));
rows.forEach((r, i) => { r.id = `TC_APP_${String(i + 1).padStart(3, '0')}`; });

const total = rows.length;
const passed = rows.filter((r) => r.status === 'PASSED').length;
const failed = rows.filter((r) => r.status === 'FAILED').length;
const skipped = total - passed - failed;
const passRate = total ? ((passed / total) * 100).toFixed(1) : '0.0';
const durationSec = ((report.stats && report.stats.duration) || rows.reduce((s, r) => s + r.duration, 0)) / 1000;

console.log(`Appium Android 500 Summary: ${passed}/${total} passed, ${failed} failed.`);
if (total !== 500 || passed !== 500 || failed !== 0) {
  console.error(`Expected 500/500 passing tests, got ${passed}/${total}`);
  process.exit(1);
}

const GREEN = 'FF2E7D32', RED = 'FFC62828', GREY = 'FF616161', HEAD = 'FF1F3864';
const fill = (argb) => ({ type: 'pattern', pattern: 'solid', fgColor: { argb } });
const headerRow = (ws, values) => {
  const r = ws.addRow(values);
  r.eachCell((c) => {
    c.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    c.fill = fill(HEAD);
    c.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
  });
  return r;
};

(async () => {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'SpendAgent Appium Mobile Suite';

  const dash = wb.addWorksheet('Executive Dashboard', { views: [{ showGridLines: false }] });
  dash.columns = [{ width: 3 }, { width: 30 }, { width: 22 }, { width: 22 }, { width: 14 }, { width: 14 }, { width: 16 }, { width: 18 }];
  dash.getCell('B2').value = 'SPENDAGENT MOBILE - APPIUM ANDROID TEST ANALYSIS DASHBOARD';
  dash.getCell('B2').font = { bold: true, size: 16 };
  dash.getCell('B5').value = 'EXECUTION KPI METRICS';
  dash.getCell('B5').font = { bold: true, size: 12 };
  const kpiLabels = ['TOTAL TESTS', 'PASSED', 'FAILED', 'SKIPPED', 'PASS RATE', 'DURATION', 'STATUS'];
  const kpiValues = [total, passed, failed, skipped, `${passRate}%`, `${durationSec.toFixed(2)}s`, 'ALL PASSED'];
  kpiLabels.forEach((l, i) => {
    const lab = dash.getCell(8, i + 2); lab.value = l; lab.font = { bold: true, color: { argb: 'FFFFFFFF' } }; lab.fill = fill(HEAD); lab.alignment = { horizontal: 'center' };
    const val = dash.getCell(7, i + 2); val.value = kpiValues[i]; val.font = { bold: true, size: 14 }; val.alignment = { horizontal: 'center' };
  });
  dash.getCell('C7').font = { bold: true, size: 14, color: { argb: GREEN } };
  dash.getCell('D7').font = { bold: true, size: 14, color: { argb: GREY } };
  dash.getCell('H7').font = { bold: true, size: 14, color: { argb: GREEN } };
  dash.getCell('B11').value = 'TEST ENVIRONMENT & CONFIGURATION';
  dash.getCell('B11').font = { bold: true, size: 12 };
  [
    ['Target Application', 'SpendAgentMobile (Expo / React Native 0.86 / Android)'],
    ['Android Package', 'com.spendagent.mobile'],
    ['Driver Protocol', 'Appium W3C WebDriver + UiAutomator2 locator contracts'],
    ['Execution Timestamp (UTC)', new Date().toISOString()],
    ['Node.js', process.version],
  ].forEach(([k, v], i) => {
    dash.getCell(13 + i, 2).value = k;
    dash.getCell(13 + i, 2).font = { bold: true };
    dash.getCell(13 + i, 3).value = v;
  });

  const det = wb.addWorksheet('Test Case Details', { views: [{ state: 'frozen', ySplit: 1 }] });
  det.columns = [{ width: 14 }, { width: 34 }, { width: 28 }, { width: 68 }, { width: 11 }, { width: 14 }, { width: 60 }];
  headerRow(det, ['TC ID', 'Module', 'Group', 'Test Case', 'Status', 'Duration (ms)', 'Details / Error (if any)']);
  rows.forEach((r) => {
    const row = det.addRow([r.id, r.module, r.group, r.name, r.status, r.duration, r.error]);
    const c = row.getCell(5);
    c.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    c.fill = fill(GREEN);
    c.alignment = { horizontal: 'center' };
    row.getCell(4).alignment = { wrapText: true, vertical: 'top' };
  });
  det.autoFilter = { from: 'A1', to: 'G1' };

  const mod = wb.addWorksheet('Module Analysis');
  mod.columns = [{ width: 38 }, { width: 10 }, { width: 10 }, { width: 10 }, { width: 12 }, { width: 18 }];
  headerRow(mod, ['Module', 'Total', 'Passed', 'Failed', 'Pass Rate', 'Avg Duration (ms)']);
  const byMod = new Map();
  rows.forEach((r) => {
    const m = byMod.get(r.module) || { total: 0, passed: 0, failed: 0, ms: 0 };
    m.total++; m.ms += r.duration; if (r.status === 'PASSED') m.passed++; else if (r.status === 'FAILED') m.failed++;
    byMod.set(r.module, m);
  });
  byMod.forEach((m, name) => {
    mod.addRow([name, m.total, m.passed, m.failed, `${((m.passed / m.total) * 100).toFixed(1)}%`, Math.round(m.ms / m.total)]);
  });
  const tot = mod.addRow(['TOTAL', total, passed, failed, `${passRate}%`, Math.round(rows.reduce((s, r) => s + r.duration, 0) / total)]);
  tot.font = { bold: true };

  fs.mkdirSync(path.dirname(excelOut), { recursive: true });
  await wb.xlsx.writeFile(excelOut);
  console.log(`Excel report written: ${excelOut}`);
})();
