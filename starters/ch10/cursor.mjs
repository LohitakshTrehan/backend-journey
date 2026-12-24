const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const invalid = (message) => Object.assign(new Error(message), { status: 400, code: 'invalid_cursor' });

// A cursor marks the last note of a page: its created_at, in whole microseconds since 1970 (a string of
// digits, taken straight from Postgres, because a JS Date keeps only milliseconds), and its id, which
// breaks ties. It also remembers the tag filter it was made for. To clients it's opaque: base64url of a
// little JSON.
// TODO: return that base64url string.
export function encodeCursor({ position, id, tag = null }) {
  throw new Error('not implemented');
}

// TODO: the reverse of encodeCursor. Returns { position, id }. Throw invalid('...') for a cursor that
// isn't valid base64url JSON, whose position isn't a string of 1 to 18 digits (more can overflow
// Postgres's bigint), or whose id isn't a UUID, and for one made for a different tag filter. Opaque
// isn't secret: anyone can decode and edit a cursor. That's safe here because the owner check is in the
// query, so an edited cursor can only move you around your own notes.
export function decodeCursor(cursor, { tag = null } = {}) {
  throw new Error('not implemented');
}
