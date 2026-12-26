// The thumbnail worker (Chapter 36). It hears of each finished upload through the notes app's events
// (Chapter 26), checks that the bytes are the image they claim to be, and writes smaller copies, each
// named by the SHA-256 of its own bytes.
import { createHash } from 'node:crypto';
import { GetObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3';
import sharp from 'sharp';

export const WIDTHS = [320, 1280];
// What sharp calls each format the app accepts as an image.
export const FORMATS = { jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };
// The most pixels the worker decodes. A few megabytes of JPEG can claim hundreds of millions, and a
// progressive JPEG takes about 12 bytes of memory for each, so 50 million take about 700 MB with the
// process itself. A photo from a 48-megapixel phone has 48.8 million.
export const MAX_PIXELS = 50_000_000;
export const MAX_SIDE = 16_383; // WebP's own limit, in pixels, on a side
export const MAX_DECODINGS = 3;

// The object's bytes, or only a range of them ('bytes=0-4'), or null if the store has no such object. Any
// other error is thrown: a store that's down says nothing about the file.
async function readObject(s3, key, range) {
  try {
    const res = await s3.client.send(new GetObjectCommand({ Bucket: s3.bucket, Key: key, ...(range ? { Range: range } : {}) }));
    return Buffer.from(await res.Body.transformToByteArray());
  } catch (err) {
    if (err.name === 'NoSuchKey') return null;
    throw err;
  }
}

// Runs decode(), which returns { thumbs } or { reason }, and returns what it returned. An image that
// takes more memory than the machine has kills the whole process: no catch runs, the event is still
// pending, and the worker reads it again as soon as it restarts, before any other. So this adds one to
// the row's decodings just before decode(), and sets it back to 0 once decode() has ended, well or
// badly. A row that already counts MAX_DECODINGS decodings that never ended isn't tried again: it gets
// a reason instead. Three, because a deploy can stop a worker in the middle of a good image too.
// Read the original before this, and write the thumbnails after it, so a store that fails never counts.
export async function countDecoding(pool, attachmentId, decode) {
  const { rowCount } = await pool.query('UPDATE attachments SET decodings = decodings + 1 WHERE id = $1 AND decodings < $2', [attachmentId, MAX_DECODINGS]);
  if (rowCount === 0) return { reason: `decoding it stopped the worker ${MAX_DECODINGS} times` };
  try {
    return await decode();
  } finally {
    await pool.query('UPDATE attachments SET decodings = 0 WHERE id = $1', [attachmentId]);
  }
}

// Every PDF starts with these five bytes.
export const PDF_MAGIC = '%PDF-';

// Handles one event. For attachment.uploaded: an image whose bytes are what it says gets one WebP
// thumbnail per width in WIDTHS (never wider than the original, and never taller than MAX_SIDE), stored
// as thumbs/<sha256>.webp and recorded in thumbnails with its real width and height (two that come out
// the same size are recorded once), then the attachment is marked ready. A file whose bytes are another
// format, or that sharp can't decode, is marked rejected with a reason: "declared <the content type>,
// but the bytes are <sharp's format>" (such as "declared image/png, but the bytes are jpeg"), or
// "cannot decode: <sharp's message>". A PDF is marked ready with no thumbnails if its first five bytes
// are %PDF-, and rejected if not, with "declared application/pdf, but the bytes aren't a PDF"; read only
// those bytes. A file the store no longer has is rejected with "the original is gone from the store".
// Make every thumbnail before writing any, so an image that fails to decode partway is rejected, not
// retried forever. Returns 'ready', 'rejected', 'done' (already ready or rejected: a repeat) or
// 'ignored' (another type of event, or an attachment that's gone). Safe to run twice for one event.
//
// TODO (Step 4): the event carries the payload you wrote in Step 3 as event.note. Read the attachment by
// its attachmentId, then the original with readObject: for a PDF, only its first bytes, with a range.
// Decode inside countDecoding, which takes a function that returns { thumbs } or { reason }, and give
// every sharp(original, options) the options limitInputPixels: MAX_PIXELS and failOn: 'error', which
// refuses a file cut short and lets small mistakes in its header pass. In there, let sharp read the
// format, make every thumbnail, and catch a failure to decode. After it, write each thumbnail, named
// thumbs/<sha256 of its bytes>.webp, with its ContentType, record its real size (sharp's info), and
// mark the attachment ready. Every write must be safe to repeat.
export async function makeThumbnails({ pool, s3, event }) {
  throw new Error('makeThumbnails: not written yet (Step 4)');
}

// Subscribes the worker to the bus, as consumer group thumbnails.
export function consume(bus, { pool, s3 }) {
  return bus.subscribe({ group: 'thumbnails', handler: (event) => makeThumbnails({ pool, s3, event }) });
}
