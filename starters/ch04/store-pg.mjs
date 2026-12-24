// The same interface as store-memory.mjs, backed by Postgres. `pool` is a pg.Pool.
// Rules for every query:
//   - Always pass values as parameters ($1, $2, ...), never by building SQL strings.
//   - Return notes shaped as { id, title, body, tags, createdAt, updatedAt },
//     with tags sorted by name and dates as ISO strings.
export function createPgStore(pool) {
  return {
    // TODO: newest first. With { tag }, only notes carrying that tag (join through note_tags).
    async list({ tag } = {}) {},
    // TODO: null when missing. Hint: what does Postgres do with an id that isn't a UUID?
    async get(id) {},
    // TODO: insert the note and its tags in ONE transaction. Reuse a tag row if the name exists.
    async create({ title, body, tags = [] }) {},
    // TODO: change only the fields given, and updated_at. Replace all tags when tags is given ([] removes
    // them all). In ONE transaction, like create. null when missing.
    async update(id, { title, body, tags }) {},
    // TODO: true when a note was deleted, false when it didn't exist.
    async remove(id) {},
  };
}
