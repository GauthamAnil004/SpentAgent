// Light smoke load test against the live SpendAgent backend (Render free
// tier). Deliberately small: 5 virtual users for ~30s, hitting read-only
// GET endpoints only (no writes), just to confirm the API holds up under
// light concurrent traffic without hammering a production, free-tier
// service.
//
// Run in CI via the grafana/k6-action in
// .github/workflows/backend-checks.yml, or locally with:
//   k6 run load-tests/smoke-test.js

import http from 'k6/http';
import { check, sleep } from 'k6';

const BASE_URL = __ENV.BASE_URL || 'https://spentagent-api.onrender.com';

// The expenses and ledger endpoints now require a login token. With LOAD_EMAIL and
// LOAD_PASSWORD set, the test logs in once and expects 200 from them. Without
// credentials (as in CI) it checks the API correctly answers 401 and does not
// count those expected 401s as failures.
const EMAIL = __ENV.LOAD_EMAIL;
const PASSWORD = __ENV.LOAD_PASSWORD;
const AUTHED = !!(EMAIL && PASSWORD);
if (!AUTHED) {
  http.setResponseCallback(http.expectedStatuses({ min: 200, max: 399 }, 401));
}

export function setup() {
  if (!AUTHED) return { token: null };
  const res = http.post(`${BASE_URL}/api/auth/login`,
    JSON.stringify({ email: EMAIL, password: PASSWORD }),
    { headers: { 'Content-Type': 'application/json' } });
  return { token: res.json('access_token') };
}

export const options = {
  scenarios: {
    smoke: {
      executor: 'constant-vus',
      vus: 5,
      duration: '30s',
    },
  },
  thresholds: {
    http_req_failed: ['rate<0.05'],
    http_req_duration: ['p(95)<5000'],
  },
};

export default function (data) {
  const params = data && data.token ? { headers: { Authorization: `Bearer ${data.token}` } } : {};
  const protectedStatus = AUTHED ? 200 : 401;
  const health = http.get(`${BASE_URL}/`);
  check(health, {
    'health check status is 200': (r) => r.status === 200,
  });

  const expenses = http.get(`${BASE_URL}/api/personal/expenses`, params);
  check(expenses, {
    'expenses endpoint status is as expected (200 with login, 401 without)': (r) => r.status === protectedStatus,
  });

  const ledger = http.get(`${BASE_URL}/api/ledger/records`, params);
  check(ledger, {
    'ledger endpoint status is as expected (200 with login, 401 without)': (r) => r.status === protectedStatus,
  });

  sleep(1);
}

