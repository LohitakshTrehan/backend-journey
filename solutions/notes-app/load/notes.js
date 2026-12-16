// A load test for the notes app: signed-in users browse, filter by tag, read, write and import.
// Usage, from notes-app/, with the app and the worker running against a seeded database:
//   k6 run load/notes.js
// Optional: BASE_URL (default http://localhost:8080), RATE (requests per second, default 100),
//   DURATION (default 2m), USERS (default 50), LOAD_PASSWORD, IMPORT_URL (default https://example.com/).
import http from 'k6/http';
import { check, fail } from 'k6';
import { pickTag } from './tags.js';

const BASE = __ENV.BASE_URL || 'http://localhost:8080';
const RATE = Number(__ENV.RATE || 100);
const DURATION = __ENV.DURATION || '2m';
const USERS = Number(__ENV.USERS || 50);
const PASSWORD = __ENV.LOAD_PASSWORD || 'load-test-password';
const IMPORT_URL = __ENV.IMPORT_URL || 'https://example.com/';
const JSON_HEADERS = { 'Content-Type': 'application/json' };

export const options = {
  // Open model: requests arrive at a fixed rate, whether or not the server keeps up, as real users do.
  scenarios: {
    browse: { executor: 'constant-arrival-rate', exec: 'browse', rate: RATE, timeUnit: '1s', duration: DURATION, preAllocatedVUs: 50, maxVUs: 500 },
    write: { executor: 'constant-arrival-rate', exec: 'write', rate: Math.max(1, Math.round(RATE / 10)), timeUnit: '1s', duration: DURATION, preAllocatedVUs: 10, maxVUs: 100 },
    // Imports fetch a real page, so keep them slow: one every 5 seconds.
    importPage: { executor: 'constant-arrival-rate', exec: 'importPage', rate: 1, timeUnit: '5s', duration: DURATION, preAllocatedVUs: 2, maxVUs: 10 },
  },
  thresholds: {
    http_req_failed: ['rate<0.01'],
    checks: ['rate>0.99'],
    'http_req_duration{name:GET /notes?limit}': ['p(99)<100'],
    'http_req_duration{name:GET /notes?tag}': ['p(99)<100'],
    'http_req_duration{name:GET /notes/:id}': ['p(99)<100'],
    'http_req_duration{name:POST /notes}': ['p(99)<200'],
  },
};

// Runs once, before the load starts: sign every user in, and remember a few of their notes.
export function setup() {
  const users = [];
  for (let i = 1; i <= USERS; i++) {
    const login = http.post(`${BASE}/auth/login`, JSON.stringify({ email: `load-${i}@example.com`, password: PASSWORD }), { headers: JSON_HEADERS, tags: { name: 'POST /auth/login' } });
    if (login.status !== 200) fail(`load-${i}@example.com could not sign in: ${login.status} ${login.body}. Did you run load/seed.mjs?`);
    const sid = login.cookies.sid[0].value;
    const page = http.get(`${BASE}/notes?limit=20`, { cookies: { sid }, tags: { name: 'GET /notes?limit' } });
    users.push({ sid, noteIds: page.json('notes').map((n) => n.id) });
  }
  return { users };
}

// Each virtual user acts as one of the signed-in users. The name tag groups URLs, as http.route does in Chapter 11.
const me = (data) => data.users[(__VU - 1) % data.users.length];
const as = (user, name) => ({ cookies: { sid: user.sid }, tags: { name } });

export function browse(data) {
  const user = me(data);
  const r = Math.random();
  let res;
  if (r < 0.4) {
    res = http.get(`${BASE}/notes?limit=20`, as(user, 'GET /notes?limit'));
  } else if (r < 0.7) {
    res = http.get(`${BASE}/notes?tag=${pickTag()}&limit=20`, as(user, 'GET /notes?tag'));
  } else {
    const id = user.noteIds[Math.floor(Math.random() * user.noteIds.length)];
    res = http.get(`${BASE}/notes/${id}`, as(user, 'GET /notes/:id'));
  }
  check(res, { 'read: 200': (x) => x.status === 200 });
}

export function write(data) {
  const user = me(data);
  const tags = [pickTag(), pickTag()];
  const params = as(user, 'POST /notes');
  params.headers = { ...JSON_HEADERS, 'Idempotency-Key': crypto.randomUUID() };
  const res = http.post(`${BASE}/notes`, JSON.stringify({ title: `Load test ${Date.now()}`, body: 'Written by k6', tags }), params);
  check(res, { 'write: 201': (x) => x.status === 201 });
}

export function importPage(data) {
  const params = as(me(data), 'POST /imports');
  params.headers = JSON_HEADERS;
  const res = http.post(`${BASE}/imports`, JSON.stringify({ url: IMPORT_URL }), params);
  check(res, { 'import: 202': (x) => x.status === 202 });
}
