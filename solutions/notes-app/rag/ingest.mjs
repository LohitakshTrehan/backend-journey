// Loads a corpus of Markdown files into one user's notes, one note per chunk (Chapter 43), so Chapter
// 26's events carry every chunk to the search and vectors services. Run it again after the files
// change: it creates new chunks, updates changed ones and deletes those that are gone.
//
//   DATABASE_URL=postgres://localhost/notes_dev OWNER_EMAIL=corpus@example.com node rag/ingest.mjs ../book ../notes
//
// Give the corpus an account of its own (sign up corpus@example.com like any user): it keeps your own
// notes out of the corpus, and out of any eval that sends passages to a hosted model.
//
// The chunks are notes tagged `corpus`; a chunk's id comes from its owner, file and position, so the same
// chunk keeps its id from one run to the next, and its title is its heading path, as a citation shows it.
// Ingest owns every note tagged `corpus` in the account: one it didn't make is deleted as gone from the
// files, another reason to give the corpus an account of its own.
import { createHash } from 'node:crypto';
import { realpathSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { chunkByHeading } from './chunk.mjs';

export const TAG = 'corpus';
const MAX_TITLE = 200;
const MAX_BODY = 10_000;
const PIECE = 1_500; // characters: about 200 English words

// A UUID made from a name: the same name always gives the same id (version 8, from SHA-256).
export function uuidFrom(name) {
  const h = createHash('sha256').update(name).digest();
  h[6] = (h[6] & 0x0f) | 0x80;
  h[8] = (h[8] & 0x3f) | 0x80;
  const hex = h.subarray(0, 16).toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

// The notes for a list of { source, text } documents, for one owner: [{ id, title, body, source, index }].
// A chunk's id comes from its owner, file and position, so two accounts can each hold the corpus. A chunk
// longer than a note can be, such as a section in a language that writes without spaces, where 200 "words"
// can be 200 sentences, is cut into pieces of PIECE characters, so none of it is lost.
export function chunkDocuments(documents, { ownerId, maxWords = 200, overlap = 40 } = {}) {
  if (!ownerId) throw new TypeError('chunkDocuments needs the ownerId the chunks belong to');
  const cut = (s, n) => [...s].slice(0, n).join(''); // by characters, so an emoji is never split
  const notes = [];
  for (const { source, text } of documents) {
    let index = 0;
    for (const chunk of chunkByHeading(text, { maxWords, overlap })) {
      const named = chunk.path.filter((title) => title !== ''); // a heading with no title ("#") names nothing
      const heading = named.length ? named.join(' › ') : path.basename(source);
      const title = [...heading].length > MAX_TITLE ? `${cut(heading, MAX_TITLE - 1)}…` : heading;
      const chars = [...chunk.text]; // by characters, as cut is
      const size = chars.length > MAX_BODY ? PIECE : MAX_BODY;
      for (let at = 0; at < chars.length; at += size) {
        notes.push({ id: uuidFrom(`${ownerId}:${source}#${index}`), title, body: chars.slice(at, at + size).join(''), source, index });
        index++;
      }
    }
  }
  return notes;
}

// Brings ownerId's corpus notes in line with the documents. Returns the counts.
export async function ingestDocuments({ store, ownerId, documents, maxWords, overlap, log = () => {} }) {
  const wanted = chunkDocuments(documents, { ownerId, maxWords, overlap });
  const counts = { created: 0, updated: 0, unchanged: 0, deleted: 0, chunks: wanted.length };
  for (const note of wanted) {
    const existing = await store.get(note.id, { ownerId });
    if (!existing) {
      await store.create({ id: note.id, title: note.title, body: note.body, tags: [TAG], ownerId });
      counts.created++;
    } else if (existing.title !== note.title || existing.body !== note.body) {
      await store.update(note.id, { title: note.title, body: note.body }, { ownerId });
      counts.updated++;
    } else {
      counts.unchanged++;
    }
  }
  const keep = new Set(wanted.map((n) => n.id));
  for (const note of await store.list({ tag: TAG, ownerId })) {
    if (keep.has(note.id)) continue;
    await store.remove(note.id, { ownerId });
    counts.deleted++;
  }
  log(`${counts.chunks} chunks: ${counts.created} created, ${counts.updated} updated, ${counts.unchanged} unchanged, ${counts.deleted} deleted`);
  return counts;
}

// Every .md file under the given folders, as { source, text }, sorted by path. source starts with the
// folder's own name, so two folders with the same name can't both be loaded: their chunks would get the
// same ids, and one would overwrite the other. A byte order mark at a file's start is dropped, or it
// would hide a heading on the first line.
export async function readCorpus(folders) {
  const documents = [];
  for (const folder of folders) {
    for (const entry of await readdir(folder, { recursive: true, withFileTypes: true })) {
      if (!entry.isFile() || !entry.name.endsWith('.md')) continue;
      const file = path.join(entry.parentPath, entry.name);
      documents.push({ source: path.relative(path.dirname(path.resolve(folder)), path.resolve(file)), text: (await readFile(file, 'utf8')).replace(/^\uFEFF/, '') });
    }
  }
  const seen = new Set();
  for (const { source } of documents) {
    if (seen.has(source)) throw new Error(`two folders both hold ${source}: rename one, or load the folder above them`);
    seen.add(source);
  }
  return documents.sort((a, b) => a.source.localeCompare(b.source));
}

if (process.argv[1] && import.meta.filename === realpathSync(process.argv[1])) { // also through a symbolic link
  const { default: pg } = await import('pg');
  const { createPgStore } = await import('../store-pg.mjs');
  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL ?? 'postgres://localhost/notes_dev' });
  let lock;
  try {
    const { rows: [owner] } = await pool.query('SELECT id FROM users WHERE email = $1', [process.env.OWNER_EMAIL ?? 'corpus@example.com']);
    if (!owner) throw new Error(`no user with the email ${process.env.OWNER_EMAIL ?? 'corpus@example.com'}: sign up first`);
    const folders = process.argv.slice(2);
    if (folders.length === 0) throw new Error('name the folders to load, such as ../book ../notes');
    // One ingest at a time: two would both create the same chunks. The lock ends with its connection.
    const { rows: [{ locked }] } = await (lock = await pool.connect()).query('SELECT pg_try_advisory_lock(43043) AS locked');
    if (!locked) throw new Error('another ingest is running: wait for it to finish');
    const store = createPgStore(pool, { outbox: true });
    await ingestDocuments({ store, ownerId: owner.id, documents: await readCorpus(folders), log: console.log });
  } finally {
    lock?.release(true); // closes the connection, which gives the lock back
    await pool.end();
  }
}
