# 6 · Authentication and authorization

Your notes app gets users: you'll store passwords so that a stolen database doesn't reveal them, and keep people signed in with sessions. Then you'll add Sign in with Google, and make sure each person can touch only their own notes.

## Who are you, and what may you do?

**Authentication** proves who is calling. **Authorization** decides what that caller may do. Bugs in the second are far more common. In the list of the top API security risks from OWASP (the Open Worldwide Application Security Project, a nonprofit that publishes free security guides), number one is a user reading or changing someone else's object just by changing an id in the URL.

You've hidden a button from users who shouldn't press it. That's user experience, not security. Anyone can send the request the button would have sent, so the server must check every request itself.

## Storing passwords

Never store a password, only a **slow, salted hash** of it. A hash function turns any input into a short value of fixed size, and nobody can run it backwards. The same input always gives the same hash, so at login the server hashes what you typed and compares the result with the stored one. *Slow* and *salted* do different jobs.

- **Slow.** A single GPU computes billions of SHA-256 hashes per second. Steal a table of SHA-256 password hashes and you can try every common password against every row in minutes. Password hashing functions such as scrypt, bcrypt and Argon2 are deliberately expensive in time and memory, so each guess costs the attacker the same delay your login does.
- **Salted.** A random value, different for every user, is mixed in before hashing. Two people with the same password get different hashes, so one guess can't be tested against the whole table at once. The salt isn't a secret: it's stored next to the hash, so a login can hash the typed password with the same salt.

Node has scrypt built in, so this chapter needs no new library. OWASP's Password Storage Cheat Sheet recommends Argon2id first, with scrypt as an alternative, and gives minimum cost settings: Argon2id with 19 MiB of memory, 2 iterations and 1 degree of parallelism, or scrypt with N = 2^17, r = 8 and p = 1. The lab uses N = 2^15 so the tests stay fast, and Hard problem 1 raises it. N is the cost: doubling it doubles both the time and the memory. The block size, r, scales the memory too, and p is how many separate copies of the work to do. scrypt needs about 128 × N × r bytes of memory: 128 MiB at OWASP's setting, and 32 MiB plus a little overhead at the lab's. That overhead is enough to pass Node's default limit of 32 MiB, so the starter sets `MAXMEM`. An ordinary comparison stops at the first byte that differs, so it runs slightly longer the more of a guess is right. When you compare hashes, use a constant-time comparison, which always checks every byte, so response timing can't reveal how much of a guess was right.

## Sessions: how the server remembers you

HTTP forgets you between requests. After a successful login, the server creates a random session token, stores it, and sends it in a cookie. The browser sends that cookie with every later request, and the server looks it up.

| Cookie setting | What it stops |
| --- | --- |
| `HttpOnly` | Page scripts can't read the cookie, so an XSS (cross-site scripting) bug, an attacker's script running in your page, can't steal it |
| `Secure` | The cookie is never sent over plain HTTP |
| `SameSite=Lax` | The cookie isn't sent on POSTs from other sites, which blocks most CSRF (cross-site request forgery), another site making your browser send a request with your cookie (Chapter 7) |
| `Max-Age` | Sessions end on their own, here after 7 days. Only a browser obeys it, and a thief with a copy won't, so the server also stores each session's expiry and checks it |

In production, name the cookie `__Host-sid`. A browser accepts that prefix only with `Secure`, `Path=/` and no `Domain`, so a compromised sibling subdomain can't plant one. The lab keeps `sid`, because it must also work over plain `http://localhost`.

Three more habits matter:

- **Store a hash of the token, not the token.** Then a leaked copy of the sessions table can't be used to sign in. A fast hash such as SHA-256 is fine here, unlike for passwords: a random 256-bit token has nothing to guess.
- **Issue a new token at every login.** Otherwise an attacker who planted a token in your browser before you signed in would share your session. This is called session fixation.
- **Delete the session on logout.** Clearing the cookie isn't enough, because a stolen copy would keep working.

## Sessions or JWTs?

A JWT (JSON Web Token) is a signed blob that carries its own claims, statements such as the user's id and the token's expiry, so the server needn't look anything up. It has three parts joined by dots: a header, the claims as JSON, and the signature. Each is written in base64url, which is base64 with `-` and `_` in place of `+` and `/` and without the `=` padding, so it's safe in URLs and cookies. The signature proves who issued the token and that nobody has changed it since. It hides nothing, though: anyone who holds a JWT can decode its claims, so never put a secret in one.

|  | Session in a cookie | Signed token (JWT) |
| --- | --- | --- |
| Where the state lives | Your database | Inside the token |
| Revoking it now | Delete the row | Hard: it stays valid until it expires, unless you keep a block list, which brings the lookup back |
| Cost per request | One lookup, easy to cache | A signature check, no lookup |
| Best fit | A browser talking to its own backend | Service-to-service calls and short-lived access tokens, which the next section explains |

The picture plays out the row about revoking. A thief copied your token, you signed out, and now the thief sends the copy. The session refuses it, and the JWT lets it in. Press **Back** to go through the events that led there.

![Signing out kills every copy of a session token, but only your own copy of a JWT](../images/ch06-session-or-jwt.png)

*[Click here to play with this interaction](../assets/ch06-session-or-jwt/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#9f6eef19-7fc6).*

For a browser app and its own backend, use server sessions in `HttpOnly` cookies. Reach for JWTs when a token must be checked by services that can't share your session store.

## Sign in with Google: OAuth 2.0 and OpenID Connect

**OAuth 2.0** lets an app act on your data at another service, such as reading your calendar. You agree to a list of permissions, called scopes, and the app gets an access token, a string it sends with each call to that service. **OpenID Connect (OIDC)** builds on it to also tell the app *who you are*, with a signed **ID token**, which is a JWT. "Sign in with Google" is OIDC, and this app asks for two scopes, `openid` and `email`.

You register your app with Google once. You get a client id, which is public, and a client secret, which works as the app's own password. You also list a callback URL, here `/auth/google/callback`, and Google refuses to send people back to any address you didn't list. Then every sign-in runs like this:

1. Your server redirects the browser to Google, where you sign in and agree.
2. Google redirects the browser to the callback URL, with a one-time code in the query string.
3. Your server sends that code and its client secret straight to Google, and gets the ID token back. This is the token exchange.

The redirect carries a code, not the token itself, because a URL can leak through the browser's history or a log. A code works once, expires within minutes, and can't be exchanged without the client secret.

Your server makes three random values and keeps them in a short-lived HttpOnly cookie. Two of them, `state` and `nonce`, go to Google with the redirect; the third stays secret. `state` comes back unchanged on the redirect, so the server knows the callback belongs to a sign-in this browser started. Google copies the `nonce`, a number used once, into the ID token, so the token belongs to this sign-in and no other. PKCE (Proof Key for Code Exchange) keeps a secret, the code verifier: the redirect carries only its SHA-256 hash, the code challenge, and the token exchange must send the verifier itself, which Google hashes and compares. Google signs each ID token with a private key that only it holds, as a server does in Chapter 2's TLS handshake. It publishes the matching public keys as a JWKS (JSON Web Key Set), a JSON list in which each key has an id. The token's header names the key that signed it (`kid`) and the algorithm, RS256: a SHA-256 hash signed with RSA, a widely used public-key algorithm. This whole flow is called the authorization code flow with PKCE.

The picture below draws all nine steps of it. Press **Next**, and watch the verifier: until step 5, only the browser's cookie holds it, and Google first sees it at step 6.

![Three checks guard one sign-in, and Google makes one of them](../images/ch06-sign-in-with-google.png)

*[Click here to play with this interaction](../assets/ch06-sign-in-with-google/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#9f6eef19-7fc6).*

Each check stops a specific attack:

| Check | The attack it stops |
| --- | --- |
| `state` must match | Login CSRF: an attacker makes your browser finish a sign-in they started with their own account. You'd be signed in as them without noticing, and your next notes would land where they can read them. Here PKCE and the nonce also block it, so state is a second layer |
| PKCE: the code verifier must match the challenge | A code stolen from one browser and replayed through another's callback. The verifier lives in an HttpOnly cookie of the browser that started the sign-in |
| The signature must verify with Google's published keys | A forged ID token. Here the token comes straight from Google over HTTPS, so this is a second layer. A token that reached you any other way, such as from a browser or a phone app, must be verified |
| `aud` must be your client id | A token that Google issued to a different app |
| `nonce` must match | An old ID token replayed into a new sign-in |

The ID token's claims have short, standard names. `iss` is the issuer, who made the token, and `aud` the audience, the app it was made for. `sub` is the subject, the user's permanent id, and `exp` is the expiry, in seconds since 1970, where `Date.now()` counts milliseconds. The lab checks `iss` and `exp` too.

Find users by Google's permanent id (`sub`), not by email, and link to an existing account only when Google says the email is verified. Even then, Google vouches only for addresses it hosts: `@gmail.com`, and Google Workspace domains, whose tokens carry an `hd` claim. It checked any other address once, when the Google account was made, and the address may belong to someone else by now. For those, `google.mjs` refuses to join an existing account, and the user signs in with the password. Also beware an account someone created earlier with a password and *your* email: password sign-up never proved they own it. If Google sign-in simply joined that account, whoever registered first could read the real owner's notes forever. This is called account pre-hijacking. `google.mjs` prevents it: when the real owner signs in with Google, that account's password stops working and its sessions end. A login that's still checking the old password at that moment mustn't slip through, so `startSession` adds a session only while the password it checked is still the account's.

All of that is one path of questions. Follow it down to the account that already exists: joining it always costs the old password.

![A Google sign-in joins an existing account only at the end of this path](../images/ch06-linking.png)

## Authorization: check every object, on the server

Put the owner in the query itself: `WHERE id = $1 AND owner_id = $2`. Better still, make the store refuse any call that doesn't say whose notes it's about: `{ ownerId }`, or an explicit `{ allOwners: true }` for admin reads. Then forgetting the owner fails loudly instead of leaking data, and every deliberate opt-out is easy to spot in code review.

Answer **404, not 403**, for someone else's note. A 403 confirms the note exists, which tells an attacker their guessed id was valid.

**Roles** grant broader powers to some users, which is called role-based access control (RBAC). Here an admin can read any note but still can't change one. Grant each role the least it needs.

At Google you'll rarely write sign-in code, because identity comes from shared infrastructure. Authorization bugs, though, can live in any service: every handler must still check that this caller may touch this object.

## Sign in with Google, step by step

Go through the picture above once more, now for what the browser never sees. It carries the one-time code (step 4), but not the ID token. Your server trades the code for the ID token directly with Google (steps 6 and 7), proving it holds the PKCE verifier that matches step 2's challenge.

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
- **Jordan has no life** (YouTube): [Google Zanzibar](https://www.youtube.com/watch?v=D7DbBRUyTRU), a walk through the paper on Google's authorization system, the per-object checks of this chapter at Google's scale.

## Lab

This chapter's files are in your repo at `starters/ch06/`. From the repo root, copy them into the app and run the new migration:

```bash
cp -R starters/ch06/. notes-app/
cd notes-app
DATABASE_URL=postgres://localhost/notes_dev npm run migrate
npm test
```

The migration prints `applied 002_users_and_sessions.sql`. It gives notes an owner, but the notes you already have get none, so your list will be empty once you sign in.

The copy adds:

- the migration, `migrations/002_users_and_sessions.sql`
- three starters for you to finish: `passwords.mjs`, `auth.mjs` and `oidc.mjs`
- `google.mjs`, the Google sign-in routes, which are complete
- a new `server.mjs`, which replaces Chapter 5's and wires sign-in into the app (ignore its `allowedOrigins` until Chapter 7)
- `test/helpers.mjs`
- the new tests

It also replaces two kinds of file:

- `store-memory.mjs`, which now records each note's owner.
- The tests from Chapters 3 to 5. They now sign in through `fakeAuth()`, a stand-in that treats every request as one test user. That's how real codebases test features that aren't about sign-in.

At first, 6 of the 28 earlier tests fail too. The new memory store refuses calls that don't say whose notes they're about, and your app doesn't say yet; Step 3 fixes that. The 20 new tests fail until you finish the chapter. The tests are in `starters/ch06/test/`. Read them before you start: they're the exact specification.

### Step 1: hash passwords

`passwords.mjs`, the starter. Three tests cover it: two pass when this file is done, and the third, which looks at what the database stores, also needs a working sign-up.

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

Read the migration first. `users` holds one row per account, and `sessions` one row per signed-in browser, keyed by the token's hash. That column is `bytea`, Postgres's type for raw bytes, which node-postgres reads and writes as a `Buffer`.

`auth.mjs`, the starter. The helpers at the top are complete. `express.Router()` makes a small app that only holds routes, and `app.use(router)` adds them all to the real one.

```js
import express from 'express';
import { createHash, randomBytes } from 'node:crypto';
import { hashPassword, verifyPassword } from './passwords.mjs';

const SESSION_SECONDS = 7 * 24 * 60 * 60;
// At most 254 characters, checked first: without the limit, a crafted 100 KB email keeps this regex busy for many seconds.
const EMAIL = /^(?=.{1,254}$)[^@\s\0]+@[^@\s\0]+\.[^@\s\0]+$/;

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
  // Sign-up and login pass the password hash they just checked. Then add the row only if that is still
  // the user's password_hash, in the same statement:
  //   INSERT INTO sessions (...) SELECT ... FROM users WHERE id = $2 AND password_hash = $4 FOR KEY SHARE
  // because google.mjs may have switched the password off while scrypt ran, and FOR KEY SHARE waits for
  // it to finish. google.mjs itself passes no hash. Return whether a session started.
  async function startSession(res, userId, passwordHash = null) {}

  // TODO: read the sid cookie, find an unexpired session for sha256(sid), and set
  // req.user = { id, email, role }. Otherwise answer 401 { error: { code: 'unauthenticated' } }.
  async function requireUser(req, res, next) {}

  // TODO: POST /auth/signup  { email, password } -> 201 user and a session; email is trimmed and
  //       lowercased; 400 for a bad email (see EMAIL) or a password outside 12-200 characters;
  //       409 email_taken.
  // TODO: POST /auth/login   -> 200 user and a NEW session; 401 invalid_credentials, with the
  //       same body, for an unknown email, for a wrong password, and when no session started.
  // TODO: POST /auth/logout  -> delete the session, clear the cookie (Max-Age=0), 204.
  // TODO: GET  /auth/me      -> the signed-in user, or 401.
  // A user in a response is only { id, email, role }: never the password hash.

  return { router, requireUser, startSession };
}
```

The app doesn't have these routes until Step 3 mounts them, so even a finished `auth.mjs` fails its tests with `404 !== 201`. To test as you go, do Step 3's first two bullets now and run `node --test test/ch06.test.mjs`: 11 of its 14 tests can pass before the rest of Step 3.

### Step 3: notes belong to their owner

Change `app.mjs`:

- `createApp({ store, auth, log })` throws if `auth` is missing. That's secure by default: no app without sign-in.
- Mount `auth.router`, then protect every notes route with `app.use('/notes', auth.requireUser)`.
- Pass `{ ownerId: req.user.id }` to every store call. The one exception: for an admin, `GET /notes/:id` passes `{ allOwners: true }`, so admins can read any note. No route makes an admin. To try it, run `UPDATE users SET role = 'admin' WHERE email = 'you@example.com';` in `psql notes_dev`.
- In the error handler, answer an error's own 4xx status (`err.status`) and `err.code`, as you did in Chapter 3's Break it. Sign-in failures rely on it.

Change `store-pg.mjs` to work like the new `store-memory.mjs`:

- Every method takes a scope, which says whose notes the call is about: either `{ ownerId }` or `{ allOwners: true }`. It throws on anything else. OAuth's scopes are something else.
- `create` requires `ownerId`.
- Every returned note includes its `ownerId`.

Now 42 of the 48 tests pass. The last six are Step 5's.

### Step 4: configuration for sign-in

Add these settings to `loadConfig` in `config.mjs`, and include them in the object it returns. `problems` is the list of messages your Chapter 5 code throws as one error, and `port` the number it read: use your own names. `PUBLIC_URL` is the address people open your app at, which the callback URL is built from, so set it when you deploy:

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

`oidc.mjs`, the starter. An identity provider, "the provider" in its comments, is a service that signs people in for other apps. The six tests run against a fake one that plays Google's part, so they need no network access and no Google account.

```js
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

1. Open the Google Cloud console in your personal project and go to **Google Auth Platform**. The first time, choose **Get started** and register the app: a name, your email address, and **External** as the audience. You needn't add test users, because the app asks only who you are.
2. Under **Clients**, create a client of type **Web application**, with `http://localhost:8080/auth/google/callback` as an authorized redirect URI. Copy the client secret now, because Google shows it only once.
3. Start the app without Chapter 5's `PORT=3000`, so that it listens on 8080 as the redirect URI says. Paste the client id after the first `read` and the secret after the second, each followed by Enter; the secret doesn't show:

   ```bash
   read -r GOOGLE_CLIENT_ID
   read -rs GOOGLE_CLIENT_SECRET
   export GOOGLE_CLIENT_ID GOOGLE_CLIENT_SECRET
   DATABASE_URL=postgres://localhost/notes_dev npm start
   ```
4. Open `http://localhost:8080/auth/google` and sign in: you land back on your app, signed in. If Google says `redirect_uri_mismatch`, the app's port or path isn't the one you registered.

Read `google.mjs` first. It's short, and it decides when a Google sign-in may join an existing account. If your browser drops the session cookie on plain `http://localhost`, set `SECURE_COOKIES=false` for local runs only.

<details><summary>Hint 1: the order of middleware</summary>

Mount `auth.router` before the notes routes, then `app.use('/notes', auth.requireUser)`. That covers `/notes` and every path under it. Leave `/health` and the static UI public.

</details>

<details><summary>Hint 2: one query for owned and unowned calls</summary>

`AND ($2::uuid IS NULL OR owner_id = $2)`, with `ownerId ?? null` as the parameter, applies the owner check only when there is an owner. `::uuid` tells Postgres the parameter's type. It can't guess one from `IS NULL`, and without the cast it refuses the query with `could not determine data type of parameter`. For allOwners, pass null.

</details>

<details><summary>Hint 3: the same 401, and the same speed</summary>

When the email doesn't exist, still run `hashPassword` once before answering 401. Otherwise unknown emails answer much faster, and the timing reveals which emails have accounts. Sign-up's 409 still reveals them, though. Real products avoid that by answering sign-up the same way either way, and emailing the address instead.

</details>

<details><summary>Hint 4: checking an RS256 signature</summary>

`createPublicKey({ key: jwk, format: 'jwk' })` turns the provider's JSON key into a Node key. Then `verify('RSA-SHA256', Buffer.from(header + '.' + claims), key, Buffer.from(signature, 'base64url'))` returns true or false. Here header and claims are the token's first two base64url segments exactly as they appear in it, not the decoded JSON.

</details>

## Break it

1. **Store the raw token.** In `startSession` and `requireUser`, use `Buffer.from(token)` instead of `sha256(token)`. The test "passwords and session tokens are stored only as hashes" fails with `43 !== 32`, the token's 43 base64url characters instead of the hash's 32 bytes, and the two tests that log out fail with `200 !== 401`. Now play the attacker who stole a database backup:
   1. In `psql notes_dev`, run `DELETE FROM sessions;`, then sign in again. Older rows hold hash bytes that aren't text.
   2. Run `SELECT convert_from(token_hash, 'UTF8') FROM sessions;`, which turns the stored bytes back into text.
   3. Run `curl -H 'Cookie: sid=<that value>' localhost:8080/auth/me`.

   You're signed in as that user. Restore the hash.
2. **Opt out of the owner check.** In `GET /notes/:id`, pass `{ allOwners: true }` for everyone, as if every user were an admin. The ownership test fails with `200 !== 404`, because Bob can now read Ada's note. This one-line slip is the number one API vulnerability on OWASP's list, and the explicit opt-out is what makes it easy to spot in review.
3. **Drop `HttpOnly`.** Remove it from `sessionCookie`, sign in through your UI, and run `document.cookie` in the browser console. The session token is there for any script to read, including one an attacker injects (Chapter 7). The sign-up test fails too, because it checks the cookie's settings. Restore it.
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

**1. Upgrade hashes as people sign in.** OWASP asks for scrypt with N of at least 2^17, and the lab uses 2^15. Raise N, and raise MAXMEM to 256 MiB with it, because N = 2^17 with r = 8 needs just over 128 MiB, or scrypt refuses the settings. Each hash then holds 128 MiB, and Node runs up to four at once, so a 512 MiB container, Cloud Run's default, can run out of memory: give it 1 GiB. OWASP also lists N = 2^15 with p = 3 as similar protection, for 32 MiB and three times the work. Then make login rehash and save any older hash after a successful password check, which is the only moment you have the password. Done when old hashes still verify, and a test that seeds an old hash and logs in sees the stored N change.

**2. Throttle guessing.** After 5 failed logins for one email within 15 minutes, answer 429 with a `Retry-After` header. Don't let an attacker lock the real owner out forever: key the limit on email and IP address, and back off exponentially, which means doubling the wait after each further failure. Done when tests show the 429, the header, and a successful login once the window has passed. Rate limiting in general is Chapter 27.

**3. Sign out everywhere.** Add `GET /auth/sessions`, listing each session's start time and browser and marking the current one. Add `DELETE /auth/sessions`, which ends every session except the current one. It's the same idea as the device list in your Google Account. Nothing removes expired rows yet, so delete them here too. Done when a test signs in from two browsers, ends the other session from the first, and the second then gets 401.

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
