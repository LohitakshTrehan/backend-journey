// Chapter 38: a deadline for the app's Postgres pool. Without one, a Postgres that stops answering holds
// every request that needs it until the client gives up, and the SLO counts none of them as failed.
import pg from 'pg';

// A pg Client that closes its connection when one of its queries times out (pg's query_timeout). That
// timeout gives up on the caller's side only: Postgres may still run the query, or run it once the hang
// ends, so a transaction may be left open on the connection. Code that borrows a client and releases it
// without the error, as the store's inTransaction does, would hand it to the next caller, whose
// statements would then run inside that transaction: a write it reported done could be rolled back.
// Closed, the connection can't be reused: Postgres rolls back what it held, and the pool opens a new one.
export class ClosingClient extends pg.Client {
  query(...args) {
    const closeIfTimedOut = (err) => {
      if (err?.message === 'Query read timeout') this.end();
    };
    if (typeof args.at(-1) === 'function') {
      const callback = args.pop(); // pool.query passes a callback
      return super.query(...args, (err, result) => {
        closeIfTimedOut(err);
        callback(err, result);
      });
    }
    const result = super.query(...args);
    result?.catch?.(closeIfTimedOut); // a promise; a cursor has no catch
    return result;
  }
}

// The options for new pg.Pool({ ... }) that give up on a Postgres that doesn't answer within ms: no wait
// for a connection to open, for a free one in the pool, or for a query's answer may last longer. A hang
// then becomes errors, which the app answers with 500s the SLO counts. Use ClosingClient as the pool's
// Client too, so a connection a timeout left in an unknown state is never lent out again. With ms of 0
// or less, or none, it returns {}, so the pool is exactly as before.
export function postgresTimeouts(ms) {
  if (!(ms > 0)) return {};
  // connectionTimeoutMillis bounds opening a connection, and waiting for a free one in the pool.
  // query_timeout bounds each query on the client's side, so it holds even when no answer ever comes.
  return { connectionTimeoutMillis: ms, query_timeout: ms, Client: ClosingClient };
}
