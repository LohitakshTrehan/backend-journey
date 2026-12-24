import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import SwaggerParser from '@apidevtools/swagger-parser';
import Ajv2020 from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import { createApp } from '../app.mjs';
import { createPgStore } from '../store-pg.mjs';
import { createIdempotency } from '../idempotency.mjs';
import { migrate } from '../migrate.mjs';
import { fakeAuth, TEST_USER } from './helpers.mjs';
import { freshDatabase } from './db.mjs';

const SPEC = fileURLToPath(new URL('../openapi.yaml', import.meta.url));
const METHODS = ['get', 'post', 'put', 'patch', 'delete'];
let pool, server, base;

before(async () => {
  const url = await freshDatabase('ch10_openapi');
  await migrate(url, { log: () => {} });
  pool = new pg.Pool({ connectionString: url });
  await pool.query('INSERT INTO users (id, email) VALUES ($1, $2)', [TEST_USER.id, TEST_USER.email]);
  server = createApp({ store: createPgStore(pool), auth: fakeAuth(), log: () => {}, idempotency: createIdempotency({ pool }) }).listen(0);
  await once(server, 'listening');
  base = `http://localhost:${server.address().port}`;
});
after(async () => {
  server.close();
  await pool.end();
});

// Every operation in the spec, after $refs are resolved: [path, method, operation].
const operations = (api) =>
  Object.entries(api.paths).flatMap(([path, item]) => METHODS.filter((m) => item[m]).map((m) => [path, m, item[m]]));

test('openapi.yaml is a valid OpenAPI 3.1 document', async () => {
  const api = await SwaggerParser.validate(SPEC);
  assert.match(api.openapi, /^3\.1\./);
});

test('every operation has an operationId, and every error response uses the shared Error schema', async () => {
  const api = await SwaggerParser.dereference(SPEC); // after this, every $ref to Error is the same object
  const ids = new Set();
  for (const [path, method, op] of operations(api)) {
    assert.ok(op.operationId, `${method.toUpperCase()} ${path} needs an operationId`);
    assert.ok(!ids.has(op.operationId), `operationId ${op.operationId} is used twice`);
    ids.add(op.operationId);
    for (const [status, response] of Object.entries(op.responses)) {
      if (Number(status) < 400) continue;
      assert.equal(response.content?.['application/json']?.schema, api.components.schemas.Error, `${method.toUpperCase()} ${path} ${status} must use #/components/schemas/Error`);
    }
  }
  for (const id of ['listNotes', 'createNote', 'getNote']) assert.ok(ids.has(id), `the spec documents ${id}`);
  const { get: list, post: create } = api.paths['/notes'];
  for (const name of ['tag', 'limit', 'cursor']) assert.ok(list.parameters?.some((p) => p.name === name && p.in === 'query' && !p.required), `GET /notes documents ?${name}=`);
  assert.equal(list.parameters.find((p) => p.name === 'limit').schema.type, 'integer');
  assert.ok(create.parameters?.some((p) => p.name === 'Idempotency-Key' && p.in === 'header' && !p.required), 'POST /notes documents Idempotency-Key, which is optional');
  assert.equal(create.requestBody?.content['application/json'].schema, api.components.schemas.NewNote, 'POST /notes takes a NewNote');
  for (const status of [200, 400, 401]) assert.ok(list.responses[status], `GET /notes documents ${status}`);
  for (const status of [201, 400, 401, 403, 409, 415, 422]) assert.ok(create.responses[status], `POST /notes documents ${status}`);
  assert.deepEqual(Object.keys(create.responses[201].headers ?? {}).sort(), ['Idempotent-Replayed', 'Location'], 'the headers of a 201');
});

test("the app's real responses match the schemas the spec documents", async () => {
  const api = await SwaggerParser.dereference(SPEC);
  const ajv = new Ajv2020({ strict: false, allErrors: true });
  addFormats(ajv);
  const send = (method, path, body, headers = {}) =>
    fetch(base + path, { method, headers: { 'Content-Type': 'application/json', ...headers }, body: body && JSON.stringify(body) });
  // Sends a request and checks its answer against the spec's schema for that path, method and status.
  async function check(method, template, path, body, headers) {
    const res = await send(method, path, body, headers);
    const json = res.status === 204 ? undefined : await res.json();
    const documented = api.paths[template]?.[method.toLowerCase()]?.responses?.[res.status];
    assert.ok(documented, `${method} ${template} answered ${res.status}, which the spec doesn't document`);
    const schema = documented.content?.['application/json']?.schema;
    assert.ok(schema || res.status === 204, `${method} ${template} ${res.status} documents no schema`);
    if (schema) {
      const validate = ajv.compile(schema);
      assert.ok(validate(json), `${method} ${template} ${res.status} doesn't match its schema: ${ajv.errorsText(validate.errors)}`);
    }
    return { status: res.status, json };
  }
  const note = (await check('POST', '/notes', '/notes', { title: 'documented', tags: ['spec'] })).json;
  await check('GET', '/notes', '/notes');
  await check('GET', '/notes', '/notes?limit=1');
  await check('GET', '/notes', '/notes?limit=-1');
  await check('GET', '/notes/{id}', `/notes/${note.id}`);
  await check('PATCH', '/notes/{id}', `/notes/${note.id}`, { title: 'still documented' });
  await check('GET', '/notes/{id}', '/notes/00000000-0000-4000-8000-00000000dead');
  await check('POST', '/notes', '/notes', { title: '' });
  await check('POST', '/notes', '/notes', { title: 'once' }, { 'Idempotency-Key': 'spec-key' });
  assert.equal((await check('POST', '/notes', '/notes', { title: 'twice' }, { 'Idempotency-Key': 'spec-key' })).status, 422);
  assert.equal(typeof (await check('GET', '/notes', '/notes?limit=1')).json.nextCursor, 'string', 'a page that has a next one');
  const page = ajv.compile(api.paths['/notes'].get.responses[200].content['application/json'].schema);
  for (const wrong of [{ notes: [], next_cursor: null }, { notes: [], nextCursor: 5 }, { notes: [{}] }]) assert.ok(!page(wrong), `the spec for GET /notes accepts ${JSON.stringify(wrong)}`);
  await check('POST', '/imports', '/imports', { url: 'http://127.0.0.1/' });
  await check('GET', '/jobs/{id}', '/jobs/00000000-0000-4000-8000-00000000beef');
  await check('DELETE', '/notes/{id}', `/notes/${note.id}`);
});
