// Deletes answers older than 90 days, and on-device answers that never came back (Chapter 47). Run it
// once a day, from cron or a scheduled job:
//
//   DATABASE_URL=postgres://localhost/notes_dev node ship/expire.mjs
//
// DAYS and PENDING_MINUTES change the limits.
import pg from 'pg';
import { expireAnswers } from './feedback.mjs';

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL ?? 'postgres://localhost/notes_dev' });
try {
  const { expired, abandoned } = await expireAnswers(pool, { days: Number(process.env.DAYS ?? 90), pendingMinutes: Number(process.env.PENDING_MINUTES ?? 60) });
  console.log(`deleted ${expired} answers past their days, and ${abandoned} on-device answers that never came back`);
} finally {
  await pool.end();
}
