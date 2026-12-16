import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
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
});

test('POST /notes rejects an invalid title or body with 400', async () => {
  const bodies = [{}, { title: '' }, { title: '   ' }, { title: 'x'.repeat(201) }, { title: 42 },
    { title: 't', body: 7 }, { title: 't', body: 'x'.repeat(10001) }, ['not', 'an', 'object']];
  for (const bad of bodies) {
    const res = await send('POST', '/notes', bad);
    assert.equal(res.status, 400, `expected 400 for ${JSON.stringify(bad).slice(0, 40)}`);
    assert.equal((await res.json()).error.code, 'invalid_request');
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
  const { notes } = await (await send('GET', '/notes')).json();
  const ids = notes.map((n) => n.id);
  assert.ok(ids.indexOf(b.id) < ids.indexOf(a.id));
});

test('GET /notes/:id returns the note, or 404 not_found', async () => {
  const note = await (await send('POST', '/notes', { title: 'find me' })).json();
  assert.equal((await (await send('GET', `/notes/${note.id}`)).json()).title, 'find me');
  const missing = await send('GET', '/notes/not-a-real-id');
  assert.equal(missing.status, 404);
  assert.equal((await missing.json()).error.code, 'not_found');
});

test('PATCH /notes/:id changes only the fields sent', async () => {
  const note = await (await send('POST', '/notes', { title: 'before', body: 'keep me' })).json();
  const res = await send('PATCH', `/notes/${note.id}`, { title: 'after' });
  assert.equal(res.status, 200);
  const updated = await res.json();
  assert.equal(updated.title, 'after');
  assert.equal(updated.body, 'keep me');
  assert.equal((await send('PATCH', `/notes/${note.id}`, { title: '' })).status, 400);
  assert.equal((await send('PATCH', `/notes/${note.id}`, {})).status, 400, 'a PATCH must send at least one field');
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
  const res = await send('GET', '/nope');
  assert.equal(res.status, 404);
  assert.equal((await res.json()).error.code, 'not_found');
});

test('a crashing handler answers 500 and the server keeps serving', async (t) => {
  const broken = { ...createMemoryStore(), list: async () => { throw new Error('disk on fire'); } };
  const url = await startApp(t, { store: broken, log: quiet });
  const res = await fetch(`${url}/notes`);
  assert.equal(res.status, 500);
  const body = await res.json();
  assert.equal(body.error.code, 'internal');
  assert.ok(!JSON.stringify(body).includes('disk on fire'), 'never leak internal error messages');
  assert.equal((await fetch(`${url}/health`)).status, 200);
});

test('every request is logged with method, path, status and duration', async (t) => {
  const lines = [];
  const url = await startApp(t, { store: createMemoryStore(), log: (l) => lines.push(l) });
  await fetch(`${url}/health`);
  assert.match(lines.join('\n'), /GET \/health 200 \d+(\.\d+)?ms/);
});
