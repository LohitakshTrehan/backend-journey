// The thumbnail worker (Chapter 36). It hears of each finished upload through the notes app's events
// (Chapter 26), checks that the bytes are the image they claim to be, and writes smaller copies, each
// named by the SHA-256 of its own bytes.
import { createHash } from 'node:crypto';
import { GetObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3';
import sharp from 'sharp';

export const WIDTHS = [320, 1280];
// What sharp calls each format the app accepts as an image.
export const FORMATS = { jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };

async function readObject(s3, key) {
  const res = await s3.client.send(new GetObjectCommand({ Bucket: s3.bucket, Key: key }));
  return Buffer.from(await res.Body.transformToByteArray());
}

// Handles one event. For attachment.uploaded: an image whose bytes are what it says gets one WebP
// thumbnail per width in WIDTHS (never wider than the original), stored as thumbs/<sha256>.webp and
// recorded in thumbnails, then the attachment is marked ready; a file that isn't, or whose bytes are
// another format, is marked rejected with a reason; a PDF is marked ready with no thumbnails.
// Returns 'ready', 'rejected', 'done' (already ready or rejected: a repeat) or 'ignored' (another
// type of event, or an attachment that's gone). Safe to run twice for one event.
export async function makeThumbnails({ pool, s3, event }) {
  if (event.type !== 'attachment.uploaded') return 'ignored';
  const { attachmentId } = event.note; // Chapter 26's events carry their payload as `note`
  const { rows: [a] } = await pool.query('SELECT * FROM attachments WHERE id = $1', [attachmentId]);
  if (!a) return 'ignored';
  if (a.status === 'ready' || a.status === 'rejected') return 'done';
  if (!a.content_type.startsWith('image/')) {
    await pool.query("UPDATE attachments SET status = 'ready' WHERE id = $1 AND status = 'uploaded'", [a.id]);
    return 'ready';
  }
  const original = await readObject(s3, a.object_key);
  const reject = async (reason) => {
    await pool.query("UPDATE attachments SET status = 'rejected', reason = $2 WHERE id = $1 AND status = 'uploaded'", [a.id, reason]);
    return 'rejected';
  };
  let meta;
  try {
    meta = await sharp(original).metadata();
  } catch {
    return reject('not an image');
  }
  if (FORMATS[meta.format] !== a.content_type) return reject(`declared ${a.content_type}, but the bytes are ${meta.format}`);
  for (const width of WIDTHS) {
    const { data, info } = await sharp(original).rotate().resize({ width, withoutEnlargement: true }).webp({ quality: 80 }).toBuffer({ resolveWithObject: true });
    const key = `thumbs/${createHash('sha256').update(data).digest('hex')}.webp`;
    await s3.client.send(new PutObjectCommand({ Bucket: s3.bucket, Key: key, Body: data, ContentType: 'image/webp' }));
    await pool.query(
      'INSERT INTO thumbnails (attachment_id, width, height, object_key, bytes) VALUES ($1, $2, $3, $4, $5) ON CONFLICT DO NOTHING',
      [a.id, width, info.height, key, data.length]);
  }
  await pool.query("UPDATE attachments SET status = 'ready' WHERE id = $1 AND status = 'uploaded'", [a.id]);
  return 'ready';
}

// Subscribes the worker to the bus, as consumer group thumbnails.
export function consume(bus, { pool, s3 }) {
  return bus.subscribe({ group: 'thumbnails', handler: (event) => makeThumbnails({ pool, s3, event }) });
}
