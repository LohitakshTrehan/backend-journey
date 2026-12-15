import { createApp } from './app.mjs';
import { createMemoryStore } from './store-memory.mjs';

const port = Number(process.env.PORT ?? 3000);
createApp({ store: createMemoryStore() }).listen(port, () => {
  console.log(`notes API on http://localhost:${port}`);
});
