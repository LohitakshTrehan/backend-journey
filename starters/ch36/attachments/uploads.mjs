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
//
// TODO (Step 1).
export function planParts(size, { minPart = MIN_PART, maxParts = MAX_PARTS } = {}) {
  throw new Error('planParts: not written yet (Step 1)');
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
//
// TODO (Step 2): check the request in this order: filename, size, type, then the note. Plan the parts,
// create the multipart upload under originals/<a new id>, with the content type and
// contentDisposition(filename), insert the row with its upload id, and presign every part with
// presignParts, which signs each part for its size, so give it the size and the part size. If the
// insert fails, abort the upload and throw the insert's error, or not_found if that error's code is
// 23503: the note was deleted after you checked it.
export async function startUpload({ pool, s3, ownerId, noteId, filename, contentType, size, minPart = MIN_PART, expiresIn = URL_TTL }) {
  throw new Error('startUpload: not written yet (Step 2)');
}

// What the store has of an upload, for a client resuming it: { status, partSize, partCount,
// uploaded: [{ partNumber, size }], missing: [{ partNumber, url }] }. A part of the wrong size counts
// as missing, and its new upload replaces it. An upload that's finished has nothing missing, and
// neither has one the store joined when the app's commit then failed: the store has no such upload,
// but the object is there at its size, so the client goes on to complete it. One the store dropped,
// with no object at its size, fails with upload_gone, and so does one the sweep expired.
//
// TODO (Step 3): throw upload_gone for a row the sweep expired. Otherwise list the parts the store
// has, keep those of the right size, and presign the rest (the row's size is a bigint, which pg
// returns as a string: Number(a.size)). If the list fails with NoSuchUpload, ask storedSize for the
// object's size: at the row's size, nothing is missing; null (no object) or another size, throw
// upload_gone. Throw any other error as it is, storedSize's too.
export async function uploadStatus({ pool, s3, ownerId, attachmentId, expiresIn = URL_TTL }) {
  throw new Error('uploadStatus: not written yet (Step 3)');
}

// Finishes an upload once the store has every part, each of the right size: completes the multipart
// upload with the parts the store lists, then, in one transaction, marks the attachment uploaded and
// adds an attachment.uploaded event to the outbox. Its payload is { attachmentId, key, contentType,
// size }, with size a number. Safe to call again, or twice at once: the first to change the row adds
// the one event, and a finished upload returns { attachmentId, status } as it is. Errors: not_found,
// incomplete (with missing: [part numbers]), or upload_gone (the sweep expired the upload, or the
// store dropped it and there's no object at its size).
//
// TODO (Step 3): read the row; throw upload_gone if the sweep expired it, and return it as it is if it's
// uploaded or later.
// Then the store's part. Borrow no client from the pool yet: a store that hangs would keep it. List the
// parts, and if none is missing, complete the upload with the ETags you listed. Then ask storedSize for
// the object's size, whatever the list said: at the row's size, the upload is finished, whoever joined
// it. If it isn't, throw upload_gone when the list or the completion failed with NoSuchUpload, and
// incomplete when parts are missing. Throw any other error as it is.
// Then the database's part, one short transaction: mark the row uploaded, with uploaded_at now and no
// upload_id, only if it's still uploading, and insert the event only if that changed the row. If it
// didn't, read the row again and answer from that. On any error, roll back and give the client back with
// it: client.release(err).
export async function completeUpload({ pool, s3, ownerId, attachmentId }) {
  throw new Error('completeUpload: not written yet (Step 3)');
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
