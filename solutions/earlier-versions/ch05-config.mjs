export function loadConfig(env = process.env) {
  const problems = [];
  const port = Number(env.PORT ?? 8080);
  if (!Number.isInteger(port) || port < 1 || port > 65535) problems.push(`PORT must be a whole number from 1 to 65535, got "${env.PORT}"`);
  if (!env.DATABASE_URL) problems.push('DATABASE_URL is required');
  else if (!/^postgres(ql)?:\/\//.test(env.DATABASE_URL)) problems.push('DATABASE_URL must start with postgres://');
  const shutdownTimeoutMs = Number(env.SHUTDOWN_TIMEOUT_MS ?? 10000);
  if (!Number.isInteger(shutdownTimeoutMs) || shutdownTimeoutMs < 0) problems.push('SHUTDOWN_TIMEOUT_MS must be a whole number of milliseconds');
  if (problems.length) throw new Error(`Invalid configuration:\n- ${problems.join('\n- ')}`);
  return Object.freeze({ port, databaseUrl: env.DATABASE_URL, shutdownTimeoutMs });
}
