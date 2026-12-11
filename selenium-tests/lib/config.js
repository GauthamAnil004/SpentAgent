// Central configuration for the SpendAgent Selenium suite.
//
// SITE_URL points at the deployed frontend (GitHub Pages by default; the
// GitHub Actions workflow sets it to the real Pages URL). Override it to
// test another deployment or a local server, e.g.:
//   set SITE_URL=http://localhost:5500   (Windows cmd)
//   SITE_URL=http://localhost:5500 npm test
const SITE_URL = process.env.SITE_URL || 'https://gauthamanil004.github.io/SpentAgent/';

module.exports = { SITE_URL };
