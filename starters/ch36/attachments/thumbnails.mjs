// The thumbnail worker (Chapter 36). It hears of each finished upload through the notes app's events
// (Chapter 26), checks that the bytes are the image they claim to be, and writes smaller copies, each
// named by the SHA-256 of its own bytes.
import { createHash } from 'node:crypto';
import { GetObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3';
import sharp from 'sharp';

export const WIDTHS = [320, 1280];
// What sharp calls each format the app accepts as an image.
export const FORMATS = { jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };

async function readObject(s3, key, range) {
  const res = await s3.client.send(new GetObjectCommand({ Bucket: s3.bucket, Key: key, ...(range ? { Range: range } : {}) }));
  return Buffer.from(await res.Body.transformToByteArray());
}

// Every PDF starts with these five bytes.
export const PDF_MAGIC = '%PDF-';

// Handles one event. For attachment.uploaded: an image whose bytes are what it says gets one WebP
// thumbnail per width in WIDTHS (never wider than the original), stored as thumbs/<sha256>.webp and
// recorded in thumbnails with its real width and height (two that come out the same size are
// recorded once), then the attachment is marked ready. A file whose bytes aren't an image, or are
// another format, or that sharp can't decode, is marked rejected with a reason: "not an image",
// "declared <the content type>, but the bytes are <sharp's format>" (such as "declared image/png,
// but the bytes are jpeg"), or "cannot decode: <sharp's message>". A PDF is marked ready with no
// thumbnails if its first five bytes are %PDF-, and rejected if not, with "declared application/pdf,
// but the bytes aren't a PDF"; read only those bytes.
// Make every thumbnail before writing any, so an image that fails to decode partway is rejected, not
// retried forever. Returns 'ready', 'rejected', 'done' (already ready or rejected: a repeat) or
// 'ignored' (another type of event, or an attachment that's gone). Safe to run twice for one event.
//
// TODO (Step 4): read the attachment by the event's attachmentId; check a PDF's first bytes with
// readObject's range; read an image and let sharp read its format; make every thumbnail, catching a
// failure to decode; then write each, named thumbs/<sha256 of its bytes>.webp, record its real size
// (sharp's info), and mark the attachment ready. Every write must be safe to repeat.
export async function makeThumbnails({ pool, s3, event }) {
  throw new Error('makeThumbnails: not written yet (Step 4)');
}

// Subscribes the worker to the bus, as consumer group thumbnails.
export function consume(bus, { pool, s3 }) {
  return bus.subscribe({ group: 'thumbnails', handler: (event) => makeThumbnails({ pool, s3, event }) });
}
