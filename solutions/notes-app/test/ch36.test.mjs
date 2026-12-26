import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import express from 'express';
import pg from 'pg';
import { createClient } from 'redis';
import sharp from 'sharp';
import {
  ListMultipartUploadsCommand, HeadObjectCommand, GetObjectCommand, PutObjectCommand, UploadPartCommand, AbortMultipartUploadCommand,
  CompleteMultipartUploadCommand, CreateMultipartUploadCommand, ListPartsCommand, DeleteObjectCommand,
} from '@aws-sdk/client-s3';
import { createApp } from '../app.mjs';
import { createPgStore } from '../store-pg.mjs';
import { migrate } from '../migrate.mjs';
import { createPollingRelay } from '../relay.mjs';
import { busFromEnv } from '../buses.mjs';
import { createS3 } from '../attachments/s3.mjs';
import { planParts, MAX_SIZE, contentDisposition, startUpload, uploadStatus, completeUpload, abortStaleUploads } from '../attachments/uploads.mjs';
import { signMediaUrl } from '../attachments/signing.mjs';
import { makeThumbnails, countDecoding } from '../attachments/thumbnails.mjs';
import { attachmentsRouter } from '../attachments/routes.mjs';
import { uploadFile, resumeUpload, putParts } from '../attachments/client.mjs';
import { TEST_USER } from './helpers.mjs';
import { freshDatabase } from './db.mjs';

// The tests that need the object store and the edge run only with MEDIA_TESTS=1, with the stack up:
//   docker compose -f compose.media.yaml up -d --wait
const MEDIA = process.env.MEDIA_TESTS === '1';
const M = { skip: MEDIA ? false : 'set MEDIA_TESTS=1 and start compose.media.yaml', timeout: 60_000 };
const EDGE = process.env.EDGE_URL ?? 'http://localhost:8095';
const SECRET = process.env.EDGE_SECRET ?? 'dev-edge-secret';
const MiB = 1024 * 1024;
const sha256 = (data) => createHash('sha256').update(data).digest('hex');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const APP = fileURLToPath(new URL('..', import.meta.url));
// Something another request does meanwhile. It gives up after 2 seconds, so a solution that holds a lock
// it needs fails its test, instead of both waiting for each other.
const meanwhile = (promise) => Promise.race([promise.catch(() => {}), sleep(2000)]);
// Waits until check() gives something true, and returns it, or fails after ms.
async function until(check, what, ms = 20_000) {
  const end = Date.now() + ms;
  for (;;) {
    const value = await check();
    if (value) return value;
    if (Date.now() > end) assert.fail(`waited ${ms} ms for ${typeof what === 'function' ? what() : what}`);
    await sleep(20);
  }
}

const ADA = TEST_USER;
const BOB = Object.freeze({ id: '00000000-0000-4000-8000-000000000002', email: 'bob@example.com', role: 'user' });

// --- No services needed --------------------------------------------------------------------------

test('planParts: the smallest whole number of MiB, at least 5 MiB, that fits 10,000 parts', () => {
  assert.deepEqual(planParts(1), { partSize: 5 * MiB, partCount: 1 }, 'a tiny file is one part');
  assert.deepEqual(planParts(5 * MiB), { partSize: 5 * MiB, partCount: 1 });
  assert.deepEqual(planParts(5 * MiB + 1), { partSize: 5 * MiB, partCount: 2 }, 'one byte more is a second part');
  assert.deepEqual(planParts(100 * MiB), { partSize: 5 * MiB, partCount: 20 });
  assert.deepEqual(planParts(60 * 1024 * MiB), { partSize: 7 * MiB, partCount: 8778 }, '60 GiB needs 7 MiB parts to stay within 10,000');
  assert.deepEqual(planParts(50_000 * MiB), { partSize: 5 * MiB, partCount: 10_000 }, 'exactly 10,000 parts of 5 MiB');
  assert.deepEqual(planParts(50_000 * MiB + 1), { partSize: 6 * MiB, partCount: 8334 });
  assert.deepEqual(planParts(10 * MiB, { minPart: 6 * MiB }), { partSize: 6 * MiB, partCount: 2 });
  for (const bad of [0, -1, 1.5, NaN, '10']) assert.throws(() => planParts(bad), RangeError, `size ${bad}`);
});

test('signMediaUrl: what nginx secure_link_md5 checks, with the expiry rounded up to the hour', () => {
  const key = 'thumbs/abc.webp';
  const at = (iso) => signMediaUrl(key, { secret: 's3cret', now: Date.parse(iso) });
  const url = new URL(at('2027-10-01T10:20:00Z'), 'http://edge');
  assert.equal(url.pathname, '/media/thumbs/abc.webp');
  const exp = url.searchParams.get('exp');
  assert.equal(exp, String(Date.parse('2027-10-01T12:00:00Z') / 1000), 'an hour from 10:20 is 11:20, rounded up to 12:00');
  const want = createHash('md5').update(`${exp}/media/thumbs/abc.webp s3cret`).digest('base64url');
  assert.equal(url.searchParams.get('sig'), want, 'the MD5 of "<exp><uri> <secret>", in base64url without padding');
  assert.equal(at('2027-10-01T10:00:01Z'), at('2027-10-01T11:00:00Z'), 'one URL for the whole hour, so the browser can cache it');
  assert.notEqual(at('2027-10-01T11:00:01Z'), at('2027-10-01T11:00:00Z'));
  assert.ok(new URL(at('2027-10-01T10:59:59Z'), 'http://edge').searchParams.get('exp') - Date.parse('2027-10-01T10:59:59Z') / 1000 >= 3600, 'it lasts at least ttlSeconds');
  assert.ok(signMediaUrl(key, { secret: 's3cret', base: 'https://cdn.example.com', ttlSeconds: 60, now: 0 }).startsWith('https://cdn.example.com/media/thumbs/abc.webp?exp=3600&sig='));
  const long = new URL(signMediaUrl(key, { secret: 's3cret', ttlSeconds: 7200, now: Date.parse('2027-10-01T10:20:00Z') }), 'http://edge');
  assert.equal(long.searchParams.get('exp'), String(Date.parse('2027-10-01T13:00:00Z') / 1000), 'two hours from 10:20, rounded up to 13:00');
});

// --- With the object store and the edge ----------------------------------------------------------

let pool;
let s3;
let server;
let api;
let noteA;
let noteB;
let limited = 0; // requests that passed through createApp's rateLimit.requests
let dbUrl;

before(async () => {
  if (!MEDIA) return;
  dbUrl = await freshDatabase('ch36');
  await migrate(dbUrl, { log: () => {} });
  pool = new pg.Pool({ connectionString: dbUrl });
  // Failures the tests ask Postgres for, so they happen whatever SQL a solution writes: a refused insert,
  // and a COMMIT that fails.
  await pool.query(`
    CREATE TABLE test_faults (kind text PRIMARY KEY);
    CREATE FUNCTION test_fault() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
      IF EXISTS (SELECT 1 FROM test_faults WHERE kind = TG_ARGV[0]) THEN RAISE EXCEPTION 'test fault: %', TG_ARGV[0]; END IF;
      RETURN NULL;
    END $$;
    CREATE TRIGGER test_start AFTER INSERT ON attachments FOR EACH ROW EXECUTE FUNCTION test_fault('start');
    CREATE TRIGGER test_event AFTER INSERT ON outbox FOR EACH ROW EXECUTE FUNCTION test_fault('event');
    CREATE CONSTRAINT TRIGGER test_commit AFTER INSERT ON outbox DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION test_fault('commit');`);
  for (const user of [ADA, BOB]) await pool.query('INSERT INTO users (id, email) VALUES ($1, $2)', [user.id, user.email]);
  s3 = createS3();
  await s3.ensureBucket();
  const store = createPgStore(pool, { outbox: true });
  noteA = await store.create({ title: 'Ada\'s trip', body: 'photos', ownerId: ADA.id });
  noteB = await store.create({ title: 'Bob\'s note', body: 'x', ownerId: BOB.id });
  // Requests are Ada's, or Bob's with x-test-user: bob.
  const auth = { router: express.Router(), requireUser: (req, res, next) => { req.user = req.get('x-test-user') === 'bob' ? BOB : ADA; next(); } };
  const rateLimit = { requests: (req, res, next) => (limited++, next()) };
  const app = createApp({ store, auth, log: () => {}, rateLimit, attachments: attachmentsRouter({ pool, s3, edge: { secret: SECRET, base: EDGE } }) });
  server = app.listen(0);
  api = `http://127.0.0.1:${server.address().port}`;
});
after(async () => {
  if (!MEDIA) return;
  server.close();
  await pool.end();
});

const post = (path, body, user) => fetch(`${api}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', ...(user ? { 'x-test-user': user } : {}) }, body: JSON.stringify(body) });
const get = (path, user) => fetch(`${api}${path}`, { headers: user ? { 'x-test-user': user } : {} });
const readObject = async (key) => Buffer.from(await (await s3.client.send(new GetObjectCommand({ Bucket: s3.bucket, Key: key }))).Body.transformToByteArray());
const row = async (id) => (await pool.query('SELECT * FROM attachments WHERE id = $1', [id])).rows[0];
const events = async (id) => (await pool.query("SELECT * FROM outbox WHERE type = 'attachment.uploaded' AND payload->>'attachmentId' = $1", [id])).rows;
// An image of random pixels, so its bytes, and its thumbnails', are new on every run.
const noise = (width, height, format = 'png') => sharp(randomBytes(width * height * 3), { raw: { width, height, channels: 3 } })[format]().toBuffer();
const toEvent = (e) => ({ type: e.type, id: String(e.id), noteId: e.note_id, ownerId: e.owner_id, note: e.payload });
// Runs fn while Postgres refuses the insert into attachments ('start'), or into the outbox ('event'), or
// fails the COMMIT of a transaction that added to the outbox ('commit').
async function withFault(kind, fn) {
  await pool.query('INSERT INTO test_faults VALUES ($1)', [kind]);
  try {
    return await fn();
  } finally {
    await pool.query('DELETE FROM test_faults');
  }
}
// The pool, which also notes what each client was given back with: its error, or undefined. With
// rollbackFails, every ROLLBACK fails, as on a connection that broke.
function watchedPool({ rollbackFails = false } = {}) {
  const released = [];
  return {
    released,
    query: (...args) => pool.query(...args),
    connect: async () => {
      const c = await pool.connect();
      const query = async (q, params) => {
        if (rollbackFails && /^\s*rollback/i.test(q.text ?? q)) throw new Error('the ROLLBACK failed too');
        return c.query(q, params);
      };
      return { query, release: (e) => (released.push(e), c.release(rollbackFails ? true : e)) };
    },
  };
}
// The store, but every command of one kind fails. seen gets each command, and after(cmd, answer) runs
// once the store has answered.
class Nothing {}
function s3Where(fails, { seen = [], after = async () => {} } = {}) {
  const client = Object.create(s3.client);
  client.send = async (cmd) => {
    seen.push(cmd);
    if (cmd instanceof fails) throw new Error('store down');
    const answer = await s3.client.send(cmd);
    await after(cmd, answer);
    return answer;
  };
  return { ...s3, client };
}
// A part sent to the store with its own credentials, past the presigned URL: what a buggy store or
// client could leave behind.
const putPartDirectly = async (a, partNumber, body) =>
  s3.client.send(new UploadPartCommand({ Bucket: s3.bucket, Key: a.object_key, UploadId: a.upload_id, PartNumber: partNumber, Body: body }));

test('starting an upload checks the file and the note, then hands out one presigned URL per part', M, async () => {
  const start = (body, user) => post(`/notes/${noteA.id}/attachments`, body, user);
  const probe = await get(`/notes/${noteA.id}/attachments`);
  assert.equal(probe.status, 200, 'GET /notes/:id/attachments must answer: add the attachments option to createApp (Step 1)');
  assert.equal((await start({ filename: 'page.html', contentType: 'text/html', size: 100 })).status, 415, 'only the allowed types');
  assert.equal((await start({ filename: 'huge.pdf', contentType: 'application/pdf', size: 101 * MiB })).status, 413, 'at most 100 MiB');
  assert.equal((await start({ filename: '../etc/passwd', contentType: 'application/pdf', size: 10 })).status, 400, 'no slashes in a filename');
  assert.equal((await start({ filename: 'a.pdf', contentType: 'application/pdf', size: 0 })).status, 400);
  assert.equal((await start({ filename: 'a.pdf', contentType: 'application/pdf', size: 10 }, 'bob')).status, 404, 'Bob can\'t attach to Ada\'s note');
  assert.equal((await start({ filename: 'a.svg', contentType: 'image/svg+xml', size: 10 })).status, 415, 'no SVG: it can carry a script');
  assert.equal((await start({ filename: 'a.pdf', contentType: 'application/pdf', size: MAX_SIZE + 1 })).status, 413, 'one byte over the limit');
  assert.equal((await start({ filename: 'a.pdf', contentType: 'application/pdf', size: MAX_SIZE })).status, 201, 'exactly the limit');
  for (const filename of ['a\\b.pdf', 'a\nb.pdf', 'a'.repeat(201)]) {
    assert.equal((await start({ filename, contentType: 'application/pdf', size: 10 })).status, 400, `filename ${JSON.stringify(filename.slice(0, 20))}`);
  }
  for (const filename of ['', 5, 'a\u0000b.pdf', 'a\tb.pdf']) assert.equal((await start({ filename, contentType: 'application/pdf', size: 10 })).status, 400, `filename ${JSON.stringify(filename)}: 1 to 200 characters of text, with no control characters`);
  for (const size of ['10', 1.5, null]) assert.equal((await start({ filename: 'a.pdf', contentType: 'application/pdf', size })).status, 400, `size ${JSON.stringify(size)}: a whole number of bytes`);
  assert.equal((await start({ filename: 'a.pdf', contentType: 'application/pdf, text/html', size: 10 })).status, 415, 'exactly one of the allowed types: a browser that is sent two of them takes the last');
  const everything = { filename: '', contentType: 'text/html', size: MAX_SIZE + 1 };
  assert.equal((await start(everything, 'bob')).status, 400, 'check in order: first the filename');
  assert.equal((await start({ ...everything, filename: 'a.html' }, 'bob')).status, 413, 'then the size');
  assert.equal((await start({ ...everything, filename: 'a.html', size: 10 }, 'bob')).status, 415, 'then the type, and the note last');
  assert.equal((await post('/notes/not-a-note-id/attachments', { filename: 'a.pdf', contentType: 'application/pdf', size: 10 })).status, 404, 'a note id that isn\'t a UUID');
  assert.equal((await get('/notes/not-a-note-id/attachments')).status, 404, 'nor does the list take one');
  const file = { ownerId: ADA.id, noteId: noteA.id, filename: 'f.pdf', contentType: 'application/pdf', size: 10 };
  const seen = [];
  await assert.rejects(withFault('start', () => startUpload({ pool, s3: s3Where(Nothing, { seen }), ...file })), /test fault/, 'an insert that fails is an error of its own, not a 404');
  const started = seen.find((c) => c instanceof CreateMultipartUploadCommand);
  assert.ok(started, 'the upload is started in the store before the row is inserted');
  const inStore = async (key) => (await s3.client.send(new ListMultipartUploadsCommand({ Bucket: s3.bucket, Prefix: key }))).Uploads ?? [];
  assert.deepEqual(await inStore(started.input.Key), [], 'a failed insert aborts the store\'s upload');
  await assert.rejects(withFault('start', () => startUpload({ pool, s3: s3Where(AbortMultipartUploadCommand, { seen }), ...file })), /test fault/, 'when the abort fails too, the insert\'s error is the one to report');
  const { input: { Key: leftKey } } = seen.findLast((c) => c instanceof CreateMultipartUploadCommand);
  for (const { Key, UploadId } of await inStore(leftKey)) await s3.client.send(new AbortMultipartUploadCommand({ Bucket: s3.bucket, Key, UploadId }));
  const brief = await createPgStore(pool).create({ title: 'soon gone', body: '', ownerId: ADA.id });
  const deleteNote = async (cmd) => { if (cmd instanceof CreateMultipartUploadCommand) await meanwhile(pool.query('DELETE FROM notes WHERE id = $1', [brief.id])); };
  await assert.rejects(startUpload({ pool, s3: s3Where(Nothing, { seen, after: deleteNote }), ...file, noteId: brief.id }), { code: 'not_found' }, 'a note deleted between the check and the insert is not_found: Postgres refuses the row with foreign_key_violation, 23503');
  assert.deepEqual(await inStore(seen.findLast((c) => c instanceof CreateMultipartUploadCommand).input.Key), [], 'and the store\'s upload is aborted');
  const filename = `${randomUUID()}.pdf`;
  await assert.rejects(startUpload({ pool, s3: s3Where(CreateMultipartUploadCommand), ownerId: ADA.id, noteId: noteA.id, filename, contentType: 'application/pdf', size: 10 }));
  assert.equal((await pool.query('SELECT 1 FROM attachments WHERE filename = $1', [filename])).rowCount, 0, 'no row for an upload the store refused to start');
  // The file is stored under an id, so its name goes along in a header, for whoever saves it.
  assert.equal(contentDisposition('a "b" 100%.pdf'), 'attachment; filename="a _b_ 100_.pdf"; filename*=UTF-8\'\'a%20%22b%22%20100%25.pdf');
  assert.equal(contentDisposition('März (1)\ud83d.pdf'), 'attachment; filename="M_rz (1)_.pdf"; filename*=UTF-8\'\'M%C3%A4rz%20%281%29%EF%BF%BD.pdf');
  await startUpload({ pool, s3: s3Where(Nothing, { seen }), ...file, filename: 'März.pdf' });
  assert.equal(seen.findLast((c) => c instanceof CreateMultipartUploadCommand).input.ContentDisposition, contentDisposition('März.pdf'), 'start the store\'s upload with ContentDisposition: contentDisposition(filename)');
  const res = await start({ filename: 'report.pdf', contentType: 'application/pdf', size: 11 * MiB });
  assert.equal(res.status, 201);
  const plan = await res.json();
  assert.equal(plan.partSize, 5 * MiB);
  assert.equal(plan.partCount, 3);
  assert.deepEqual(plan.parts.map((p) => p.partNumber), [1, 2, 3]);
  for (const p of plan.parts) {
    const u = new URL(p.url);
    assert.equal(u.searchParams.get('partNumber'), String(p.partNumber));
    assert.ok(u.searchParams.get('X-Amz-Signature'), 'each URL is presigned');
    assert.ok(u.searchParams.get('X-Amz-SignedHeaders').split(';').includes('content-length'), 'and signed for its part\'s size: pass presignParts the size and part size');
  }
  const a = await row(plan.attachmentId);
  assert.equal(a.status, 'uploading');
  assert.equal(a.object_key, `originals/${plan.attachmentId}`);
  const { Uploads = [] } = await s3.client.send(new ListMultipartUploadsCommand({ Bucket: s3.bucket, Prefix: a.object_key }));
  assert.deepEqual(Uploads.map((u) => u.UploadId), [a.upload_id], 'the store has the multipart upload the row names');

  assert.ok(plan.parts.every((p) => new URL(p.url).searchParams.get('X-Amz-Expires') === '3600'), 'each part\'s URL works for an hour');

  // The app starts while its store is down, and makes the bucket once the store answers.
  const spare = http.createServer().listen(0);
  await once(spare, 'listening');
  const { port } = spare.address();
  spare.close();
  const logged = [];
  const bucket = createS3({ endpoint: `http://127.0.0.1:${port}` }).ensureBucketInBackground({ log: (line) => logged.push(line), retryMs: 50 });
  await until(() => logged.length > 0, 'the first failure to be logged');
  let asked = 0;
  const upAgain = http.createServer((req, res) => { asked++; res.end(); }).listen(port);
  await bucket;
  upAgain.closeAllConnections();
  upAgain.close();
  assert.equal(asked, 1, 'it asked again, and this time the store answered');
  const silent = http.createServer(() => {}).listen(port); // takes the request, and never answers
  const unanswered = await Promise.race([createS3({ endpoint: `http://127.0.0.1:${port}`, timeoutMs: 200 }).ensureBucket().catch((err) => err), sleep(5000)]);
  silent.closeAllConnections();
  silent.close();
  assert.equal(unanswered?.name, 'TimeoutError', 'a store that never answers is an error after timeoutMs, not a wait without end');
  const app = spawn(process.execPath, ['server.mjs'], { cwd: APP, env: { PATH: process.env.PATH, PORT: String(port), DATABASE_URL: dbUrl, S3_ENDPOINT: 'http://127.0.0.1:1' } });
  let output = '';
  for (const stream of [app.stdout, app.stderr]) stream.on('data', (chunk) => { output += chunk; });
  try {
    await until(() => fetch(`http://127.0.0.1:${port}/health`).then((r) => r.ok, () => app.exitCode !== null), () => `server.mjs to answer:\n${output}`);
    assert.equal(app.exitCode, null, `server.mjs starts although its object store is down: notes don't need it. Don't await the bucket:\n${output}`);
  } finally {
    app.kill('SIGKILL');
  }
});

test('parts go straight to the store, three at a time, and complete makes one object and one event', M, async () => {
  const data = randomBytes(11 * MiB + 12345);
  const done = await uploadFile({ api, noteId: noteA.id, data, filename: 'data.pdf', contentType: 'application/pdf' });
  assert.equal(done.status, 'uploaded');
  const a = await row(done.attachmentId);
  assert.equal(a.status, 'uploaded');
  assert.equal(a.upload_id, null, 'the store has no such upload any more');
  assert.ok(a.uploaded_at, 'set uploaded_at when you mark the row uploaded');
  const head = await s3.client.send(new HeadObjectCommand({ Bucket: s3.bucket, Key: a.object_key }));
  assert.equal(head.ContentLength, data.length);
  assert.equal(head.ContentType, 'application/pdf');
  assert.equal(sha256(await readObject(a.object_key)), sha256(data), 'the object holds exactly the bytes sent');
  const [event] = await events(a.id);
  assert.ok(event, 'an attachment.uploaded event in the outbox');
  assert.deepEqual(event.payload, { attachmentId: a.id, key: a.object_key, contentType: 'application/pdf', size: data.length },
    'the event\'s payload is { attachmentId, key, contentType, size }, with size a number: the row\'s size is a bigint, which pg returns as a string');
  assert.equal(event.note_id, noteA.id);
  const again = await post(`/attachments/${a.id}/complete`, {});
  assert.equal(again.status, 200, 'completing twice is safe');
  assert.deepEqual(await again.json(), { attachmentId: a.id, status: 'uploaded' });
  assert.equal((await events(a.id)).length, 1, 'and adds no second event');
  assert.equal((await post(`/attachments/${a.id}/complete`, {}, 'bob')).status, 404, 'Bob can\'t complete Ada\'s upload');
  const list = await (await get(`/notes/${noteA.id}/attachments`)).json();
  assert.equal(list.attachments.find((x) => x.id === a.id).url, null, 'no URL to the original until the worker has checked it');
  const data2 = randomBytes(1000);
  const plan2 = await (await post(`/notes/${noteA.id}/attachments`, { filename: 'twice.pdf', contentType: 'application/pdf', size: data2.length })).json();
  await putParts({ data: data2, partSize: plan2.partSize, parts: plan2.parts });
  const both = await Promise.all([post(`/attachments/${plan2.attachmentId}/complete`, {}), post(`/attachments/${plan2.attachmentId}/complete`, {})]);
  assert.deepEqual(both.map((r) => r.status), [200, 200], 'two completions at once both succeed');
  assert.equal((await events(plan2.attachmentId)).length, 1, 'and make one event: add it only if your UPDATE changed the row from uploading');
  for (const r of both) assert.deepEqual(await r.json(), { attachmentId: plan2.attachmentId, status: 'uploaded' }, 'the one that comes second tells what became of the file too');

  // While one completion finishes, the store clears its parts away, so another can find none left.
  const plan4 = await (await post(`/notes/${noteA.id}/attachments`, { filename: 'joined.pdf', contentType: 'application/pdf', size: 1000 })).json();
  const joined = await row(plan4.attachmentId);
  await s3.client.send(new PutObjectCommand({ Bucket: s3.bucket, Key: joined.object_key, Body: randomBytes(1000) }));
  assert.equal((await post(`/attachments/${joined.id}/complete`, {})).status, 200, 'no part is left, but the object is there at the upload\'s size: another completion has just joined it. Ask for the object before you answer incomplete');
  await s3.client.send(new AbortMultipartUploadCommand({ Bucket: s3.bucket, Key: joined.object_key, UploadId: joined.upload_id }));

  // A store that hangs. Ten people finish an upload, and the pool has ten connections.
  const plan3 = await (await post(`/notes/${noteA.id}/attachments`, { filename: 'slow.pdf', contentType: 'application/pdf', size: 1000 })).json();
  let storeFails;
  const never = new Promise((_, reject) => { storeFails = () => reject(new Error('store down')); });
  never.catch(() => {});
  const hung = Object.create(s3.client);
  hung.send = () => never;
  const waiting = Array.from({ length: 10 }, () => completeUpload({ pool, s3: { ...s3, client: hung }, ownerId: ADA.id, attachmentId: plan3.attachmentId }).catch(() => {}));
  await sleep(100);
  try {
    const note = await Promise.race([get(`/notes/${noteA.id}`), sleep(3000)]);
    assert.equal(note?.status, 200, 'nobody can read a note: ten completions wait for the store, and each holds one of the pool\'s ten connections. Call the store before you borrow a client');
  } finally {
    storeFails();
    await Promise.all(waiting);
  }

  // The client sends three parts at a time, and a part that fails again.
  let [failures, now, most] = [2, 0, 0];
  const flaky = http.createServer((req, res) => {
    most = Math.max(most, ++now);
    req.resume().on('end', () => setTimeout(() => { now--; res.writeHead(failures-- > 0 ? 500 : 200).end(); }, 30));
  }).listen(0);
  await once(flaky, 'listening');
  try {
    await putParts({ data: randomBytes(80), partSize: 10, parts: Array.from({ length: 8 }, (_, i) => ({ partNumber: i + 1, url: `http://127.0.0.1:${flaky.address().port}/` })) });
    assert.equal(most, 3, 'three parts at a time');
  } finally {
    flaky.closeAllConnections();
    flaky.close();
  }
});

test('a cut-off upload resumes: the store says which parts it has, and the rest get fresh URLs', M, async () => {
  const data = randomBytes(12 * MiB);
  const partial = await uploadFile({ api, noteId: noteA.id, data, filename: 'big.pdf', contentType: 'application/pdf', concurrency: 1, stopAfter: 1 });
  assert.equal(partial.status, 'uploading');
  const before = limited;
  const status = await (await get(`/attachments/${partial.attachmentId}/upload`)).json();
  assert.ok(limited > before, 'requests to /attachments pass through the request rate limit');
  assert.equal((await get(`/attachments/${partial.attachmentId}/upload`, 'bob')).status, 404, 'Bob can\'t see Ada\'s upload, or get URLs to its parts');
  for (const res of [await get('/attachments/nope/upload'), await post('/attachments/nope/complete', {})]) assert.equal(res.status, 404, 'an attachment id that isn\'t a UUID');
  assert.deepEqual(status.uploaded, [{ partNumber: 1, size: 5 * MiB }]);
  assert.deepEqual(status.missing.map((p) => p.partNumber), [2, 3]);
  const early = await post(`/attachments/${partial.attachmentId}/complete`, {});
  assert.equal(early.status, 409, 'completing with parts missing is refused');
  assert.deepEqual((await early.json()).error.missing, [2, 3]);
  assert.equal((await events(partial.attachmentId)).length, 0);
  const done = await resumeUpload({ api, attachmentId: partial.attachmentId, data });
  assert.equal(done.status, 'uploaded');
  assert.equal(sha256(await readObject((await row(partial.attachmentId)).object_key)), sha256(data));
  assert.deepEqual((await (await get(`/attachments/${partial.attachmentId}/upload`)).json()).missing, [], 'a finished upload has nothing missing');
});

test('a part of the wrong size counts as missing, and its new upload replaces it', M, async () => {
  const data = randomBytes(7 * MiB);
  const res = await post(`/notes/${noteA.id}/attachments`, { filename: 'odd.pdf', contentType: 'application/pdf', size: data.length });
  assert.equal(res.status, 201, 'starting the upload');
  const plan = await res.json();
  const short = await fetch(plan.parts[0].url, { method: 'PUT', body: data.subarray(0, 3 * MiB) });
  assert.equal(short.status, 403, 'a presigned URL takes only the size it was signed for');
  const a = await row(plan.attachmentId);
  await putPartDirectly(a, 1, data.subarray(0, 3 * MiB)); // part 1, short
  await putParts({ data, partSize: plan.partSize, parts: [plan.parts[1]] });
  const status = await (await get(`/attachments/${plan.attachmentId}/upload`)).json();
  assert.deepEqual(status.uploaded, [{ partNumber: 2, size: 2 * MiB }], 'part 1 is 3 MiB where 5 were due');
  assert.deepEqual(status.missing.map((p) => p.partNumber), [1]);
  await putPartDirectly(a, 1, data.subarray(0, 6 * MiB)); // part 1, long
  const status2 = await (await get(`/attachments/${plan.attachmentId}/upload`)).json();
  assert.deepEqual(status2.missing.map((p) => p.partNumber), [1], 'part 1 is 6 MiB where 5 were due: too long counts as missing too');
  const refused = await post(`/attachments/${plan.attachmentId}/complete`, {});
  assert.equal(refused.status, 409);
  assert.deepEqual((await refused.json()).error.missing, [1]);
  await putPartDirectly(a, 2, data.subarray(0, MiB)); // part 2, the last, short
  const status3 = await (await get(`/attachments/${plan.attachmentId}/upload`)).json();
  assert.deepEqual(status3.missing.map((p) => p.partNumber), [1, 2], 'the last part is 1 MiB where 2 were due: it has a size to match too');
  assert.deepEqual((await (await post(`/attachments/${plan.attachmentId}/complete`, {})).json()).error.missing, [1, 2]);
  const done = await resumeUpload({ api, attachmentId: plan.attachmentId, data });
  assert.equal(done.status, 'uploaded');
  assert.equal(sha256(await readObject((await row(plan.attachmentId)).object_key)), sha256(data));
});

test('a presigned URL stops working when it expires, and the status hands out new ones', M, async () => {
  const data = randomBytes(1000);
  const plan = await startUpload({ pool, s3, ownerId: ADA.id, noteId: noteA.id, filename: 'tiny.pdf', contentType: 'application/pdf', size: data.length, expiresIn: 1 });
  await sleep(2100);
  const late = await fetch(plan.parts[0].url, { method: 'PUT', body: data });
  assert.equal(late.status, 403, 'the store refuses an expired signature');
  const done = await resumeUpload({ api, attachmentId: plan.attachmentId, data });
  assert.equal(done.status, 'uploaded');
});

test('completing is one transaction: a failure leaves nothing, a dropped upload stays unfinished, a refusal holds no lock', M, async () => {
  const sent = new Map(); // each upload's bytes, by attachment id
  const ready = async (size = 1000) => {
    const data = randomBytes(size);
    const plan = await (await post(`/notes/${noteA.id}/attachments`, { filename: 'x.pdf', contentType: 'application/pdf', size })).json();
    await putParts({ data, partSize: plan.partSize, parts: plan.parts });
    sent.set(plan.attachmentId, data);
    return plan.attachmentId;
  };
  const first = await ready();
  const broken = watchedPool();
  await assert.rejects(withFault('commit', () => completeUpload({ pool: broken, s3, ownerId: ADA.id, attachmentId: first })), /test fault/, 'a COMMIT that fails is an error, not a finished upload');
  assert.ok(broken.released.every(Boolean), 'a failed completion gives its client back with the error, client.release(err), so the pool closes that connection instead of lending it out again');
  assert.equal((await row(first)).status, 'uploading', 'the COMMIT failed: nothing changed in the database');
  assert.equal((await events(first)).length, 0, 'and no event went out');
  const status = await get(`/attachments/${first}/upload`);
  assert.equal(status.status, 200, 'a client resuming asks for the status: the store has no such upload, but the object is whole');
  assert.deepEqual((await status.json()).missing, [], 'so nothing is missing, and the client goes on to complete');
  const again = await resumeUpload({ api, attachmentId: first, data: sent.get(first) });
  assert.equal(again.status, 'uploaded', 'the store finished the upload already: no such upload, but the object is there, so it counts as done');
  assert.equal((await events(first)).length, 1, 'with exactly one event');

  const lost = await ready();
  await assert.rejects(withFault('event', () => completeUpload({ pool: watchedPool({ rollbackFails: true }), s3, ownerId: ADA.id, attachmentId: lost })), /test fault/, 'a ROLLBACK that fails too mustn\'t hide the first error');
  assert.equal((await row(lost)).status, 'uploading', 'the event failed, so the status change rolled back with it: written after the commit, a crash between the two would leave an upload that never gets its event');
  const fine = watchedPool();
  assert.equal((await completeUpload({ pool: fine, s3, ownerId: ADA.id, attachmentId: lost })).status, 'uploaded');
  assert.ok(!fine.released.some(Boolean), 'a completion that worked gives its client back with no error, client.release(), so the pool can lend it out again');
  assert.equal((await events(lost)).length, 1, 'the retry wrote the event, once');
  await pool.query("UPDATE attachments SET status = 'rejected' WHERE id = $1", [lost]); // the worker has seen it since
  assert.deepEqual(await (await post(`/attachments/${lost}/complete`, {})).json(), { attachmentId: lost, status: 'rejected' }, 'completing again, after a lost answer, tells what became of the file');
  assert.deepEqual((await (await get(`/attachments/${lost}/upload`)).json()).missing, [], 'and nothing is missing');

  const dropped = await ready();
  const d = await row(dropped);
  await s3.client.send(new AbortMultipartUploadCommand({ Bucket: s3.bucket, Key: d.object_key, UploadId: d.upload_id }));
  // An upload the store dropped, with no object, is gone for good. A 500 would tell the client to try
  // again later, which can never work; 410 with upload_gone tells it to start a new upload.
  for (const [what, res] of [['GET /attachments/:id/upload', await get(`/attachments/${dropped}/upload`)], ['POST /attachments/:id/complete', await post(`/attachments/${dropped}/complete`, {})]]) {
    assert.equal(res.status, 410, `${what} answers 410 for an upload the store dropped, with no object: there's nothing to resume or finish`);
    assert.equal((await res.json()).error?.code, 'upload_gone', `${what} says why: { error: { code: 'upload_gone' } }`);
  }
  await assert.rejects(resumeUpload({ api, attachmentId: dropped, data: sent.get(dropped) }), (err) => err.status === 410 && err.code === 'upload_gone',
    'the client reports the 410 with its code, so its caller can start again');
  // A store that fails to answer says nothing about the upload: that's a 500, not a 410.
  for (const [Command, what] of [[HeadObjectCommand, 'a HEAD that failed'], [ListPartsCommand, 'a list of parts that failed']]) {
    for (const call of [uploadStatus, completeUpload]) {
      await assert.rejects(call({ pool, s3: s3Where(Command), ownerId: ADA.id, attachmentId: dropped }), /store down/,
        `${call.name}: only a store that says it has no such upload and no object makes an upload gone, not ${what}`);
    }
  }
  assert.equal((await row(dropped)).status, 'uploading');
  assert.equal((await events(dropped)).length, 0);
  // The sweep, or somebody deleting the note, can change the row while a completion asks the store.
  for (const [sql, code] of [["UPDATE attachments SET status = 'expired' WHERE id = $1", 'upload_gone'], ['DELETE FROM attachments WHERE id = $1', 'not_found']]) {
    const raced = await ready();
    const change = async (cmd) => { if (cmd instanceof CompleteMultipartUploadCommand) await meanwhile(pool.query(sql, [raced])); };
    await assert.rejects(completeUpload({ pool, s3: s3Where(Nothing, { after: change }), ownerId: ADA.id, attachmentId: raced }), { code }, `${code}: your UPDATE changed no row, so read the row again and answer from what it says now`);
    assert.equal((await events(raced)).length, 0, 'and add no event');
  }
  const other = await ready();
  const o = await row(other);
  await s3.client.send(new AbortMultipartUploadCommand({ Bucket: s3.bucket, Key: o.object_key, UploadId: o.upload_id }));
  await s3.client.send(new PutObjectCommand({ Bucket: s3.bucket, Key: o.object_key, Body: randomBytes(999) }));
  for (const res of [await get(`/attachments/${other}/upload`), await post(`/attachments/${other}/complete`, {})]) assert.equal(res.status, 410, 'an object of 999 bytes is not the upload of 1,000');

  const plan = await (await post(`/notes/${noteA.id}/attachments`, { filename: 'empty.pdf', contentType: 'application/pdf', size: 1000 })).json();
  assert.equal((await post(`/attachments/${plan.attachmentId}/complete`, {})).status, 409);
  const visitor = new pg.Client({ connectionString: dbUrl });
  await visitor.connect();
  try {
    const { rowCount } = await visitor.query('SELECT 1 FROM attachments WHERE id = $1 FOR UPDATE NOWAIT', [plan.attachmentId]);
    assert.equal(rowCount, 1, 'after the refusal, nobody holds the row\'s lock');
  } finally {
    await visitor.end();
  }

  // The sweep: an upload the store finished is completed; an unfinished one is aborted, and its row
  // kept as expired, so a client that comes back to it is told it's gone, not that it never existed.
  const finished = await ready();
  await assert.rejects(withFault('commit', () => completeUpload({ pool, s3, ownerId: ADA.id, attachmentId: finished })));
  // Deleting a note deletes its attachments' rows, and the store keeps the upload nobody finished.
  const doomed = await createPgStore(pool).create({ title: 'deleted during an upload', body: '', ownerId: ADA.id });
  const orphan = await startUpload({ pool, s3, ownerId: ADA.id, noteId: doomed.id, filename: 'x.pdf', contentType: 'application/pdf', size: 10 });
  const orphanKey = `originals/${orphan.attachmentId}`;
  await pool.query('DELETE FROM notes WHERE id = $1', [doomed.id]);
  const uploadsOf = async (key) => (await s3.client.send(new ListMultipartUploadsCommand({ Bucket: s3.bucket, Prefix: key }))).Uploads ?? [];
  // The app you run may share this bucket, so the sweeps here see only this test's upload without a row.
  const mine = (fails, after = async () => {}) => s3Where(fails, {
    after: async (cmd, answer) => {
      if (cmd instanceof ListMultipartUploadsCommand) answer.Uploads = (answer.Uploads ?? []).filter((u) => u.Key === orphanKey);
      await after(cmd);
    },
  });
  // By default the sweep takes only what is over a day old.
  await pool.query("UPDATE attachments SET created_at = now() - interval '25 hours' WHERE id = $1", [dropped]);
  await assert.rejects(abortStaleUploads({ pool, s3: mine(AbortMultipartUploadCommand) }), /store down/, 'a store that fails to abort stops the sweep');
  assert.equal((await row(dropped)).status, 'uploading', 'and leaves the row for the next sweep');
  assert.deepEqual(await abortStaleUploads({ pool, s3: mine(Nothing) }), { aborted: 1, completed: 0 }, 'only the upload that is 25 hours old');
  assert.equal((await row(plan.attachmentId)).status, 'uploading', 'an upload started just now is left alone');
  assert.equal((await uploadsOf(orphanKey)).length, 1, 'and so is one without a row: its row may be about to be inserted');
  // The store has no upload for finished or other, so the sweep asks for each one's object. A HEAD
  // that fails says nothing about whether the object is there.
  await assert.rejects(abortStaleUploads({ pool, s3: mine(HeadObjectCommand), olderThanMs: 0 }), /store down/,
    'a sweep whose HEAD fails stops with the error: only a store that says there\'s no object means the upload is gone');
  for (const id of [finished, other]) assert.equal((await row(id))?.status, 'uploading', 'a HEAD that failed leaves the row as it was, for the next sweep');
  const late = (await (await post(`/notes/${noteA.id}/attachments`, { filename: 'late.pdf', contentType: 'application/pdf', size: 10 })).json()).attachmentId;
  const lateOne = async (cmd) => { if (cmd instanceof AbortMultipartUploadCommand && cmd.input.Key === `originals/${late}`) await pool.query("UPDATE attachments SET status = 'uploaded', upload_id = NULL WHERE id = $1", [late]); };
  const swept = await abortStaleUploads({ pool, s3: mine(Nothing, lateOne), olderThanMs: 0 });
  assert.equal((await row(late)).status, 'uploaded', 'a completion that finished while the sweep was aborting isn\'t expired');
  assert.deepEqual(await uploadsOf(orphanKey), [], 'an upload whose note was deleted is aborted too, although no row names it');
  assert.ok(swept.completed >= 1 && swept.aborted >= 1, `swept ${JSON.stringify(swept)}`);
  assert.equal((await row(finished)).status, 'uploaded', 'a finished upload is completed by the sweep');
  assert.equal((await events(finished)).length, 1);
  for (const id of [plan.attachmentId, dropped]) {
    const a = await row(id);
    assert.equal(a?.status, 'expired', 'an unfinished upload is aborted, and its row kept, marked expired');
    const { Uploads: left = [] } = await s3.client.send(new ListMultipartUploadsCommand({ Bucket: s3.bucket, Prefix: a.object_key }));
    assert.deepEqual(left, [], 'the sweep aborted the store\'s upload, so the store drops its parts');
    for (const [what, res] of [['GET /attachments/:id/upload', await get(`/attachments/${id}/upload`)], ['POST /attachments/:id/complete', await post(`/attachments/${id}/complete`, {})]]) {
      assert.equal(res.status, 410, `${what} answers 410 for an upload the sweep expired, not 404 or 200: the client must start a new one`);
      assert.equal((await res.json()).error?.code, 'upload_gone', `${what} says why: { error: { code: 'upload_gone' } }`);
    }
  }
  const { attachments: listed } = await (await get(`/notes/${noteA.id}/attachments`)).json();
  assert.deepEqual(listed.filter((x) => x.id === plan.attachmentId || x.id === dropped), [], 'the note\'s list leaves out expired uploads');
  const seen = listed.find((x) => x.id === lost);
  assert.deepEqual([seen?.status, seen?.url, seen?.size], ['rejected', null, 1000], 'and shows a rejected file, with no URL');
});

test('the worker checks each image and stores thumbnails named by their own bytes', M, async () => {
  const run = async (data, contentType, filename) => {
    const { attachmentId } = await uploadFile({ api, noteId: noteA.id, data, filename, contentType });
    const [event] = await events(attachmentId);
    const toEvent = { type: event.type, id: String(event.id), noteId: event.note_id, ownerId: event.owner_id, note: event.payload };
    return { attachmentId, event: toEvent, result: await makeThumbnails({ pool, s3, event: toEvent }) };
  };
  const big = await noise(2048, 1800);
  assert.ok(big.length > 10 * MiB, 'a three-part upload');
  const first = await run(big, 'image/png', 'big.png');
  assert.equal(first.result, 'ready');
  assert.equal((await row(first.attachmentId)).status, 'ready');
  const { rows: thumbs } = await pool.query('SELECT * FROM thumbnails WHERE attachment_id = $1 ORDER BY width', [first.attachmentId]);
  assert.deepEqual(thumbs.map((t) => [t.width, t.height]), [[320, 281], [1280, 1125]], 'two widths, the height kept in proportion');
  for (const t of thumbs) {
    const bytes = await readObject(t.object_key);
    assert.equal(t.object_key, `thumbs/${sha256(bytes)}.webp`, 'named by the SHA-256 of its bytes');
    assert.equal(t.bytes, bytes.length);
    assert.equal((await sharp(bytes).metadata()).format, 'webp');
  }
  assert.equal(await makeThumbnails({ pool, s3, event: first.event }), 'done', 'the same event again changes nothing');
  const second = await run(big, 'image/png', 'copy.png');
  const { rows: thumbs2 } = await pool.query('SELECT object_key FROM thumbnails WHERE attachment_id = $1 ORDER BY width', [second.attachmentId]);
  assert.deepEqual(thumbs2.map((t) => t.object_key), thumbs.map((t) => t.object_key), 'the same picture gives the same thumbnail names');
  const small = await run(await noise(200, 100), 'image/png', 'small.png');
  const { rows: smallThumbs } = await pool.query('SELECT width, height FROM thumbnails WHERE attachment_id = $1 ORDER BY width', [small.attachmentId]);
  assert.deepEqual(smallThumbs.map((t) => [t.width, t.height]), [[200, 100]], 'never wider than the original, and recorded at its real size: both widths came out 200 by 100, the same bytes, recorded once');
  const medium = await run(await noise(900, 600), 'image/png', 'medium.png');
  const { rows: mediumThumbs } = await pool.query('SELECT width, height FROM thumbnails WHERE attachment_id = $1 ORDER BY width', [medium.attachmentId]);
  assert.deepEqual(mediumThumbs.map((t) => [t.width, t.height]), [[320, 213], [900, 600]], 'a 900-pixel image\'s large thumbnail is 900 wide, not 1280: a srcset needs the real width');
  const tall = await run(await sharp({ create: { width: 1280, height: 20_000, channels: 3, background: '#fff' } }).png().toBuffer(), 'image/png', 'full-page screenshot.png');
  assert.equal(tall.result, 'ready', `a full-page screenshot, 1280 by 20,000, is a good image: WebP allows ${16_383} pixels on a side, so limit the height too. The row says: ${(await row(tall.attachmentId)).reason}`);
  const { rows: tallThumbs } = await pool.query('SELECT width, height FROM thumbnails WHERE attachment_id = $1 ORDER BY width', [tall.attachmentId]);
  assert.deepEqual(tallThumbs[0], { width: 320, height: 5000 });
  assert.ok(tallThumbs[1].height <= 16_383 && tallThumbs[1].width < 1280, 'the large one keeps its shape, within WebP\'s limit');
  const { attachmentId: again } = await uploadFile({ api, noteId: noteA.id, data: await noise(400, 300), filename: 'again.png', contentType: 'image/png' });
  const againEvent = toEvent((await events(again))[0]);
  // A store that is down fails the event, so the bus delivers it again. It never rejects the file, nor
  // counts as a decoding that stopped the worker, however often it happens.
  for (const Command of [GetObjectCommand, GetObjectCommand, PutObjectCommand, PutObjectCommand, PutObjectCommand, PutObjectCommand]) {
    await assert.rejects(makeThumbnails({ pool, s3: s3Where(Command), event: againEvent }), /store down/, 'a failed read or write fails the event: let the error through');
    const { status, decodings } = await row(again);
    assert.deepEqual({ status, decodings }, { status: 'uploaded', decodings: 0 }, 'not ready while its thumbnails are missing, and no decoding is unfinished');
  }
  // An image too big for the worker's memory kills its process, so a decoding is counted before it
  // starts. Two that never ended may be bad luck. After three, the file is to blame.
  await pool.query('UPDATE attachments SET decodings = 2 WHERE id = $1', [again]);
  const sent = [];
  assert.equal(await makeThumbnails({ pool, s3: s3Where(Nothing, { seen: sent }), event: againEvent }), 'ready');
  const puts = sent.filter((c) => c instanceof PutObjectCommand);
  assert.ok(puts.length > 0 && puts.every((c) => c.input.ContentType === 'image/webp'), 'store each thumbnail with ContentType image/webp: S3 doesn\'t guess it from the name, and the edge tells browsers not to guess');
  assert.equal((await row(again)).decodings, 0, 'a decoding that ended clears the count: run it inside countDecoding');
  const seenWhile = await countDecoding(pool, again, async () => ({ thumbs: (await row(again)).decodings }));
  assert.equal(seenWhile.thumbs, 1, 'the count goes up before the decoding starts: afterwards is too late');
  await pool.query("UPDATE attachments SET status = 'uploaded' WHERE id = $1", [again]); // as if it stopped before marking it ready
  assert.equal(await makeThumbnails({ pool, s3, event: againEvent }), 'ready', 'a second run after a crash writes nothing twice');
  assert.equal(await makeThumbnails({ pool, s3, event: { ...againEvent, note: { ...againEvent.note, attachmentId: randomUUID() } } }), 'ignored', 'an attachment that is gone');
  const twice = await uploadFile({ api, noteId: noteA.id, data: await noise(500, 400), filename: 'twice.png', contentType: 'image/png' });
  const twiceEvent = toEvent((await events(twice.attachmentId))[0]);
  await Promise.all([1, 2].map(() => makeThumbnails({ pool, s3, event: twiceEvent })));
  assert.equal((await pool.query('SELECT 1 FROM thumbnails WHERE attachment_id = $1', [twice.attachmentId])).rowCount, 2, 'one event delivered twice at once makes one set of thumbnails');
  // A phone photo stored sideways, with an EXIF note to turn it: thumbnails keep no metadata, so turn it first.
  const sideways = await sharp(randomBytes(600 * 400 * 3), { raw: { width: 600, height: 400, channels: 3 } }).jpeg().withMetadata({ orientation: 6 }).toBuffer();
  const turned = await run(sideways, 'image/jpeg', 'phone.jpg');
  const { rows: [t320] } = await pool.query('SELECT width, height, object_key FROM thumbnails WHERE attachment_id = $1 AND width = 320', [turned.attachmentId]);
  assert.equal(t320.height, 480, 'shown upright the photo is 400 wide and 600 tall, so 320 wide is 480 tall');
  assert.deepEqual(await sharp(await readObject(t320.object_key)).metadata().then((m) => [m.width, m.height, m.orientation]), [320, 480, undefined]);
});

// A PNG whose header claims width by height pixels, with almost no pixel data.
function pngClaiming(width, height) {
  const table = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (buf) => {
    let c = 0xffffffff;
    for (const b of buf) c = table[(c ^ b) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc(body), body.length + 4);
    return out;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8; // bits per channel
  header[9] = 2; // RGB
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', header), chunk('IDAT', zlib.deflateSync(Buffer.alloc(1000))), chunk('IEND', Buffer.alloc(0))]);
}

test('the worker rejects a file whose bytes aren\'t the image it claims to be', M, async () => {
  const check = async (data, contentType) => {
    const { attachmentId } = await uploadFile({ api, noteId: noteA.id, data, filename: 'file', contentType });
    const [e] = await events(attachmentId);
    const result = await makeThumbnails({ pool, s3, event: { type: e.type, id: String(e.id), noteId: e.note_id, ownerId: e.owner_id, note: e.payload } });
    const a = await row(attachmentId);
    const { rowCount } = await pool.query('SELECT 1 FROM thumbnails WHERE attachment_id = $1', [attachmentId]);
    return { result, status: a.status, reason: a.reason, thumbs: rowCount };
  };
  const random = await check(randomBytes(5000), 'image/png');
  assert.deepEqual([random.result, random.status, random.thumbs], ['rejected', 'rejected', 0], 'random bytes declared as a PNG');
  assert.match(random.reason, /^cannot decode: /);
  assert.deepEqual(await check(await noise(64, 64, 'jpeg'), 'image/png'), { result: 'rejected', status: 'rejected', reason: 'declared image/png, but the bytes are jpeg', thumbs: 0 }, 'a JPEG declared as a PNG: trust the bytes, not the declared type');
  assert.deepEqual(await check(Buffer.concat([Buffer.from('%PDF-1.7\n'), randomBytes(5000)]), 'application/pdf'), { result: 'ready', status: 'ready', reason: null, thumbs: 0 }, 'a PDF needs no thumbnails');
  const seen = [];
  const { attachmentId: pdfId } = await uploadFile({ api, noteId: noteA.id, data: Buffer.concat([Buffer.from('%PDF-1.4\n'), randomBytes(5000)]), filename: 'r.pdf', contentType: 'application/pdf' });
  const pdfEvent = toEvent((await events(pdfId))[0]);
  await assert.rejects(makeThumbnails({ pool, s3: s3Where(GetObjectCommand), event: pdfEvent }), /store down/, 'a store that is down says nothing about a PDF either');
  assert.equal(await makeThumbnails({ pool, s3: s3Where(Nothing, { seen }), event: pdfEvent }), 'ready');
  const reads = seen.filter((c) => c instanceof GetObjectCommand);
  assert.ok(reads.length > 0 && reads.every((c) => c.input.Range), 'a PDF is checked by its first bytes alone: read them with a Range');
  assert.deepEqual(await check(Buffer.from('<html><script>alert(1)</script></html>'), 'application/pdf'), { result: 'rejected', status: 'rejected', reason: 'declared application/pdf, but the bytes aren\'t a PDF', thumbs: 0 }, 'a page declared as a PDF');
  const whole = await noise(300, 200);
  const cut = await check(whole.subarray(0, Math.floor(whole.length / 2)), 'image/png');
  assert.equal(cut.result, 'rejected', `an image cut short, whose header reads but whose pixels don't decode, is rejected, not retried forever: ${JSON.stringify(cut)}`);
  assert.match(cut.reason, /^cannot decode: /);
  assert.equal(cut.thumbs, 0, 'and gets no thumbnails');
  const huge = await check(pngClaiming(7_100, 7_100), 'image/png');
  assert.equal(huge.result, 'rejected');
  assert.match(huge.reason, /pixel limit/, 'a PNG of 1 KB that claims 50.4 million pixels: give every sharp() limitInputPixels: MAX_PIXELS, and keep sharp\'s own message');
  assert.doesNotMatch((await check(pngClaiming(8_064, 6_048), 'image/png')).reason, /pixel limit/, 'a 48-megapixel photo is within it');
  // Some Samsung phones wrote a wrong number into a JPEG's scan header. Chrome shows the photo whole.
  const jpeg = await noise(300, 200, 'jpeg');
  const scan = jpeg.indexOf(Buffer.from([0xff, 0xda])) + 2;
  jpeg[scan + jpeg.readUInt16BE(scan) - 2] = 0;
  assert.equal((await check(jpeg, 'image/jpeg')).result, 'ready', 'a JPEG with a harmless mistake in its header: failOn: \'error\' lets it pass, where sharp\'s default refuses it');
  // Three decodings of this one never ended: each stopped the worker.
  const { attachmentId: killer } = await uploadFile({ api, noteId: noteA.id, data: await noise(64, 64), filename: 'killer.png', contentType: 'image/png' });
  await pool.query('UPDATE attachments SET decodings = 3 WHERE id = $1', [killer]);
  assert.equal(await makeThumbnails({ pool, s3, event: toEvent((await events(killer))[0]) }), 'rejected', 'a file whose decoding stopped the worker three times isn\'t tried again: decode inside countDecoding');
  assert.match((await row(killer)).reason, /stopped the worker 3 times/);
  assert.equal(await makeThumbnails({ pool, s3, event: toEvent((await events(killer))[0]) }), 'done', 'a rejected file stays rejected');
  for (const [contentType, data] of [['image/png', await noise(64, 64)], ['application/pdf', Buffer.from('%PDF-1.7 x')]]) {
    const { attachmentId: lost } = await uploadFile({ api, noteId: noteA.id, data, filename: 'lost', contentType });
    await s3.client.send(new DeleteObjectCommand({ Bucket: s3.bucket, Key: `originals/${lost}` }));
    assert.equal(await makeThumbnails({ pool, s3, event: toEvent((await events(lost))[0]) }), 'rejected', `${contentType}: an original that is gone never comes back, so reject it instead of failing the event for ever`);
    assert.match((await row(lost)).reason, /gone/);
  }
  const trap = await createPgStore(pool).create({ title: 'a page that says it is a PDF', body: '', ownerId: ADA.id });
  const page = await uploadFile({ api, noteId: trap.id, data: Buffer.from('<script>alert(1)</script>'), filename: 'x.pdf', contentType: 'application/pdf' });
  await makeThumbnails({ pool, s3, event: toEvent((await events(page.attachmentId))[0]) });
  const [shown] = (await (await get(`/notes/${trap.id}/attachments`)).json()).attachments;
  assert.equal(shown.url, null, 'a rejected file never gets a URL');
  assert.match(shown.reason, /aren't a PDF/, 'the list says why');
  assert.equal(await makeThumbnails({ pool, s3, event: { type: 'note.updated', id: '1', note: {} } }), 'ignored');
});

test('end to end: an upload\'s event reaches the worker, and the edge serves its thumbnails from cache', M, async () => {
  // The worker runs as you run it, in its own process. It reads the stream notes.events, so it gets a
  // Redis database of its own, number 15, away from the app you run in number 0.
  const redisUrl = new URL(process.env.TEST_REDIS_URL ?? 'redis://localhost:6379');
  redisUrl.pathname = '/15';
  const redis = createClient({ url: redisUrl.href });
  await redis.connect();
  await redis.del('notes.events');
  const bus = await busFromEnv({ REDIS_URL: redisUrl.href }, { log: () => {} });
  const relay = createPollingRelay({ pool, bus, log: () => {} });
  const { attachmentId: stale } = await (await post(`/notes/${noteA.id}/attachments`, { filename: 'never.pdf', contentType: 'application/pdf', size: 10 })).json();
  await pool.query("UPDATE attachments SET created_at = now() - interval '25 hours' WHERE id = $1", [stale]);
  const worker = spawn(process.execPath, ['attachments/worker.mjs'], { cwd: APP, env: { ...process.env, KAFKA_BROKERS: '', DATABASE_URL: dbUrl, REDIS_URL: redisUrl.href } });
  let output = '';
  for (const stream of [worker.stdout, worker.stderr]) stream.on('data', (chunk) => { output += chunk; });
  try {
    const { attachmentId } = await uploadFile({ api, noteId: noteA.id, data: await noise(900, 600), filename: 'Foto März.png', contentType: 'image/png' });
    while (await relay.runOnce() > 0);
    await until(async () => (await row(attachmentId)).status !== 'uploaded' || worker.exitCode !== null, () => `the worker to handle the upload's event:\n${output}`);
    assert.equal((await row(attachmentId)).status, 'ready', `the worker made its thumbnails:\n${output}`);
    await until(async () => (await row(stale)).status === 'expired', 'the worker to sweep an upload that is 25 hours old');
    worker.kill('SIGTERM');
    await until(() => worker.exitCode !== null || worker.signalCode !== null, 'the worker to stop after SIGTERM', 5_000);
    assert.equal(worker.exitCode, 0, `SIGTERM ends the worker cleanly:\n${output}`);
    const list = await (await get(`/notes/${noteA.id}/attachments`)).json();
    const mine = list.attachments.find((a) => a.id === attachmentId);
    assert.equal(mine.status, 'ready');
    assert.deepEqual(mine.thumbnails.map((t) => [t.width, t.height]), [[320, 213], [900, 600]]);
    const thumbUrl = mine.thumbnails[0].url;
    assert.ok(thumbUrl.startsWith(`${EDGE}/media/thumbs/`), 'signed for the edge');
    const first = await fetch(thumbUrl);
    assert.equal(first.status, 200);
    assert.equal(first.headers.get('content-type'), 'image/webp');
    assert.equal(first.headers.get('x-cache-status'), 'MISS');
    assert.equal(first.headers.get('x-content-type-options'), 'nosniff');
    assert.doesNotMatch(first.headers.get('content-disposition') ?? '', /attachment/, 'a thumbnail is for showing in the page');
    assert.equal(first.headers.get('seaweed-x-amz-owner'), null, 'the store\'s own headers stay behind the edge');
    const bytes = Buffer.from(await first.arrayBuffer());
    assert.equal(sha256(bytes), new URL(thumbUrl).pathname.match(/thumbs\/([0-9a-f]{64})\.webp/)[1], 'the edge served the thumbnail\'s bytes');
    assert.equal((await fetch(thumbUrl)).headers.get('x-cache-status'), 'HIT', 'the second request is served from the edge\'s cache');
    const key = new URL(thumbUrl).pathname.slice('/media/'.length);
    const later = signMediaUrl(key, { secret: SECRET, base: EDGE, now: Date.now() + 5 * 3600 * 1000 });
    assert.notEqual(later, thumbUrl);
    assert.equal((await fetch(later)).headers.get('x-cache-status'), 'HIT', 'a URL signed later shares the cached copy: the signature isn\'t part of the cache key');
    const original = await fetch(mine.url);
    assert.equal(original.status, 200, 'the original, through the edge');
    assert.equal(original.headers.get('content-type'), 'image/png');
    assert.equal(original.headers.get('content-disposition'), contentDisposition('Foto März.png'), 'the original is for saving, under the name it came with');
    assert.equal((await get(`/notes/${noteB.id}/attachments`)).status, 404, 'Ada can\'t list Bob\'s note');
  } finally {
    worker.kill('SIGKILL');
    await bus.close();
    await redis.del('notes.events');
    await redis.close();
  }
});

test('the edge refuses a URL that is unsigned, tampered with or expired, and anything but a plain read', M, async () => {
  const key = `thumbs/${randomBytes(32).toString('hex')}.webp`;
  const good = new URL(signMediaUrl(key, { secret: SECRET, base: EDGE }));
  const refused = async (url, status, why) => {
    const res = await fetch(url);
    assert.equal(res.status, status, why);
    assert.equal(res.headers.get('cache-control'), null, `${status}: an error mustn't carry max-age, or a browser shows it for an hour after the cause is gone: the app signs the same URL all that time`);
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff', `${status}: nosniff on errors too`);
  };
  await refused(`${EDGE}/media/${key}`, 403, 'no signature');
  const tampered = new URL(good);
  tampered.searchParams.set('exp', String(Number(good.searchParams.get('exp')) + 3600));
  await refused(tampered, 403, 'a later expiry with the old signature');
  await refused(signMediaUrl(key, { secret: 'not-the-secret', base: EDGE }), 403, 'signed with another secret');
  await refused(signMediaUrl(key, { secret: SECRET, base: EDGE, now: Date.now() - 3 * 3600 * 1000, ttlSeconds: 60 }), 410, 'a good signature, but its hour has passed');
  await refused(good, 404, 'a good signature for an object that isn\'t there');
  assert.equal((await fetch(`${EDGE}/originals/${key}`)).status, 404, 'nothing but /media/ is served');
  const store = (Key, Body) => s3.client.send(new PutObjectCommand({ Bucket: s3.bucket, Key, Body, ContentType: 'image/webp' }));
  const bytes = await sharp(await noise(40, 30)).webp().toBuffer();
  await store(key, bytes);
  assert.equal((await fetch(good)).status, 200, 'the object is there now: the edge doesn\'t remember a 404');

  const popular = `thumbs/${randomBytes(32).toString('hex')}.webp`;
  await store(popular, randomBytes(4 * MiB));
  const crowd = await Promise.all(Array.from({ length: 20 }, async () => {
    const res = await fetch(signMediaUrl(popular, { secret: SECRET, base: EDGE }));
    await res.arrayBuffer();
    return res.headers.get('x-cache-status');
  }));
  assert.equal(crowd.filter((x) => x !== 'HIT').length, 1, `20 readers at once cost the store one request, by proxy_cache_lock: ${crowd}`);

  const real = `thumbs/${randomBytes(32).toString('hex')}.webp`;
  await store(real, bytes);
  const url = signMediaUrl(real, { secret: SECRET, base: EDGE });
  const poisoned = await fetch(`${url}&metadata=true`, { headers: { origin: 'http://localhost:3000' } });
  assert.equal(poisoned.headers.get('access-control-allow-origin'), null, 'nor a header it leaves out: the store adds CORS headers only for a request with an Origin, and the cached copy would keep them, or lack them, for everyone');
  assert.equal(poisoned.headers.get('content-type'), 'image/webp', 'the edge sends the store nothing the cache key leaves out, such as ?metadata=true');
  const served = await fetch(url);
  assert.equal(sha256(Buffer.from(await served.arrayBuffer())), sha256(bytes), 'so the cached copy is the object\'s bytes');
  assert.equal(served.headers.get('cache-control'), 'private, max-age=3600', 'a browser may keep it for an hour, a shared cache not at all');
  assert.equal(served.headers.get('seaweed-x-amz-acl'), null, 'the store\'s own headers stay behind the edge');
  for (const method of ['PUT', 'DELETE', 'POST']) {
    const res = await fetch(url, { method, body: method === 'DELETE' ? undefined : '<script>alert(1)</script>', headers: { 'content-type': 'text/html' } });
    assert.equal(res.status, 403, `${method} through the edge: only reads are allowed`);
  }
  assert.equal(sha256(await readObject(real)), sha256(bytes), 'the object is unchanged');
});
