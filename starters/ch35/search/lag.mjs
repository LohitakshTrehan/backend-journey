// Measures the search index's lag from end to end: the time from a note's commit in the notes
// database to the moment a search finds it. Run it with the relay and the search service running:
//   DATABASE_URL=postgres://localhost/notes SEARCH_URL=http://localhost:8083 node search/lag.mjs
// It writes probe notes, each with a word no other note has, as a probe user it creates, then
// polls the search service every 5 ms until each one shows up. It deletes the probes at the end.
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { createPgStore } from '../store-pg.mjs';

const PROBES = Number(process.env.PROBES ?? 20);
const SEARCH_URL = process.env.SEARCH_URL ?? 'http://localhost:8083';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
const store = createPgStore(pool, { outbox: true });
const { rows: [user] } = await pool.query(
  `INSERT INTO users (email) VALUES ('search-probe@example.com')
   ON CONFLICT (email) DO UPDATE SET email = excluded.email RETURNING id`);

const lags = [];
const ids = [];
try {
  for (let i = 0; i < PROBES; i++) {
    const word = `probe${randomUUID().replaceAll('-', '').slice(0, 12)}`;
    const note = await store.create({ title: `Lag probe ${i}`, body: `The word ${word} is in this note only.`, ownerId: user.id });
    const written = performance.now();
    ids.push(note.id);
    for (;;) {
      const res = await fetch(`${SEARCH_URL}/search?q=${word}`, { headers: { 'x-user-id': user.id } });
      if (!res.ok) throw new Error(`search answered ${res.status}: ${await res.text()}`);
      if ((await res.json()).total > 0) break;
      if (performance.now() - written > 30_000) throw new Error(`probe ${i} not searchable after 30 s: are the relay and the search service running?`);
      await sleep(5);
    }
    lags.push(performance.now() - written);
    await sleep(100 + Math.random() * 200); // spread the probes out, as real writes are
  }
  lags.sort((a, b) => a - b);
  const at = (p) => lags[Math.min(lags.length - 1, Math.floor(p * lags.length))].toFixed(0);
  console.log(`${PROBES} probes, from commit to searchable: min ${at(0)} ms, median ${at(0.5)} ms, p90 ${at(0.9)} ms, max ${at(1)} ms`);
} finally {
  for (const id of ids) await store.remove(id, { ownerId: user.id });
  await pool.end();
}
