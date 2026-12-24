import { createHash, randomBytes, createPublicKey, verify } from 'node:crypto';
const b64url = (buf) => Buffer.from(buf).toString('base64url');
const fail = (message) => Object.assign(new Error(`Sign-in failed: ${message}`), { status: 400, code: 'sign_in_failed' });
export function createAuthRequest({ authorizationEndpoint, clientId, redirectUri, scope = 'openid email' }) {
  const state = b64url(randomBytes(32)), nonce = b64url(randomBytes(32)), codeVerifier = b64url(randomBytes(32));
  const url = new URL(authorizationEndpoint);
  url.search = new URLSearchParams({
    response_type: 'code', client_id: clientId, redirect_uri: redirectUri, scope, state, nonce,
    code_challenge: b64url(createHash('sha256').update(codeVerifier).digest()), code_challenge_method: 'S256',
  }).toString();
  return { url: url.toString(), state, nonce, codeVerifier };
}
export async function handleCallback({ query, saved, tokenEndpoint, jwksUri, issuers, clientId, clientSecret, redirectUri }) {
  if (query.error) throw fail(`the provider said ${query.error}`);
  if (!saved?.state || query.state !== saved.state) throw fail('state mismatch');
  const res = await fetch(tokenEndpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'authorization_code', code: String(query.code), redirect_uri: redirectUri, client_id: clientId, client_secret: clientSecret, code_verifier: saved.codeVerifier }),
    signal: AbortSignal.timeout(5000),
  });
  if (!res.ok) throw fail(`token endpoint answered ${res.status}`);
  const claims = await verifyIdToken((await res.json()).id_token, { jwksUri, issuers, clientId });
  if (claims.nonce !== saved.nonce) throw fail('nonce mismatch');
  return { sub: claims.sub, email: claims.email, emailVerified: claims.email_verified === true, hostedDomain: claims.hd ?? null };
}
export async function verifyIdToken(token, { jwksUri, issuers, clientId, now = Date.now() }) {
  const [h, p, s] = String(token).split('.');
  if (!h || !p || !s) throw fail('malformed token');
  const header = JSON.parse(Buffer.from(h, 'base64url'));
  if (header.alg !== 'RS256') throw fail('unexpected algorithm');
  const { keys } = await (await fetch(jwksUri, { signal: AbortSignal.timeout(5000) })).json();
  const jwk = keys.find((k) => k.kid === header.kid);
  if (!jwk) throw fail('unknown signing key');
  if (!verify('RSA-SHA256', Buffer.from(`${h}.${p}`), createPublicKey({ key: jwk, format: 'jwk' }), Buffer.from(s, 'base64url'))) throw fail('bad signature');
  const claims = JSON.parse(Buffer.from(p, 'base64url'));
  if (!issuers.includes(claims.iss)) throw fail('wrong issuer');
  if (!(Array.isArray(claims.aud) ? claims.aud : [claims.aud]).includes(clientId)) throw fail('wrong audience');
  if (typeof claims.exp !== 'number' || claims.exp * 1000 <= now) throw fail('token expired');
  return claims;
}
