export function startServer({ app, port, onShutdown = async () => {}, timeoutMs = 10000, log = console.log }) {
  const server = app.listen(port, (err) => {
    if (err) throw err; // Express 5 calls this when it can't listen, too: the port is taken, for example
    log(`listening on port ${server.address().port}`);
  });
  // Connections that haven't sent a request yet. closeIdleConnections() leaves them open, and browsers open spare ones.
  const unused = new Set();
  server.on('connection', (socket) => { unused.add(socket); socket.once('close', () => unused.delete(socket)); });
  server.on('request', (req) => unused.delete(req.socket));
  let shuttingDown = false;
  const shutdown = (signal) => {
    if (shuttingDown) return;
    shuttingDown = true;
    log(`${signal} received: finishing in-flight requests`);
    setTimeout(() => { log('shutdown timed out'); process.exit(1); }, timeoutMs).unref();
    // close() only closes connections that are idle right now. A keep-alive connection that was busy
    // goes idle after its response, so keep closing idle ones until every connection is gone.
    const sweep = setInterval(() => server.closeIdleConnections(), 100);
    setTimeout(() => { for (const socket of unused) socket.destroy(); }, 500).unref(); // half a second for a request on its way
    server.close(async () => {
      clearInterval(sweep);
      await onShutdown();
      log('shutdown complete');
      process.exit(0);
    });
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
  return server;
}
