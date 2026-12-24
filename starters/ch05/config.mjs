// Reads every setting from environment variables, once, at startup.
// Returns a frozen { port, databaseUrl, shutdownTimeoutMs }.
//   PORT                 optional, default 8080, a whole number from 1 to 65535
//   DATABASE_URL         required, must start with postgres:// or postgresql://
//   SHUTDOWN_TIMEOUT_MS  optional, default 10000, a whole number of milliseconds, 1 or more
// If anything is wrong, throw ONE Error listing every problem, so a bad deploy fails
// at startup with a clear message. Never put a secret's value in that message.
export function loadConfig(env = process.env) {
  throw new Error('not implemented');
}
