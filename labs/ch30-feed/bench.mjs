// Measures both feeds on a skewed follower graph: what a post costs, and how long a timeline read
// takes. Run it after the tests pass:
//
//   DATABASE_URL=postgres://localhost/feed_bench REDIS_URL=redis://localhost:6379 node bench.mjs
//
// It seeds the database the first time (or with --seed): 100,001 users, about 2.6 million follows
// and 500,000 posts, which takes under a minute. Its Redis keys start with bench:feed:, and it
// deletes them when it's done; the database stays, for the next run.
import pg from 'pg';
import { createClient } from 'redis';
import { performance } from 'node:perf_hooks';
import { migrate } from './social.mjs';
import { seed } from './seed.mjs';
import { createReadFeed } from './fanout-read.mjs';
import { createWriteFeed } from './fanout-write.mjs';

const DATABASE_URL = process.env.DATABASE_URL ?? 'postgres://localhost/feed_bench';
const REDIS_URL = process.env.REDIS_URL ?? 'redis://localhost:6379';
const prefix = 'bench:';
const keep = 800;

const admin = new pg.Client({ connectionString: new URL('/postgres', DATABASE_URL).toString() });
await admin.connect();
const name = decodeURIComponent(new URL(DATABASE_URL).pathname.slice(1));
const exists = await admin.query('SELECT 1 FROM pg_database WHERE datname = $1', [name]);
if (!exists.rowCount) await admin.query(`CREATE DATABASE ${admin.escapeIdentifier(name)}`);
await admin.end();

const pool = new pg.Pool({ connectionString: DATABASE_URL, max: 16 });
const redis = createClient({ url: REDIS_URL });
await redis.connect();
await migrate(pool);

const { rows: [{ count }] } = await pool.query('SELECT count(*)::int AS count FROM users');
if (count === 0 || process.argv.includes('--seed')) {
  const started = performance.now();
  console.log('seeding...');
  await seed(pool);
  console.log(`seeded in ${((performance.now() - started) / 1000).toFixed(0)} s`);
}
// Deletes the bench's feeds: before it starts, in case a run was stopped, and when it's done, so
// they don't keep their memory in Redis.
async function deleteFeeds() {
  for await (const keys of redis.scanIterator({ MATCH: `${prefix}*`, COUNT: 1000 })) if (keys.length) await redis.del(keys);
}
await deleteFeeds();

const stats = await pool.query(`
  SELECT (SELECT count(*) FROM users) AS users, (SELECT count(*) FROM follows) AS follows,
         (SELECT count(*) FROM posts) AS posts`);
console.log(`graph: ${Object.entries(stats.rows[0]).map(([k, v]) => `${v} ${k}`).join(', ')}`);

const read = createReadFeed({ pool });
const write = createWriteFeed({ pool, redis, prefix, keep });

// --- What a post costs ------------------------------------------------------------------------

const authors = await pool.query(`
  WITH counts AS (SELECT followee_id AS id, count(*) AS followers FROM follows GROUP BY followee_id)
  SELECT (SELECT id FROM counts WHERE followers BETWEEN 15 AND 25 ORDER BY id LIMIT 1) AS typical,
         (SELECT id FROM counts WHERE id <> 1 ORDER BY followers DESC LIMIT 1) AS popular,
         1 AS celebrity`);
console.log('\nwrite cost: median of 5 posts');
console.log('author              followers   fan-out on read   fan-out on write   feeds written');
for (const [label, id] of Object.entries(authors.rows[0])) {
  const { rows: [{ followers }] } = await pool.query('SELECT count(*)::int AS followers FROM follows WHERE followee_id = $1', [id]);
  const timings = { read: [], write: [] };
  let written = 0;
  for (let i = 0; i < 5; i += 1) {
    for (const feed of [read, write]) {
      const started = performance.now();
      const { fanout } = await feed.post(String(id), `bench ${label} ${i}`);
      timings[feed.name].push(performance.now() - started);
      if (feed === write) written = fanout;
    }
  }
  const median = (xs) => xs.sort((a, b) => a - b)[Math.floor(xs.length / 2)];
  console.log(
    `${label.padEnd(18)}${String(followers).padStart(10)}${median(timings.read).toFixed(1).padStart(15)} ms` +
      `${median(timings.write).toFixed(1).padStart(16)} ms${String(written).padStart(16)}`,
  );
}

// --- How long a read takes ----------------------------------------------------------------------

// Fan-out on write needs each reader's feed built first. A real system builds a feed as posts
// arrive; this one builds the readers' feeds from Postgres, as a feed lost from Redis is rebuilt.
async function rebuild(userId) {
  const { rows } = await pool.query(
    `SELECT id FROM posts WHERE author_id IN (SELECT followee_id FROM follows WHERE follower_id = $1 UNION ALL SELECT $1)
     ORDER BY id DESC LIMIT $2`,
    [userId, keep],
  );
  if (rows.length) await redis.zAdd(`${prefix}feed:${userId}`, rows.map((r) => ({ score: Number(r.id), value: r.id })));
}

const groups = {
  typical: (await pool.query(`SELECT id FROM users WHERE id % 100 <> 0 AND id > 1 ORDER BY random() LIMIT 1000`)).rows,
  heavy: (await pool.query(`SELECT id FROM users WHERE id % 100 = 0 ORDER BY random() LIMIT 300`)).rows,
};
for (const users of Object.values(groups)) for (const { id } of users) await rebuild(id);

const percentile = (xs, p) => xs[Math.min(xs.length - 1, Math.ceil((p / 100) * xs.length) - 1)];
console.log('\nread latency: the first page of 20, one read at a time');
console.log('readers             follow (avg)   feed      p50        p99        max');
for (const [label, users] of Object.entries(groups)) {
  const { rows: [{ avg }] } = await pool.query(
    'SELECT round(avg(n))::int AS avg FROM (SELECT count(*) AS n FROM follows WHERE follower_id = ANY($1::bigint[]) GROUP BY follower_id) c',
    [users.map((u) => u.id)],
  );
  for (const feed of [read, write]) {
    const times = [];
    for (const { id } of users) {
      const started = performance.now();
      await feed.timeline(id);
      times.push(performance.now() - started);
    }
    times.sort((a, b) => a - b);
    const ms = (x) => `${x.toFixed(2)} ms`.padStart(11);
    console.log(`${label.padEnd(20)}${String(avg).padStart(12)}   ${feed.name.padEnd(6)}${ms(percentile(times, 50))}${ms(percentile(times, 99))}${ms(times.at(-1))}`);
  }
}

// Throughput: 16 reads at a time for 3 seconds. Latency hides how much work each read does; how
// many reads a second one database or one Redis can serve shows it.
console.log('\nthroughput: 16 reads at a time for 3 seconds, typical and heavy readers mixed');
const everyone = [...groups.typical, ...groups.heavy];
for (const feed of [read, write]) {
  let reads = 0;
  const until = performance.now() + 3000;
  await Promise.all(
    Array.from({ length: 16 }, async (_, worker) => {
      for (let i = worker; performance.now() < until; i += 16) {
        await feed.timeline(everyone[i % everyone.length].id);
        reads += 1;
      }
    }),
  );
  console.log(`${feed.name.padEnd(6)}${String(Math.round(reads / 3)).padStart(8)} reads a second`);
}

// Every heavy reader's feed is full (keep posts), so any one of them is a fair sample.
const sample = groups.heavy[0].id;
const bytes = await redis.memoryUsage(`${prefix}feed:${sample}`);
const entries = await redis.zCard(`${prefix}feed:${sample}`);
console.log(`\none feed of ${entries} post ids takes ${bytes} bytes in Redis (MEMORY USAGE)`);

await deleteFeeds();
await redis.close();
await pool.end();
