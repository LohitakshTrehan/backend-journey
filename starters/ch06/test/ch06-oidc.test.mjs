import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import http from 'node:http';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { createAuthRequest, handleCallback } from '../oidc.mjs';

// A fake identity provider, playing Google's part: a token endpoint and a key set (JWKS).
const ISSUER = 'https://accounts.example.test';
const CLIENT = { clientId: 'notes-app', clientSecret: 'shh', redirectUri: 'http://localhost:3000/auth/google/callback' };
const realKey = generateKeyPairSync('rsa', { modulusLength: 2048 });
const otherKey = generateKeyPairSync('rsa', { modulusLength: 2048 });
const b64url = (value) => Buffer.from(value).toString('base64url');
let provider, endpoints, pending, nextClaims, signingKey;

function idToken(claims, key) {
  const head = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid: 'key-1' }));
  const body = b64url(JSON.stringify(claims));
  return `${head}.${body}.${sign('RSA-SHA256', Buffer.from(`${head}.${body}`), key).toString('base64url')}`;
}

before(async () => {
  provider = http.createServer(async (req, res) => {
    if (req.url === '/jwks') {
      return res.end(JSON.stringify({ keys: [{ ...realKey.publicKey.export({ format: 'jwk' }), kid: 'key-1', alg: 'RS256', use: 'sig' }] }));
    }
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const form = new URLSearchParams(raw);
    const challenge = createHash('sha256').update(form.get('code_verifier') ?? '').digest('base64url');
    const ok = form.get('grant_type') === 'authorization_code' && form.get('code') === 'good-code' &&
      form.get('client_id') === CLIENT.clientId && form.get('client_secret') === CLIENT.clientSecret &&
      form.get('redirect_uri') === CLIENT.redirectUri && challenge === pending?.challenge;
    if (!ok) return res.writeHead(400).end(JSON.stringify({ error: 'invalid_grant' }));
    res.end(JSON.stringify({ id_token: idToken({ ...nextClaims }, signingKey) }));
  }).listen(0);
  await once(provider, 'listening');
  const url = `http://localhost:${provider.address().port}`;
  endpoints = { tokenEndpoint: `${url}/token`, jwksUri: `${url}/jwks`, issuers: [ISSUER] };
});
after(() => provider.close());

// Starts a sign-in like the browser would, and sets up what the provider will answer.
function start(claims = {}, key = realKey.privateKey) {
  const request = createAuthRequest({ authorizationEndpoint: `${ISSUER}/authorize`, ...CLIENT });
  const params = new URL(request.url).searchParams;
  pending = { challenge: params.get('code_challenge') };
  signingKey = key;
  nextClaims = {
    iss: ISSUER, aud: CLIENT.clientId, sub: 'google-user-42', email: 'ada@example.com', email_verified: true,
    nonce: request.nonce, exp: Math.floor(Date.now() / 1000) + 300, ...claims,
  };
  const saved = { state: request.state, nonce: request.nonce, codeVerifier: request.codeVerifier };
  return { request, params, saved, finish: (query = {}) => handleCallback({ query: { code: 'good-code', state: request.state, ...query }, saved, ...CLIENT, ...endpoints }) };
}
const rejects = (promise, pattern) => assert.rejects(promise, (err) => err.status === 400 && pattern.test(err.message));

test('the sign-in URL asks for a code, with state, nonce and a PKCE challenge', () => {
  const { request, params } = start();
  assert.equal(params.get('response_type'), 'code');
  assert.equal(params.get('client_id'), CLIENT.clientId);
  assert.equal(params.get('redirect_uri'), CLIENT.redirectUri);
  assert.match(params.get('scope'), /\bopenid\b/);
  assert.equal(params.get('state'), request.state);
  assert.equal(params.get('nonce'), request.nonce);
  assert.equal(params.get('code_challenge_method'), 'S256');
  assert.equal(params.get('code_challenge'), createHash('sha256').update(request.codeVerifier).digest('base64url'));
  assert.notEqual(start().request.state, request.state, 'state must be random per sign-in');
});

test('a valid callback returns who signed in', async () => {
  const identity = await start().finish();
  assert.deepEqual(identity, { sub: 'google-user-42', email: 'ada@example.com', emailVerified: true });
});

test('a callback with the wrong state is refused before calling the provider', async () => {
  await rejects(start().finish({ state: 'attacker-state' }), /state/);
});

test('a stolen code is useless without the PKCE verifier', async () => {
  const flow = start();
  flow.saved.codeVerifier = 'not-the-verifier';
  await rejects(flow.finish(), /token endpoint/);
});

test('a token signed with another key is refused', async () => {
  await rejects(start({}, otherKey.privateKey).finish(), /signature/);
});

test('a token for another app, from another issuer, expired, or with the wrong nonce is refused', async () => {
  await rejects(start({ aud: 'some-other-app' }).finish(), /audience/);
  await rejects(start({ iss: 'https://evil.example' }).finish(), /issuer/);
  await rejects(start({ exp: Math.floor(Date.now() / 1000) - 10 }).finish(), /expired/);
  await rejects(start({ nonce: 'replayed-nonce' }).finish(), /nonce/);
});
