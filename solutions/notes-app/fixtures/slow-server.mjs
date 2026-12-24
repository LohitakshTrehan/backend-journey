// A tiny app used by test/ch05.test.mjs to check graceful shutdown.
import express from 'express';
import { startServer } from '../start-server.mjs';

const app = express();
app.get('/slow', (req, res) => setTimeout(() => {
  res.send('finished');
  console.log('slow request finished');
}, 1000));
app.get('/hang', () => {}); // never answers
startServer({
  app,
  port: 0,
  timeoutMs: Number(process.env.SHUTDOWN_TIMEOUT_MS ?? 5000),
  onShutdown: async () => {
    console.log('cleanup started');
    await new Promise((r) => setTimeout(r, Number(process.env.CLEANUP_MS ?? 50))); // as closing a pool takes time
    console.log('cleanup ran');
  },
});
