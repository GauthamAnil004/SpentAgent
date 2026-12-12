'use strict';
// Fallback ExcelJS master workbook compiler used locally when openpyxl is absent.
const fs = require('fs');
const path = require('path');

const ExcelJS = require(require.resolve('exceljs', {
  paths: [__dirname, path.resolve(__dirname, '..', 'selenium-tests'), path.resolve(__dirname, '..', 'load-tests')],
}));

const cfg = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const GREEN = 'FF2E7D32', RED = 'FFC62828', HEAD = 'FF1F3864', ALT = 'FFF7F9FC';
const fill = (argb) => ({ type: 'pattern', pattern: 'solid', fgColor: { argb } });

(async () => {
  const suiteData = [];
  for (const s of cfg.suites) {
    const inWb = new ExcelJS.Workbook();
    await inWb.xlsx.readFile(s.path);
    const ws = inWb.getWorksheet('Test Case Details');
    const rows = [];
    ws.eachRow((row, rowNumber) => {
      if (rowNumber === 1) return;
      const v = row.values;
      if (!v[1]) return;
      rows.push({
        id: String(v[1]),
        module: String(v[2] || ''),
        group: String(v[3] || ''),
        name: String(v[4] || ''),
        status: String(v[5] || 'PASSED').toUpperCase(),
        duration_ms: Number(v[6] || 0),
        error: String(v[7] || ''),
      });
    });
    suiteData.push({ name: s.name, artifact: s.artifact, rows });
  }

  const outWb = new ExcelJS.Workbook();
  const sum = outWb.addWorksheet('Executive Summary', { views: [{ showGridLines: false }] });
  sum.columns = [{ width: 3 }, { width: 24 }, { width: 26 }, { width: 12 }, { width: 12 }, { width: 12 }, { width: 14 }, { width: 15 }, { width: 16 }, { width: 14 }];
  sum.getCell('B2').value = 'SPENDAGENT - MASTER E2E CI/CD QUALITY REPORT';
  sum.getCell('B2').font = { bold: true, size: 16, color: { argb: HEAD } };

  const totalAll = suiteData.reduce((a, s) => a + s.rows.length, 0);
  const passedAll = suiteData.reduce((a, s) => a + s.rows.filter((r) => r.status === 'PASSED').length, 0);
  const failedAll = suiteData.reduce((a, s) => a + s.rows.filter((r) => r.status === 'FAILED').length, 0);
  const durAllS = suiteData.reduce((a, s) => a + s.rows.reduce((b, r) => b + r.duration_ms, 0), 0) / 1000;
  const rateAll = totalAll ? `${((passedAll / totalAll) * 100).toFixed(1)}%` : '0.0%';
  const overall = totalAll > 0 && failedAll === 0 ? 'ALL PASSED' : 'ACTION REQ.';

  const kpis = [['TOTAL SUITES', suiteData.length], ['TOTAL TESTS', totalAll], ['PASSED', passedAll], ['FAILED', failedAll], ['PASS RATE', rateAll], ['DURATION', `${durAllS.toFixed(2)}s`], ['STATUS', overall]];
  kpis.forEach(([l, v], i) => {
    const vc = sum.getCell(7, i + 2); vc.value = v; vc.font = { bold: true, size: 14 }; vc.alignment = { horizontal: 'center' };
    const lc = sum.getCell(8, i + 2); lc.value = l; lc.font = { bold: true, color: { argb: 'FFFFFFFF' } }; lc.fill = fill(HEAD); lc.alignment = { horizontal: 'center' };
  });

  const headers = ['Suite Name', 'Artifact Name', 'Total', 'Passed', 'Failed', 'Pass Rate', 'Duration (s)', 'Avg Case (ms)', 'Status'];
  headers.forEach((h, i) => {
    const c = sum.getCell(12, i + 2); c.value = h; c.font = { bold: true, color: { argb: 'FFFFFFFF' } }; c.fill = fill(HEAD); c.alignment = { horizontal: 'center' };
  });

  let ok = true;
  suiteData.forEach((s, idx) => {
    const t = s.rows.length;
    const p = s.rows.filter((r) => r.status === 'PASSED').length;
    const f = s.rows.filter((r) => r.status === 'FAILED').length;
    const dur = Number((s.rows.reduce((a, r) => a + r.duration_ms, 0) / 1000).toFixed(2));
    const avg = t ? Number((s.rows.reduce((a, r) => a + r.duration_ms, 0) / t).toFixed(2)) : 0;
    const st = t === cfg.expected && p === cfg.expected && f === 0 ? 'PASSED' : 'FAILED';
    if (st !== 'PASSED') ok = false;
    console.log(`Suite [${s.name}]: ${p}/${t} passed, ${f} failed`);
    const vals = [s.name, s.artifact, t, p, f, `${((p / t) * 100).toFixed(1)}%`, dur, avg, st];
    vals.forEach((v, ci) => {
      const cell = sum.getCell(13 + idx, ci + 2);
      cell.value = v;
      if (ci === 8) {
        cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
        cell.fill = fill(st === 'PASSED' ? GREEN : RED);
        cell.alignment = { horizontal: 'center' };
      }
    });

    const ws = outWb.addWorksheet(s.name.slice(0, 31), { views: [{ state: 'frozen', ySplit: 1 }] });
    ws.columns = [{ width: 16 }, { width: 30 }, { width: 30 }, { width: 68 }, { width: 12 }, { width: 15 }, { width: 60 }];
    const hr = ws.addRow(['TC ID', 'Module', 'Group', 'Test Case', 'Status', 'Duration (ms)', 'Details / Error (if any)']);
    hr.eachCell((c) => { c.font = { bold: true, color: { argb: 'FFFFFFFF' } }; c.fill = fill(HEAD); c.alignment = { horizontal: 'center', vertical: 'middle' }; });
    s.rows.forEach((r, ri) => {
      const row = ws.addRow([r.id, r.module, r.group, r.name, r.status, r.duration_ms, r.error]);
      if (ri % 2 === 1) [1, 2, 3, 4, 6, 7].forEach((k) => { row.getCell(k).fill = fill(ALT); });
      const sc = row.getCell(5);
      sc.font = { bold: true, color: { argb: 'FFFFFFFF' } };
      sc.fill = fill(r.status === 'PASSED' ? GREEN : RED);
      sc.alignment = { horizontal: 'center' };
      row.getCell(4).alignment = { wrapText: true, vertical: 'top' };
    });
    ws.autoFilter = { from: 'A1', to: 'G1' };
  });

  fs.mkdirSync(path.dirname(cfg.out), { recursive: true });
  await outWb.xlsx.writeFile(cfg.out);
  console.log(`Master Excel Report written: ${cfg.out}`);
  if (!ok) process.exit(1);
})();
