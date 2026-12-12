'use strict';
// Fallback ExcelJS writer used when openpyxl is unavailable in an offline local env.
const fs = require('fs');
const path = require('path');

function resolveExcelJS() {
  try {
    return require(require.resolve('exceljs', {
      paths: [__dirname, path.resolve(__dirname, '..', 'selenium-tests'), path.resolve(__dirname, '..', 'load-tests')],
    }));
  } catch (e) {
    return require('exceljs');
  }
}

const ExcelJS = resolveExcelJS();
const payload = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));

const GREEN = 'FF2E7D32', RED = 'FFC62828', GREY = 'FF616161', HEAD = 'FF1F3864', ALT = 'FFF7F9FC';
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
  const { output_path, title, rows, env_info, total_duration_sec } = payload;
  const total = rows.length;
  const passed = rows.filter((r) => r.status === 'PASSED').length;
  const failed = rows.filter((r) => r.status === 'FAILED').length;
  const skipped = total - passed - failed;
  const passRate = total ? ((passed / total) * 100).toFixed(1) : '0.0';
  const status = total > 0 && failed === 0 ? 'ALL PASSED' : 'ACTION REQ.';

  const wb = new ExcelJS.Workbook();
  const dash = wb.addWorksheet('Executive Dashboard', { views: [{ showGridLines: false }] });
  dash.columns = [{ width: 3 }, { width: 30 }, { width: 24 }, { width: 24 }, { width: 14 }, { width: 14 }, { width: 16 }, { width: 18 }];
  dash.getCell('B2').value = title;
  dash.getCell('B2').font = { bold: true, size: 16, color: { argb: HEAD } };
  dash.getCell('B5').value = 'EXECUTION KPI METRICS';
  dash.getCell('B5').font = { bold: true, size: 12 };
  const kpiLabels = ['TOTAL TESTS', 'PASSED', 'FAILED', 'SKIPPED', 'PASS RATE', 'DURATION', 'STATUS'];
  const kpiValues = [total, passed, failed, skipped, `${passRate}%`, `${total_duration_sec.toFixed(2)}s`, status];
  kpiLabels.forEach((l, i) => {
    const lab = dash.getCell(8, i + 2); lab.value = l; lab.font = { bold: true, color: { argb: 'FFFFFFFF' } }; lab.fill = fill(HEAD); lab.alignment = { horizontal: 'center' };
    const val = dash.getCell(7, i + 2); val.value = kpiValues[i]; val.font = { bold: true, size: 14 }; val.alignment = { horizontal: 'center' };
  });
  dash.getCell('C7').font = { bold: true, size: 14, color: { argb: GREEN } };
  dash.getCell('D7').font = { bold: true, size: 14, color: { argb: failed ? RED : GREY } };
  dash.getCell('H7').font = { bold: true, size: 14, color: { argb: failed ? RED : GREEN } };
  dash.getCell('B11').value = 'TEST ENVIRONMENT & CONFIGURATION';
  dash.getCell('B11').font = { bold: true, size: 12 };
  env_info.forEach(([k, v], i) => {
    dash.getCell(13 + i, 2).value = k;
    dash.getCell(13 + i, 2).font = { bold: true };
    dash.getCell(13 + i, 3).value = String(v);
  });

  const det = wb.addWorksheet('Test Case Details', { views: [{ state: 'frozen', ySplit: 1 }] });
  det.columns = [{ width: 16 }, { width: 30 }, { width: 30 }, { width: 68 }, { width: 12 }, { width: 15 }, { width: 60 }];
  headerRow(det, ['TC ID', 'Module', 'Group', 'Test Case', 'Status', 'Duration (ms)', 'Details / Error (if any)']);
  rows.forEach((r, idx) => {
    const row = det.addRow([r.id, r.module, r.group, r.name, r.status, r.duration_ms, r.error]);
    if (idx % 2 === 1) {
      [1, 2, 3, 4, 6, 7].forEach((ci) => { row.getCell(ci).fill = fill(ALT); });
    }
    const c = row.getCell(5);
    c.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    c.fill = fill(r.status === 'PASSED' ? GREEN : r.status === 'FAILED' ? RED : GREY);
    c.alignment = { horizontal: 'center', vertical: 'center' };
    row.getCell(4).alignment = { wrapText: true, vertical: 'top' };
  });
  det.autoFilter = { from: 'A1', to: 'G1' };

  const mod = wb.addWorksheet('Module Analysis');
  mod.columns = [{ width: 36 }, { width: 12 }, { width: 12 }, { width: 12 }, { width: 14 }, { width: 18 }];
  headerRow(mod, ['Module', 'Total', 'Passed', 'Failed', 'Pass Rate', 'Avg Duration (ms)']);
  const byMod = new Map();
  rows.forEach((r) => {
    const m = byMod.get(r.module) || { total: 0, passed: 0, failed: 0, ms: 0 };
    m.total++; m.ms += r.duration_ms;
    if (r.status === 'PASSED') m.passed++;
    if (r.status === 'FAILED') m.failed++;
    byMod.set(r.module, m);
  });
  byMod.forEach((m, name) => {
    mod.addRow([name, m.total, m.passed, m.failed, `${((m.passed / m.total) * 100).toFixed(1)}%`, Number((m.ms / m.total).toFixed(2))]);
  });
  const avgAll = total ? Number((rows.reduce((s, r) => s + r.duration_ms, 0) / total).toFixed(2)) : 0;
  const tot = mod.addRow(['TOTAL', total, passed, failed, `${passRate}%`, avgAll]);
  tot.font = { bold: true };

  fs.mkdirSync(path.dirname(output_path), { recursive: true });
  await wb.xlsx.writeFile(output_path);
})();
