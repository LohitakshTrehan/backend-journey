# 7 · Security essentials

You'll attack your own app the way a real attacker would: cross-site request forgery (CSRF), cross-site scripting (XSS) and server-side request forgery (SSRF). Then you'll close each hole, and add the headers that stop whole classes of attack.

## Think like an attacker

An attacker controls every byte of every request they send: headers, cookies, body, order and rate. They can also make *your users' browsers* send requests, with your users' cookies attached. Every defense in this chapter follows from those two facts.

OWASP, the Open Worldwide Application Security Project, is a nonprofit that publishes the best-known list of web risks. In its 2025 edition, broken access control is number one again. That category covers the ownership bug Chapter 6 taught you to prevent, and two of this chapter's attacks, CSRF and SSRF. XSS and SQL injection sit under the fifth entry, A05, Injection. Your dependencies sit under A03, Software Supply Chain Failures: a supply chain is everything your code is built from, npm packages included.

## Injection: never mix data into code

Injection happens whenever input becomes part of something that gets *interpreted*: SQL, a shell command or HTML. Chapter 4 showed SQL injection. The fix is always the same idea: keep data separate from code. Parameters carry only values, though. A table or column name, or a sort direction such as `?sort=title&dir=desc`, can't be a parameter, so map each allowed input to a fixed piece of SQL and refuse anything else. For sorting, that can be `const SORTS = new Map([['title', 'n.title'], ['newest', 'n.created_at DESC']])`. The query uses `SORTS.get(req.query.sort)`, and an `undefined` gets a 400, so nothing the user typed ever reaches the SQL.

| Interpreter | Dangerous | Safe |
| --- | --- | --- |
| SQL | Building the query with string concatenation | Parameters (`$1`, `$2`) |
| Shell | `exec('convert ' + filename)` | `execFile(program, [arg1, arg2])`, with no shell involved |
| HTML | `element.innerHTML = input` | `element.textContent = input`, or a framework that escapes for you |

In the shell row, suppose a user names a file `cat.png; rm -rf ~`. The shell reads the `;` as the end of one command, then runs the second, which deletes your home folder. `execFile` starts the program directly, so the whole name arrives as one argument.

## Cross-site scripting (XSS)

XSS is injection into HTML: an attacker's text runs as script in another user's page. Suppose someone saves a note titled `<img src=x onerror="alert(1)">`, and your UI renders titles with `innerHTML`. Every viewer runs the attacker's code, in your origin, with your users' permissions. This kind is called stored XSS, because the attack waits in your database. In reflected XSS it sits in a link, and the server copies part of the URL into the page. In DOM-based XSS your own page script does the copying, for example from `location.hash` into `innerHTML`.

There are three layers of defense:

1. **Escape output for its context.** React escapes text by default; `dangerouslySetInnerHTML` is the deliberate exception.
2. **A Content Security Policy (CSP).** This response header tells the browser which scripts may run. With `script-src 'self'`, only script files served from your own origin run. Inline scripts and `onerror=` handlers don't, even if an escaping bug lets them into the page.
3. **`HttpOnly` cookies.** Even successful XSS can't read the session token, which limits the damage. The script can still call your API as the user while the page is open, but it can't take the token away and use it later.

## Cross-site request forgery (CSRF)

Browsers attach cookies automatically. A page on `evil.example` can submit a hidden form to your API, and the victim's browser sends it *with the victim's session cookie*. Your server sees a valid, signed-in request. The classic defense, which Google's frameworks use, is a CSRF token, also called an XSRF token. The server gives the page a random value tied to the session, and every state-changing request must send it back in a header or form field. Another site can make the browser send your cookie, but it can't read your page, so it can't send the token.

This app stacks up three lighter defenses instead:

- **`SameSite=Lax` cookies** (Chapter 6) aren't sent on cross-site POSTs.
- **Check `Origin`** on every state-changing request, and refuse origins that aren't yours. The browser writes this header, and page scripts can't change it. An attacker can send any `Origin` from curl, but curl doesn't have your user's cookie. CSRF needs the user's own browser, and the browser tells the truth about where a request came from. The check matters because "same-site" is wider than "same-origin": `evil.notes.example` counts as the same *site* as `notes.example`, so `SameSite` alone won't stop an attack from a compromised sibling subdomain. An origin includes the full host name and the port; a site is just the scheme and the domain you registered. A sibling can fall to an attacker when its DNS record still points at a hosting service you've left, and they claim the name there ([subdomain takeover](https://developer.mozilla.org/en-US/docs/Web/Security/Attacks/Subdomain_takeover)). Browsers also send `Sec-Fetch-Site` with each request to an HTTPS site or to localhost: `same-origin`, `same-site`, `cross-site`, or `none` when the user typed the URL. Page scripts can't set it, and curl and server-to-server calls don't send it.
- **Accept only JSON bodies.** An HTML form can't send `application/json`, and a script that tries must first pass a CORS check. A cross-site `fetch` that sets `Content-Type: application/json` makes the browser send an `OPTIONS` request first, the preflight, and send the real request only if your server answers with an `Access-Control-Allow-Origin` header that names that site, which yours never does.

The picture puts the three together. It starts with the sibling subdomain: `SameSite` lets its cookie through, and the `Origin` check is the first to catch it. Try the other senders, then **Switch off the Origin check** and see which defense is left.

![The browser says who is asking, and your server decides on that](../images/ch07-csrf.png)

*[Click here to play with this interaction](../assets/ch07-csrf/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#d465a765-3a53).*

## Server-side request forgery (SSRF)

Any feature that fetches a URL for the user is a door into your network. That includes importing a page, link previews and webhooks, where a customer registers a URL and your server calls it whenever something happens. The attacker supplies an address that only your server can reach:

- `http://localhost:9000/admin`, an internal admin port. Your server makes this request, so `localhost` is your server, not the attacker's laptop
- `http://10.0.0.5/`, another internal service
- `http://169.254.169.254/`, the cloud metadata server, which can hand out the machine's credentials. Any cloud machine can ask this fixed address about itself: its name, its region, and a short-lived access token for the account it runs as. Whoever reads that token can do anything your server is allowed to do

Look at who connects to what. The attacker's arrow stops at your server, and your server makes the next one, from inside. Try the other addresses, then **Turn the defenses on**. Those are two from the list below: check the address first, and don't follow a redirect.

![The attacker can't get in, but your server is in already](../images/ch07-ssrf.png)

*[Click here to play with this interaction](../assets/ch07-ssrf/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#d465a765-3a53).*

In 2019, an attacker used SSRF against a cloud metadata service in a breach of Capital One that exposed data on over 100 million people. The credentials that the service handed out could list and read the bank's stored files. The defenses:

1. Allow only `http` and `https`. `file:///etc/passwd` names a file on your server, and some clients, curl included, will read it. Refuse credentials in the URL too, the `user:password@` part before a host: `https://trusted.example@evil.example/` goes to `evil.example`.
2. **Resolve the hostname yourself**, and refuse if *any* address is private, loopback or link-local. Checking the name alone isn't enough: anyone can point a DNS name at `127.0.0.1`. The ranges to refuse are wider than they look. The number after a slash says how many leading bits are fixed: 10/8 is every address that starts with 10, and 172.16/12 runs from 172.16.0.0 to 172.31.255.255. Refuse:
   - **loopback**, a machine talking to itself: 127.0.0.0/8 and ::1
   - **private networks**, which any home or company may reuse inside, and which the public internet doesn't route: 10/8, 172.16/12, 192.168/16 and fc00::/7
   - **link-local** addresses, which work only between machines on the same network link: 169.254/16, home of the cloud metadata server, and fe80::/10
   - **carrier-grade NAT**, 100.64/10: addresses inside a provider's network, where many customers share one public address (NAT, network address translation, rewrites addresses at the edge)
   - the **unspecified** addresses 0.0.0.0 and ::, which reach this machine
   - **multicast**, which delivers to a whole group of machines (224/4 and ff00::/8), and ranges **reserved** for special uses, such as 240/4

   The number after the slash is easy to misread. Pick a range to see the bits it fixes. In 172.16/12, they end in the middle of the second number, so the range covers 172.16 to 172.31.

   ![The number after the slash says how many bits are fixed](../images/ch07-address-range.png)

   *[Click here to play with this interaction](../assets/ch07-address-range/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#d465a765-3a53).*

   An IPv4 address written as IPv6 (::ffff:0:0/96) needs its IPv4 part checked the same way. IANA, which assigns address ranges, lists the special ones for [IPv4](https://www.iana.org/assignments/iana-ipv4-special-registry/) and [IPv6](https://www.iana.org/assignments/iana-ipv6-special-registry/). Other IPv6 ranges carry an IPv4 address too, and a translator on the network may deliver to it. They are NAT64 (64:ff9b::/96 and 64:ff9b:1::/48), 6to4 (2002::/16), Teredo (2001::/32) and the old IPv4-compatible form (::/96). Refuse them all. The exception is a network that reaches IPv4 only through NAT64: there, check the address in the last 32 bits instead, or you'd refuse every IPv4-only site.
3. Don't follow redirects blindly. The attacker's own public page passes your check, then answers `302` with `Location: http://169.254.169.254/`, and `fetch` follows it by default. Each hop needs the same check.
4. Set a timeout and a size limit. The attacker's server can send one byte a minute, or 10 GB, and each such request ties up memory and a connection on yours. `fetch` also unpacks compressed pages, so a 200 KB response can become 200 MB in your memory.
5. Beware **DNS rebinding**: a name that resolves to a public address when you check it, and a private one a moment later when you fetch. The real fix is to connect to the exact IP address you checked. That's Hard problem 1.

## Security headers

| Header | What it does |
| --- | --- |
| `Content-Security-Policy` | Limits where scripts, styles and frames may come from. `frame-ancestors 'none'` also stops other sites from framing your pages (clickjacking: another site loads yours in an invisible frame over its own button, so a click meant for it lands on yours). |
| `X-Content-Type-Options: nosniff` | Stops browsers from guessing a file's type, so an uploaded "image" can't run as script |
| `Referrer-Policy` | Keeps full URLs, which may hold ids or tokens, out of other sites' logs |
| `Strict-Transport-Security` | Tells browsers to use only HTTPS for this site until its `max-age` runs out, so nobody on the network can intercept a plain-HTTP request and answer in your place |

In the policy you'll send, `'self'` means your own origin and `'none'` means nowhere. `default-src` covers every kind of resource without a rule of its own, such as fonts and `fetch` calls. `img-src` also allows `data:`, an image written into the page as text. `object-src 'none'` blocks old plugin tags. `base-uri 'none'` blocks an injected `<base>` tag, which could point every relative URL on your page at another server. `form-action 'self'` stops an injected form from sending what a user types to another site.

`Referrer-Policy: strict-origin-when-cross-origin`, the browsers' own default, tells other sites only your origin, never the path. In `Strict-Transport-Security`, `max-age=31536000` is one year in seconds, and `includeSubDomains` covers your subdomains too. Browsers ignore that header over plain HTTP, so it changes nothing on `localhost`.

## Your dependencies are your code too

Most of the code you ship comes from npm. Commit the lockfile, and run `npm ci` in CI: it installs exactly those versions, and fails if the lockfile and `package.json` disagree. Run `npm audit` in CI: it reports packages with known vulnerabilities. It can't warn you about a malicious release nobody has reported yet. In September 2025, a worm used stolen maintainer accounts to infect over 500 packages ([CISA's alert](https://www.cisa.gov/news-events/alerts/2025/09/23/widespread-supply-chain-compromise-impacting-npm-ecosystem)). Their install scripts looked for tokens and cloud keys on every machine that installed them. npm 12 no longer runs install scripts unless you allow them, but npm 10, which comes with Node 22, runs them all unless you pass `--ignore-scripts`. So treat a new dependency the way you'd treat a new teammate's code: read what it does and what it can reach.

At Google, frameworks escape templates and set many of these headers for you. Learn what they do, so you notice when code opts out of them.

## Read alongside

DDIA doesn't cover web security, so this chapter's reading comes from AlgoMaster, OWASP and hands-on labs.

**Core, this week:**

- **AlgoMaster** API Design: [OWASP API Security Top 10 Walkthrough](https://algomaster.io/learn/api-design/owasp-api-security-top-10-walkthrough), [Input Handling](https://algomaster.io/learn/api-design/input-handling), [Transport and Browser Security: CORS and CSRF](https://algomaster.io/learn/api-design/transport-and-browser-security-cors-and-csrf) and [Data Protection](https://algomaster.io/learn/api-design/data-protection).
- **AlgoMaster** SQL Interview: [SQL Injection and Safe Query Construction](https://algomaster.io/learn/sql-interview/sql-injection-safe-queries), the injection section seen from the database.
- **Free:** the [OWASP Top 10:2025](https://top10.owasp.org/2025/), and OWASP's cheat sheets on preventing [CSRF](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html), [SSRF](https://cheatsheetseries.owasp.org/cheatsheets/Server_Side_Request_Forgery_Prevention_Cheat_Sheet.html) and [XSS](https://cheatsheetseries.owasp.org/cheatsheets/Cross_Site_Scripting_Prevention_Cheat_Sheet.html).
- **Free:** PortSwigger's [Web Security Academy](https://portswigger.net/web-security), with free interactive labs for every attack in this chapter.

**Go deeper:**

- **AlgoMaster** Computer Networks: [Common Attacks: MITM, Replay, and Downgrade](https://algomaster.io/learn/computer-networks/mitm-replay-downgrade) and [Zero Trust Networking](https://algomaster.io/learn/computer-networks/zero-trust). MITM is a man in the middle: someone on the network between you and the server. Zero trust means trusting no request just because of the network it came from. API Design: [Abuse Prevention](https://algomaster.io/learn/api-design/abuse-prevention).
- **AlgoMaster** SQL Interview: [Users, Roles, and Privileges](https://algomaster.io/learn/sql-interview/users-roles-privileges): give the app's database user only the rights it needs, so a successful injection can do less.
- **Free:** web.dev's [strict CSP guide](https://web.dev/articles/strict-csp), by a Google security engineer: a strict policy lists no hosts, and gives each allowed `<script>` tag a nonce, a random value that's new in every response. Also MDN's [Using HTTP cookies](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/Cookies).
- **Free:** Google's [BeyondCorp paper](https://research.google/pubs/beyondcorp-a-new-approach-to-enterprise-security/), the origin of zero-trust access inside Google.
- **Free:** Node's [`net.BlockList` docs](https://nodejs.org/api/net.html#class-netblocklist): a built-in class that holds addresses and ranges, and tells you whether an IP is among them. Read them before Break it 2.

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
// for IPv4 addresses written as IPv6 (::ffff:127.0.0.1), for the other IPv6 ranges that carry an
// IPv4 address (::/96, 64:ff9b::/96, 64:ff9b:1::/48, 2001::/32, 2002::/16), and for anything that isn't an IP.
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

`lookup` returns a list such as `[{ address: '93.184.215.14', family: 4 }]`, and the tests pass a fake one. Refuse a host with no addresses too.

### Step 2: wire them into the app

In `app.mjs`:

- `createApp` takes a fourth option, `allowedOrigins = []`.
- Call `app.disable('x-powered-by')`. Express otherwise names itself in every response, which tells an attacker what to look up. Then make `app.use(securityHeaders())` the first middleware.
- Add `app.use(csrfGuard({ allowedOrigins }))` just before `express.json()`, so a form-encoded body is refused before anything parses it.

Your Chapter 6 `server.mjs` already passes `allowedOrigins: [config.publicUrl]`. That's `http://localhost:8080` unless you set `PORT` or `PUBLIC_URL`, and the match is exact: open the app at `http://127.0.0.1:8080`, and every change gets a 403. When you redeploy to Cloud Run, set `PUBLIC_URL` to the `Service URL` that the deploy prints, or your live UI can't even sign in. Cloud Run gives your service a second address too, which would get the same 403. In Chapter 5's deploy command, that's `--set-env-vars SHUTDOWN_TIMEOUT_MS=8000,PUBLIC_URL=<your service's URL>`.

**Check your UI.** The new policy, `script-src 'self'` and `style-src 'self'`, blocks inline `<script>` blocks, `onclick=` attributes and inline styles. If your UI in `public/` uses them, move the code into `.js` files and the styles into a `.css` file. That's exactly what the policy is for.

### Step 3: build an import feature, then attack it

Add this naive route to `app.mjs`, before `GET /notes/:id`. It saves any web page as a note, titled with the page's `<title>`.

```js
app.post('/notes/import', async (req, res) => {
  const url = new URL(req.body.url);
  const page = await fetch(url);
  const html = await page.text();
  const title = (/<title[^<>]*>([^<]*)<\/title>/i.exec(html)?.[1] ?? '').trim().slice(0, 200) || url.hostname;
  const note = await store.create({ title, body: url.toString(), tags: ['imported'], ownerId: req.user.id });
  res.status(201).json(note);
});
```

A note's title holds 1 to 200 characters, so a longer one is cut, and an empty one becomes the hostname. The pattern says `[^<>]*`, not `[^>]*`, on purpose. With `[^>]*`, a 1 MB page of `<title<title<title...` makes the search start again about 170,000 times and read to the end each time, so one import would stop your server from answering anyone for minutes. That's a **ReDoS**, a regular expression denial of service.

Run the tests. The import test fails, because your server happily fetched the test's "internal admin panel" and saved its title into a note. That's SSRF.

Now make it safe:

1. Start the route with `const { url } = await checkUrl(req.body?.url);`.
2. Fetch with `redirect: 'manual'` and `signal: AbortSignal.timeout(5000)`.
3. Answer 422 with the code `fetch_failed` when the page isn't a 200, and when `fetch` throws. A refused connection, or a page slower than 5 seconds, is the other site's failure, not a 500 of yours. In Node, `redirect: 'manual'` hands you the redirect itself, status 302 and all, where a browser would hide it. So a redirect gets a 422 too.
4. Look for the title in the first 1 MB of the page only. This still downloads the whole page before cutting it. Hard problem 2 makes it stop at 1 MB.

### Step 4: hunt XSS in your own UI

Sign in through your UI and create a note titled `<img src=x onerror="alert(document.cookie)">`. If the title shows up as plain text, your UI already escapes it: render it with `innerHTML` for this step, so you can see the attack. With `innerHTML`, here's what you'll see:

- **Without the security headers** (comment out `app.use(securityHeaders())` and restart): the alert fires. It shows no `sid`, thanks to `HttpOnly`.
- **With them:** the browser console reports a blocked inline handler instead.

Either way, switch your rendering to `textContent`. CSP is the second layer, not the first.

### Step 5: audit your dependencies

Run `npm audit`. There may be nothing to report. If there is, read each finding: the package, how severe the flaw is, and the version that fixes it. Then decide whether an attacker can reach it in your app. A flaw that lets one odd request freeze `express` is urgent, because anyone can send it. The same flaw in a tool only your tests run can wait.

All 55 tests should pass when you're done: 28 from Part I, 20 from Chapter 6 and 7 from this chapter.

<details><summary>Hint 1: which requests count as cross-site</summary>

Browsers send `Origin` on POST, PUT, PATCH and DELETE. If it's present, it must be in the allowed list exactly, and that includes the string `null`, which sandboxed pages send. If it's absent, refuse only when `Sec-Fetch-Site` says `cross-site`, so `curl` and server-to-server calls still work.

</details>

<details><summary>Hint 2: spotting a body</summary>

A request has a body when `Content-Length` is above 0, or when it sends `Transfer-Encoding`, which means the body comes in pieces and its length isn't known up front (Chapter 2). Express's `req.is('application/json')` checks the content type for you.

</details>

<details><summary>Hint 3: the many spellings of an address</summary>

An IPv4 address is one 32-bit number, so 127.0.0.1 is also 2130706433 (127 × 2^24 + 1). `new URL('http://2130706433/').hostname` is already `'127.0.0.1'`, because the URL parser normalizes numeric hosts. IPv6 hosts arrive in brackets, as `[::1]`, so strip the brackets before `net.isIP`.

</details>

## Break it

1. **Switch off the Origin check.** Make `csrfGuard` call `next()` straight away, and run the tests: the forged cross-site request now creates a note, so "a state-changing request from another site is refused" fails with `201 !== 403`. The form-encoded test fails too, with `400 !== 415`. Then simulate the one attacker that SameSite can't stop: a page on a compromised sibling subdomain, which your browser treats as same-site, so it sends your cookie. (From a truly cross-site page, SameSite=Lax already drops the cookie.) With the server running and you signed in, copy your `sid` cookie from DevTools and run:

   ```bash
   curl -X POST localhost:8080/notes -H 'Origin: https://evil.notes.example' -H 'Content-Type: application/json' -H 'Cookie: sid=<yours>' -d '{"title":"forged"}'
   ```

   Restore the check, and the same command gets a 403.
2. **Fall into a real trap.** If your `isPrivateAddress` uses `net.BlockList`, "tidy it up" by blocking every IPv4 address written as IPv6: `blocked.addSubnet('::ffff:0:0', 96, 'ipv6')`. Run the tests, and now `8.8.8.8` counts as private: the `isPrivateAddress` test fails with `true !== false`, and the `checkUrl` and import tests fail too, because every legitimate address is refused. `BlockList` also checks IPv4 addresses against IPv4-mapped IPv6 rules, so that one line blocks the whole IPv4 internet. This happened while this lab's reference solution was being written, and the tests for addresses that must stay *allowed* caught it. Security code needs tests on both sides.
3. **Remove the CSP header.** Step 4 left your titles on `textContent`, so switch them back to `innerHTML` for this one. Reload with the malicious note still there, and the alert fires. Restore the header, and the console reports a blocked inline handler instead. Then restore `textContent`.

## Check

**1. Why doesn't `SameSite=Lax` alone fully stop CSRF?**

<details><summary>Answer</summary>

Same-site isn't the same as same-origin, so a compromised sibling subdomain still gets your cookies. `Lax` cookies are also sent when a user follows a link from another site, so any GET that changes data is exposed. An Origin check closes the subdomain gap for POST, PUT, PATCH and DELETE. For GET, the defense is a rule: never change data on a GET.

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

All three happen when an interpreter receives one string in which your code and attacker data are mixed, so the data can change the structure. Parameters, `textContent` and `execFile` pass data separately, so it can't change the structure. One gap is left: a program may read an argument that starts with `-` as an option, so refuse those, or put `--` before your user's input when the program supports it.

</details>

## Hard problems

**1. Close DNS rebinding.** Make the import connect to the exact address `checkUrl` approved, while still sending the original `Host` header and TLS server name (the SNI from Chapter 2). Node's `http.request` accepts a `lookup` option. So does the `Agent` of undici, the HTTP client inside Node's `fetch`, through its `connect` option. For that, `npm install undici` and use the package's own `fetch` with it, because Node 22's built-in one refuses a newer `Agent`. Node calls your `lookup` with `all: true`, so answer with an array: `callback(null, [{ address, family }])`. Done when a test whose lookup answers a public address first and a private one second still never reaches the internal server.

**2. Safe redirects, bounded downloads.** Follow up to 3 redirects yourself, running `checkUrl` on every hop. Read the body as a stream and stop after 1 MB, instead of downloading everything and then cutting it. Done when tests show four things: a redirect to `127.0.0.1` refused, a 3-hop chain followed, a 5 MB page stopped at 1 MB, and a 200 KB gzip page that unpacks to 200 MB stopped there too.

**3. Attack practice.** In PortSwigger's Web Security Academy, solve the labs marked Apprentice, the easiest level, for SQL injection, cross-site scripting, CSRF and SSRF. Sign in with a free account, so it records what you solve. For each lab, write one sentence naming the defense from this chapter that would have stopped it. Done when the Academy shows every Apprentice lab in those four topics as solved, and each has its sentence.

**4. Security logging.** Log failed logins, refused origins and blocked URLs as structured events, each with user id, IP address and reason. Never log passwords, tokens or whole cookies. Done when a test triggers each event and checks that the log line holds the reason and no secret. Chapter 11 teaches structured logs properly.

**5. A threat model.** On one page for the notes app, list what's valuable, every way in, and who might attack. Then rank the top 5 threats by likelihood and impact, with the defense you have or would add for each. Security reviews at work use this same shape. Done when each of the 5 names a defense, and each defense points to code in your app or to a specific change you'd make.

## Write-up

In `notes/ch07.md`, write each attack (XSS, CSRF and SSRF) as the attacker's steps against the unprotected app. Then mark which defense stops which step.

## At work

1. Find your product's security review or launch checklist, and read the most recent review.
2. For the request you traced in Chapter 1, check which defenses apply and where: output escaping in templates, XSRF tokens (Google often writes CSRF as XSRF), and the Content Security Policy.
3. Find any feature that fetches a URL a user supplies, such as previews, imports or webhooks, and learn how it's protected.
4. Report any gap through your team's usual channel, not in your notes, and ask your backend contact about it. In `notes/work-log.md`, log only the kind of task and who saw it, by role.
