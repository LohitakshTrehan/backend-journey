import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import pg from 'pg';
import grpc from '@grpc/grpc-js';
import { createApp } from '../app.mjs';
import { createPgStore } from '../store-pg.mjs';
import { createAuth } from '../auth.mjs';
import { migrate } from '../migrate.mjs';
import { Notes, createGrpcServer, startGrpcServer } from '../grpc-server.mjs';
import { freshDatabase } from './db.mjs';

let pool, http, base, grpcServer, client;

before(async () => {
  const url = await freshDatabase('ch10_grpc');
  await migrate(url, { log: () => {} });
  pool = new pg.Pool({ connectionString: url });
  const store = createPgStore(pool);
  const auth = createAuth({ pool, secureCookies: false });
  // Two front doors on one store: the REST app, and the gRPC service.
  http = createApp({ store, auth, log: () => {} }).listen(0);
  await once(http, 'listening');
  base = `http://localhost:${http.address().port}`;
  grpcServer = createGrpcServer({ store, authenticate: auth.userForToken, log: () => {} });
  const port = await startGrpcServer(grpcServer, { port: 0 });
  client = new Notes(`127.0.0.1:${port}`, grpc.credentials.createInsecure());
});
after(async () => {
  client.close();
  grpcServer.forceShutdown();
  http.close();
  await pool.end();
});

// Signs up through the REST API and returns the session token from the cookie.
async function signUp(email) {
  const res = await fetch(`${base}/auth/signup`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: 'correct horse battery staple' }) });
  assert.equal(res.status, 201);
  return /sid=([^;]+)/.exec(res.headers.get('set-cookie'))[1];
}
// Calls a gRPC method, sending the token as "authorization: Bearer <token>".
function call(method, request, token) {
  const metadata = new grpc.Metadata();
  if (token) metadata.set('authorization', `Bearer ${token}`);
  return new Promise((resolve, reject) => client[method](request, metadata, (err, reply) => (err ? reject(err) : resolve(reply))));
}
const rest = (token, path) => fetch(base + path, { headers: { Cookie: `sid=${token}` } }).then((r) => r.json());

test('CreateNote, then GetNote, round-trips a note; REST sees the same note', async () => {
  const token = await signUp('grpc-ada@example.com');
  const created = await call('CreateNote', { note: { title: '  Hello gRPC ', body: 'over HTTP/2', tags: ['Work'] } }, token);
  assert.match(created.name, /^notes\/[0-9a-f-]{36}$/);
  assert.equal(created.title, 'Hello gRPC');
  assert.deepEqual(created.tags, ['work']);
  assert.ok(Math.abs(Number(created.create_time.seconds) - Date.now() / 1000) < 60, 'create_time is a Timestamp near now');
  assert.deepEqual(await call('GetNote', { name: created.name }, token), created);
  const viaRest = await rest(token, `/notes/${created.name.slice('notes/'.length)}`);
  assert.equal(viaRest.title, 'Hello gRPC');
});

test('ListNotes pages with page_size and next_page_token, in the same order as GET /notes?limit=', async () => {
  const token = await signUp('grpc-pages@example.com');
  for (const title of ['p1', 'p2', 'p3', 'p4', 'p5']) await call('CreateNote', { note: { title } }, token);
  const titles = [];
  let pageToken = '';
  do {
    const page = await call('ListNotes', { page_size: 2, page_token: pageToken }, token);
    assert.ok(page.notes.length <= 2);
    titles.push(...page.notes.map((n) => n.title));
    pageToken = page.next_page_token;
  } while (pageToken);
  assert.deepEqual(titles, ['p5', 'p4', 'p3', 'p2', 'p1']);
  const restPage = await rest(token, '/notes?limit=2');
  assert.deepEqual(restPage.notes.map((n) => n.title), titles.slice(0, 2));
});

test('failures use gRPC status codes', async () => {
  const ada = await signUp('grpc-codes-ada@example.com');
  const bob = await signUp('grpc-codes-bob@example.com');
  const note = await call('CreateNote', { note: { title: 'private' } }, ada);
  const expectCode = (promise, code, why) => assert.rejects(promise, (err) => err.code === code || assert.fail(`${why}: got ${grpc.status[err.code]}`));
  await expectCode(call('GetNote', { name: note.name }), grpc.status.UNAUTHENTICATED, 'no token');
  await expectCode(call('GetNote', { name: note.name }, 'forged-token'), grpc.status.UNAUTHENTICATED, 'a token with no session');
  await expectCode(call('GetNote', { name: note.name }, bob), grpc.status.NOT_FOUND, "another user's note looks missing");
  await expectCode(call('GetNote', { name: 'notes/00000000-0000-4000-8000-00000000dead' }, ada), grpc.status.NOT_FOUND, 'a missing note');
  await expectCode(call('GetNote', { name: 'not-a-name' }, ada), grpc.status.INVALID_ARGUMENT, 'a malformed name');
  await expectCode(call('CreateNote', { note: { title: '   ' } }, ada), grpc.status.INVALID_ARGUMENT, 'an empty title');
  await expectCode(call('ListNotes', { page_size: 2, page_token: 'garbage' }, ada), grpc.status.INVALID_ARGUMENT, 'a bad page_token');
});
