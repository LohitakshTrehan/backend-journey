import express from 'express';
import { createAuthRequest, handleCallback } from './oidc.mjs';
import { parseCookies } from './auth.mjs';

// Google's public endpoints for OpenID Connect.
const GOOGLE = {
  authorizationEndpoint: 'https://accounts.google.com/o/oauth2/v2/auth',
  tokenEndpoint: 'https://oauth2.googleapis.com/token',
  jwksUri: 'https://www.googleapis.com/oauth2/v3/certs',
  issuers: ['https://accounts.google.com', 'accounts.google.com'],
};

// Finds or creates the user for a verified Google identity, and returns the user id.
// Returns null when the email already belongs to a different Google account.
export async function linkGoogleAccount(pool, { sub, email, hostedDomain = null }) {
  const known = await pool.query('SELECT id FROM users WHERE google_sub = $1', [sub]);
  if (known.rows[0]) return known.rows[0].id;
  // Same email, never linked to Google. Password sign-up never proved who owns this email, so the
  // password and its sessions stop working. Otherwise anyone who signed up first with someone
  // else's email would share their account when the real owner arrives (pre-hijacking).
  // Google vouches for an address only while it hosts it: @gmail.com, or a Workspace domain (the token's hd
  // claim). It checked any other address once, when the Google account was made, and the address may have
  // changed hands since. So for those, an account with a password is never taken over: sign in with the password.
  const googleHosts = email.endsWith('@gmail.com') || hostedDomain !== null;
  // One transaction: if the second statement failed alone, the next sign-in would find the account
  // already linked, and the squatter's sessions would live on.
  const client = await pool.connect();
  let failed; // with the error, the pool closes this connection instead of lending it out again
  try {
    await client.query('BEGIN');
    const linked = await client.query(
      'UPDATE users SET google_sub = $2, password_hash = NULL WHERE email = $1 AND google_sub IS NULL AND $3 RETURNING id',
      [email, sub, googleHosts],
    );
    if (linked.rows[0]) await client.query('DELETE FROM sessions WHERE user_id = $1', [linked.rows[0].id]);
    const created = linked.rows[0] ? linked : await client.query(
      'INSERT INTO users (email, google_sub) VALUES ($1, $2) ON CONFLICT DO NOTHING RETURNING id',
      [email, sub],
    );
    await client.query('COMMIT');
    if (created.rows[0]) return created.rows[0].id;
  } catch (err) {
    failed = err;
    await client.query('ROLLBACK').catch(() => {}); // a failed ROLLBACK mustn't hide err
    throw err;
  } finally {
    client.release(failed);
  }
  // Taken: by another Google account, or by this one, signing in at the same moment in another tab.
  const other = await pool.query('SELECT id FROM users WHERE google_sub = $1', [sub]);
  return other.rows[0]?.id ?? null;
}

// Adds GET /auth/google (start) and GET /auth/google/callback (finish) to sign in with Google.
export function googleSignIn({ auth, pool, clientId, clientSecret, redirectUri, secureCookies }) {
  const router = express.Router();
  const flowCookie = (value, maxAge) =>
    `oidc=${value}; HttpOnly; SameSite=Lax; Path=/auth/google; Max-Age=${maxAge}${secureCookies ? '; Secure' : ''}`;

  router.get('/auth/google', (req, res) => {
    const { url, state, nonce, codeVerifier } = createAuthRequest({ authorizationEndpoint: GOOGLE.authorizationEndpoint, clientId, redirectUri });
    // Remember this browser's state, nonce and PKCE verifier for the callback, for 10 minutes.
    res.append('Set-Cookie', flowCookie(Buffer.from(JSON.stringify({ state, nonce, codeVerifier })).toString('base64url'), 600));
    res.redirect(url);
  });

  router.get('/auth/google/callback', async (req, res) => {
    let saved = null;
    try { saved = JSON.parse(Buffer.from(parseCookies(req.headers.cookie).oidc ?? '', 'base64url').toString()); } catch {}
    const identity = await handleCallback({ query: req.query, saved, clientId, clientSecret, redirectUri, ...GOOGLE });
    if (!identity.emailVerified) return res.status(403).json({ error: { code: 'email_not_verified', message: 'Verify your Google email first' } });
    const userId = await linkGoogleAccount(pool, { sub: identity.sub, email: identity.email.toLowerCase(), hostedDomain: identity.hostedDomain });
    if (!userId) return res.status(409).json({ error: { code: 'email_in_use', message: 'That email already has an account here: sign in to it the way you did before' } });
    res.append('Set-Cookie', flowCookie('', 0));
    await auth.startSession(res, userId);
    res.redirect('/');
  });
  return router;
}
