import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import express from 'express';
import pg from 'pg';
import sharp from 'sharp';
import { ListMultipartUploadsCommand, HeadObjectCommand, GetObjectCommand } from '@aws-sdk/client-s3';
import { createApp } from '../app.mjs';
import { createPgStore } from '../store-pg.mjs';
import { migrate } from '../migrate.mjs';
import { createPollingRelay } from '../relay.mjs';
import { createMemoryBus } from '../bus-memory.mjs';
import { createS3 } from '../attachments/s3.mjs';
import { planParts, MIN_PART, startUpload } from '../attachments/uploads.mjs';
import { signMediaUrl } from '../attachments/signing.mjs';
import { makeThumbnails, consume } from '../attachments/thumbnails.mjs';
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
});

// --- With the object store and the edge ----------------------------------------------------------

let pool;
let s3;
let server;
let api;
let noteA;
let noteB;

before(async () => {
  if (!MEDIA) return;
  const url = await freshDatabase('ch36');
  await migrate(url, { log: () => {} });
  pool = new pg.Pool({ connectionString: url });
  for (const user of [ADA, BOB]) await pool.query('INSERT INTO users (id, email) VALUES ($1, $2)', [user.id, user.email]);
  s3 = createS3();
  await s3.ensureBucket();
  const store = createPgStore(pool, { outbox: true });
  noteA = await store.create({ title: 'Ada\'s trip', body: 'photos', ownerId: ADA.id });
  noteB = await store.create({ title: 'Bob\'s note', body: 'x', ownerId: BOB.id });
  // Requests are Ada's, or Bob's with x-test-user: bob.
  const auth = { router: express.Router(), requireUser: (req, res, next) => { req.user = req.get('x-test-user') === 'bob' ? BOB : ADA; next(); } };
  const app = createApp({ store, auth, log: () => {}, attachments: attachmentsRouter({ pool, s3, edge: { secret: SECRET, base: EDGE } }) });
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

test('starting an upload checks the file and the note, then hands out one presigned URL per part', M, async () => {
  const start = (body, user) => post(`/notes/${noteA.id}/attachments`, body, user);
  const probe = await get(`/notes/${noteA.id}/attachments`);
  assert.equal(probe.status, 200, 'GET /notes/:id/attachments must answer: add the attachments option to createApp (Step 1)');
  assert.equal((await start({ filename: 'page.html', contentType: 'text/html', size: 100 })).status, 415, 'only the allowed types');
  assert.equal((await start({ filename: 'huge.pdf', contentType: 'application/pdf', size: 101 * MiB })).status, 413, 'at most 100 MiB');
  assert.equal((await start({ filename: '../etc/passwd', contentType: 'application/pdf', size: 10 })).status, 400, 'no slashes in a filename');
  assert.equal((await start({ filename: 'a.pdf', contentType: 'application/pdf', size: 0 })).status, 400);
  assert.equal((await start({ filename: 'a.pdf', contentType: 'application/pdf', size: 10 }, 'bob')).status, 404, 'Bob can\'t attach to Ada\'s note');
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
  }
  const a = await row(plan.attachmentId);
  assert.equal(a.status, 'uploading');
  assert.equal(a.object_key, `originals/${plan.attachmentId}`);
  const { Uploads = [] } = await s3.client.send(new ListMultipartUploadsCommand({ Bucket: s3.bucket, Prefix: a.object_key }));
  assert.deepEqual(Uploads.map((u) => u.UploadId), [a.upload_id], 'the store has the multipart upload the row names');
});

test('parts go straight to the store, three at a time, and complete makes one object and one event', M, async () => {
  const data = randomBytes(11 * MiB + 12345);
  const done = await uploadFile({ api, noteId: noteA.id, data, filename: 'data.pdf', contentType: 'application/pdf' });
  assert.equal(done.status, 'uploaded');
  const a = await row(done.attachmentId);
  assert.equal(a.status, 'uploaded');
  assert.equal(a.upload_id, null);
  const head = await s3.client.send(new HeadObjectCommand({ Bucket: s3.bucket, Key: a.object_key }));
  assert.equal(head.ContentLength, data.length);
  assert.equal(head.ContentType, 'application/pdf');
  assert.equal(sha256(await readObject(a.object_key)), sha256(data), 'the object holds exactly the bytes sent');
  const [event] = await events(a.id);
  assert.ok(event, 'an attachment.uploaded event in the outbox');
  assert.deepEqual(event.payload, { attachmentId: a.id, key: a.object_key, contentType: 'application/pdf', size: data.length });
  assert.equal(event.note_id, noteA.id);
  const again = await post(`/attachments/${a.id}/complete`, {});
  assert.equal(again.status, 200, 'completing twice is safe');
  assert.deepEqual(await again.json(), { attachmentId: a.id, status: 'uploaded' });
  assert.equal((await events(a.id)).length, 1, 'and adds no second event');
  assert.equal((await post(`/attachments/${a.id}/complete`, {}, 'bob')).status, 404, 'Bob can\'t complete Ada\'s upload');
});

test('a cut-off upload resumes: the store says which parts it has, and the rest get fresh URLs', M, async () => {
  const data = randomBytes(12 * MiB);
  const partial = await uploadFile({ api, noteId: noteA.id, data, filename: 'big.pdf', contentType: 'application/pdf', concurrency: 1, stopAfter: 1 });
  assert.equal(partial.status, 'uploading');
  const status = await (await get(`/attachments/${partial.attachmentId}/upload`)).json();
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
  await putParts({ data: data.subarray(0, 3 * MiB), partSize: plan.partSize, parts: [plan.parts[0]] }); // part 1, short
  await putParts({ data, partSize: plan.partSize, parts: [plan.parts[1]] });
  const status = await (await get(`/attachments/${plan.attachmentId}/upload`)).json();
  assert.deepEqual(status.uploaded, [{ partNumber: 2, size: 2 * MiB }], 'part 1 is 3 MiB where 5 were due');
  assert.deepEqual(status.missing.map((p) => p.partNumber), [1]);
  const refused = await post(`/attachments/${plan.attachmentId}/complete`, {});
  assert.equal(refused.status, 409);
  assert.deepEqual((await refused.json()).error.missing, [1]);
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
  const { rows: smallThumbs } = await pool.query('SELECT width, height, object_key FROM thumbnails WHERE attachment_id = $1 ORDER BY width', [small.attachmentId]);
  assert.deepEqual(smallThumbs.map((t) => t.height), [100, 100], 'never wider than the original');
  assert.equal(smallThumbs[0].object_key, smallThumbs[1].object_key, 'so both widths are the same bytes, stored once');
  // A phone photo stored sideways, with an EXIF note to turn it: thumbnails keep no metadata, so turn it first.
  const sideways = await sharp(randomBytes(600 * 400 * 3), { raw: { width: 600, height: 400, channels: 3 } }).jpeg().withMetadata({ orientation: 6 }).toBuffer();
  const turned = await run(sideways, 'image/jpeg', 'phone.jpg');
  const { rows: [t320] } = await pool.query('SELECT width, height, object_key FROM thumbnails WHERE attachment_id = $1 AND width = 320', [turned.attachmentId]);
  assert.equal(t320.height, 480, 'shown upright the photo is 400 wide and 600 tall, so 320 wide is 480 tall');
  assert.deepEqual(await sharp(await readObject(t320.object_key)).metadata().then((m) => [m.width, m.height, m.orientation]), [320, 480, undefined]);
});

test('the worker rejects a file whose bytes aren\'t the image it claims to be', M, async () => {
  const check = async (data, contentType) => {
    const { attachmentId } = await uploadFile({ api, noteId: noteA.id, data, filename: 'file', contentType });
    const [e] = await events(attachmentId);
    const result = await makeThumbnails({ pool, s3, event: { type: e.type, id: String(e.id), noteId: e.note_id, ownerId: e.owner_id, note: e.payload } });
    const a = await row(attachmentId);
    const { rowCount } = await pool.query('SELECT 1 FROM thumbnails WHERE attachment_id = $1', [attachmentId]);
    return { result, status: a.status, reason: a.reason, thumbs: rowCount };
  };
  assert.deepEqual(await check(randomBytes(5000), 'image/png'), { result: 'rejected', status: 'rejected', reason: 'not an image', thumbs: 0 }, 'random bytes declared as a PNG');
  assert.deepEqual(await check(await noise(64, 64, 'jpeg'), 'image/png'), { result: 'rejected', status: 'rejected', reason: 'declared image/png, but the bytes are jpeg', thumbs: 0 }, 'a JPEG declared as a PNG: trust the bytes, not the declared type');
  assert.deepEqual(await check(randomBytes(5000), 'application/pdf'), { result: 'ready', status: 'ready', reason: null, thumbs: 0 }, 'a PDF needs no thumbnails');
  assert.equal(await makeThumbnails({ pool, s3, event: { type: 'note.updated', id: '1', note: {} } }), 'ignored');
});

test('end to end: an upload\'s event reaches the worker, and the edge serves its thumbnails from cache', M, async () => {
  const bus = createMemoryBus({ log: () => {} });
  const relay = createPollingRelay({ pool, bus, log: () => {} });
  const subscription = await consume(bus, { pool, s3 });
  try {
    const { attachmentId } = await uploadFile({ api, noteId: noteA.id, data: await noise(900, 600), filename: 'photo.png', contentType: 'image/png' });
    while (await relay.runOnce() > 0);
    const until = Date.now() + 20_000;
    while (!bus.drained('thumbnails') && Date.now() < until) await sleep(20);
    assert.equal((await row(attachmentId)).status, 'ready', 'the worker made its thumbnails');
    const list = await (await get(`/notes/${noteA.id}/attachments`)).json();
    const mine = list.attachments.find((a) => a.id === attachmentId);
    assert.equal(mine.status, 'ready');
    assert.deepEqual(mine.thumbnails.map((t) => [t.width, t.height]), [[320, 213], [1280, 600]]);
    const thumbUrl = mine.thumbnails[0].url;
    assert.ok(thumbUrl.startsWith(`${EDGE}/media/thumbs/`), 'signed for the edge');
    const first = await fetch(thumbUrl);
    assert.equal(first.status, 200);
    assert.equal(first.headers.get('content-type'), 'image/webp');
    assert.equal(first.headers.get('x-cache-status'), 'MISS');
    assert.equal(first.headers.get('x-content-type-options'), 'nosniff');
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
    assert.equal((await get(`/notes/${noteB.id}/attachments`)).status, 404, 'Ada can\'t list Bob\'s note');
  } finally {
    await subscription.stop();
  }
});

test('the edge refuses a URL that is unsigned, tampered with or expired', M, async () => {
  const key = `thumbs/${'0'.repeat(64)}.webp`;
  const good = new URL(signMediaUrl(key, { secret: SECRET, base: EDGE }));
  assert.equal((await fetch(`${EDGE}/media/${key}`)).status, 403, 'no signature');
  const tampered = new URL(good);
  tampered.searchParams.set('exp', String(Number(good.searchParams.get('exp')) + 3600));
  assert.equal((await fetch(tampered)).status, 403, 'a later expiry with the old signature');
  assert.equal((await fetch(new URL(signMediaUrl(key, { secret: 'not-the-secret', base: EDGE })))).status, 403, 'signed with another secret');
  const expired = signMediaUrl(key, { secret: SECRET, base: EDGE, now: Date.now() - 3 * 3600 * 1000, ttlSeconds: 60 });
  assert.equal((await fetch(expired)).status, 410, 'a good signature, but its hour has passed');
  assert.equal((await fetch(good)).status, 404, 'a good signature for an object that isn\'t there');
  assert.equal((await fetch(`${EDGE}/originals/${key}`)).status, 404, 'nothing but /media/ is served');
});
