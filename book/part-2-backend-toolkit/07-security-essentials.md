# 7 · Security essentials

You'll attack your own app the way a real attacker would: cross-site request forgery, cross-site scripting and server-side request forgery. Then you'll close each hole, and add the headers that stop whole classes of attack.

## Think like an attacker

An attacker controls every byte of every request they send: headers, cookies, body, order and rate. They can also make *your users' browsers* send requests, with your users' cookies attached. Every defense in this chapter follows from those two facts.

OWASP publishes the best-known list of web risks. In its 2025 edition, broken access control is number one again. That category covers the ownership bug Chapter 6 taught you to prevent, and two of this chapter's attacks, CSRF and SSRF. XSS and SQL injection sit under A05, Injection, and your dependencies under A03, Software Supply Chain Failures.

## Injection: never mix data into code

Injection happens whenever input becomes part of something that gets *interpreted*: SQL, a shell command or HTML. Chapter 4 showed SQL injection. The fix is always the same idea: keep data separate from code. Parameters carry only values, though. A table or column name, or a sort direction such as `?sort=title&dir=desc`, can't be a parameter, so map each allowed input to a fixed piece of SQL and refuse anything else.

| Interpreter | Dangerous | Safe |
| --- | --- | --- |
| SQL | Building the query with string concatenation | Parameters (`$1`, `$2`) |
| Shell | `exec('convert ' + filename)` | `execFile(program, [arg1, arg2])`, with no shell involved |
| HTML | `element.innerHTML = input` | `element.textContent = input`, or a framework that escapes for you |

## Cross-site scripting (XSS)

XSS is injection into HTML: an attacker's text runs as script in another user's page. Suppose someone saves a note titled `<img src=x onerror="alert(1)">`, and your UI renders titles with `innerHTML`. Every viewer runs the attacker's code, in your origin, with your users' permissions.

There are three layers of defense:

1. **Escape output for its context.** React escapes text by default; `dangerouslySetInnerHTML` is the deliberate exception.
2. **A Content Security Policy (CSP).** This response header tells the browser which scripts may run. With `script-src 'self'`, inline scripts and `onerror=` handlers don't run, even if an escaping bug lets them into the page.
3. **`HttpOnly` cookies.** Even successful XSS can't read the session token, which limits the damage.

## Cross-site request forgery (CSRF)

Browsers attach cookies automatically. A page on `evil.example` can submit a hidden form to your API, and the victim's browser sends it *with the victim's session cookie*. Your server sees a valid, signed-in request. The classic defense, which Google's frameworks use, is a CSRF token, also called an XSRF token. The server gives the page a random value tied to the session, and every state-changing request must send it back in a header or form field. Another site can make the browser send your cookie, but it can't read your page, so it can't send the token.

This app stacks up three lighter defenses instead:

- **`SameSite=Lax` cookies** (Chapter 6) aren't sent on cross-site POSTs.
- **Check `Origin`** on every state-changing request, and refuse origins that aren't yours. This matters because "same-site" is wider than "same-origin": `evil.notes.example` counts as the same *site* as `notes.example`, so `SameSite` alone won't stop an attack from a compromised sibling subdomain. Browsers also send `Sec-Fetch-Site` with each request: `same-origin`, `same-site`, `cross-site`, or `none` when the user typed the URL. Page scripts can't set it, and curl and server-to-server calls don't send it.
- **Accept only JSON bodies.** An HTML form can't send `application/json`, and a script that tries must first pass a CORS check. A cross-site `fetch` that sets `Content-Type: application/json` makes the browser send an `OPTIONS` request first, the preflight, and send the real request only if your server answers with an `Access-Control-Allow-Origin` header that names that site, which yours never does.

## Server-side request forgery (SSRF)

Any feature that fetches a URL for the user is a door into your network. That includes importing a page, link previews and webhooks. The attacker supplies an address that only your server can reach:

- `http://localhost:9000/admin`, an internal admin port
- `http://10.0.0.5/`, another internal service
- `http://169.254.169.254/`, the cloud metadata server, which can hand out the machine's credentials

In 2019, an attacker used SSRF against a cloud metadata service in a breach of Capital One that exposed data on over 100 million people. The defenses:

1. Allow only `http` and `https`.
2. **Resolve the hostname yourself**, and refuse if *any* address is private, loopback or link-local. Checking the name alone isn't enough: anyone can point a DNS name at `127.0.0.1`. The ranges to refuse are wider than they look. Refuse loopback (127.0.0.0/8 and ::1), private networks (10/8, 172.16/12, 192.168/16 and fc00::/7) and link-local addresses (169.254/16, home of the cloud metadata server, and fe80::/10). Also refuse carrier-grade NAT (100.64/10, addresses inside a provider's network), the unspecified addresses 0.0.0.0 and ::, which reach this machine, and multicast and reserved ranges. An IPv4 address written as IPv6 (::ffff:0:0/96) needs its IPv4 part checked the same way.
3. Don't follow redirects blindly. Each hop needs the same check.
4. Set a timeout and a size limit.
5. Beware **DNS rebinding**: a name that resolves to a public address when you check it, and a private one a moment later when you fetch. The real fix is to connect to the exact IP address you checked. That's Hard problem 1.

## Security headers

| Header | What it does |
| --- | --- |
| `Content-Security-Policy` | Limits where scripts, styles and frames may come from. `frame-ancestors 'none'` also stops other sites from framing your pages (clickjacking: another site loads yours in an invisible frame over its own button, so a click meant for it lands on yours). |
| `X-Content-Type-Options: nosniff` | Stops browsers from guessing a file's type, so an uploaded "image" can't run as script |
| `Referrer-Policy` | Keeps full URLs, which may hold ids or tokens, out of other sites' logs |
| `Strict-Transport-Security` | Tells browsers to use HTTPS only for this site, from now on |

## Your dependencies are your code too

Most of the code you ship comes from npm. Commit the lockfile so every install gets the same versions. Run `npm audit` in CI, and treat a new dependency the way you'd treat a new teammate's code: read what it does and what it can reach.

At Google, frameworks escape templates and set many of these headers for you. Learn what they do, so you notice when code opts out of them.

## Read alongside

DDIA doesn't cover web security, so this chapter's reading comes from AlgoMaster, OWASP and hands-on labs.

**Core, this week:**

- **AlgoMaster** API Design: [OWASP API Security Top 10 Walkthrough](https://algomaster.io/learn/api-design/owasp-api-security-top-10-walkthrough), [Input Handling](https://algomaster.io/learn/api-design/input-handling), [Transport and Browser Security: CORS and CSRF](https://algomaster.io/learn/api-design/transport-and-browser-security-cors-and-csrf) and [Data Protection](https://algomaster.io/learn/api-design/data-protection).
- **AlgoMaster** SQL Interview: [SQL Injection and Safe Query Construction](https://algomaster.io/learn/sql-interview/sql-injection-safe-queries), the injection section seen from the database.
- **Free:** the [OWASP Top 10:2025](https://top10.owasp.org/2025/), and OWASP's cheat sheets on preventing [CSRF](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html), [SSRF](https://cheatsheetseries.owasp.org/cheatsheets/Server_Side_Request_Forgery_Prevention_Cheat_Sheet.html) and [XSS](https://cheatsheetseries.owasp.org/cheatsheets/Cross_Site_Scripting_Prevention_Cheat_Sheet.html).
- **Free:** PortSwigger's [Web Security Academy](https://portswigger.net/web-security), with free interactive labs for every attack in this chapter.

**Go deeper:**

- **AlgoMaster** Computer Networks: [Common Attacks: MITM, Replay, and Downgrade](https://algomaster.io/learn/computer-networks/mitm-replay-downgrade) and [Zero Trust Networking](https://algomaster.io/learn/computer-networks/zero-trust). API Design: [Abuse Prevention](https://algomaster.io/learn/api-design/abuse-prevention).
- **AlgoMaster** SQL Interview: [Users, Roles, and Privileges](https://algomaster.io/learn/sql-interview/users-roles-privileges): give the app's database user only the rights it needs, so a successful injection can do less.
- **Free:** web.dev's [strict CSP guide](https://web.dev/articles/strict-csp), by a Google security engineer, and MDN's [Using HTTP cookies](https://developer.mozilla.org/en-US/docs/Web/HTTP/Cookies).
- **Free:** Google's [BeyondCorp paper](https://research.google/pubs/beyondcorp-a-new-approach-to-enterprise-security/), the origin of zero-trust access inside Google.
- **Free:** Node's [`net.BlockList` docs](https://nodejs.org/api/net.html#class-netblocklist). Read them before Break it 2.

## Lab

This chapter's files are in your repo at `starters/ch07/`: the starter `security.mjs` and `test/ch07.test.mjs`. From the repo root:

```bash
cp -R starters/ch07/. notes-app/
cd notes-app
npm test
```

Six of the seven new tests fail. The one that passes checks that your own site, and tools that send no `Origin`, can still make changes: protection that blocks real users is a bug too. The tests need no database, because they use the memory store and `fakeAuth()`.

### Step 1: the defenses

`security.mjs`, the starter:

```js
import dns from 'node:dns/promises';
import net from 'node:net';

// TODO: middleware that sets, on every response:
//   Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:;
//                            object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'
//   X-Content-Type-Options: nosniff
//   Referrer-Policy: strict-origin-when-cross-origin
//   Strict-Transport-Security: max-age=31536000; includeSubDomains
export function securityHeaders() {
  return (req, res, next) => next();
}

// TODO: for POST, PUT, PATCH and DELETE only:
//   - an Origin header that isn't in allowedOrigins -> 403 forbidden_origin
//   - no Origin, but Sec-Fetch-Site: cross-site      -> 403 forbidden_origin
//   - a body that isn't application/json             -> 415 unsupported_media_type
export function csrfGuard({ allowedOrigins = [] } = {}) {
  return (req, res, next) => next();
}

// TODO: true for loopback, private, link-local (cloud metadata lives at 169.254.169.254),
// carrier-grade NAT, unspecified, multicast and reserved ranges, in IPv4 and IPv6,
// for IPv4 addresses written as IPv6 (::ffff:127.0.0.1), and for anything that isn't an IP.
// net.BlockList helps, but read its docs closely: Chapter 7's Break it shows a trap.
export function isPrivateAddress(ip) {
  return false;
}

// TODO: allow only http and https URLs without credentials. Resolve the host with lookup
// (all addresses) and refuse if ANY of them is private. Errors carry status 400 and
// code 'blocked_url'. Returns { url, address }.
export async function checkUrl(input, { lookup = (host) => dns.lookup(host, { all: true }) } = {}) {
  return { url: new URL(String(input)), address: null };
}
```

### Step 2: wire them into the app

In `app.mjs`:

- `createApp` takes a fourth option, `allowedOrigins = []`.
- Call `app.disable('x-powered-by')`, then make `app.use(securityHeaders())` the first middleware.
- Add `app.use(csrfGuard({ allowedOrigins }))` just before `express.json()`, so a form-encoded body is refused before anything parses it.

Your Chapter 6 `server.mjs` already passes `allowedOrigins: [config.publicUrl]`.

**Check your UI.** The new policy, `script-src 'self'` and `style-src 'self'`, blocks inline `<script>` blocks, `onclick=` attributes and inline styles. If your UI in `public/` uses them, move the code into `.js` files and the styles into a `.css` file. That's exactly what the policy is for.

### Step 3: build an import feature, then attack it

Add this naive route to `app.mjs`, before `GET /notes/:id`. It saves any web page as a note, titled with the page's `<title>`.

```js
app.post('/notes/import', async (req, res) => {
  const url = new URL(req.body.url);
  const page = await fetch(url);
  const title = (/<title[^>]*>([^<]*)<\/title>/i.exec(await page.text())?.[1] ?? url.hostname).trim();
  const note = await store.create({ title, body: url.toString(), tags: ['imported'], ownerId: req.user.id });
  res.status(201).json(note);
});
```

Run the tests. The import test fails, because your server happily fetched the test's "internal admin panel" and saved its title into a note. That's SSRF.

Now make it safe:

1. Start the route with `const { url } = await checkUrl(req.body?.url);`.
2. Fetch with `redirect: 'manual'` and `signal: AbortSignal.timeout(5000)`.
3. Answer 422 when the page isn't a 200.
4. Keep at most the first 1 MB of the page. This still downloads the whole page before cutting it. Hard problem 2 makes it stop at 1 MB.

### Step 4: hunt XSS in your own UI

Sign in through your UI and create a note titled `<img src=x onerror="alert(document.cookie)">`. If your UI renders titles with `innerHTML`, here's what you'll see:

- **Without the security headers:** the alert fires. It shows no `sid`, thanks to `HttpOnly`.
- **With them:** the browser console reports a blocked inline handler instead.

Either way, switch your rendering to `textContent`. CSP is the second layer, not the first.

### Step 5: audit your dependencies

Run `npm audit`. Read each finding, and decide whether it affects how you use that package.

All 55 tests should pass when you're done: 28 from Part I, 20 from Chapter 6 and 7 from this chapter.

<details><summary>Hint 1: which requests count as cross-site</summary>

Browsers send `Origin` on POST, PUT, PATCH and DELETE. If it's present, it must be in the allowed list exactly, and that includes the string `null`, which sandboxed pages send. If it's absent, refuse only when `Sec-Fetch-Site` says `cross-site`, so `curl` and server-to-server calls still work.

</details>

<details><summary>Hint 2: spotting a body</summary>

A request has a body when `Content-Length` is above 0, or when it sends `Transfer-Encoding`. Express's `req.is('application/json')` checks the content type for you.

</details>

<details><summary>Hint 3: the many spellings of an address</summary>

`new URL('http://2130706433/').hostname` is already `'127.0.0.1'`, because the URL parser normalizes numeric hosts. IPv6 hosts arrive in brackets, as `[::1]`, so strip the brackets before `net.isIP`.

</details>

## Break it

1. **Switch off the Origin check.** Make `csrfGuard` call `next()` straight away, and run the tests: the forged cross-site request now creates a note, so "a state-changing request from another site is refused" fails with `201 !== 403`. The form-encoded test fails too, with `400 !== 415`. Then simulate the one attacker that SameSite can't stop: a page on a compromised sibling subdomain, which your browser treats as same-site, so it sends your cookie. (From a truly cross-site page, SameSite=Lax already drops the cookie.) With the server running and you signed in, copy your `sid` cookie from DevTools and run:

   ```bash
   curl -X POST localhost:8080/notes -H 'Origin: https://evil.notes.example' -H 'Content-Type: application/json' -H 'Cookie: sid=<yours>' -d '{"title":"forged"}'
   ```

   Restore the check, and the same command gets a 403.
2. **Fall into a real trap.** If your `isPrivateAddress` uses `net.BlockList`, "tidy it up" by blocking every IPv4 address written as IPv6: `blocked.addSubnet('::ffff:0:0', 96, 'ipv6')`. Run the tests, and now `8.8.8.8` counts as private: the `isPrivateAddress` test fails with `true !== false`, and every legitimate import would fail. `BlockList` also checks IPv4 addresses against IPv4-mapped IPv6 rules, so that one line blocks the whole IPv4 internet. This happened while this lab's reference solution was being written, and the tests for addresses that must stay *allowed* caught it. Security code needs tests on both sides.
3. **Remove the CSP header** and reload your UI while the malicious note from Step 4 still renders through `innerHTML`. The alert fires. Restore the header, and the console reports a blocked inline handler instead.

## Check

**1. Why doesn't `SameSite=Lax` alone fully stop CSRF?**

<details><summary>Answer</summary>

Same-site isn't the same as same-origin, so a compromised sibling subdomain still gets your cookies. `Lax` cookies are also sent when a user follows a link from another site, so any GET that changes data is exposed. An Origin check closes the subdomain gap for POST, PUT, PATCH and DELETE. For GET the only defense is a rule: never change data on a GET.

</details>

**2. Why must the SSRF check resolve DNS, instead of just looking at the hostname?**

<details><summary>Answer</summary>

The attacker controls the name: `evil.example` can resolve to `127.0.0.1` or `169.254.169.254`. Addresses also have many spellings, such as `2130706433`, `[::1]` and `[::ffff:127.0.0.1]`. Only the resolved address says where the connection will actually go.

</details>

**3. What is DNS rebinding, and why doesn't checking before fetching fully stop it?**

<details><summary>Answer</summary>

The attacker's DNS server answers with a public address when you check, then a private one a moment later when `fetch` looks the name up again, using a very short TTL. The check and the connection resolve the name separately. The fix is to connect to the exact address you checked.

</details>

**4. What does CSP do that escaping doesn't, and what does escaping do that CSP doesn't?**

<details><summary>Answer</summary>

Escaping stops injected text from becoming markup in the first place. CSP is a backstop: if one spot misses escaping, the browser still won't run scripts you didn't serve. CSP doesn't stop injected HTML that needs no script, such as a fake message or a phishing link, so you need both.

</details>

**5. Why does "never mix data into code" cover SQL injection, XSS and command injection all at once?**

<details><summary>Answer</summary>

All three happen when an interpreter receives one string in which your code and attacker data are mixed, so the data can change the structure. Parameters, `textContent` and `execFile` pass data separately, so it can never be parsed as code.

</details>

## Hard problems

**1. Close DNS rebinding.** Make the import connect to the exact address `checkUrl` approved, while still sending the original `Host` header and TLS server name. Node's `http.request` accepts a `lookup` option, and undici's `Agent` (undici is the HTTP client inside Node's `fetch`) passes its `connect` options down to `net.connect`, which accepts one too. Done when a test whose lookup answers a public address first and a private one second still never reaches the internal server.

**2. Safe redirects, bounded downloads.** Follow up to 3 redirects yourself, running `checkUrl` on every hop. Read the body as a stream and stop after 1 MB, instead of downloading everything and then cutting it. Done when tests show three things: a redirect to `127.0.0.1` refused, a 3-hop chain followed, and a 5 MB page stopped at 1 MB.

**3. Attack practice.** In PortSwigger's Web Security Academy, solve the Apprentice labs for SQL injection, cross-site scripting, CSRF and SSRF. For each lab, write one sentence naming the defense from this chapter that would have stopped it. Done when the Academy shows every Apprentice lab in those four topics as solved, and each has its sentence.

**4. Security logging.** Log failed logins, refused origins and blocked URLs as structured events, each with user id, IP address and reason. Never log passwords, tokens or whole cookies. Done when a test triggers each event and checks that the log line holds the reason and no secret. Chapter 11 teaches structured logs properly.

**5. A threat model.** On one page for the notes app, list what's valuable, every way in, and who might attack. Then rank the top 5 threats by likelihood and impact, with the defense you have or would add for each. Security reviews at work use this same shape. Done when each of the 5 names a defense, and each defense points to code in your app or to a specific change you'd make.

## Write-up

In `notes/ch07.md`, write each attack (XSS, CSRF and SSRF) as the attacker's steps against the unprotected app. Then mark which defense stops which step.

## At work

1. Find your product's security review or launch checklist, and read the most recent review.
2. For the request you traced in Chapter 1, check which defenses apply and where: output escaping in templates, XSRF tokens (Google often writes CSRF as XSRF), and the Content Security Policy.
3. Find any feature that fetches a URL a user supplies, such as previews, imports or webhooks, and learn how it's protected.
4. Report any gap through your team's usual channel, not in your notes, and ask your backend contact about it. In `notes/work-log.md`, log only the kind of task and who saw it, by role.
