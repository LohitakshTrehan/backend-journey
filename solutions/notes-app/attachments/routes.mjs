// The attachments API (Chapter 36), mounted by createApp's attachments option behind sign-in. Complete.
//   POST /notes/:id/attachments     { filename, contentType, size } -> 201, the upload's part URLs
//   GET  /attachments/:id/upload     what the store has, and fresh URLs for the missing parts
//   POST /attachments/:id/complete   finish the upload -> 200, or 409 with the missing parts
//   Both answer 410 upload_gone when the store dropped the upload, or the sweep expired it: the
//   client starts a new one.
//   GET  /notes/:id/attachments      the note's attachments, but not expired uploads, with signed URLs
//                                    through the edge for those the worker has checked (ready)
import express from 'express';
import { startUpload, uploadStatus, completeUpload } from './uploads.mjs';
import { signMediaUrl } from './signing.mjs';

const STATUS = { not_found: 404, bad_request: 400, too_large: 413, unsupported_type: 415, incomplete: 409, upload_gone: 410 };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function attachmentsRouter({ pool, s3, edge = { secret: 'dev-edge-secret', base: '' }, now = Date.now }) {
  const router = express.Router();
  const send = (res, err, next) => {
    if (!STATUS[err.code]) return next(err);
    res.status(STATUS[err.code]).json({ error: { code: err.code, message: err.message, ...(err.missing ? { missing: err.missing } : {}) } });
  };
  router.post('/notes/:id/attachments', async (req, res, next) => {
    try {
      const { filename, contentType, size } = req.body ?? {};
      res.status(201).json(await startUpload({ pool, s3, ownerId: req.user.id, noteId: req.params.id, filename, contentType, size }));
    } catch (err) {
      send(res, err, next);
    }
  });
  router.get('/attachments/:id/upload', async (req, res, next) => {
    try {
      res.json(await uploadStatus({ pool, s3, ownerId: req.user.id, attachmentId: req.params.id }));
    } catch (err) {
      send(res, err, next);
    }
  });
  router.post('/attachments/:id/complete', async (req, res, next) => {
    try {
      res.json(await completeUpload({ pool, s3, ownerId: req.user.id, attachmentId: req.params.id }));
    } catch (err) {
      send(res, err, next);
    }
  });
  router.get('/notes/:id/attachments', async (req, res, next) => {
    try {
      if (!UUID.test(req.params.id)) return res.status(404).json({ error: { code: 'not_found', message: 'note not found' } });
      const { rowCount } = await pool.query('SELECT 1 FROM notes WHERE id = $1 AND owner_id = $2', [req.params.id, req.user.id]);
      if (rowCount === 0) return res.status(404).json({ error: { code: 'not_found', message: 'note not found' } });
      const { rows } = await pool.query(
        `SELECT a.*, coalesce(json_agg(json_build_object('width', t.width, 'height', t.height, 'key', t.object_key) ORDER BY t.width)
                FILTER (WHERE t.width IS NOT NULL), '[]') AS thumbs
         FROM attachments a LEFT JOIN thumbnails t ON t.attachment_id = a.id
         WHERE a.note_id = $1 AND a.status <> 'expired' GROUP BY a.id ORDER BY a.created_at, a.id`, [req.params.id]);
      const sign = (key) => signMediaUrl(key, { secret: edge.secret, base: edge.base, now: now() });
      res.json({
        attachments: rows.map((a) => ({
          id: a.id,
          filename: a.filename,
          contentType: a.content_type,
          size: Number(a.size),
          status: a.status,
          ...(a.reason ? { reason: a.reason } : {}),
          url: a.status === 'ready' ? sign(a.object_key) : null, // only once the worker has checked its bytes
          thumbnails: a.thumbs.map((t) => ({ width: t.width, height: t.height, url: sign(t.key) })),
        })),
      });
    } catch (err) {
      next(err);
    }
  });
  return router;
}
