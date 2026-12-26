// Chapter 38: a deadline for the app's Postgres pool. Without one, a Postgres that stops answering holds
// every request that needs it until the client gives up, and the SLO counts none of them as failed.
import pg from 'pg';

// A pg Client that closes its connection when one of its queries times out (pg's query_timeout). That
// timeout gives up on the caller's side only. The query was sent: Postgres may still run it, or run it
// once the hang ends, and the connection waits for its answer before it sends anything else. So each
// later query on it, such as the ROLLBACK after a BEGIN that timed out, would wait out a deadline of its
// own, and a late BEGIN could leave a transaction open. Code that gives the client back with the error,
// client.release(err), has the pool close it in the end; code that releases it without the error would
// lend it to the next caller, whose statements would run inside that transaction: a single INSERT would
// be rolled back when the connection closed, and a later COMMIT would save the stale writes with its own.
// Closed at once, the connection fails what's queued on it at once, Postgres rolls back a transaction
// left open on it, and the pool opens a new one, however the client is given back. The statement that
// timed out is another matter: Postgres may still finish it, and a COMMIT, or a single INSERT outside a
// transaction, then counts. So the error doesn't prove that a write failed, and trying it again needs an
// idempotency key (Chapter 10).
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
// or less, or none, it returns {}, so the pool is exactly as before. NaN, which Number() makes of a
// setting such as "1s", is a RangeError: a typo mustn't quietly turn the deadline off.
export function postgresTimeouts(ms) {
  if (Number.isNaN(ms)) throw new RangeError('the deadline on Postgres (DB_TIMEOUT_MS) must be a number of milliseconds, such as 1000');
  if (!(ms > 0)) return {};
  // connectionTimeoutMillis bounds opening a connection, and waiting for a free one in the pool.
  // query_timeout bounds each query on the client's side, so it holds even when no answer ever comes.
  return { connectionTimeoutMillis: ms, query_timeout: ms, Client: ClosingClient };
}
