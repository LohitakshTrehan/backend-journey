import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { randomBytes, scryptSync } from 'node:crypto';
import pg from 'pg';
import { createApp } from '../app.mjs';
import { createPgStore } from '../store-pg.mjs';
import { createAuth } from '../auth.mjs';
import { hashPassword, verifyPassword } from '../passwords.mjs';
import { migrate } from '../migrate.mjs';
import { freshDatabase } from './db.mjs';
import { createMemoryStore } from '../store-memory.mjs';
import { linkGoogleAccount } from '../google.mjs';

// This file's own throwaway database, notes_test_ch06. See test/db.mjs.
let DATABASE_URL, pool, server, base;
const lines = []; // what the app logged: one line per request, and the stack of any crash

before(async () => {
  DATABASE_URL = await freshDatabase('ch06');
  await migrate(DATABASE_URL, { log: () => {} });
  pool = new pg.Pool({ connectionString: DATABASE_URL });
  const auth = createAuth({ pool, secureCookies: false });
  server = createApp({ store: createPgStore(pool), auth, log: (line) => lines.push(line) }).listen(0);
  await once(server, 'listening');
  base = `http://localhost:${server.address().port}`;
});
beforeEach(() => pool.query('TRUNCATE notes, tags, users CASCADE'));
after(async () => {
  server.close();
  await pool.end();
});

// A tiny browser: it remembers the session cookie between requests, like a real one.
function browser() {
  let cookie = '';
  const send = async (method, path, body) => {
    const headers = {};
    if (body) headers['Content-Type'] = 'application/json';
    if (cookie) headers.Cookie = cookie;
    const res = await fetch(base + path, { method, headers, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(10_000) }); // a handler that never answers fails here, not in 5 minutes
    const setCookie = res.headers.get('set-cookie');
    if (setCookie) cookie = setCookie.split(';')[0].endsWith('=') ? '' : setCookie.split(';')[0];
    return { status: res.status, setCookie, json: res.status === 204 ? null : await res.json() };
  };
  return { send, cookie: () => cookie, setCookie: (value) => (cookie = value) };
}
const PASSWORD = 'correct horse battery staple';
const PUBLIC_FIELDS = ['email', 'id', 'role']; // what a user in a response may hold: never the password hash
async function signedUp(email) {
  const b = browser();
  const res = await b.send('POST', '/auth/signup', { email, password: PASSWORD });
  assert.equal(res.status, 201);
  return b;
}

// Another copy of the app, with its own auth, for one test. Returns a function that sends it a request.
async function startApp(t, options) {
  const app = createApp({ store: createPgStore(pool), auth: createAuth(options), log: () => {} }).listen(0);
  t.after(() => app.close());
  await once(app, 'listening');
  return async (method, path, { body, cookie = '' } = {}) => {
    const res = await fetch(`http://localhost:${app.address().port}${path}`, {
      method, headers: { 'Content-Type': 'application/json', Cookie: cookie }, body: body && JSON.stringify(body), signal: AbortSignal.timeout(10_000),
    });
    const setCookie = res.headers.get('set-cookie') ?? '';
    return { status: res.status, setCookie, cookie: setCookie.split(';')[0] };
  };
}
// The pool, with something happening around each query.
const poolWith = (query) => ({ connect: () => pool.connect(), query });
const textOf = (query) => query?.text ?? query;

test('sign-up creates the user and sets a locked-down session cookie', async (t) => {
  const b = browser();
  const res = await b.send('POST', '/auth/signup', { email: ' Ada@Example.com ', password: PASSWORD, role: 'admin' });
  assert.equal(res.status, 201);
  assert.deepEqual(Object.keys(res.json).sort(), PUBLIC_FIELDS);
  assert.equal(res.json.email, 'ada@example.com');
  assert.equal(res.json.role, 'user', 'nobody makes themselves an admin by sending a role');
  for (const flag of [/HttpOnly/, /SameSite=Lax/, /Path=\//, /Max-Age=604800/]) assert.match(res.setCookie, flag);
  assert.deepEqual((await b.send('GET', '/auth/me')).json, res.json);
  // This file's app sets secureCookies: false, for http://localhost. Without that option, cookies are Secure.
  const secure = await startApp(t, { pool });
  const login = await secure('POST', '/auth/login', { body: { email: 'ada@example.com', password: PASSWORD } });
  assert.match(login.setCookie, /; Secure/, 'the session cookie must be Secure unless secureCookies is false');
});

test('passwords and session tokens are stored only as hashes', async () => {
  const b = await signedUp('ada@example.com');
  const { rows: [user] } = await pool.query('SELECT password_hash FROM users');
  assert.match(user.password_hash, /^scrypt\$/);
  assert.ok(!user.password_hash.includes(PASSWORD));
  const token = b.cookie().split('=')[1];
  assert.equal(Buffer.from(token, 'base64url').length, 32, 'the token is 32 random bytes, in base64url');
  const { rows: [session] } = await pool.query('SELECT token_hash, extract(epoch FROM expires_at - now())::float8 AS seconds FROM sessions');
  assert.equal(session.token_hash.length, 32, 'a SHA-256 hash is 32 bytes');
  assert.notEqual(session.token_hash.toString('base64url'), token);
  assert.ok(session.seconds > 604_800 - 60 && session.seconds <= 604_800, `the session must end on the server after 7 days too, not after ${session.seconds} seconds`);
});

test('hashPassword salts every hash, and verifyPassword checks it', async () => {
  const [a, b] = [await hashPassword('same password!'), await hashPassword('same password!')];
  assert.notEqual(a, b, 'two hashes of one password must differ (random salt)');
  assert.equal(await verifyPassword('same password!', a), true);
  assert.equal(await verifyPassword('wrong password!', a), false);
  assert.ok(Buffer.from(a.split('$')[4], 'base64').length >= 16, 'a salt has at least 16 bytes');
  const salt = randomBytes(16); // a hash saved before N was raised
  const old = `scrypt$1024$8$1$${salt.toString('base64')}$${scryptSync('old password', salt, 64, { N: 1024, r: 8, p: 1 }).toString('base64')}`;
  assert.equal(await verifyPassword('old password', old), true, 'verify with the stored N, r and p, or raising N locks everyone out');
  assert.equal(await verifyPassword('anything', 'not-a-hash'), false);
  assert.equal(await verifyPassword('anything', 'scrypt$32768$8$1$c2FsdA==$'), false, 'an empty hash must never match');
  assert.equal(await verifyPassword('anything', `scrypt$3$8$1$c2FsdA==$${'A'.repeat(86)}`), false, 'impossible settings return false, not an exception');
});

test('hashing is deliberately slow', async () => {
  const started = performance.now();
  const hashing = hashPassword('time me please');
  const blocked = performance.now() - started;
  await hashing;
  const took = performance.now() - started;
  assert.ok(took >= 10, 'a fast hash lets attackers try billions of guesses');
  assert.ok(blocked < took / 2, 'use scryptAsync: scryptSync stops every other request while it runs');
});

test('sign-up rejects a bad email, a short password and a taken email', async (t) => {
  const b = browser();
  assert.equal((await b.send('POST', '/auth/signup', { email: 'not-an-email', password: PASSWORD })).status, 400);
  assert.equal((await b.send('POST', '/auth/signup', { email: `${'a'.repeat(250)}@example.com`, password: PASSWORD })).status, 400, 'an email has at most 254 characters');
  assert.equal((await b.send('POST', '/auth/signup', {})).status, 400, 'no email');
  for (const password of ['x'.repeat(11), 'x'.repeat(201), 123456789012, undefined]) {
    assert.equal((await b.send('POST', '/auth/signup', { email: 'ada@example.com', password })).status, 400, `password ${JSON.stringify(password)?.slice(0, 20)}`);
  }
  for (const n of [12, 200]) assert.equal((await b.send('POST', '/auth/signup', { email: `${n}@example.com`, password: 'x'.repeat(n) })).status, 201, `${n} characters is allowed`);
  const twice = await Promise.all([1, 2].map(() => browser().send('POST', '/auth/signup', { email: 'ada@example.com', password: PASSWORD })));
  assert.deepEqual(twice.map((r) => r.status).sort(), [201, 409], 'two sign-ups at once: one wins, and the other gets 409, not 500');
  const down = await startApp(t, { pool: poolWith(async () => { throw new Error('the database is down'); }) });
  assert.equal((await down('POST', '/auth/signup', { body: { email: 'new@example.com', password: PASSWORD } })).status, 500, 'only a taken email is a 409');
  const dup = await b.send('POST', '/auth/signup', { email: 'ADA@example.com', password: PASSWORD });
  assert.equal(dup.status, 409);
  assert.equal(dup.json.error.code, 'email_taken');
});

test('login gives the same 401 for a wrong password and an unknown email', async () => {
  await signedUp('ada@example.com');
  const wrongPassword = await browser().send('POST', '/auth/login', { email: 'ada@example.com', password: 'not the password' });
  const unknownEmail = await browser().send('POST', '/auth/login', { email: 'nobody@example.com', password: PASSWORD });
  assert.equal(wrongPassword.status, 401);
  assert.deepEqual(wrongPassword.json, unknownEmail.json);
  for (const password of [PASSWORD.toUpperCase(), `${PASSWORD} `]) {
    assert.equal((await browser().send('POST', '/auth/login', { email: 'ada@example.com', password })).status, 401, 'passwords are compared exactly');
  }
  // An answer without a scrypt run comes back in a few milliseconds, and tells an attacker who has an account.
  await pool.query("INSERT INTO users (email, google_sub) VALUES ('google-only@example.com', 'g-1')");
  for (const email of ['nobody@example.com', 'google-only@example.com']) {
    const started = performance.now();
    assert.equal((await browser().send('POST', '/auth/login', { email, password: PASSWORD })).status, 401);
    assert.ok(performance.now() - started >= 20, `the 401 for ${email} came too fast: hash the password anyway`);
  }
});

test('each login starts a new session with a new token', async (t) => {
  const first = await signedUp('ada@example.com');
  const second = browser();
  second.setCookie('sid=planted-by-an-attacker');
  const login = await second.send('POST', '/auth/login', { email: ' ADA@example.com ', password: PASSWORD });
  assert.equal(login.status, 200);
  assert.deepEqual(Object.keys(login.json).sort(), PUBLIC_FIELDS);
  assert.notEqual(second.cookie(), 'sid=planted-by-an-attacker', 'a token from before the login must not become the session (fixation)');
  assert.notEqual(first.cookie(), second.cookie());
  assert.equal((await second.send('GET', '/auth/me')).status, 200);
  assert.equal((await first.send('GET', '/auth/me')).status, 200, 'the first browser stays signed in');
  // On a slow database too, an answer means that the session is stored, or gone.
  const slow = await startApp(t, { pool: poolWith(async (...args) => {
    if (/(INSERT INTO|DELETE FROM) sessions/i.test(textOf(args[0]))) await new Promise((r) => setTimeout(r, 200));
    return pool.query(...args);
  }) });
  const { cookie } = await slow('POST', '/auth/login', { body: { email: 'ada@example.com', password: PASSWORD } });
  const meWith = async () => (await fetch(`${base}/auth/me`, { headers: { Cookie: cookie } })).status;
  assert.equal(await meWith(), 200, 'await the INSERT before you answer');
  await slow('POST', '/auth/logout', { cookie });
  assert.equal(await meWith(), 401, 'await the DELETE before you answer');
});

test('notes need a session', async () => {
  const b = browser();
  const res = await b.send('GET', '/notes');
  assert.equal(res.status, 401);
  assert.equal(res.json.error.code, 'unauthenticated');
  assert.equal((await b.send('POST', '/notes', { title: 'x' })).status, 401);
  for (const [method, body] of [['GET'], ['PATCH', { title: 'x' }], ['DELETE']]) {
    assert.equal((await b.send(method, '/notes/00000000-0000-4000-8000-000000000009', body)).status, 401, method);
  }
  const ada = await signedUp('ada@example.com');
  assert.equal((await b.send('GET', `/auth/me?${ada.cookie()}`)).status, 401, 'only the cookie counts: a token in a URL ends up in logs and histories');
  assert.ok(!lines.some((line) => /TypeError/.test(line)), 'after the 401, stop: no handler may run');
  assert.throws(() => createApp({ store: createMemoryStore() }), 'createApp must throw without auth');
});

test("each user sees only their own notes, and someone else's look missing", async () => {
  const ada = await signedUp('ada@example.com');
  const bob = await signedUp('bob@example.com');
  const { json: note } = await ada.send('POST', '/notes', { title: 'ada only', tags: ['private'] });
  assert.equal(note.ownerId, (await ada.send('GET', '/auth/me')).json.id);
  assert.deepEqual((await bob.send('GET', '/notes')).json.notes, []);
  assert.deepEqual((await bob.send('GET', '/notes?tag=private')).json.notes, [], 'the tag filter must check the owner too');
  assert.equal((await bob.send('GET', `/notes/${note.id}`)).status, 404);
  assert.equal((await bob.send('PATCH', `/notes/${note.id}`, { title: 'hacked', tags: ['hacked'] })).status, 404);
  assert.equal((await bob.send('DELETE', `/notes/${note.id}`)).status, 404);
  assert.deepEqual((await ada.send('GET', `/notes/${note.id}`)).json, note, 'the title and the tags are as Ada left them');
  await bob.send('POST', '/notes', { title: 'planted', ownerId: note.ownerId });
  assert.deepEqual((await ada.send('GET', '/notes')).json.notes, [note], 'the owner comes from the session, never from the body');
});

test("an admin can read anyone's note but not change it", async () => {
  const ada = await signedUp('ada@example.com');
  const admin = await signedUp('admin@example.com');
  await pool.query("UPDATE users SET role = 'admin' WHERE email = 'admin@example.com'");
  const { json: note } = await ada.send('POST', '/notes', { title: 'private' });
  assert.equal((await admin.send('GET', `/notes/${note.id}`)).status, 200);
  assert.equal((await admin.send('PATCH', `/notes/${note.id}`, { title: 'edited' })).status, 404);
  assert.equal((await admin.send('DELETE', `/notes/${note.id}`)).status, 404);
  assert.deepEqual((await admin.send('GET', '/notes')).json.notes, [], 'the list holds only their own, even for an admin');
  const { rows: [old] } = await pool.query("INSERT INTO notes (title) VALUES ('from before Chapter 6') RETURNING id"); // no owner
  assert.equal((await admin.send('GET', `/notes/${old.id}`)).status, 200);
  assert.equal((await ada.send('GET', `/notes/${old.id}`)).status, 404, 'only admins read a note with no owner');
  assert.deepEqual((await ada.send('GET', '/notes')).json.notes, [note]);
});

test('stores refuse any call that does not say whose notes it is about', async () => {
  for (const store of [createPgStore(pool), createMemoryStore()]) {
    await assert.rejects(store.list(), /ownerId/);
    await assert.rejects(store.get('00000000-0000-4000-8000-000000000009'), /ownerId/);
    await assert.rejects(store.create({ title: 'orphan', body: '' }), /ownerId/);
    await assert.rejects(store.update('00000000-0000-4000-8000-000000000009', { title: 'x' }), /ownerId/);
    await assert.rejects(store.remove('00000000-0000-4000-8000-000000000009'), /ownerId/);
    await assert.rejects(store.list({ ownerId: undefined }), /ownerId/, 'a mistyped user id must not mean everyone');
    await assert.doesNotReject(store.list({ allOwners: true }));
  }
});

test('Google sign-in never hands a password account to whoever registered the email first', async (t) => {
  const squatter = await signedUp('victim@gmail.com'); // an attacker, using the victim's email
  const id = await linkGoogleAccount(pool, { sub: 'google-victim', email: 'victim@gmail.com' });
  const { rows: [user] } = await pool.query('SELECT id, password_hash FROM users WHERE email = $1', ['victim@gmail.com']);
  assert.equal(user.id, id);
  assert.equal(user.password_hash, null, 'the unproven password must stop working');
  assert.equal((await squatter.send('GET', '/auth/me')).status, 401, "the squatter's sessions must end");
  assert.equal((await browser().send('POST', '/auth/login', { email: 'victim@gmail.com', password: PASSWORD })).status, 401);
  assert.equal(await linkGoogleAccount(pool, { sub: 'google-victim', email: 'victim@gmail.com' }), id, 'the same Google account returns to the same user');
  assert.equal(await linkGoogleAccount(pool, { sub: 'someone-else', email: 'victim@gmail.com' }), null, 'another Google account with that email is refused');
  await signedUp('worker@company.example'); // Google doesn't host this address, so a Google account may hold an old owner's
  assert.equal(await linkGoogleAccount(pool, { sub: 'former-worker', email: 'worker@company.example' }), null);
  assert.equal((await browser().send('POST', '/auth/login', { email: 'worker@company.example', password: PASSWORD })).status, 200);
  const hosted = await linkGoogleAccount(pool, { sub: 'google-worker', email: 'worker@company.example', hostedDomain: 'company.example' });
  assert.ok(hosted, 'Google does vouch for an address in a Workspace domain it hosts');

  // The same, with the squatter's login in flight: the owner's Google sign-in arrives after login has read
  // the password hash, while scrypt runs.
  await signedUp('late@gmail.com');
  let arrived = false;
  const racing = await startApp(t, { pool: poolWith(async (...args) => {
    const result = await pool.query(...args);
    if (!arrived && result.rows?.[0]?.password_hash) {
      arrived = true;
      await linkGoogleAccount(pool, { sub: 'google-late', email: 'late@gmail.com' });
    }
    return result;
  }) });
  const { cookie } = await racing('POST', '/auth/login', { body: { email: 'late@gmail.com', password: PASSWORD } });
  assert.ok(arrived);
  assert.equal((await racing('GET', '/auth/me', { cookie })).status, 401, 'a login that was checking the old password must not leave a session behind');
});

test('logout ends the session, even for a stolen copy of the cookie', async () => {
  const b = await signedUp('ada@example.com');
  const stolen = b.cookie();
  const phone = browser();
  await phone.send('POST', '/auth/login', { email: 'ada@example.com', password: PASSWORD });
  const res = await b.send('POST', '/auth/logout');
  assert.equal(res.status, 204);
  assert.match(res.setCookie, /Max-Age=0/);
  const thief = browser();
  thief.setCookie(stolen);
  assert.equal((await thief.send('GET', '/auth/me')).status, 401);
  assert.equal((await phone.send('GET', '/auth/logout')).status, 404, 'only a POST signs out: a link on another site must not');
  assert.equal((await phone.send('GET', '/auth/me')).status, 200, 'the other browser stays signed in');
  assert.notEqual((await browser().send('POST', '/auth/logout')).status, 500, 'signing out while signed out is no server error');
});

test('an expired session is refused', async () => {
  const b = await signedUp('ada@example.com');
  await pool.query("UPDATE sessions SET expires_at = now() - interval '1 minute'");
  assert.equal((await b.send('GET', '/auth/me')).status, 401);
});
