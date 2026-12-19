import { readFile } from 'node:fs/promises';

// Creates the tables, if they're missing. Two servers starting at once would both try, and
// CREATE TABLE IF NOT EXISTS isn't safe against itself, so each takes the same advisory lock first.
export async function migrate(pool) {
  const schema = await readFile(new URL('./schema.sql', import.meta.url), 'utf8');
  await pool.query(`BEGIN; SELECT pg_advisory_xact_lock(31031); ${schema}; COMMIT;`);
}

function toMessage(row) {
  return {
    conversationId: row.conversation_id,
    seq: row.seq,
    senderId: row.sender_id,
    clientMsgId: row.client_msg_id,
    body: row.body,
    sentAt: row.sent_at.toISOString(),
  };
}

const COLUMNS = 'conversation_id, seq, sender_id, client_msg_id, body, sent_at';

// Runs fn(client) inside BEGIN and COMMIT on one connection, and rolls back if it throws.
async function inTransaction(pool, fn) {
  const client = await pool.connect();
  let failed;
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    failed = err;
    await client.query('ROLLBACK').catch(() => {}); // a failed ROLLBACK mustn't hide err
    throw err;
  } finally {
    client.release(failed); // with the error, the pool closes the connection instead of lending it out again
  }
}

// Conversations, members and message history in Postgres: the source of truth. Redis only carries
// messages between servers as they happen.
export function createStore(pool) {
  return {
    async createConversation(name, memberIds) {
      return inTransaction(pool, async (client) => {
        const { rows } = await client.query('INSERT INTO conversations (name) VALUES ($1) RETURNING id', [name]);
        const id = rows[0].id;
        await client.query('INSERT INTO members (conversation_id, user_id) SELECT $1, unnest($2::text[])', [id, memberIds]);
        return id;
      });
    },

    async members(conversationId) {
      const { rows } = await pool.query('SELECT user_id FROM members WHERE conversation_id = $1 ORDER BY user_id', [
        conversationId,
      ]);
      return rows.map((row) => row.user_id);
    },

    async isMember(conversationId, userId) {
      const { rowCount } = await pool.query('SELECT 1 FROM members WHERE conversation_id = $1 AND user_id = $2', [
        conversationId,
        userId,
      ]);
      return rowCount === 1;
    },

    // Stores a message with the conversation's next seq: 1, 2, 3, with no gaps and no repeats,
    // however many servers append at once. A message whose sender already sent this clientMsgId in
    // this conversation is a retry: it's returned as it was stored, with duplicate: true, and
    // nothing new is written.
    async append({ conversationId, senderId, clientMsgId, body }) {
      // TODO (Chapter 31): in one transaction (inTransaction(pool, async (client) => { ... })):
      // 1. Lock the conversation's row and read its last_seq: SELECT ... FOR UPDATE. Every append to
      //    this conversation now waits here for the one before it to commit. No row: throw.
      // 2. Look for a message in this conversation from this sender with this clientMsgId. If there
      //    is one, this is a retry: return { message: toMessage(row), duplicate: true }, and write
      //    nothing.
      // 3. Otherwise seq = last_seq + 1: set the conversation's last_seq to it, insert the message
      //    with RETURNING ${COLUMNS}, and return { message: toMessage(row), duplicate: false }.
      // Inside the transaction, query with client only: pool.query would take a second connection,
      // and appends waiting for one while holding another can use up the pool.
      throw new Error('TODO: append');
    },

    // Up to limit messages after afterSeq, in seq order.
    async since(conversationId, afterSeq, limit = 500) {
      const { rows } = await pool.query(
        `SELECT ${COLUMNS} FROM messages WHERE conversation_id = $1 AND seq > $2 ORDER BY seq LIMIT $3`,
        [conversationId, afterSeq, limit],
      );
      return rows.map(toMessage);
    },
  };
}
