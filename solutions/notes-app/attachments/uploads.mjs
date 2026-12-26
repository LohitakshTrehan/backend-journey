// Uploads straight to the object store (Chapter 36). The app never sees the bytes: it starts a
// multipart upload, hands the client one presigned URL per part, and finishes the upload once the
// store has every part. A client that loses its connection asks which parts arrived, and sends the rest.
import { randomUUID } from 'node:crypto';
import {
  CreateMultipartUploadCommand, UploadPartCommand, ListPartsCommand, CompleteMultipartUploadCommand,
  AbortMultipartUploadCommand, HeadObjectCommand, ListMultipartUploadsCommand,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

const MiB = 1024 * 1024;
export const MIN_PART = 5 * MiB; // S3's rule: every part but the last is at least 5 MiB
export const MAX_PARTS = 10_000; // and an upload has at most 10,000 parts
export const MAX_SIZE = 100 * MiB; // this app's own limit on one attachment
export const TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'application/pdf']);
export const URL_TTL = 3600; // presigned part URLs work for an hour

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const fail = (code, message, extra = {}) => Object.assign(new Error(message), { code, ...extra });
// An upload the store no longer has, with no object to show for it: aborted by a lifecycle rule, say,
// or by the hourly sweep, which marks its row expired.
// The routes answer 410, which tells the client it's gone for good: start a new upload. A 500 would
// tell it to try again later, which can never work.
const gone = () => fail('upload_gone', 'the store no longer has this upload: start a new one');

// The object's size in the store, or null if there's no such object. Any other error is thrown: a
// store that's down says nothing about whether the upload is gone.
async function storedSize(s3, key) {
  try {
    return (await s3.client.send(new HeadObjectCommand({ Bucket: s3.bucket, Key: key }))).ContentLength;
  } catch (err) {
    if (err.name === 'NotFound' || err.$metadata?.httpStatusCode === 404) return null;
    throw err;
  }
}

// The part size and count for an upload of size bytes: the smallest whole number of MiB, and at least
// minPart, that fits the upload into maxParts parts. The last part holds the rest.
export function planParts(size, { minPart = MIN_PART, maxParts = MAX_PARTS } = {}) {
  if (!Number.isSafeInteger(size) || size <= 0) throw new RangeError('size must be a whole number of bytes, more than 0');
  const partSize = Math.max(minPart, Math.ceil(size / maxParts / MiB) * MiB);
  return { partSize, partCount: Math.ceil(size / partSize) };
}

// The size part partNumber (1, 2, ...) must have.
export const expectedSize = (a, partNumber) =>
  (partNumber < partCountOf(a) ? a.part_size : Number(a.size) - (partCountOf(a) - 1) * a.part_size);
export const partCountOf = (a) => Math.ceil(Number(a.size) / a.part_size);

// One presigned PUT URL per part number, for an upload of size bytes in parts of partSize. Each URL
// is signed for its part's exact size (its Content-Length), so the store refuses a body of any other
// size: a client can't park gigabytes in a part meant for 5 MiB.
export async function presignParts(s3, { key, uploadId, size, partSize, partNumbers, expiresIn = URL_TTL }) {
  const count = Math.ceil(size / partSize);
  return Promise.all(partNumbers.map(async (partNumber) => ({
    partNumber,
    url: await getSignedUrl(s3.client, new UploadPartCommand({
      Bucket: s3.bucket, Key: key, UploadId: uploadId, PartNumber: partNumber,
      ContentLength: partNumber < count ? partSize : size - (count - 1) * partSize,
    }), { expiresIn, signableHeaders: new Set(['content-length']) }),
  })));
}

// Every part the store has for an upload, a page of 1,000 at a time.
export async function listParts(s3, { key, uploadId }) {
  const parts = [];
  let marker;
  for (;;) {
    const page = await s3.client.send(new ListPartsCommand({ Bucket: s3.bucket, Key: key, UploadId: uploadId, PartNumberMarker: marker }));
    parts.push(...(page.Parts ?? []).map((p) => ({ partNumber: p.PartNumber, size: p.Size, etag: p.ETag })));
    if (!page.IsTruncated) return parts;
    marker = page.NextPartNumberMarker;
  }
}

// An attachment row, if ownerId owns it.
export async function attachmentOf(db, ownerId, attachmentId) {
  if (!UUID.test(attachmentId)) return null;
  const { rows } = await db.query('SELECT * FROM attachments WHERE id = $1 AND owner_id = $2', [attachmentId, ownerId]);
  return rows[0] ?? null;
}

// The Content-Disposition header that makes a browser save a file under its own name instead of
// opening it (RFC 6266). The object is stored under an id, so without this it would be saved as one.
// filename* holds any name, in UTF-8; filename is a plain copy for clients that don't read filename*.
export function contentDisposition(filename) {
  const name = filename.toWellFormed(); // half of an emoji can't be encoded
  const plain = name.replace(/[^ -~]|["\\%]/gu, '_').replace(/ +/g, ' ');
  const encoded = encodeURIComponent(name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  return `attachment; filename="${plain}"; filename*=UTF-8''${encoded}`;
}

// Starts an upload of one file to a note: checks it, starts a multipart upload in the store, records
// the attachment as uploading, and returns { attachmentId, partSize, partCount, parts: [{ partNumber,
// url }] }. Errors carry a code: not_found (no such note of this owner's), too_large,
// unsupported_type or bad_request. A filename is 1 to 200 characters, with no slash, backslash or
// control character (up to U+001F).
export async function startUpload({ pool, s3, ownerId, noteId, filename, contentType, size, minPart = MIN_PART, expiresIn = URL_TTL }) {
  if (typeof filename !== 'string' || filename.length === 0 || filename.length > 200 || /[\/\\\u0000-\u001f]/.test(filename)) {
    throw fail('bad_request', 'filename must be 1 to 200 characters, without slashes or control characters');
  }
  if (!Number.isSafeInteger(size) || size <= 0) throw fail('bad_request', 'size must be a whole number of bytes');
  if (size > MAX_SIZE) throw fail('too_large', `an attachment can be at most ${MAX_SIZE} bytes`);
  if (!TYPES.has(contentType)) throw fail('unsupported_type', `contentType must be one of ${[...TYPES].join(', ')}`);
  if (!UUID.test(noteId)) throw fail('not_found', 'note not found');
  const { rowCount } = await pool.query('SELECT 1 FROM notes WHERE id = $1 AND owner_id = $2', [noteId, ownerId]);
  if (rowCount === 0) throw fail('not_found', 'note not found');
  const { partSize, partCount } = planParts(size, { minPart });
  const id = randomUUID();
  const key = `originals/${id}`;
  const { UploadId } = await s3.client.send(new CreateMultipartUploadCommand({ Bucket: s3.bucket, Key: key, ContentType: contentType, ContentDisposition: contentDisposition(filename) }));
  try {
    await pool.query(
      `INSERT INTO attachments (id, note_id, owner_id, filename, content_type, size, part_size, object_key, upload_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [id, noteId, ownerId, filename, contentType, size, partSize, key, UploadId]);
  } catch (err) {
    await s3.client.send(new AbortMultipartUploadCommand({ Bucket: s3.bucket, Key: key, UploadId })).catch(() => {}); // a failed abort mustn't hide err
    if (err.code === '23503') throw fail('not_found', 'note not found'); // foreign_key_violation: the note was deleted since the check
    throw err;
  }
  const parts = await presignParts(s3, { key, uploadId: UploadId, size, partSize, partNumbers: Array.from({ length: partCount }, (_, i) => i + 1), expiresIn });
  return { attachmentId: id, partSize, partCount, parts };
}

// What the store has of an upload, for a client resuming it: { status, partSize, partCount,
// uploaded: [{ partNumber, size }], missing: [{ partNumber, url }] }. A part of the wrong size counts
// as missing, and its new upload replaces it. An upload that's finished has nothing missing, and
// neither has one the store joined when the app's commit then failed: the store has no such upload,
// but the object is there at its size, so the client goes on to complete it. One the store dropped,
// with no object at its size, fails with upload_gone, and so does one the sweep expired.
export async function uploadStatus({ pool, s3, ownerId, attachmentId, expiresIn = URL_TTL }) {
  const a = await attachmentOf(pool, ownerId, attachmentId);
  if (!a) throw fail('not_found', 'attachment not found');
  if (a.status === 'expired') throw gone(); // the sweep aborted it: there's nothing to resume
  const partCount = partCountOf(a);
  const whole = { status: a.status, partSize: a.part_size, partCount, uploaded: Array.from({ length: partCount }, (_, i) => ({ partNumber: i + 1, size: expectedSize(a, i + 1) })), missing: [] };
  if (a.status !== 'uploading') return whole;
  let parts;
  try {
    parts = await listParts(s3, { key: a.object_key, uploadId: a.upload_id });
  } catch (err) {
    if (err.name !== 'NoSuchUpload') throw err;
    // The store joined the parts already, and the completion's commit failed: the object is whole.
    if (await storedSize(s3, a.object_key) === Number(a.size)) return whole;
    throw gone(); // or the store dropped the upload, and there's nothing to resume
  }
  const good = parts.filter((p) => p.size === expectedSize(a, p.partNumber));
  const have = new Set(good.map((p) => p.partNumber));
  const missing = Array.from({ length: partCount }, (_, i) => i + 1).filter((n) => !have.has(n));
  return {
    status: a.status,
    partSize: a.part_size,
    partCount,
    uploaded: good.map(({ partNumber, size }) => ({ partNumber, size })),
    missing: await presignParts(s3, { key: a.object_key, uploadId: a.upload_id, size: Number(a.size), partSize: a.part_size, partNumbers: missing, expiresIn }),
  };
}

// Finishes an upload once the store has every part, each of the right size: completes the multipart
// upload with the parts the store lists, then, in one transaction, marks the attachment uploaded and
// adds an attachment.uploaded event to the outbox. Its payload is { attachmentId, key, contentType,
// size }, with size a number. Safe to call again, or twice at once: the first to change the row adds
// the one event, and a finished upload returns { attachmentId, status } as it is. Errors: not_found,
// incomplete (with missing: [part numbers]), or upload_gone (the sweep expired the upload, or the
// store dropped it and there's no object at its size).
export async function completeUpload({ pool, s3, ownerId, attachmentId }) {
  const a = await attachmentOf(pool, ownerId, attachmentId);
  if (!a) throw fail('not_found', 'attachment not found');
  if (a.status === 'expired') throw gone(); // the sweep aborted it: there's nothing to finish
  if (a.status !== 'uploading') return { attachmentId: a.id, status: a.status };

  // The store's part. No database connection is held here: a store that hangs would keep it, and ten
  // such calls would keep all ten of the pool's.
  const partCount = partCountOf(a);
  const missing = [];
  let dropped = false;
  try {
    const parts = await listParts(s3, { key: a.object_key, uploadId: a.upload_id });
    const byNumber = new Map(parts.map((p) => [p.partNumber, p]));
    for (let n = 1; n <= partCount; n++) {
      if (byNumber.get(n)?.size !== expectedSize(a, n)) missing.push(n);
    }
    if (missing.length === 0) {
      await s3.client.send(new CompleteMultipartUploadCommand({
        Bucket: s3.bucket, Key: a.object_key, UploadId: a.upload_id,
        MultipartUpload: { Parts: Array.from({ length: partCount }, (_, i) => ({ PartNumber: i + 1, ETag: byNumber.get(i + 1).etag })) },
      }));
    }
  } catch (err) {
    if (err.name !== 'NoSuchUpload') throw err;
    dropped = true; // or the store joined it already: the object tells
  }
  // An object at the upload's size means finished, whoever joined it: this call, or an earlier one whose
  // commit failed, or one running beside this one, while the store was already clearing the parts away.
  const size = await storedSize(s3, a.object_key);
  if (size !== Number(a.size)) {
    if (dropped) throw gone();
    if (missing.length > 0) throw fail('incomplete', `the store is missing ${missing.length} of ${partCount} parts`, { missing });
    throw new Error(`the stored object has ${size} bytes, not ${a.size}`);
  }

  // The database's part: one short transaction. Only the call that changes the row adds the event.
  const client = await pool.connect();
  let failed;
  try {
    await client.query('BEGIN');
    const { rowCount } = await client.query(
      "UPDATE attachments SET status = 'uploaded', upload_id = NULL, uploaded_at = now() WHERE id = $1 AND status = 'uploading'", [a.id]);
    if (rowCount === 1) {
      await client.query(
        "INSERT INTO outbox (note_id, owner_id, type, payload) VALUES ($1, $2, 'attachment.uploaded', $3)",
        [a.note_id, a.owner_id, { attachmentId: a.id, key: a.object_key, contentType: a.content_type, size: Number(a.size) }]);
    }
    await client.query('COMMIT');
    if (rowCount === 1) return { attachmentId: a.id, status: 'uploaded' };
  } catch (err) {
    failed = err;
    await client.query('ROLLBACK').catch(() => {}); // a failed ROLLBACK mustn't hide err
    throw err;
  } finally {
    client.release(failed); // with the error, the pool closes the connection instead of lending it out again
  }
  // Somebody changed the row first: another completion or the sweep, or the note was deleted.
  const now = await attachmentOf(pool, ownerId, attachmentId);
  if (!now) throw fail('not_found', 'attachment not found');
  if (now.status === 'expired') throw gone();
  return { attachmentId: now.id, status: now.status };
}

// Aborts uploads started more than olderThanMs ago and never finished, so the store drops their
// parts, and marks their rows expired. It keeps the rows, so a client that comes back to one is told
// it's gone (410), not that it never existed (404). An upload the store already finished, because
// the app stopped between completing it and committing, is completed instead, as a retried
// completeUpload would. A store that fails to answer stops the sweep, and leaves the row for the
// next one. It also aborts the store's uploads of that age that no row names: deleting a note deletes
// its attachments' rows, and leaves the store's unfinished uploads behind. Returns { aborted,
// completed }. The thumbnail worker runs it every hour. A real bucket gets a lifecycle rule
// (AbortIncompleteMultipartUpload) as well, which works even when no worker runs.
export async function abortStaleUploads({ pool, s3, olderThanMs = 24 * 3600 * 1000 }) {
  const { rows } = await pool.query(
    "SELECT id, owner_id, object_key, upload_id, size FROM attachments WHERE status = 'uploading' AND created_at < now() - make_interval(secs => $1)",
    [olderThanMs / 1000]);
  const abort = (Key, UploadId) => s3.client.send(new AbortMultipartUploadCommand({ Bucket: s3.bucket, Key, UploadId })).catch((err) => {
    if (err.name !== 'NoSuchUpload') throw err; // finished, or dropped already
  });
  let aborted = 0;
  let completed = 0;
  for (const a of rows) {
    await abort(a.object_key, a.upload_id);
    // Ask for the object even when the abort worked: a completion can finish at the same moment, and
    // some stores then say yes to both.
    if (await storedSize(s3, a.object_key) === Number(a.size)) {
      await completeUpload({ pool, s3, ownerId: a.owner_id, attachmentId: a.id });
      completed++;
      continue;
    }
    const { rowCount } = await pool.query(
      "UPDATE attachments SET status = 'expired', upload_id = NULL, reason = 'never finished: the sweep aborted it' WHERE id = $1 AND status = 'uploading'",
      [a.id]);
    aborted += rowCount;
  }
  const cutoff = Date.now() - olderThanMs; // before the list, so an upload started since is never old
  let page = {};
  do {
    page = await s3.client.send(new ListMultipartUploadsCommand({
      Bucket: s3.bucket, Prefix: 'originals/', KeyMarker: page.NextKeyMarker, UploadIdMarker: page.NextUploadIdMarker,
    }));
    for (const { Key, UploadId, Initiated } of page.Uploads ?? []) {
      if (Initiated.getTime() >= cutoff) continue;
      const { rowCount } = await pool.query('SELECT 1 FROM attachments WHERE upload_id = $1', [UploadId]);
      if (rowCount > 0) continue;
      await abort(Key, UploadId);
      aborted++;
    }
  } while (page.IsTruncated);
  return { aborted, completed };
}
