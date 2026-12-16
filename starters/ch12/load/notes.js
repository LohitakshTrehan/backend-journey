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

// TODO: replace these options with an open model and thresholds.
//   Scenarios, each with executor 'constant-arrival-rate', which starts iterations at a fixed rate
//   whether or not earlier ones have finished, as real users do:
//   - browse (exec: 'browse'): RATE iterations per second (rate: RATE, timeUnit: '1s'), for DURATION.
//   - write (exec: 'write'): a tenth of RATE, at least 1.
//   - importPage (exec: 'importPage'): one every 5 seconds (rate: 1, timeUnit: '5s').
//   Give each preAllocatedVUs and a larger maxVUs, so k6 can add users while responses are slow.
//   Thresholds make k6 fail the run, with exit code 99, when one is crossed:
//   - http_req_failed below 1%, and checks above 99%
//   - p(99) under 100 ms for GET /notes?limit, GET /notes?tag and GET /notes/:id, and under 200 ms for
//     POST /notes. Pick out one route by its name tag: 'http_req_duration{name:GET /notes?tag}'.
export const options = {
  scenarios: {
    browse: { executor: 'constant-vus', exec: 'browse', vus: 10, duration: DURATION }, // a closed model: replace it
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
