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
export async function makeThumbnails({ pool, s3, event }) {
  if (event.type !== 'attachment.uploaded') return 'ignored';
  const { attachmentId } = event.note; // Chapter 26's events carry their payload as `note`
  const { rows: [a] } = await pool.query('SELECT * FROM attachments WHERE id = $1', [attachmentId]);
  if (!a) return 'ignored';
  if (a.status === 'ready' || a.status === 'rejected') return 'done';
  const reject = async (reason) => {
    await pool.query("UPDATE attachments SET status = 'rejected', reason = $2 WHERE id = $1 AND status = 'uploaded'", [a.id, reason]);
    return 'rejected';
  };
  const isImage = a.content_type.startsWith('image/');
  const original = await readObject(s3, a.object_key, isImage ? undefined : `bytes=0-${PDF_MAGIC.length - 1}`);
  if (!original) return reject('the original is gone from the store');
  if (!isImage) {
    if (original.toString('latin1') !== PDF_MAGIC) return reject(`declared ${a.content_type}, but the bytes aren't a PDF`);
    await pool.query("UPDATE attachments SET status = 'ready' WHERE id = $1 AND status = 'uploaded'", [a.id]);
    return 'ready';
  }
  const { thumbs, reason } = await countDecoding(pool, a.id, async () => {
    // failOn: refuse a file cut short, and let the small mistakes some cameras make pass.
    const options = { limitInputPixels: MAX_PIXELS, failOn: 'error' };
    try {
      const { format } = await sharp(original, options).metadata();
      if (FORMATS[format] !== a.content_type) return { reason: `declared ${a.content_type}, but the bytes are ${format}` };
      const made = [];
      for (const width of WIDTHS) {
        made.push(await sharp(original, options).rotate()
          .resize({ width, height: MAX_SIDE, fit: 'inside', withoutEnlargement: true })
          .webp({ quality: 80 }).toBuffer({ resolveWithObject: true }));
      }
      return { thumbs: made };
    } catch (err) {
      return { reason: `cannot decode: ${err.message}` };
    }
  });
  if (reason) return reject(reason);
  for (const { data, info } of thumbs) {
    const key = `thumbs/${createHash('sha256').update(data).digest('hex')}.webp`;
    await s3.client.send(new PutObjectCommand({ Bucket: s3.bucket, Key: key, Body: data, ContentType: 'image/webp' }));
    await pool.query(
      'INSERT INTO thumbnails (attachment_id, width, height, object_key, bytes) VALUES ($1, $2, $3, $4, $5) ON CONFLICT DO NOTHING',
      [a.id, info.width, info.height, key, data.length]);
  }
  await pool.query("UPDATE attachments SET status = 'ready' WHERE id = $1 AND status = 'uploaded'", [a.id]);
  return 'ready';
}

// Subscribes the worker to the bus, as consumer group thumbnails.
export function consume(bus, { pool, s3 }) {
  return bus.subscribe({ group: 'thumbnails', handler: (event) => makeThumbnails({ pool, s3, event }) });
}
