// A terminal chat client, for trying the servers by hand.
//
//   node cli.mjs create general alice bob          makes a conversation and prints its id
//   node cli.mjs alice 1 ws://127.0.0.1:8031 ws://127.0.0.1:8032
//
// The second form joins conversation 1 as alice through the first server, and fails over to the
// next one. Type a line to send it; "/who bob carol" asks who's online.
import readline from 'node:readline';
import pg from 'pg';
import { createChatClient } from './client.mjs';
import { createStore, migrate } from './store.mjs';

const [first, ...rest] = process.argv.slice(2);
if (first === 'create') {
  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL ?? 'postgres://localhost/chat' });
  await migrate(pool);
  const [name, ...members] = rest;
  console.log(await createStore(pool).createConversation(name, members));
  await pool.end();
} else {
  const [conversationId, ...urls] = rest;
  const client = createChatClient({
    urls: urls.length ? urls : ['ws://127.0.0.1:8031', 'ws://127.0.0.1:8032'],
    userId: first,
    onMessage: (m) => console.log(`#${m.seq} ${m.senderId}: ${m.body}`),
  });
  await client.ready();
  client.join(conversationId);
  let reconnects = 0;
  setInterval(() => {
    if (client.stats.reconnects > reconnects) console.log('(connection lost: reconnecting to the next server)');
    reconnects = client.stats.reconnects;
  }, 100).unref();
  const lines = readline.createInterface({ input: process.stdin });
  lines.on('line', async (line) => {
    try {
      if (line.startsWith('/who ')) {
        console.log(await client.presence(line.slice(5).split(/\s+/).filter(Boolean)));
      } else if (line.trim()) {
        const { seq } = await client.send(conversationId, line);
        console.log(`(stored as #${seq})`);
      }
    } catch (err) {
      // A refusal, such as not_a_member for a conversation id you aren't in (or a name, not an id).
      console.log(`(${err.message})`);
    }
  });
  lines.on('close', () => client.close());
}
