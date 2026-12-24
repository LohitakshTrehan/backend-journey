import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import http from 'node:http';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { createAuthRequest, handleCallback } from '../oidc.mjs';
import { loadConfig } from '../config.mjs';
import { createApp } from '../app.mjs';
import { createMemoryStore } from '../store-memory.mjs';
import { googleSignIn } from '../google.mjs';
import { fakeAuth } from './helpers.mjs';

// A fake identity provider, playing Google's part: a token endpoint and a key set (JWKS).
const ISSUER = 'https://accounts.example.test';
const CLIENT = { clientId: 'notes-app', clientSecret: 'shh', redirectUri: 'http://localhost:3000/auth/google/callback' };
const realKey = generateKeyPairSync('rsa', { modulusLength: 2048 });
const otherKey = generateKeyPairSync('rsa', { modulusLength: 2048 });
const b64url = (value) => Buffer.from(value).toString('base64url');
const jwkOf = (key, kid) => ({ ...key.publicKey.export({ format: 'jwk' }), kid, alg: 'RS256', use: 'sig' });
let provider, endpoints, pending, nextClaims, signingKey, nextHeader, exchanges = 0;

function idToken(claims, key) {
  const head = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid: 'key-1', ...nextHeader }));
  const body = b64url(JSON.stringify(claims));
  if (nextHeader.alg === 'none') return `${head}.${body}.none`;
  return `${head}.${body}.${sign('RSA-SHA256', Buffer.from(`${head}.${body}`), key).toString('base64url')}`;
}

before(async () => {
  provider = http.createServer(async (req, res) => {
    if (req.url === '/jwks') {
      // Several keys, as Google publishes while it changes them. Only key-1 signs these tokens.
      return res.end(JSON.stringify({ keys: [jwkOf(otherKey, 'key-0'), jwkOf(realKey, 'key-1'), jwkOf(otherKey, 'key-2')] }));
    }
    exchanges++;
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const form = new URLSearchParams(raw);
    const challenge = createHash('sha256').update(form.get('code_verifier') ?? '').digest('base64url');
    const ok = /^application\/x-www-form-urlencoded/.test(req.headers['content-type']) && form.get('grant_type') === 'authorization_code' && form.get('code') === 'good-code' &&
      form.get('client_id') === CLIENT.clientId && form.get('client_secret') === CLIENT.clientSecret &&
      form.get('redirect_uri') === CLIENT.redirectUri && challenge === pending?.challenge;
    if (!ok) return res.writeHead(400).end(JSON.stringify({ error: 'invalid_grant' }));
    res.end(JSON.stringify({ id_token: idToken({ ...nextClaims }, signingKey) }));
  }).listen(0);
  await once(provider, 'listening');
  const url = `http://localhost:${provider.address().port}`;
  endpoints = { tokenEndpoint: `${url}/token`, jwksUri: `${url}/jwks`, issuers: [ISSUER, 'accounts.example.test'] };
});
after(() => provider.close());

// Starts a sign-in like the browser would, and sets up what the provider will answer.
function start(claims = {}, key = realKey.privateKey, header = {}) {
  const request = createAuthRequest({ authorizationEndpoint: `${ISSUER}/authorize`, ...CLIENT });
  const params = new URL(request.url).searchParams;
  pending = { challenge: params.get('code_challenge') };
  signingKey = key;
  nextHeader = header;
  nextClaims = {
    iss: ISSUER, aud: CLIENT.clientId, sub: 'google-user-42', email: 'ada@example.com', email_verified: true,
    nonce: request.nonce, exp: Math.floor(Date.now() / 1000) + 300, ...claims,
  };
  const saved = { state: request.state, nonce: request.nonce, codeVerifier: request.codeVerifier };
  return { request, params, saved, finish: (query = {}, cookie = saved) => handleCallback({ query: { code: 'good-code', state: request.state, ...query }, saved: cookie, ...CLIENT, ...endpoints }) };
}
const rejects = (promise, pattern) => assert.rejects(promise, (err) => err.status === 400 && pattern.test(err.message));

test('the sign-in URL asks for a code, with state, nonce and a PKCE challenge', () => {
  const { request, params } = start();
  assert.equal(params.get('response_type'), 'code');
  assert.equal(params.get('client_id'), CLIENT.clientId);
  assert.equal(params.get('redirect_uri'), CLIENT.redirectUri);
  assert.deepEqual(params.get('scope').split(' ').sort(), ['email', 'openid'], 'ask only for what the app needs');
  assert.equal(params.get('state'), request.state);
  assert.equal(params.get('nonce'), request.nonce);
  assert.equal(params.get('code_challenge_method'), 'S256');
  assert.equal(params.get('code_challenge'), createHash('sha256').update(request.codeVerifier).digest('base64url'));
  const next = start().request;
  const values = [request, next].flatMap((r) => [r.state, r.nonce, r.codeVerifier]);
  assert.equal(new Set(values).size, 6, 'state, nonce and codeVerifier are three different values, and fresh for every sign-in');
  for (const value of values) assert.equal(Buffer.from(value, 'base64url').length, 32, 'each is 32 random bytes, in base64url');
  assert.ok(!request.url.includes(request.codeVerifier), 'the verifier is a secret: only its hash goes in the URL');
  // Step 4's settings
  const env = { DATABASE_URL: 'postgres://db/notes', PUBLIC_URL: 'https://notes.example.com', GOOGLE_CLIENT_ID: 'id', GOOGLE_CLIENT_SECRET: 'shh' };
  assert.deepEqual(loadConfig(env).google, { clientId: 'id', clientSecret: 'shh', redirectUri: 'https://notes.example.com/auth/google/callback' });
  assert.equal(loadConfig(env).secureCookies, true, 'cookies are Secure unless SECURE_COOKIES=false');
  assert.equal(loadConfig({ ...env, SECURE_COOKIES: 'false' }).secureCookies, false);
  assert.throws(() => loadConfig({ ...env, GOOGLE_CLIENT_SECRET: undefined }), /GOOGLE_CLIENT_SECRET/);
  assert.throws(() => loadConfig({ ...env, PUBLIC_URL: 'https://notes.example.com/' }), /PUBLIC_URL/);
});

test('a valid callback returns who signed in', { timeout: 30_000 }, async (t) => {
  const identity = await start().finish();
  assert.deepEqual(identity, { sub: 'google-user-42', email: 'ada@example.com', emailVerified: true, hostedDomain: null });
  assert.equal((await start({ hd: 'company.example' }).finish()).hostedDomain, 'company.example', 'the hd claim names the Workspace domain Google hosts');
  for (const email_verified of [false, undefined]) {
    assert.equal((await start({ email_verified }).finish()).emailVerified, false, `email_verified: ${email_verified} is not verified`);
  }
  assert.equal((await start({ iss: 'accounts.example.test', aud: [CLIENT.clientId] }).finish()).sub, 'google-user-42', 'iss may be any of issuers, and aud may be a list');
  // A provider that takes the connection and never answers must not hold the sign-in forever.
  const silent = http.createServer(() => {}).listen(0);
  t.after(() => { silent.close(); silent.closeAllConnections(); });
  await once(silent, 'listening');
  const { timeout } = AbortSignal;
  t.mock.method(AbortSignal, 'timeout', (ms) => timeout.call(AbortSignal, Math.min(ms, 100))); // don't wait for the real one
  for (const hangs of ['tokenEndpoint', 'jwksUri']) {
    const { request, saved } = start();
    const answer = handleCallback({ query: { code: 'good-code', state: request.state }, saved, ...CLIENT, ...endpoints, [hangs]: `http://localhost:${silent.address().port}/` });
    const late = new Promise((r) => setTimeout(r, 11_000, 'still waiting').unref());
    assert.equal(await Promise.race([answer.then(() => 'signed in', () => 'gave up'), late]), 'gave up', `give the fetch of ${hangs} a timeout`);
  }
});

test('a callback with the wrong state is refused before calling the provider', async (t) => {
  const before = exchanges;
  await rejects(start().finish({ state: 'attacker-state' }), /state/);
  await rejects(start().finish({ state: undefined }), /state/);
  const loose = start();
  await rejects(loose.finish({ state: `${loose.request.state}x` }), /state/); // almost equal isn't equal
  await rejects(start().finish({}, null), /state/); // the browser sent no sign-in cookie
  await rejects(start().finish({ state: undefined }, null), /state/);
  assert.equal(exchanges, before, 'check the state first: no code reaches the token endpoint');
  // The same through the app: its error handler answers with the error's own status and code.
  const auth = fakeAuth();
  auth.router.use(googleSignIn({ auth, ...CLIENT }));
  const broken = async () => { throw Object.assign(new Error('the password of the database is hunter2'), { status: 503 }); };
  const server = createApp({ store: { ...createMemoryStore(), list: broken }, auth, log: () => {} }).listen(0);
  t.after(() => server.close());
  await once(server, 'listening');
  const res = await fetch(`http://localhost:${server.address().port}/auth/google/callback?code=good-code&state=attacker-state`);
  assert.equal(res.status, 400);
  assert.equal((await res.json()).error.code, 'sign_in_failed');
  const failed = await fetch(`http://localhost:${server.address().port}/notes`);
  assert.equal(failed.status, 500, 'only a 4xx status is passed on');
  assert.doesNotMatch(await failed.text(), /hunter2/, "a server error's own message must never reach the client");
});

test('a stolen code is useless without the PKCE verifier', async () => {
  const flow = start();
  flow.saved.codeVerifier = 'not-the-verifier';
  await rejects(flow.finish(), /token endpoint/);
});

test('a token signed with another key is refused', async () => {
  await rejects(start({}, otherKey.privateKey).finish(), /signature/);
  await rejects(start({}, otherKey.privateKey, { jwk: jwkOf(otherKey, 'key-1') }).finish(), /signature/); // a key the token brought itself
  await rejects(start({}, realKey.privateKey, { kid: 'key-9' }).finish(), /./);
  await rejects(start({}, realKey.privateKey, { alg: 'none' }).finish(), /./);
});

test('a token for another app, from another issuer, expired, or with the wrong nonce is refused', async () => {
  await rejects(start({ aud: 'some-other-app' }).finish(), /audience/);
  await rejects(start({ aud: `not-${CLIENT.clientId}` }).finish(), /audience/);
  await rejects(start({ aud: undefined }).finish(), /audience/);
  await rejects(start({ aud: 'some-other-app', azp: CLIENT.clientId }).finish(), /audience/); // azp is no substitute
  await rejects(start({ iss: 'https://evil.example' }).finish(), /issuer/);
  await rejects(start({ iss: `${ISSUER}.evil.example` }).finish(), /issuer/);
  await rejects(start({ exp: Math.floor(Date.now() / 1000) - 10 }).finish(), /expired/);
  await rejects(start({ exp: undefined }).finish(), /expired/);
  await rejects(start({ nonce: 'replayed-nonce' }).finish(), /nonce/);
  await rejects(start({ nonce: undefined }).finish(), /nonce/);
});
