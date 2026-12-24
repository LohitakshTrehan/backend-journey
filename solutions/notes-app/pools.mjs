// The Postgres pool of a process that runs for months (Chapter 26): the relay and the services make
// theirs here. Postgres ends a connection now and then: a restart, a failover, a proxy's idle limit.
// node-postgres then emits 'error' on that client, and in Node an 'error' event nobody listens for
// crashes the process. pool.on('error') hears only about clients lying idle in the pool, so a client
// borrowed with pool.connect(), as every transaction's is, needs a listener of its own.
import pg from 'pg';

// A pool on connectionString that survives losing a connection: the query under way, or the next one on
// that client, fails for its caller to handle, and the pool opens a new connection when it needs one. It
// logs each connection lost once, as "<name> database connection lost: ...". options are pg.Pool's.
export function servicePool(connectionString, { name, log = console.error, ...options }) {
  const pool = new pg.Pool({ connectionString, ...options });
  pool.on('connect', (client) => {
    let logged = false; // one lost connection can give two errors: Postgres's reason, then the closed socket
    client.on('error', (err) => {
      if (!logged) log(`${name} database connection lost: ${err.message}`);
      logged = true;
    });
  });
  pool.on('error', () => {}); // an idle client's error again, logged above
  return pool;
}
