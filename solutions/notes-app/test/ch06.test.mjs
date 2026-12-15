import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import pg from 'pg';
import { createApp } from '../app.mjs';
import { createPgStore } from '../store-pg.mjs';
import { createAuth } from '../auth.mjs';
import { hashPassword, verifyPassword } from '../passwords.mjs';
import { migrate } from '../migrate.mjs';
import { createMemoryStore } from '../store-memory.mjs';
import { linkGoogleAccount } from '../google.mjs';

const DATABASE_URL = process.env.TEST_DATABASE_URL ?? 'postgres://localhost/notes_test';
let pool, server, base;

before(async () => {
  const admin = new pg.Client({ connectionString: DATABASE_URL });
  await admin.connect();
  await admin.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public');
  await admin.end();
  await migrate(DATABASE_URL, { log: () => {} });
  pool = new pg.Pool({ connectionString: DATABASE_URL });
  const auth = createAuth({ pool, secureCookies: false });
  server = createApp({ store: createPgStore(pool), auth, log: () => {} }).listen(0);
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
    const res = await fetch(base + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
    const setCookie = res.headers.get('set-cookie');
    if (setCookie) cookie = setCookie.split(';')[0].endsWith('=') ? '' : setCookie.split(';')[0];
    return { status: res.status, setCookie, json: res.status === 204 ? null : await res.json() };
  };
  return { send, cookie: () => cookie, setCookie: (value) => (cookie = value) };
}
const PASSWORD = 'correct horse battery staple';
async function signedUp(email) {
  const b = browser();
  const res = await b.send('POST', '/auth/signup', { email, password: PASSWORD });
  assert.equal(res.status, 201);
  return b;
}

test('sign-up creates the user and sets a locked-down session cookie', async () => {
  const b = browser();
  const res = await b.send('POST', '/auth/signup', { email: ' Ada@Example.com ', password: PASSWORD });
  assert.equal(res.status, 201);
  assert.deepEqual(Object.keys(res.json).sort(), ['email', 'id', 'role']);
  assert.equal(res.json.email, 'ada@example.com');
  assert.equal(res.json.role, 'user');
  for (const flag of [/HttpOnly/, /SameSite=Lax/, /Path=\//, /Max-Age=604800/]) assert.match(res.setCookie, flag);
  assert.equal((await b.send('GET', '/auth/me')).json.email, 'ada@example.com');
});

test('passwords and session tokens are stored only as hashes', async () => {
  const b = await signedUp('ada@example.com');
  const { rows: [user] } = await pool.query('SELECT password_hash FROM users');
  assert.match(user.password_hash, /^scrypt\$/);
  assert.ok(!user.password_hash.includes(PASSWORD));
  const token = b.cookie().split('=')[1];
  const { rows: [session] } = await pool.query('SELECT token_hash FROM sessions');
  assert.equal(session.token_hash.length, 32, 'a SHA-256 hash is 32 bytes');
  assert.notEqual(session.token_hash.toString('base64url'), token);
});

test('hashPassword salts every hash, and verifyPassword checks it', async () => {
  const [a, b] = [await hashPassword('same password!'), await hashPassword('same password!')];
  assert.notEqual(a, b, 'two hashes of one password must differ (random salt)');
  assert.equal(await verifyPassword('same password!', a), true);
  assert.equal(await verifyPassword('wrong password!', a), false);
  assert.equal(await verifyPassword('anything', 'not-a-hash'), false);
  assert.equal(await verifyPassword('anything', 'scrypt$32768$8$1$c2FsdA==$'), false, 'an empty hash must never match');
  assert.equal(await verifyPassword('anything', `scrypt$3$8$1$c2FsdA==$${'A'.repeat(86)}`), false, 'impossible settings return false, not an exception');
});

test('hashing is deliberately slow', async () => {
  const started = performance.now();
  await hashPassword('time me please');
  assert.ok(performance.now() - started >= 10, 'a fast hash lets attackers try billions of guesses');
});

test('sign-up rejects a bad email, a short password and a taken email', async () => {
  const b = browser();
  assert.equal((await b.send('POST', '/auth/signup', { email: 'not-an-email', password: PASSWORD })).status, 400);
  assert.equal((await b.send('POST', '/auth/signup', { email: 'ada@example.com', password: 'short' })).status, 400);
  await signedUp('ada@example.com');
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
});

test('each login starts a new session with a new token', async () => {
  const first = await signedUp('ada@example.com');
  const second = browser();
  assert.equal((await second.send('POST', '/auth/login', { email: 'ada@example.com', password: PASSWORD })).status, 200);
  assert.notEqual(first.cookie(), second.cookie());
  assert.equal((await second.send('GET', '/auth/me')).status, 200);
});

test('notes need a session', async () => {
  const b = browser();
  const res = await b.send('GET', '/notes');
  assert.equal(res.status, 401);
  assert.equal(res.json.error.code, 'unauthenticated');
  assert.equal((await b.send('POST', '/notes', { title: 'x' })).status, 401);
});

test("each user sees only their own notes, and someone else's look missing", async () => {
  const ada = await signedUp('ada@example.com');
  const bob = await signedUp('bob@example.com');
  const { json: note } = await ada.send('POST', '/notes', { title: 'ada only' });
  assert.deepEqual((await bob.send('GET', '/notes')).json.notes, []);
  assert.equal((await bob.send('GET', `/notes/${note.id}`)).status, 404);
  assert.equal((await bob.send('PATCH', `/notes/${note.id}`, { title: 'hacked' })).status, 404);
  assert.equal((await bob.send('DELETE', `/notes/${note.id}`)).status, 404);
  assert.equal((await ada.send('GET', `/notes/${note.id}`)).json.title, 'ada only');
});

test("an admin can read anyone's note but not change it", async () => {
  const ada = await signedUp('ada@example.com');
  const admin = await signedUp('admin@example.com');
  await pool.query("UPDATE users SET role = 'admin' WHERE email = 'admin@example.com'");
  const { json: note } = await ada.send('POST', '/notes', { title: 'private' });
  assert.equal((await admin.send('GET', `/notes/${note.id}`)).status, 200);
  assert.equal((await admin.send('PATCH', `/notes/${note.id}`, { title: 'edited' })).status, 404);
});

test('stores refuse any call that does not say whose notes it is about', async () => {
  for (const store of [createPgStore(pool), createMemoryStore()]) {
    await assert.rejects(store.list(), /ownerId/);
    await assert.rejects(store.get('00000000-0000-4000-8000-000000000009'), /ownerId/);
    await assert.rejects(store.create({ title: 'orphan', body: '' }), /ownerId/);
    await assert.doesNotReject(store.list({ allOwners: true }));
  }
});

test('Google sign-in never hands a password account to whoever registered the email first', async () => {
  const squatter = await signedUp('victim@example.com'); // an attacker, using the victim's email
  const id = await linkGoogleAccount(pool, { sub: 'google-victim', email: 'victim@example.com' });
  const { rows: [user] } = await pool.query('SELECT id, password_hash FROM users WHERE email = $1', ['victim@example.com']);
  assert.equal(user.id, id);
  assert.equal(user.password_hash, null, 'the unproven password must stop working');
  assert.equal((await squatter.send('GET', '/auth/me')).status, 401, "the squatter's sessions must end");
  assert.equal((await browser().send('POST', '/auth/login', { email: 'victim@example.com', password: PASSWORD })).status, 401);
  assert.equal(await linkGoogleAccount(pool, { sub: 'google-victim', email: 'victim@example.com' }), id, 'the same Google account returns to the same user');
  assert.equal(await linkGoogleAccount(pool, { sub: 'someone-else', email: 'victim@example.com' }), null, 'another Google account with that email is refused');
});

test('logout ends the session, even for a stolen copy of the cookie', async () => {
  const b = await signedUp('ada@example.com');
  const stolen = b.cookie();
  const res = await b.send('POST', '/auth/logout');
  assert.equal(res.status, 204);
  assert.match(res.setCookie, /Max-Age=0/);
  const thief = browser();
  thief.setCookie(stolen);
  assert.equal((await thief.send('GET', '/auth/me')).status, 401);
});

test('an expired session is refused', async () => {
  const b = await signedUp('ada@example.com');
  await pool.query("UPDATE sessions SET expires_at = now() - interval '1 minute'");
  assert.equal((await b.send('GET', '/auth/me')).status, 401);
});
