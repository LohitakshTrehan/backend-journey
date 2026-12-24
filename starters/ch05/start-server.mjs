// Starts `app` on `port` and logs "listening on port <n>".
// On SIGTERM or SIGINT, shut down gracefully:
//   1. stop accepting new connections (server.close does this),
//   2. let requests already in flight finish. server.close's callback runs once every connection
//      has closed, but a keep-alive connection stays open after its response, so keep closing
//      idle connections (server.closeIdleConnections) until that callback runs. That skips a
//      connection that hasn't sent a request yet, and browsers open spare ones. So keep a list of
//      those (the server's 'connection' and 'request' events), and destroy any left after half a second,
//   3. run onShutdown (for example, closing the database pool), log "shutdown complete", exit 0.
// If that takes longer than timeoutMs, log "shutdown timed out" and exit 1.
export function startServer({ app, port, onShutdown = async () => {}, timeoutMs = 10000, log = console.log }) {
  const server = app.listen(port, (err) => {
    if (err) throw err; // Express 5 calls this when it can't listen, too: the port is taken, for example
    log(`listening on port ${server.address().port}`);
  });
  // TODO: handle SIGTERM and SIGINT as described above. Make a second signal do nothing.
  return server;
}
