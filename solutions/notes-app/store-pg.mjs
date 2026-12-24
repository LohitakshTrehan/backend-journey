import { encodeCursor, decodeCursor } from './cursor.mjs';
import { recordEvent } from './outbox.mjs';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SELECT_NOTES = `
  SELECT n.id, n.title, n.body, n.owner_id, n.created_at, n.updated_at,
         COALESCE(array_agg(t.name ORDER BY t.name) FILTER (WHERE t.name IS NOT NULL), '{}') AS tags
  FROM notes n
  LEFT JOIN note_tags nt ON nt.note_id = n.id
  LEFT JOIN tags t ON t.id = nt.tag_id`;
const toNote = (r) => ({ id: r.id, title: r.title, body: r.body, tags: r.tags, ownerId: r.owner_id, createdAt: r.created_at.toISOString(), updatedAt: r.updated_at.toISOString() });
const ownerOf = (scope = {}) => {
  if (scope.allOwners === true) return null;
  if (typeof scope.ownerId === 'string') return scope.ownerId;
  throw new Error('Store calls must pass { ownerId } or { allOwners: true }');
};
export function createPgStore(pool, { outbox = false } = {}) {
  async function inTransaction(fn) {
    const client = await pool.connect();
    let failed; // with the error, the pool closes this connection instead of lending it out again
    try { await client.query('BEGIN'); const result = await fn(client); await client.query('COMMIT'); return result; }
    catch (err) { failed = err; await client.query('ROLLBACK').catch(() => {}); throw err; } // a failed ROLLBACK mustn't hide err
    finally { client.release(failed); }
  }
  async function setTags(client, noteId, tags) {
    await client.query('DELETE FROM note_tags WHERE note_id = $1', [noteId]);
    for (const name of [...new Set(tags)].sort()) { // in one order everywhere, or two writers taking the same tags could deadlock
      const { rows } = await client.query('INSERT INTO tags (name) VALUES ($1) ON CONFLICT (name) DO UPDATE SET name = EXCLUDED.name RETURNING id', [name]);
      await client.query('INSERT INTO note_tags (note_id, tag_id) VALUES ($1, $2)', [noteId, rows[0].id]);
    }
  }
  async function getWith(db, id, ownerId) {
    const { rows } = await db.query(`${SELECT_NOTES} WHERE n.id = $1 AND ($2::uuid IS NULL OR n.owner_id = $2) GROUP BY n.id`, [id, ownerId ?? null]);
    return rows[0] ? toNote(rows[0]) : null;
  }
  return {
    async list({ tag, ...scope } = {}) {
      const ownerId = ownerOf(scope);
      const { rows } = await pool.query(`${SELECT_NOTES}
        WHERE ($1::text IS NULL OR n.id IN (SELECT nt.note_id FROM note_tags nt JOIN tags t ON t.id = nt.tag_id WHERE t.name = $1))
          AND ($2::uuid IS NULL OR n.owner_id = $2)
        GROUP BY n.id ORDER BY n.created_at DESC`, [tag ?? null, ownerId]);
      return rows.map(toNote);
    },
    // One page of notes, newest first, and a cursor for the next page (null on the last one).
    // Keyset pagination: "notes older than the last one I saw", never "skip the first N".
    async listPage({ tag, limit = 20, cursor, ...scope } = {}) {
      const ownerId = ownerOf(scope);
      const after = cursor === undefined ? null : decodeCursor(cursor, { tag });
      const params = [ownerId, after?.position ?? null, after?.id ?? null, limit + 1];
      // Chapter 12: look the tag's id up first, and filter on note_tags.tag_id only when there's a tag.
      // Postgres then plans with that tag's own statistics, and stops after limit + 1 notes. Behind a join
      // and "$1 IS NULL OR ...", every tag page built a hash of every note with that tag, from every user.
      let tagFilter = '';
      if (tag != null) {
        const { rows: [found] } = await pool.query('SELECT id FROM tags WHERE name = $1', [tag]);
        if (!found) return { notes: [], nextCursor: null }; // nobody has used this tag
        params.push(found.id);
        tagFilter = 'AND n.id IN (SELECT nt.note_id FROM note_tags nt WHERE nt.tag_id = $5)'; // fixed text: values stay parameters
      }
      // First pick the page's notes from the notes table alone, so the index can stop after limit + 1
      // rows. Only then join their tags: aggregating first would read every note the owner has.
      const { rows } = await pool.query(`
        WITH page AS (
          SELECT n.id, n.title, n.body, n.owner_id, n.created_at, n.updated_at
          FROM notes n
          WHERE ($1::uuid IS NULL OR n.owner_id = $1) ${tagFilter}
            AND ($2::bigint IS NULL OR (n.created_at, n.id) < ('epoch'::timestamptz + $2::bigint * interval '1 microsecond', $3::uuid))
          ORDER BY n.created_at DESC, n.id DESC
          LIMIT $4)
        SELECT p.*, (extract(epoch FROM p.created_at) * 1000000)::bigint::text AS position,
               COALESCE(array_agg(t.name ORDER BY t.name) FILTER (WHERE t.name IS NOT NULL), '{}') AS tags
        FROM page p
        LEFT JOIN note_tags nt ON nt.note_id = p.id
        LEFT JOIN tags t ON t.id = nt.tag_id
        GROUP BY p.id, p.title, p.body, p.owner_id, p.created_at, p.updated_at
        ORDER BY p.created_at DESC, p.id DESC`, params);
      const page = rows.slice(0, limit); // the extra row only says whether there's another page
      const last = page.at(-1);
      return { notes: page.map(toNote), nextCursor: rows.length > limit ? encodeCursor({ position: last.position, id: last.id, tag }) : null };
    },
    async get(id, scope) { const ownerId = ownerOf(scope); return UUID.test(id) ? getWith(pool, id, ownerId) : null; },
    async create({ id, title, body, tags = [], ownerId }) {
      ownerOf({ ownerId });
      if (id !== undefined && !UUID.test(id)) throw new Error('id must be a UUID');
      try {
        return await inTransaction(async (c) => {
          const { rows } = await c.query(
            'INSERT INTO notes (id, title, body, owner_id) VALUES (COALESCE($4::uuid, gen_random_uuid()), $1, $2, $3) RETURNING id',
            [title, body, ownerId, id ?? null]);
          await setTags(c, rows[0].id, tags);
          const note = await getWith(c, rows[0].id);
          if (outbox) await recordEvent(c, 'note.created', note);
          return note;
        });
      } catch (err) {
        if (err.code === '23505' && err.constraint === 'notes_pkey') {
          throw Object.assign(new Error(`A note with id ${id} already exists`), { code: 'already_exists', status: 409 });
        }
        throw err;
      }
    },
    async update(id, { title, body, tags }, scope) {
      const ownerId = ownerOf(scope);
      if (!UUID.test(id)) return null;
      return inTransaction(async (c) => {
        const { rowCount } = await c.query(
          'UPDATE notes SET title = COALESCE($2, title), body = COALESCE($3, body), updated_at = now() WHERE id = $1 AND ($4::uuid IS NULL OR owner_id = $4)',
          [id, title ?? null, body ?? null, ownerId]);
        if (rowCount === 0) return null;
        if (tags) await setTags(c, id, tags);
        const note = await getWith(c, id);
        if (outbox) await recordEvent(c, 'note.updated', note);
        return note;
      });
    },
    async remove(id, scope) {
      const ownerId = ownerOf(scope);
      if (!UUID.test(id)) return false;
      if (!outbox) {
        const { rowCount } = await pool.query('DELETE FROM notes WHERE id = $1 AND ($2::uuid IS NULL OR owner_id = $2)', [id, ownerId]);
        return rowCount === 1;
      }
      return inTransaction(async (c) => {
        const { rows } = await c.query('DELETE FROM notes WHERE id = $1 AND ($2::uuid IS NULL OR owner_id = $2) RETURNING owner_id', [id, ownerId]);
        if (rows.length === 0) return false;
        await recordEvent(c, 'note.deleted', { id, ownerId: rows[0].owner_id });
        return true;
      });
    },
  };
}
