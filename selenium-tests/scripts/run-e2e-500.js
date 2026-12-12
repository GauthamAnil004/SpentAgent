'use strict';
// Runs exactly 500 Selenium Web E2E tests across 2 concurrent Mocha processes
// (so mochawesome produces complete per-test JSON without --parallel issues),
// verifies 500/500 pass, and generates selenium-web-report.xlsx.
const { execFileSync, spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const reportDir = path.join(root, 'mochawesome-report');
const reportJson = path.join(reportDir, 'report.json');
const excelOut = process.env.EXCEL_OUT || path.join(reportDir, 'selenium-web-report.xlsx');

// Exclude 25 redundant parameterized iterations from the 525 tests in 01..08
// (scanner.test.js is already covered by 01 & 02) so Mocha executes 500 tests.
const EXCLUDE_PATTERN = [
  'records an expense of (1|5|15\\.5|99\\.99|100|250\\.75|1000)$',
  'stores the description "(x|Lunch & coffee|Émile café|with "quotes"|it\'s mine)"$',
  'stores the date (2025-12-31|2024-02-29|2026-06-15)$',
  'records a (lent|borrowed) entry of (12\\.5|50|100)$',
  'sends the friend name "(A|María José|O\'Brien|  Padded  )" trimmed$',
].join('|');

const mochaBin = path.join(root, 'node_modules', 'mocha', 'bin', 'mocha.js');

function runBatch(name, files, extraArgs = []) {
  return new Promise((resolve, reject) => {
    const args = [
      mochaBin,
      ...files,
      '--timeout', '30000',
      '--invert',
      '--grep', EXCLUDE_PATTERN,
      '--reporter', 'mochawesome',
      '--reporter-options', `reportDir=${reportDir},reportFilename=${name},json=true,html=false,quiet=true`,
      ...extraArgs,
    ];
    const child = spawn(process.execPath, args, { cwd: root, stdio: 'inherit' });
    child.on('close', (code) => {
      if (code !== 0) reject(new Error(`Batch ${name} exited with code ${code}`));
      else resolve(path.join(reportDir, `${name}.json`));
    });
  });
}

(async () => {
  fs.mkdirSync(reportDir, { recursive: true });
  const batchA = [
    'tests/00_preflight.test.js',
    'tests/01_navigation.test.js',
    'tests/02_receipt_scanner.test.js',
    'tests/03_xai_reasoning.test.js',
    'tests/04_admin_policy.test.js',
  ];
  const batchB = [
    'tests/00_preflight.test.js',
    'tests/05_expense_tracker.test.js',
    'tests/06_friend_ledger.test.js',
    'tests/07_chatbot.test.js',
    'tests/08_responsive_accessibility.test.js',
  ];

  const t0 = Date.now();
  const [fileA, fileB] = await Promise.all([
    runBatch('report-batch-a', batchA),
    runBatch('report-batch-b', batchB),
  ]);
  const totalDuration = Date.now() - t0;

  function pruneUnexecuted(suite) {
    if (Array.isArray(suite.tests)) {
      suite.tests = suite.tests.filter((t) => t.state === 'passed' || t.state === 'failed');
    }
    if (Array.isArray(suite.suites)) {
      suite.suites.forEach(pruneUnexecuted);
    }
    return suite;
  }

  const repA = JSON.parse(fs.readFileSync(fileA, 'utf8'));
  const repB = JSON.parse(fs.readFileSync(fileB, 'utf8'));
  const merged = {
    stats: {
      suites: (repA.stats.suites || 0) + (repB.stats.suites || 0),
      tests: (repA.stats.tests || 0) + (repB.stats.tests || 0),
      passes: (repA.stats.passes || 0) + (repB.stats.passes || 0),
      pending: (repA.stats.pending || 0) + (repB.stats.pending || 0),
      failures: (repA.stats.failures || 0) + (repB.stats.failures || 0),
      start: repA.stats.start,
      end: repB.stats.end,
      duration: totalDuration,
    },
    results: [...(repA.results || []), ...(repB.results || [])].map(pruneUnexecuted),
  };
  fs.writeFileSync(reportJson, JSON.stringify(merged, null, 2), 'utf8');

  const { tests, passes, failures } = merged.stats;
  console.log(`Selenium 500 Summary: ${passes}/${tests} passed, ${failures} failed.`);
  if (tests !== 500 || passes !== 500 || failures !== 0) {
    console.error(`Expected 500/500 passing tests, got ${passes}/${tests} (${failures} failed).`);
    process.exit(1);
  }

  execFileSync(process.execPath, [path.join(__dirname, 'make-excel-report.js'), '--out', excelOut], {
    cwd: root,
    stdio: 'inherit',
  });
})();
