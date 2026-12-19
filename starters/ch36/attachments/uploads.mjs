// Uploads straight to the object store (Chapter 36). The app never sees the bytes: it starts a
// multipart upload, hands the client one presigned URL per part, and finishes the upload once the
// store has every part. A client that loses its connection asks which parts arrived, and sends the rest.
import { randomUUID } from 'node:crypto';
import {
  CreateMultipartUploadCommand, UploadPartCommand, ListPartsCommand, CompleteMultipartUploadCommand,
  AbortMultipartUploadCommand, HeadObjectCommand,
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
export async function attachmentOf(db, ownerId, attachmentId, { lock = false } = {}) {
  if (!UUID.test(attachmentId)) return null;
  const { rows } = await db.query(`SELECT * FROM attachments WHERE id = $1 AND owner_id = $2${lock ? ' FOR UPDATE' : ''}`, [attachmentId, ownerId]);
  return rows[0] ?? null;
}

// Starts an upload of one file to a note: checks it, starts a multipart upload in the store, records
// the attachment as uploading, and returns { attachmentId, partSize, partCount, parts: [{ partNumber,
// url }] }. Errors carry a code: not_found (no such note of this owner's), too_large,
// unsupported_type or bad_request.
//
// TODO (Step 2): check the request in the order the tests expect (filename, size, type, then the
// note), plan the parts, create the multipart upload under originals/<a new id>, insert the row with
// its upload id (aborting the upload if the insert fails), and presign every part with
// presignParts, which signs each part for its size, so give it the size and the part size.
export async function startUpload({ pool, s3, ownerId, noteId, filename, contentType, size, minPart = MIN_PART, expiresIn = URL_TTL }) {
  throw new Error('startUpload: not written yet (Step 2)');
}

// What the store has of an upload, for a client resuming it: { status, partSize, partCount,
// uploaded: [{ partNumber, size }], missing: [{ partNumber, url }] }. A part of the wrong size counts
// as missing, and its new upload replaces it. An upload that's finished has nothing missing, and
// neither has one the store joined when the app's commit then failed: the store has no such upload,
// but the object is there at its size, so the client goes on to complete it. One the store dropped,
// with no object at its size, fails with upload_gone.
//
// TODO (Step 3): list the parts the store has, keep those of the right size, and presign the rest
// (the row's size is a bigint, which pg returns as a string: Number(a.size)). If the list fails with
// NoSuchUpload, ask for the object with HEAD: at its size, nothing is missing; if HEAD answers
// NotFound, or the size is wrong, throw upload_gone. Throw any other error as it is.
export async function uploadStatus({ pool, s3, ownerId, attachmentId, expiresIn = URL_TTL }) {
  throw new Error('uploadStatus: not written yet (Step 3)');
}

// Finishes an upload once the store has every part, each of the right size: completes the multipart
// upload with the parts the store lists, then marks the attachment uploaded and adds an
// attachment.uploaded event to the outbox, in one transaction. Safe to call again: a finished upload
// returns as it is. Errors: not_found, incomplete (with missing: [part numbers]), or upload_gone (the
// store dropped the upload, and there's no object at its size).
//
// TODO (Step 3): in one transaction, lock the row; return it as it is if it isn't uploading; list
// the parts, refuse with missing ones, complete the upload with the listed ETags, check the object's
// size, then mark the row uploaded and insert the attachment.uploaded event into the outbox. If the
// list fails with NoSuchUpload, skip to the size check, and throw upload_gone if there's no object
// at its size. On any error, roll back and give the client back with it: client.release(err).
export async function completeUpload({ pool, s3, ownerId, attachmentId }) {
  throw new Error('completeUpload: not written yet (Step 3)');
}

// Aborts uploads started more than olderThanMs ago and never finished, and deletes their rows, so the
// store drops their parts. An upload the store already finished, because the app stopped between
// completing it and committing, is completed instead, as a retried completeUpload would. Returns
// { aborted, completed }. The thumbnail worker runs it every hour. A store's lifecycle rule
// (AbortIncompleteMultipartUpload) does the same for uploads this table never heard of.
export async function abortStaleUploads({ pool, s3, olderThanMs = 24 * 3600 * 1000 }) {
  const { rows } = await pool.query(
    "SELECT id, owner_id, object_key, upload_id FROM attachments WHERE status = 'uploading' AND created_at < now() - make_interval(secs => $1)",
    [olderThanMs / 1000]);
  let aborted = 0;
  let completed = 0;
  for (const a of rows) {
    try {
      await s3.client.send(new AbortMultipartUploadCommand({ Bucket: s3.bucket, Key: a.object_key, UploadId: a.upload_id }));
    } catch (err) {
      if (err.name !== 'NoSuchUpload') throw err;
      const head = await s3.client.send(new HeadObjectCommand({ Bucket: s3.bucket, Key: a.object_key })).catch(() => null);
      if (head) {
        await completeUpload({ pool, s3, ownerId: a.owner_id, attachmentId: a.id });
        completed++;
        continue;
      }
    }
    await pool.query("DELETE FROM attachments WHERE id = $1 AND status = 'uploading'", [a.id]);
    aborted++;
  }
  return { aborted, completed };
}
