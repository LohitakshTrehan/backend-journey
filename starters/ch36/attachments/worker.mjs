// The thumbnail worker as its own process (Chapter 36):
//   DATABASE_URL=postgres://localhost/notes REDIS_URL=redis://localhost:6379 node attachments/worker.mjs
// It reads the object store from S3_ENDPOINT, S3_BUCKET, S3_ACCESS_KEY and S3_SECRET_KEY.
import pg from 'pg';
import { busFromEnv } from '../buses.mjs';
import { createS3 } from './s3.mjs';
import { consume } from './thumbnails.mjs';

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
const s3 = createS3();
const bus = await busFromEnv(process.env);
const subscription = await consume(bus, { pool, s3 });
console.log('thumbnail worker running');
async function shutdown() {
  await subscription.stop();
  await bus.close();
  await pool.end();
}
process.once('SIGTERM', shutdown);
process.once('SIGINT', shutdown);
