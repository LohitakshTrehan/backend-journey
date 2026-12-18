// A spike test (Chapter 28): steady traffic, then a sudden jump, as when a match turns, then back down.
// Reads arrive at BASE a second, jump to PEAK in 5 seconds, hold, and fall back; writes, the requests
// users care most about, arrive at WRITES a second throughout. A 503 is a shed request, not a failure:
// the summary counts them by priority, and http_req_failed leaves them out. Usage, from notes-app/, against a seeded database:
//   k6 run load/spike.js
// Optional: BASE_URL (default http://localhost:8080), BASE (requests a second, default 100), PEAK (600),
//   HOLD (how long the peak lasts, default 40s), WRITES (20), USERS (50), LOAD_PASSWORD.
import http from 'k6/http';
import { check, fail } from 'k6';
import { pickTag } from './tags.js';

// A 503 is an expected answer, so http_req_failed counts only real failures: dropped connections, 502s, 504s.
http.setResponseCallback(http.expectedStatuses({ min: 200, max: 399 }, 503));

const URL = __ENV.BASE_URL || 'http://localhost:8080';
const BASE = Number(__ENV.BASE || 100);
const PEAK = Number(__ENV.PEAK || 600);
const HOLD = __ENV.HOLD || '40s';
const WRITES = Number(__ENV.WRITES || 20);
const USERS = Number(__ENV.USERS || 50);
const PASSWORD = __ENV.LOAD_PASSWORD || 'load-test-password';
const JSON_HEADERS = { 'Content-Type': 'application/json' };
const STAGES = [
  { target: BASE, duration: '20s' },
  { target: PEAK, duration: '5s' }, // the spike
  { target: PEAK, duration: HOLD },
  { target: BASE, duration: '5s' }, // the drop
  { target: BASE, duration: '20s' },
];

export const options = {
  scenarios: {
    reads: { executor: 'ramping-arrival-rate', exec: 'read', startRate: BASE, timeUnit: '1s', stages: STAGES, preAllocatedVUs: 100, maxVUs: 2000 },
    writes: { executor: 'constant-arrival-rate', exec: 'write', rate: WRITES, timeUnit: '1s', duration: '90s', preAllocatedVUs: 20, maxVUs: 500 },
  },
  // These thresholds always pass: they're here so the summary shows each line.
  thresholds: {
    'http_req_duration{priority:critical,status:201}': ['p(99)>=0'],
    'http_req_duration{priority:normal,status:200}': ['p(99)>=0'],
    'http_req_duration{priority:low,status:200}': ['p(99)>=0'],
    'http_reqs{priority:critical,status:503}': ['count>=0'],
    'http_reqs{priority:normal,status:503}': ['count>=0'],
    'http_reqs{priority:low,status:503}': ['count>=0'],
    'http_reqs{status:502}': ['count>=0'],
    'http_reqs{status:504}': ['count>=0'],
  },
  summaryTrendStats: ['p(50)', 'p(99)', 'max'],
};

export function setup() {
  const users = [];
  for (let i = 1; i <= USERS; i++) {
    const login = http.post(`${URL}/auth/login`, JSON.stringify({ email: `load-${i}@example.com`, password: PASSWORD }), { headers: JSON_HEADERS, tags: { name: 'POST /auth/login' } });
    if (login.status !== 200) fail(`load-${i}@example.com could not sign in: ${login.status} ${login.body}. Did you run load/seed.mjs?`);
    const sid = login.cookies.sid[0].value;
    const page = http.get(`${URL}/notes?limit=20`, { cookies: { sid }, tags: { name: 'GET /notes?limit' } });
    users.push({ sid, noteIds: page.json('notes').map((n) => n.id) });
  }
  return { users };
}

const me = (data) => data.users[(__VU - 1) % data.users.length];
const as = (user, name, priority) => ({ cookies: { sid: user.sid }, tags: { name, priority } });

// Half the reads list or filter notes (low priority), half read one note (normal).
export function read(data) {
  const user = me(data);
  let res;
  if (Math.random() < 0.5) {
    res = Math.random() < 0.5
      ? http.get(`${URL}/notes?limit=20`, as(user, 'GET /notes?limit', 'low'))
      : http.get(`${URL}/notes?tag=${pickTag()}&limit=20`, as(user, 'GET /notes?tag', 'low'));
  } else {
    const id = user.noteIds[Math.floor(Math.random() * user.noteIds.length)];
    res = http.get(`${URL}/notes/${id}`, as(user, 'GET /notes/:id', 'normal'));
  }
  check(res, { 'read: 200 or shed': (x) => x.status === 200 || x.status === 503 });
}

export function write(data) {
  const params = as(me(data), 'POST /notes', 'critical');
  params.headers = { ...JSON_HEADERS, 'Idempotency-Key': crypto.randomUUID() };
  const res = http.post(`${URL}/notes`, JSON.stringify({ title: `Spike ${Date.now()}`, body: 'Written during a spike', tags: [pickTag()] }), params);
  check(res, { 'write: 201 or shed': (x) => x.status === 201 || x.status === 503 });
}
