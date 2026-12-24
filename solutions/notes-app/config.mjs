export function loadConfig(env = process.env) {
  const problems = [];
  const port = Number(env.PORT ?? 8080);
  if (!Number.isInteger(port) || port < 1 || port > 65535) problems.push(`PORT must be a whole number from 1 to 65535, got "${env.PORT}"`);
  if (!env.DATABASE_URL) problems.push('DATABASE_URL is required');
  else if (!/^postgres(ql)?:\/\//.test(env.DATABASE_URL)) problems.push('DATABASE_URL must start with postgres://');
  const shutdownTimeoutMs = Number(env.SHUTDOWN_TIMEOUT_MS ?? 10000);
  // setTimeout can't count past 2^31 - 1 ms: it would fire at once.
  if (!Number.isInteger(shutdownTimeoutMs) || shutdownTimeoutMs < 1 || shutdownTimeoutMs > 2 ** 31 - 1) problems.push('SHUTDOWN_TIMEOUT_MS must be a whole number of milliseconds, 1 or more');
  const publicUrl = env.PUBLIC_URL ?? `http://localhost:${port}`;
  if (!/^https?:\/\/[^/]+$/.test(publicUrl)) problems.push('PUBLIC_URL must look like https://notes.example.com, with no path or trailing slash');
  const secureCookies = env.SECURE_COOKIES !== 'false';
  let google = null;
  if (env.GOOGLE_CLIENT_ID || env.GOOGLE_CLIENT_SECRET) {
    if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) problems.push('Set both GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET, or neither');
    google = { clientId: env.GOOGLE_CLIENT_ID, clientSecret: env.GOOGLE_CLIENT_SECRET, redirectUri: `${publicUrl}/auth/google/callback` };
  }
  const redisUrl = env.REDIS_URL ?? null;
  if (redisUrl && !/^rediss?:\/\//.test(redisUrl)) problems.push('REDIS_URL must start with redis:// or rediss://');
  const grpcPort = env.GRPC_PORT === undefined ? null : Number(env.GRPC_PORT);
  if (grpcPort !== null && (!Number.isInteger(grpcPort) || grpcPort < 1 || grpcPort > 65535)) problems.push(`GRPC_PORT must be a whole number from 1 to 65535, got "${env.GRPC_PORT}"`);
  const otlpEndpoint = env.OTEL_EXPORTER_OTLP_ENDPOINT ?? null;
  if (otlpEndpoint && !/^https?:\/\/[^/]+$/.test(otlpEndpoint)) problems.push('OTEL_EXPORTER_OTLP_ENDPOINT must look like http://localhost:4318, with no path');
  if (problems.length) throw new Error(`Invalid configuration:\n- ${problems.join('\n- ')}`);
  return Object.freeze({ port, databaseUrl: env.DATABASE_URL, shutdownTimeoutMs, publicUrl, secureCookies, google, redisUrl, grpcPort, otlpEndpoint });
}
