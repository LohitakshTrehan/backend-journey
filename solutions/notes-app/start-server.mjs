export function startServer({ app, port, onShutdown = async () => {}, timeoutMs = 10000, log = console.log }) {
  const server = app.listen(port, () => log(`listening on port ${server.address().port}`));
  let shuttingDown = false;
  const shutdown = (signal) => {
    if (shuttingDown) return;
    shuttingDown = true;
    log(`${signal} received: finishing in-flight requests`);
    setTimeout(() => { log('shutdown timed out'); process.exit(1); }, timeoutMs).unref();
    server.close(async () => {
      await onShutdown();
      log('shutdown complete');
      process.exit(0);
    });
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
  return server;
}
