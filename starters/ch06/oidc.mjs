import { createHash, randomBytes, createPublicKey, verify } from 'node:crypto';

// Errors here should carry status 400, so the app answers 400 instead of 500. Name the check that failed:
// the tests look for "state", "token endpoint", "signature", "issuer", "audience", "expired" or "nonce".
const fail = (message) => Object.assign(new Error(`Sign-in failed: ${message}`), { status: 400, code: 'sign_in_failed' });

// Step 1, before redirecting the browser to the provider. Returns { url, state, nonce, codeVerifier }.
// The URL carries response_type=code, client_id, redirect_uri, scope, state, nonce,
// code_challenge = base64url(sha256(codeVerifier)) and code_challenge_method=S256.
// state, nonce and codeVerifier are fresh random values (32 bytes, base64url) every time.
export function createAuthRequest({ authorizationEndpoint, clientId, redirectUri, scope = 'openid email' }) {
  throw new Error('not implemented');
}

// Step 2, when the provider redirects back with ?code=...&state=...
// 1. Refuse unless query.state equals saved.state.
// 2. POST the code to tokenEndpoint (form-encoded, with client_id, client_secret, redirect_uri,
//    grant_type=authorization_code and code_verifier). Refuse if it doesn't answer 200.
// 3. Verify the id_token from the answer with verifyIdToken, then check its nonce equals saved.nonce.
// Returns { sub, email, emailVerified, hostedDomain }: emailVerified is true only when the email_verified claim
// is exactly true, and hostedDomain is the hd claim (the Google Workspace domain that hosts the email), or null.
export async function handleCallback({ query, saved, tokenEndpoint, jwksUri, issuers, clientId, clientSecret, redirectUri }) {
  throw new Error('not implemented');
}

// A JWT is base64url(header).base64url(claims).base64url(signature). Check, in this order:
// the header's alg is RS256; its kid names a key in the provider's JWKS (fetch jwksUri);
// the RSA-SHA256 signature over "header.claims" verifies with that key;
// iss is one of issuers; aud is clientId, or a list that holds it; exp (seconds) is in the future.
// Return the claims. Give this fetch, and the one above, a timeout (Chapter 2).
export async function verifyIdToken(token, { jwksUri, issuers, clientId, now = Date.now() }) {
  throw new Error('not implemented');
}
