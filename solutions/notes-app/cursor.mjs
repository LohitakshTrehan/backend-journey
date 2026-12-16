const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const invalid = (message) => Object.assign(new Error(message), { status: 400, code: 'invalid_cursor' });

// A cursor marks the last note of a page: its created_at, in whole microseconds since 1970 (a string,
// because it's too precise for a JS number), and its id, which breaks ties. It also remembers the tag
// filter it was made for. To clients it's opaque: base64url of a little JSON.
export function encodeCursor({ position, id, tag = null }) {
  return Buffer.from(JSON.stringify({ p: position, i: id, t: tag })).toString('base64url');
}

// Returns { position, id }. Throws a 400 for a cursor that's malformed, or that was made for a different
// tag filter. Opaque isn't secret: anyone can decode and edit a cursor. That's safe here because the
// owner check is in the query, so an edited cursor can only move you around your own notes.
export function decodeCursor(cursor, { tag = null } = {}) {
  let c;
  try {
    c = JSON.parse(Buffer.from(String(cursor), 'base64url').toString('utf8'));
  } catch {
    throw invalid('cursor is not valid');
  }
  if (typeof c?.p !== 'string' || !/^\d{1,18}$/.test(c.p) || typeof c.i !== 'string' || !UUID.test(c.i)) throw invalid('cursor is not valid');
  if ((c.t ?? null) !== (tag ?? null)) throw invalid('cursor was made for a different tag filter');
  return { position: c.p, id: c.i };
}
