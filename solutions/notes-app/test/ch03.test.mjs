import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { format } from 'node:util';
import { createApp } from '../app.mjs';
import { createMemoryStore } from '../store-memory.mjs';
import { fakeAuth } from './helpers.mjs';

const quiet = () => {};
let server, base;

// Starts an app on a free port and closes it when the test ends, even if the test fails.
async function startApp(t, options) {
  const s = createApp({ auth: fakeAuth(), ...options }).listen(0);
  await new Promise((r) => s.once('listening', r));
  t.after(() => s.close());
  return `http://localhost:${s.address().port}`;
}
before(async () => {
  server = createApp({ store: createMemoryStore(), auth: fakeAuth(), log: quiet }).listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://localhost:${server.address().port}`;
});
after(() => server.close());

const send = (method, path, body) =>
  fetch(base + path, {
    method,
    headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });

test('GET /health answers {"ok":true}', async () => {
  const res = await send('GET', '/health');
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true });
});

test('POST /notes creates a note: 201, a Location header and the note', async () => {
  const res = await send('POST', '/notes', { title: 'First', body: 'Hello' });
  assert.equal(res.status, 201);
  const note = await res.json();
  assert.equal(res.headers.get('location'), `/notes/${note.id}`);
  assert.equal(note.title, 'First');
  assert.equal(note.body, 'Hello');
  assert.ok(note.id && note.createdAt && note.updatedAt);
});

test('POST /notes defaults body to an empty string', async () => {
  const note = await (await send('POST', '/notes', { title: 'No body' })).json();
  assert.equal(note.body, '');
  // The longest title and body the rules allow. The title is stored without the spaces around it.
  const longest = await send('POST', '/notes', { title: ` ${'é'.repeat(200)} `, body: 'é'.repeat(10000) });
  assert.equal(longest.status, 201, 'a title of 200 characters and a body of 10,000 are valid');
  assert.equal((await longest.json()).title, 'é'.repeat(200));
});

test('POST /notes rejects an invalid title or body with 400', async () => {
  const bodies = [{}, { title: '' }, { title: '   ' }, { title: 'x'.repeat(201) }, { title: 42 },
    { title: 't', body: 7 }, { title: 't', body: null }, { title: 't', body: 'x'.repeat(10001) },
    ['not', 'an', 'object'], undefined]; // undefined: no body at all
  for (const bad of bodies) {
    const res = await send('POST', '/notes', bad);
    assert.equal(res.status, 400, `expected 400 for ${String(JSON.stringify(bad)).slice(0, 40)}`);
    const { error } = await res.json();
    assert.equal(error.code, 'invalid_request');
    assert.ok(typeof error.message === 'string' && error.message, 'say what is wrong in error.message');
  }
});

test('POST /notes rejects malformed JSON with 400 invalid_json', async () => {
  const res = await send('POST', '/notes', '{"title": ');
  assert.equal(res.status, 400);
  assert.equal((await res.json()).error.code, 'invalid_json');
});

test('GET /notes lists notes, newest first', async () => {
  const a = await (await send('POST', '/notes', { title: 'older' })).json();
  const b = await (await send('POST', '/notes', { title: 'newer' })).json();
  await send('POST', '/notes', { title: '' }); // refused, so it must not be stored either
  const { notes } = await (await send('GET', '/notes')).json();
  assert.deepEqual(notes.slice(0, 2).map((n) => n.id), [b.id, a.id]);
});

test('GET /notes/:id returns the note, or 404 not_found', async () => {
  const note = await (await send('POST', '/notes', { title: 'find me' })).json();
  const found = await send('GET', `/notes/${note.id}`);
  assert.equal(found.status, 200);
  assert.deepEqual(await found.json(), note);
  const missing = await send('GET', '/notes/not-a-real-id');
  assert.equal(missing.status, 404);
  assert.equal((await missing.json()).error.code, 'not_found');
});

test('PATCH /notes/:id changes only the fields sent', async () => {
  const note = await (await send('POST', '/notes', { title: 'before', body: 'keep me' })).json();
  const res = await send('PATCH', `/notes/${note.id}`, { title: ' after ' });
  assert.equal(res.status, 200);
  const updated = await res.json();
  assert.equal(updated.title, 'after');
  assert.equal(updated.body, 'keep me');
  // The body alone, and empty. Fields that clients can't set are ignored.
  const second = await send('PATCH', `/notes/${note.id}`, { body: '', id: 'hacked', createdAt: 'never' });
  assert.equal(second.status, 200);
  const saved = await (await send('GET', `/notes/${note.id}`)).json();
  assert.deepEqual(await second.json(), saved, 'answer with the note as it is now stored');
  assert.deepEqual([saved.id, saved.title, saved.body, saved.createdAt], [note.id, 'after', '', note.createdAt]);
  for (const bad of [{ title: '' }, { title: null }, { title: 42 }, { body: null }, { body: 7 }, { body: 'x'.repeat(10001) }, { id: 'x' }, undefined]) {
    assert.equal((await send('PATCH', `/notes/${note.id}`, bad)).status, 400, `expected 400 for ${String(JSON.stringify(bad)).slice(0, 40)}`);
  }
  assert.equal((await send('PATCH', `/notes/${note.id}`, {})).status, 400, 'a PATCH must send at least one field');
  assert.deepEqual(await (await send('GET', `/notes/${note.id}`)).json(), saved, 'a refused PATCH must change nothing');
  assert.equal((await send('PATCH', '/notes/not-a-real-id', { title: 'x' })).status, 404);
});

test('DELETE /notes/:id answers 204, then the note is gone', async () => {
  const note = await (await send('POST', '/notes', { title: 'delete me' })).json();
  const res = await send('DELETE', `/notes/${note.id}`);
  assert.equal(res.status, 204);
  assert.equal((await send('GET', `/notes/${note.id}`)).status, 404);
  assert.equal((await send('DELETE', `/notes/${note.id}`)).status, 404);
});

test('an unknown route answers 404 as JSON', async () => {
  for (const method of ['GET', 'POST']) {
    const res = await send(method, '/nope');
    assert.equal(res.status, 404);
    const { error } = await res.json();
    assert.equal(error.code, 'not_found');
    assert.ok(error.message, 'every error has a message');
  }
});

test('a crashing handler answers 500 and the server keeps serving', async (t) => {
  const broken = { ...createMemoryStore(), list: async () => { throw new Error('disk on fire'); } };
  const lines = [];
  const url = await startApp(t, { store: broken, log: (...args) => lines.push(format(...args)) });
  const res = await fetch(`${url}/notes`);
  assert.equal(res.status, 500);
  const body = await res.json();
  assert.equal(body.error.code, 'internal');
  assert.ok(body.error.message, 'every error has a message');
  assert.doesNotMatch(JSON.stringify(body), /disk on fire|\.mjs/, 'never leak internal error messages or a stack trace');
  assert.match(lines.join('\n'), /disk on fire[\s\S]*\.mjs/, 'pass the error, with its stack, to log');
  assert.equal((await fetch(`${url}/health`)).status, 200);
});

test('every request is logged with method, path, status and duration', async (t) => {
  const lines = [];
  const slow = { ...createMemoryStore(), list: () => new Promise((r) => setTimeout(r, 50, [])) };
  const url = await startApp(t, { store: slow, log: (l) => lines.push(l) });
  await fetch(`${url}/health`);
  await fetch(`${url}/notes`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"title": ' });
  await fetch(`${url}/notes`);
  const log = lines.join('\n');
  assert.match(log, /GET \/health 200 \d+(\.\d+)?ms/);
  assert.equal(log.match(/POST \/notes 400 \d+(\.\d+)?ms/g)?.length, 1, 'log each request once, with the status it got');
  const ms = Number(/GET \/notes 200 (\d+(\.\d+)?)ms/.exec(log)?.[1]);
  assert.ok(ms >= 45, `a request that took 50 ms was logged as ${ms} ms`);
});
