'use strict';
// Root-level hook: fail fast (with a clear message) if the site under test
// is unreachable, instead of letting every test wait for its own timeout.
const { SITE_URL } = require('../lib/config');

before(async function () {
  this.timeout(45000);
  let res;
  try {
    res = await fetch(SITE_URL, { redirect: 'follow' });
  } catch (err) {
    throw new Error(
      `Cannot reach SITE_URL "${SITE_URL}": ${err.message}\n` +
      'Set SITE_URL to the deployed SpendAgent frontend, e.g.\n' +
      '  set SITE_URL=https://<your-user>.github.io/<your-repo>/   (Windows cmd)');
  }
  if (!res.ok) {
    throw new Error(`SITE_URL "${SITE_URL}" answered HTTP ${res.status}. Is the frontend deployed?`);
  }
  const html = await res.text();
  if (!html.includes('id="screen-scanner"')) {
    throw new Error(`SITE_URL "${SITE_URL}" is reachable but does not look like the SpendAgent frontend.`);
  }
});
