// The thumbnail worker as its own process (Chapter 36):
//   DATABASE_URL=postgres://localhost/notes REDIS_URL=redis://localhost:6379 node attachments/worker.mjs
// It reads the object store from S3_ENDPOINT, S3_BUCKET, S3_ACCESS_KEY and S3_SECRET_KEY.
import { busFromEnv } from '../buses.mjs';
import { servicePool } from '../pools.mjs';
import { createS3 } from './s3.mjs';
import { consume } from './thumbnails.mjs';
import { abortStaleUploads } from './uploads.mjs';

const pool = servicePool(process.env.DATABASE_URL, { name: 'notes' });
const s3 = createS3();
const bus = await busFromEnv(process.env);
const subscription = await consume(bus, { pool, s3 });
console.log('thumbnail worker running');
// Once an hour, abort the uploads started more than a day ago and never finished.
const sweep = () => abortStaleUploads({ pool, s3 }).then(
  ({ aborted, completed }) => (aborted || completed) && console.log(`stale uploads: ${aborted} aborted, ${completed} completed`),
  (err) => console.error('stale upload sweep failed:', err.message));
const sweeper = setInterval(sweep, 3600 * 1000);
sweep();
async function shutdown() {
  setTimeout(() => { console.error('shutdown timed out'); process.exit(1); }, 10_000).unref(); // a store that hangs never answers
  clearInterval(sweeper);
  await subscription.stop();
  await bus.close();
  await pool.end();
}
process.once('SIGTERM', shutdown);
process.once('SIGINT', shutdown);
