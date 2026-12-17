# 6 · Authentication and authorization

Your notes app gets users: you'll store passwords so that a stolen database doesn't reveal them, and keep people signed in with sessions. Then you'll add Sign in with Google, and make sure each person can touch only their own notes.

## Who are you, and what may you do?

**Authentication** proves who is calling. **Authorization** decides what that caller may do. Bugs in the second are far more common. In OWASP's list of the top API security risks, number one is a user reading or changing someone else's object just by changing an id in the URL.

You've hidden a button from users who shouldn't press it. That's user experience, not security. Anyone can send the request the button would have sent, so the server must check every request itself.

## Storing passwords

Never store a password, only a **slow, salted hash** of it. The two words do different jobs.

- **Slow.** A single GPU computes billions of SHA-256 hashes per second. Steal a table of SHA-256 password hashes and you can try every common password against every row in minutes. Password hashing functions such as scrypt, bcrypt and Argon2 are deliberately expensive in time and memory, so each guess costs the attacker the same delay your login does.
- **Salted.** A random value, different for every user, is mixed in before hashing. Two people with the same password get different hashes, so one guess can't be tested against the whole table at once.

Node has scrypt built in, so this chapter needs no new library. OWASP's Password Storage Cheat Sheet recommends Argon2id first, with scrypt as an alternative, and gives minimum cost settings: Argon2id with 19 MiB of memory, 2 iterations and 1 degree of parallelism, or scrypt with N = 2^17, r = 8 and p = 1. The lab uses N = 2^15 so the tests stay fast, and Hard problem 1 raises it. scrypt needs about 128 × N × r bytes of memory, which is already more than Node's default limit of 32 MiB at the lab's N, so the starter sets `MAXMEM`. When you compare hashes, use a constant-time comparison, so response timing can't reveal how much of a guess was right.

## Sessions: how the server remembers you

HTTP forgets you between requests. After a successful login, the server creates a random session token, stores it, and sends it in a cookie. The browser sends that cookie with every later request, and the server looks it up.

| Cookie setting | What it stops |
| --- | --- |
| `HttpOnly` | Page scripts can't read the cookie, so an XSS bug, an attacker's script running in your page, can't steal it |
| `Secure` | The cookie is never sent over plain HTTP |
| `SameSite=Lax` | The cookie isn't sent on POSTs from other sites, which blocks most CSRF, another site making your browser send a request with your cookie (Chapter 7) |
| `Max-Age` | Sessions end on their own, here after 7 days |

Three more habits matter:

- **Store a hash of the token, not the token.** Then a leaked copy of the sessions table can't be used to sign in. A fast hash such as SHA-256 is fine here, unlike for passwords: a random 256-bit token has nothing to guess.
- **Issue a new token at every login.** Otherwise an attacker who planted a token in your browser before you signed in would share your session. This is called session fixation.
- **Delete the session on logout.** Clearing the cookie isn't enough, because a stolen copy would keep working.

## Sessions or JWTs?

A JWT (JSON Web Token) is a signed blob that carries its own claims, such as user id and expiry, so the server needn't look anything up.

|  | Session in a cookie | Signed token (JWT) |
| --- | --- | --- |
| Where the state lives | Your database | Inside the token |
| Revoking it now | Delete the row | Hard: it stays valid until it expires, unless you keep a block list |
| Cost per request | One lookup, easy to cache | A signature check, no lookup |
| Best fit | A browser talking to its own backend | Service-to-service calls and short-lived access tokens |

For a browser app and its own backend, use server sessions in `HttpOnly` cookies. Reach for JWTs when a token must be checked by services that can't share your session store.

## Sign in with Google: OAuth 2.0 and OpenID Connect

**OAuth 2.0** lets an app act on your data at another service, such as reading your calendar. **OpenID Connect (OIDC)** builds on it to also tell the app *who you are*, with a signed **ID token**. "Sign in with Google" is OIDC. Your server sends three random values with the redirect to Google, and keeps them in a short-lived HttpOnly cookie. `state` comes back unchanged on the redirect, so the server knows the callback belongs to a sign-in this browser started. Google copies the `nonce` into the ID token, so the token belongs to this sign-in and no other. PKCE (Proof Key for Code Exchange) keeps a secret, the code verifier: the redirect carries only its SHA-256 hash, the code challenge, and the token exchange must send the verifier itself, which Google hashes and compares. Google signs each ID token with a private key that only it holds, and publishes the matching public keys as a JWKS (JSON Web Key Set); the token's header names the key (`kid`) and the algorithm (RS256, an RSA signature). The diagram in "Sign in with Google, step by step", below, walks through the whole flow, called the authorization code flow with PKCE. Each check in it stops a specific attack:

| Check | The attack it stops |
| --- | --- |
| `state` must match | Login CSRF: your browser finishing a sign-in it didn't start. Here PKCE and the nonce also block it, so state is a second layer |
| PKCE: the code verifier must match the challenge | A code stolen from one browser and replayed through another's callback. The verifier lives in an HttpOnly cookie of the browser that started the sign-in |
| The signature must verify with Google's published keys | A forged ID token |
| `aud` must be your client id | A token that Google issued to a different app |
| `nonce` must match | An old ID token replayed into a new sign-in |

Find users by Google's permanent id (`sub`), not by email, and link to an existing account only when Google says the email is verified. Also beware an account someone created earlier with a password and *your* email: password sign-up never proved they own it. If Google sign-in simply joined that account, whoever registered first could read the real owner's notes forever. This is called account pre-hijacking. `google.mjs` prevents it: when the real owner signs in with Google, that account's password stops working and its sessions end.

## Authorization: check every object, on the server

Put the owner in the query itself: `WHERE id = $1 AND owner_id = $2`. Better still, make the store refuse any call that doesn't say whose notes it's about: `{ ownerId }`, or an explicit `{ allOwners: true }` for admin reads. Then forgetting the owner fails loudly instead of leaking data, and every deliberate opt-out is easy to spot in code review.

Answer **404, not 403**, for someone else's note. A 403 confirms the note exists, which tells an attacker their guessed id was valid.

**Roles** grant broader powers to some users. Here an admin can read any note but still can't change one. Grant each role the least it needs.

At Google you'll rarely write sign-in code, because identity comes from shared infrastructure. Authorization bugs, though, can live in any service: every handler must still check that this caller may touch this object.

## Sign in with Google, step by step

![Your server trades the code for an ID token and verifies it](../images/ch06-sign-in-with-google.png)

The browser only ever carries the one-time code (step 4). Your server trades it for the ID token directly with Google (steps 6 and 7), proving it holds the PKCE verifier that matches step 2's challenge.

## Read alongside

DDIA doesn't cover authentication, so this chapter's reading comes from AlgoMaster, OWASP and the standards themselves.

**Core, this week:**

- **AlgoMaster** API Design: [Authentication vs Authorization](https://algomaster.io/learn/api-design/authentication-vs-authorization), [OAuth 2.0](https://algomaster.io/learn/api-design/oauth-2-0), [OpenID Connect and Identity](https://algomaster.io/learn/api-design/openid-connect-and-identity), [JWTs and Bearer Tokens](https://algomaster.io/learn/api-design/jwts-and-bearer-tokens) and [Authorization Models: RBAC, ABAC, and Resource-Level Authorization](https://algomaster.io/learn/api-design/authorization-models).
- **AlgoMaster** System Design: [Session vs Token Based Auth](https://algomaster.io/learn/system-design/session-vs-token-auth).
- **Free:** the OWASP [Password Storage](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html) and [Session Management](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html) cheat sheets.
- **Free:** Google's own [OpenID Connect guide](https://developers.google.com/identity/openid-connect/openid-connect), the flow from this chapter's diagram as Google documents it.

**Go deeper:**

- **AlgoMaster** API Design: [Access Tokens, Refresh Tokens, and Scopes](https://algomaster.io/learn/api-design/access-tokens-refresh-tokens-and-scopes), [Service-to-Service Authentication](https://algomaster.io/learn/api-design/service-to-service-authentication) and [Multi-Tenancy](https://algomaster.io/learn/api-design/multi-tenancy). Newsletter: [How to Securely Store Passwords in a Database](https://blog.algomaster.io/p/securely-storing-passwords-in-a-database).
- **AlgoMaster** System Design: [JWT](https://algomaster.io/learn/system-design/jwt) and [Password Management](https://algomaster.io/learn/system-design/password-management). API Design: [API Keys](https://algomaster.io/learn/api-design/api-keys), the other common way to identify a caller. SQL Interview: [Row-Level and Column-Level Security](https://algomaster.io/learn/sql-interview/row-level-column-level-security), access rules the database itself enforces, a second line behind your code's ownership checks.
- **Free:** Aaron Parecki's [OAuth 2.0 Simplified](https://www.oauth.com/), the clearest book-length guide to OAuth.
- **Free:** [RFC 7636](https://www.rfc-editor.org/rfc/rfc7636), which defines PKCE, and [RFC 9700](https://www.rfc-editor.org/rfc/rfc9700), the current best practice for OAuth security.
- **Free:** the [OWASP API Security Top 10 (2023)](https://api-security.owasp.org/editions/2023/en/0x11-t10), whose first entry, Broken Object Level Authorization, is the bug this chapter's ownership tests catch.
- **Jordan has no life** (YouTube): [Google Zanzibar](https://www.youtube.com/watch?v=D7DbBRUyTRU), a walk through the paper on Google's authorization system, the role checks of this chapter at Google's scale.

## Lab

This chapter's files are in your repo at `starters/ch06/`. From the repo root, copy them into the app and run the new migration:

```bash
cp -R starters/ch06/. notes-app/
cd notes-app
DATABASE_URL=postgres://localhost/notes_dev npm run migrate
npm test
```

The copy adds:

- the migration, `migrations/002_users_and_sessions.sql`
- three starters for you to finish: `passwords.mjs`, `auth.mjs` and `oidc.mjs`
- `google.mjs`, the Google sign-in routes, which are complete
- a new `server.mjs`, which replaces Chapter 5's and wires sign-in into the app
- `test/helpers.mjs`
- the new tests

It also replaces two kinds of file:

- `store-memory.mjs`, which now records each note's owner.
- The tests from Chapters 3 to 5. They now sign in through `fakeAuth()`, a stand-in that treats every request as one test user. That's how real codebases test features that aren't about sign-in.

At first, 6 of the 28 earlier tests fail too. The new memory store refuses calls that don't say whose notes they're about, and your app doesn't say yet; Step 3 fixes that. The 20 new tests fail until you finish the chapter. The tests are in `starters/ch06/test/`. Read them before you start: they're the exact specification.

### Step 1: hash passwords

`passwords.mjs`, the starter. Three tests cover it.

```js
import { scrypt, randomBytes, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const scryptAsync = promisify(scrypt);
// scrypt's cost settings. N matters most: doubling it doubles an attacker's work, and yours.
const N = 32768, R = 8, P = 1, KEY_BYTES = 64, MAXMEM = 64 * 1024 * 1024;

// Returns "scrypt$N$r$p$<salt>$<hash>", with salt and hash in base64.
// Use a fresh 16-byte random salt for every call.
export async function hashPassword(password) {
  throw new Error('not implemented');
}

// True when password matches the stored string. For anything malformed, return false; never throw.
// Compare the hashes with timingSafeEqual, so response time can't reveal how many bytes matched.
export async function verifyPassword(password, stored) {
  throw new Error('not implemented');
}
```

### Step 2: sign-up, login, sessions

`auth.mjs`, the starter. The helpers at the top are complete.

```js
import express from 'express';
import { createHash, randomBytes } from 'node:crypto';
import { hashPassword, verifyPassword } from './passwords.mjs';

const SESSION_SECONDS = 7 * 24 * 60 * 60;
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

export const sha256 = (value) => createHash('sha256').update(value).digest();

// "a=1; sid=xyz" -> { a: '1', sid: 'xyz' }
export function parseCookies(header = '') {
  const cookies = {};
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i <= 0) continue;
    try {
      cookies[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
    } catch {} // a malformed cookie, perhaps another app's on localhost: skip it
  }
  return cookies;
}

// The session cookie: unreadable by page scripts (HttpOnly), not sent on cross-site POSTs (SameSite=Lax).
export function sessionCookie(token, { secure, maxAgeSeconds }) {
  return [`sid=${token}`, 'HttpOnly', 'SameSite=Lax', 'Path=/', `Max-Age=${maxAgeSeconds}`, ...(secure ? ['Secure'] : [])].join('; ');
}

export function createAuth({ pool, secureCookies = true }) {
  const router = express.Router();

  // TODO: make a random 32-byte token (base64url), store ONLY sha256(token) in sessions with an
  // expiry SESSION_SECONDS from now, and add the cookie with res.append('Set-Cookie', ...).
  async function startSession(res, userId) {}

  // TODO: read the sid cookie, find an unexpired session for sha256(sid), and set
  // req.user = { id, email, role }. Otherwise answer 401 { error: { code: 'unauthenticated' } }.
  async function requireUser(req, res, next) {}

  // TODO: POST /auth/signup  { email, password } -> 201 user and a session; email is trimmed and
  //       lowercased; 400 for a bad email or a password outside 12-200 characters; 409 email_taken.
  // TODO: POST /auth/login   -> 200 user and a NEW session; 401 invalid_credentials, with the
  //       same body, for an unknown email and for a wrong password.
  // TODO: POST /auth/logout  -> delete the session, clear the cookie (Max-Age=0), 204.
  // TODO: GET  /auth/me      -> the signed-in user, or 401.
  // A user in a response is only { id, email, role }: never the password hash.

  return { router, requireUser, startSession };
}
```

### Step 3: notes belong to their owner

Change `app.mjs`:

- `createApp({ store, auth, log })` throws if `auth` is missing. That's secure by default: no app without sign-in.
- Mount `auth.router`, then protect every notes route with `app.use('/notes', auth.requireUser)`.
- Pass `{ ownerId: req.user.id }` to every store call. The one exception: for an admin, `GET /notes/:id` passes `{ allOwners: true }`, so admins can read any note.
- In the error handler, answer an error's own 4xx status (`err.status`) and `err.code`, as you did in Chapter 3's Break it. Sign-in failures rely on it.

Change `store-pg.mjs` to work like the new `store-memory.mjs`:

- Every method takes a scope, either `{ ownerId }` or `{ allOwners: true }`, and throws on anything else.
- `create` requires `ownerId`.
- Every returned note includes its `ownerId`.

### Step 4: configuration for sign-in

Add these settings to `loadConfig` in `config.mjs`, and include them in the object it returns:

```js
const publicUrl = env.PUBLIC_URL ?? `http://localhost:${port}`;
if (!/^https?:\/\/[^/]+$/.test(publicUrl)) problems.push('PUBLIC_URL must look like https://notes.example.com, with no path or trailing slash');
const secureCookies = env.SECURE_COOKIES !== 'false';
let google = null;
if (env.GOOGLE_CLIENT_ID || env.GOOGLE_CLIENT_SECRET) {
  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) problems.push('Set both GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET, or neither');
  google = { clientId: env.GOOGLE_CLIENT_ID, clientSecret: env.GOOGLE_CLIENT_SECRET, redirectUri: `${publicUrl}/auth/google/callback` };
}
// ...and return { port, databaseUrl, shutdownTimeoutMs, publicUrl, secureCookies, google }
```

### Step 5: the OpenID Connect client

`oidc.mjs`, the starter. Its six tests run against a fake identity provider that plays Google's part, so they need no network access and no Google account.

```js
import { createHash, randomBytes, createPublicKey, verify } from 'node:crypto';

// Errors here should carry status 400, so the app answers 400 instead of 500.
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
// Returns { sub, email, emailVerified }.
export async function handleCallback({ query, saved, tokenEndpoint, jwksUri, issuers, clientId, clientSecret, redirectUri }) {
  throw new Error('not implemented');
}

// A JWT is base64url(header).base64url(claims).base64url(signature). Check, in this order:
// the header's alg is RS256; its kid names a key in the provider's JWKS (fetch jwksUri);
// the RSA-SHA256 signature over "header.claims" verifies with that key;
// iss is one of issuers; aud includes clientId; exp (seconds) is in the future. Return the claims.
export async function verifyIdToken(token, { jwksUri, issuers, clientId, now = Date.now() }) {
  throw new Error('not implemented');
}
```

### Step 6: sign in from your UI

Your UI from Chapter 5 now gets 401s. Give it a sign-in screen:

- forms that POST JSON to `/auth/signup` and `/auth/login`
- a "Sign in with Google" link to `/auth/google`
- a sign-out button that POSTs to `/auth/logout`
- on any 401, show the sign-in screen

The browser sends the session cookie by itself, so your `fetch` calls don't change.

### Step 7: sign in with your real Google account

When all 48 tests pass:

1. Open the Google Cloud console in your personal project, then **APIs & Services**, then **Credentials**. Create an **OAuth client ID** of type **Web application**.
2. Add `http://localhost:8080/auth/google/callback` as an authorized redirect URI.
3. Start the app with `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` set, then open `http://localhost:8080/auth/google`.

Read `google.mjs` first. It's short, and it decides when a Google sign-in may join an existing account. If your browser drops the session cookie on plain `http://localhost`, set `SECURE_COOKIES=false` for local runs only.

<details><summary>Hint 1: the order of middleware</summary>

Mount `auth.router` before the notes routes, then `app.use('/notes', auth.requireUser)`. That covers `/notes` and every path under it. Leave `/health` and the static UI public.

</details>

<details><summary>Hint 2: one query for owned and unowned calls</summary>

`AND ($2::uuid IS NULL OR owner_id = $2)`, with `ownerId ?? null` as the parameter, applies the owner check only when there is an owner. For allOwners, pass null.

</details>

<details><summary>Hint 3: the same 401, and the same speed</summary>

When the email doesn't exist, still run `hashPassword` once before answering 401. Otherwise unknown emails answer much faster, and the timing reveals which emails have accounts. Sign-up's 409 still reveals them, though. Real products avoid that by answering sign-up the same way either way, and emailing the address instead.

</details>

<details><summary>Hint 4: checking an RS256 signature</summary>

`createPublicKey({ key: jwk, format: 'jwk' })` turns the provider's JSON key into a Node key. Then `verify('RSA-SHA256', Buffer.from(header + '.' + claims), key, Buffer.from(signature, 'base64url'))` returns true or false. Here header and claims are the token's first two base64url segments exactly as they appear in it, not the decoded JSON.

</details>

## Break it

1. **Store the raw token.** In `startSession` and `requireUser`, use `Buffer.from(token)` instead of `sha256(token)`. The test "passwords and session tokens are stored only as hashes" fails with `43 !== 32`, and the logout test fails with `200 !== 401`. Now play the attacker who stole a database backup:
   1. In `psql`, run `DELETE FROM sessions;`, then sign in again. Older rows hold hash bytes that aren't text.
   2. Run `SELECT convert_from(token_hash, 'UTF8') FROM sessions;`.
   3. Run `curl -H 'Cookie: sid=<that value>' localhost:8080/auth/me`.

   You're signed in as that user. Restore the hash.
2. **Opt out of the owner check.** In `GET /notes/:id`, pass `{ allOwners: true }` for everyone, as if every user were an admin. The ownership test fails with `200 !== 404`, because Bob can now read Ada's note. This one-line slip is the number one API vulnerability on OWASP's list, and the explicit opt-out is what makes it easy to spot in review.
3. **Drop `HttpOnly`.** Remove it from `sessionCookie`, sign in through your UI, and run `document.cookie` in the browser console. The session token is there for any script to read, including one an attacker injects (Chapter 7). Restore it.
4. **Skip the state check.** Delete the state comparison in `handleCallback`, and the wrong-state test fails with `Missing expected rejection.` Now ask whether a real attacker would win. Their code was issued against *their* PKCE challenge and nonce, so your token exchange or nonce check would still refuse it. The standard (RFC 9700) accepts PKCE as protection against this attack. `state` is a second layer: remove one layer and the others still hold. Restore the check anyway.

## Check

**1. Why use a slow hash for passwords, but a fast SHA-256 for session tokens?**

<details><summary>Answer</summary>

Passwords have little randomness, so attackers guess common ones, and each guess must cost real time. A session token is 256 random bits, so guessing it is hopeless. Hashing a token only has to stop a stolen table from being used directly, and a fast hash does that.

</details>

**2. What does each of `HttpOnly`, `Secure` and `SameSite=Lax` protect against?**

<details><summary>Answer</summary>

`HttpOnly` stops page scripts from reading the cookie, so XSS can't steal it. `Secure` keeps it off unencrypted connections. `SameSite=Lax` stops browsers from sending it with POSTs that start on other sites, which blocks most CSRF.

</details>

**3. Why answer 404 rather than 403 for another user's note?**

<details><summary>Answer</summary>

A 403 confirms the note exists, which tells an attacker their guessed id was real. A 404 reveals nothing, and from the caller's point of view the note doesn't exist.

</details>

**4. In Sign in with Google, what does `state` stop, and what does PKCE stop?**

<details><summary>Answer</summary>

`state` ties the callback to a sign-in that this browser started, which stops login CSRF. PKCE ties the one-time code to the verifier in an HttpOnly cookie of the browser that started the sign-in. So a code stolen from one browser can't be redeemed through another. In this app, PKCE and the nonce would also stop login CSRF without state, which makes state a second layer.

</details>

**5. When would you choose a JWT over a server session?**

<details><summary>Answer</summary>

When the token must be checked by services that can't reach your session store, such as another team's service or another region. Keep such tokens short-lived, in minutes, because revoking one early is hard. A browser app calling its own backend should use a session.

</details>

## Hard problems

**1. Upgrade hashes as people sign in.** OWASP asks for scrypt with N of at least 2^17, and the lab uses 2^15. Raise N, and raise MAXMEM to 256 MiB with it, because N = 2^17 with r = 8 needs just over 128 MiB, or scrypt refuses the settings. Then make login rehash and save any older hash after a successful password check, which is the only moment you have the password. Done when old hashes still verify, and a test that seeds an old hash and logs in sees the stored N change.

**2. Throttle guessing.** After 5 failed logins for one email within 15 minutes, answer 429 with a `Retry-After` header. Don't let an attacker lock the real owner out forever: key the limit on email and IP address, and back off exponentially. Done when tests show the 429, the header, and a successful login once the window has passed. Rate limiting in general is Chapter 27.

**3. Sign out everywhere.** Add `GET /auth/sessions`, listing each session's start time and browser and marking the current one. Add `DELETE /auth/sessions`, which ends every session except the current one. It's the same idea as the device list in your Google Account. Done when a test signs in from two browsers, ends the other session from the first, and the second then gets 401.

**4. A token for another service.** Build a tiny stats service, a second Express app, that accepts only short-lived RS256 JWTs issued by the notes app. Tokens last 5 minutes, and the stats service checks them with a public key from a JWKS endpoint you add to the notes app. In your write-up, explain how you'd revoke a token early, and what that costs. Done when the stats service accepts a fresh token from the notes app, and refuses an expired token, a tampered one and one signed with another key, each with `401`.

**5. Price a leak.** An attacker steals your users table: 1 million users, hashed with scrypt at 50 ms per guess on one CPU core. How long does it take to try the 10,000 most common passwords against every user? How long if you'd used salted SHA-256, at about 10 billion guesses a second on one GPU? What if the SHA-256 hashes had no salt?

<details><summary>Answer</summary>

That's 10^6 users × 10^4 guesses = 10^10 guesses. With scrypt it takes 10^10 × 0.05 s = 5 × 10^8 core-seconds, about 16 years on one core. Even a thousand cores need about six days. Salted SHA-256 takes about one second. Unsalted SHA-256 is effectively instant: hash the 10,000 guesses once, then look every row up in that list. These rates are approximate, but the gap between them is the point.

</details>

## Write-up

In `notes/ch06.md`, explain to a frontend colleague everything that happens between clicking "Sign in with Google" and receiving the session cookie. Name each check, and the attack it stops.

## At work

Take the request you traced in Chapter 1, and answer four questions about it:

1. Who is the caller: an end user, or another service?
2. How does the backend learn that identity?
3. Where exactly is the check that this caller may touch this object?
4. What does the backend return when that check fails?

Look for one weak spot: a check that relies on the UI hiding something, or a 403 that confirms an object exists. Report any weak spot through your team's usual channel, not in your notes, and ask your backend contact about it. In `notes/work-log.md`, log only the kind of task and who saw it, by role, with no system names or details of the gap.
