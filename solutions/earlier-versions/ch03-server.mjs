import { createApp } from './app.mjs';
import { createMemoryStore } from './store-memory.mjs';

const port = Number(process.env.PORT ?? 3000);
createApp({ store: createMemoryStore() }).listen(port, (err) => {
  if (err) throw err; // Express 5 calls this when it can't listen, too: the port is taken, for example
  console.log(`notes API on http://localhost:${port}`);
});
