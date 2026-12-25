// What a message must be, for both sides. The client refuses at once what the server would refuse, so
// a message the server can never take isn't sent again and again.
//
// NUL, the character \0, is refused because Postgres can't store it in text: the insert would fail as
// an internal error, which the client tries again, forever.

const MAX_BODY = 4000; // characters

// The text of a message: a string of 1 to 4,000 characters, with no NUL.
export function isBody(body) {
  return typeof body === 'string' && body.length > 0 && body.length <= MAX_BODY && !body.includes('\0');
}

// A clientMsgId: a string of 1 to 100 characters, with no NUL. It's in a unique index, and Postgres
// refuses an index entry longer than about 2,700 bytes.
export function isClientMsgId(id) {
  return typeof id === 'string' && id.length > 0 && id.length <= 100 && !id.includes('\0');
}
