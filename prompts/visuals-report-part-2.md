# Part II: where a picture would help (Chapters 6 to 14)

Fresh reading review, 2026-12-25. Line numbers are those of the files in `book/part-2-backend-toolkit/` on that date. "Rank" is 3 (I would have stalled without it), 2 (clearly faster with it), 1 (nice to have). Sizes: S (static shape), M (stepper with a few states), L (simulation with real logic). I read the learner-facing starters for facts. The `reference-solutions` branch isn't fetched in this clone, so where a widget has logic, the builder still has to check it against the reference.

## Chapter 6 · Authentication and authorization

### Existing picture

`ch06-sign-in-with-google.png`, a nine-step sequence diagram: browser, notes app server, Google. The text is legible, nothing overlaps, and steps 1 to 9 match `starters/ch06/google.mjs` lines 60 to 77 and `oidc.mjs`'s comments. Four weaknesses:

1. **It's far from the words it explains.** The flow is taught at lines 52 to 76. The picture sits at line 90, after the Authorization section (lines 78 to 86), and line 64 has to send the reader to it.
2. **It shows one of the three checks.** The blue box marks the ID token check (step 8). The `state` comparison, which the server makes between steps 5 and 6, isn't drawn. Neither is Google's PKCE comparison, between steps 6 and 7. Yet line 64 introduces the picture's flow with "Each check in it stops a specific attack", and `state` and PKCE are the first two rows of the table.
3. **Step 3's label sits over the browser-to-server half** of an arrow that goes to Google, so at a glance "you sign in and agree" looks like it happens at the notes app. The same goes for step 4's label.
4. Step 2 doesn't say that the flow cookie is set there, so "the flow cookie" in step 5 arrives from nowhere (`google.mjs` line 63 sets it with the redirect).

### Candidate 6.1 · Who holds which secret in Sign in with Google (rank 3, interactive, M)

- **Where:** heading "Sign in with Google: OAuth 2.0 and OpenID Connect", the paragraph that opens "Your server makes three random values and keeps them in a short-lived HttpOnly cookie." (line 64).
- **Why words struggle:** this one paragraph introduces `state`, `nonce`, the code verifier, the code challenge, Google's key pair, the JWKS, `kid` and RS256. Each value has its own route (cookie, URL, server to server, inside the token), and each is compared at a different place by a different party. That's five or six moving parts over nine steps.
- **What the reader rebuilds in their head:** where each value is at each moment, and who compares it with what. Likely mistakes: thinking the server keeps the three values (only the browser's cookie holds them), thinking the verifier goes to Google with the redirect, and mixing up `state` (compared by your server, before the exchange) with `nonce` (compared by your server, after it) and PKCE (compared by Google).
- **What it shows:** the existing three lifelines, turned into a stepper with a "who holds what" strip under each party. Controls: Back, Next. All nine arrows stay drawn; the current one takes the accent color, later ones are faint.
  1. `GET /auth/google`.
  2. The server makes `state`, `nonce` and the verifier. The response sets the `oidc` cookie with all three and redirects to a URL with `state`, `nonce` and the challenge (SHA-256 of the verifier). Browser strip: cookie {state, nonce, verifier}. Server strip: client secret only.
  3. You sign in at Google. Google strip: `state`, `nonce`, challenge, tied to this sign-in.
  4. Redirect back with a one-time code and `state`.
  5. `GET /auth/google/callback?code&state` plus the cookie. **Check 1, by your server:** the URL's `state` equals the cookie's.
  6. Server to Google: code, client secret, verifier. **Check 2, by Google:** SHA-256 of the verifier equals the challenge from step 2, and the code is unused.
  7. The signed ID token, with `nonce`, `aud`, `iss`, `sub` and `exp` inside.
  8. **Check 3, by your server:** signature with the public key the token's `kid` names, then `iss`, `aud`, `exp`, and `nonce` against the cookie's.
  9. The session cookie, and a redirect to `/`.
- **First frame:** all nine arrows visible, the three checks drawn as small marked boxes on the lifeline where each happens, step 1 highlighted. It must read as a complete still, because `book/` shows only that.
- **Facts:** chapter lines 56 to 74; `starters/ch06/google.mjs` lines 57 to 77 (cookie contents, 10-minute life, path); `starters/ch06/oidc.mjs` as quoted at lines 278 to 304 (order of the checks); RFC 7636 sections 4.1 to 4.6 (challenge, verifier, who compares); OpenID Connect Core 3.1.3.7 (ID token validation).
- **Where it goes:** split line 64's paragraph and put it right after the sentence that ends "and the token exchange must send the verifier itself, which Google hashes and compares." Beside it: "Step through it and watch the verifier: it leaves the browser's cookie only at step 5, and Google first sees it at step 6."
- **How it relates to the existing picture:** two nine-step pictures of the same flow in one chapter would be one too many. Best is to **upgrade the existing widget in place** (same widget id) with this content. Then either embed it at line 64 and leave the "step by step" section with its closing paragraph and a pointer, or keep it where it is and build nothing at line 64. I'd move the embed; no heading changes.
- **Words it makes redundant:** "The diagram in 'Sign in with Google, step by step', below, walks through the whole flow, called the authorization code flow with PKCE" would become a sentence naming the flow only.
- **Spoilers:** none in code. The starter's comments already list every check in order. Check question 4 asks what `state` and PKCE stop, and the Write-up asks for "each check, and the attack it stops": show who compares what and when, and leave the attacks to the table below it. Don't add an "attack" button that acts out Break it 4 (dropping the `state` check).

### Candidate 6.2 · Whose account is it? Google sign-in meets an existing email (rank 2, static, S)

- **Where:** same heading, the paragraph that opens "Find users by Google's permanent id (`sub`), not by email, and link to an existing account only when Google says the email is verified." (line 76).
- **Why words struggle:** nine sentences hold four separate cases, two attacks (an address that changed hands, and pre-hijacking) and a race. They're branches of one decision, told in a line.
- **Likely mistake:** thinking a verified email is enough to join accounts, or that joining keeps the old password. The third case, an address Google doesn't host, is easy to read as part of the pre-hijacking defense, though it's a separate rule.
- **What it shows:** a decision tree, top to bottom, with four outcomes:
  - Is this `sub` already linked? Yes: sign in to that account.
  - No: does the email already have an account? No: create one.
  - Yes: does Google host the address (`@gmail.com`, or a Workspace domain, `hd`)? Yes: join, **and the old password stops working and its sessions end**. No: refuse with 409, sign in with the password.
  - Before the tree, one gate: email not verified, 403.
  The accent goes on "the old password stops working", with a small note: "whoever registered this email first may not own it".
- **Facts:** `starters/ch06/google.mjs` lines 15 to 52 and 71 to 73 (this file is complete, not an exercise); chapter line 76. One more branch is in the code: an email already linked to a *different* Google account also answers 409 (line 14's comment). Include it or say "unlinked account" in the box.
- **Where it goes:** right after the sentence that ends "and the user signs in with the password." Beside it: "Follow the branch where the email already has an account: joining it always costs the old password."
- **Spoilers:** none. The code is given, and Step 7 tells the learner to read it. The test "Google sign-in never hands a password account to whoever registered the email first" states the same rule.

### Candidate 6.3 · After sign-out: a session and a JWT side by side (rank 2, interactive, M)

- **Where:** heading "Sessions or JWTs?", the table row "Revoking it now" (line 46), and the opening "A JWT (JSON Web Token) is a signed blob that carries its own claims, statements such as the user's id" (line 41).
- **Why words struggle:** the difference is about *time* (what still works after sign-out) and about *where the server looks* on each request. A table cell says "Hard", and the reader has to work out why.
- **What it shows:** two rows, "Session" and "JWT", each with a browser, a server and a `sessions` table (the JWT row has no table, only the server's key). Four buttons, or steps: sign in; send a request; sign out; send the stolen copy.
  - Session: cookie holds the token, the table holds SHA-256 of it; each request hashes and looks up; sign-out deletes the row; the copy gets 401.
  - JWT: the token holds `sub` and `exp`; each request checks the signature and `exp`, with no lookup; sign-out deletes the browser's copy only; the stolen copy still gets 200 until `exp` passes.
- **First frame:** both rows after sign-in and one request, showing the lookup on the left row and none on the right.
- **Facts:** chapter lines 22, 35 to 37 and 41 to 50; `starters/ch06/migrations/002_users_and_sessions.sql` lines 10 to 17 (only the hash is stored); the test "logout ends the session, even for a stolen copy of the cookie".
- **Where it goes:** right after the table at lines 43 to 48. Beside it: "Sign out, then send the stolen copy: one row answers 401, and the other can't until the token expires."
- **Spoilers:** Check 5 asks *when* you'd choose a JWT; the picture doesn't say. Break it 1 (store the raw token) uses the fact that the table holds only a hash, which line 35 has already said. Hard problem 4 asks how to revoke a token early "and what that costs": don't draw a block list.

### Weaker ideas, not recommended

- **Token anatomy and JWKS** (line 64, "The token's header names the key that signed it"): a static picture of `header.claims.signature` with `kid` pointing at one key of the JWKS. Rank 1: the audience has pasted a JWT into a decoder before, and 6.1's step 8 can say it.
- **Slow and salted hashes** (lines 13 to 16): reads well. A chart of guesses per second would answer Hard problem 5. Leave it out.
- **The login-versus-linking race** (last sentence of line 76, "A login that's still checking the old password at that moment mustn't slip through"): a real two-lane timeline, but one sentence of the lesson and a comment in the starter carry it. Rank 1.

## Chapter 7 · Security essentials

### Existing picture

None. The chapter needs at least one. The strongest two are below, and either can stand alone.

A caution that applies to both: the Write-up (line 301) asks the learner to "write each attack (XSS, CSRF and SSRF) as the attacker's steps against the unprotected app. Then mark which defense stops which step." A picture with all three attacks and every defense marked would do that exercise. So draw the *setting* (who can reach what, what the browser attaches), mark only what the lesson's own list already says, and keep numbered attacker steps for the learner.

### Candidate 7.1 · What the browser sends, by whose page asks (CSRF) (rank 3, interactive, M)

- **Where:** heading "Cross-site request forgery (CSRF)", the bullet that opens "**Check `Origin`** on every state-changing request, and refuse origins that aren't yours." (line 40), inside the list "This app stacks up three lighter defenses instead:" (line 37).
- **Why words struggle:** it's the densest passage of the chapter: nine sentences in one bullet, covering forged headers, curl, same-site against same-origin, sibling subdomains, DNS takeover and `Sec-Fetch-Site`. What the reader needs is a grid of senders against defenses, and it's spread over three bullets.
- **Likely mistake:** reading "same-site" as "same-origin", so thinking `SameSite=Lax` covers `evil.notes.example`; and thinking an attacker with curl beats the `Origin` check (they can set the header, but have no cookie).
- **What it shows:** on the left, the victim's browser with your session cookie in its jar. Buttons pick which page is sending the POST. In the middle, the request as the browser builds it: cookie attached or not, `Origin`, `Sec-Fetch-Site`, content type. On the right, your server's gates in the order the request meets them: `Origin` check, JSON only, signed in.

  | Sender (button) | Cookie | `Origin` | `Sec-Fetch-Site` | Ends at |
  | --- | --- | --- | --- | --- |
  | Your page, `notes.example`, JSON | attached | yours | `same-origin` | accepted |
  | `evil.example`, hidden form | held back by `SameSite=Lax` | `https://evil.example` | `cross-site` | `Origin` check, 403 |
  | `evil.example`, `fetch` with JSON | none | (preflight `OPTIONS`) | `cross-site` | the browser: preflight fails, the POST is never sent |
  | `evil.notes.example`, hidden form | **attached**: same site | `https://evil.notes.example` | `same-site` | `Origin` check, 403 |
  | The attacker's curl | none to send | anything they type | not sent | signed-in check, 401 |

  One toggle, "Origin check on or off", shows which layer is behind it. With it off, both hidden forms stop at the JSON rule (415), because a form can't send `application/json`.
- **First frame:** the hidden form on `evil.notes.example`: cookie attached, refused by the `Origin` check. It's the case the bullet is about, and as a still it shows why `SameSite` isn't enough.
- **Facts:** chapter lines 35 to 41; `starters/ch07/security.mjs` as quoted at lines 135 to 141 (which checks, which codes); `starters/ch07/test/ch07.test.mjs` lines 62 to 102 (403 for a sibling with `Sec-Fetch-Site: same-site`, 415 for forms and `text/plain`); line 168 for the order (the guard runs before `express.json()`), and Chapter 6 for the 401. Standards: the Fetch standard for `Origin` and preflight, W3C Fetch Metadata for `Sec-Fetch-Site`, RFC 6265bis for `SameSite`.
- **Builder's check:** the verdict is a pure function of (sender, toggle). Run each row's headers through the reference `csrfGuard` and compare the status.
- **Where it goes:** right after line 41's bullet, that is, after the sentence that ends "that names that site, which yours never does." Beside it: "Pick the sibling subdomain and look at the cookie: `SameSite` lets it through, and only the `Origin` line gives it away."
- **Words it makes redundant:** none need to go. If the bullet is trimmed, the `Sec-Fetch-Site` value list could shrink, but the picture lacks `none` (a typed URL), so keep that.
- **Spoilers:** Check 1 asks why `SameSite=Lax` alone isn't enough. Its first half (the sibling subdomain) is already stated in line 40; its second half (Lax cookies are sent when a user follows a link, so a GET that changes data is exposed) is **not** in the lesson, so leave GETs and links out. No guard code is shown.

### Candidate 7.2 · Your server's view of the network (SSRF) (rank 3, interactive, M)

- **Where:** heading "Server-side request forgery (SSRF)", opening "Any feature that fetches a URL for the user is a door into your network." (line 45).
- **Why words struggle:** the whole attack is about *position*: the same URL means a different machine depending on who opens it. That's a spatial idea, and it's the one attack here a frontend engineer has never met.
- **Likely mistake:** thinking of `localhost` and `10.0.0.5` as unreachable, so harmless; or thinking the redirect in defense 3 is checked because the first URL was.
- **What it shows:** left, the public internet with the attacker and one ordinary public page. A vertical boundary, "your network". Inside: your server, with `localhost:9000/admin` drawn *inside the server's own box*; `10.0.0.5`, another internal service; and `169.254.169.254`, the cloud metadata server. Buttons choose the URL the attacker submits to `POST /notes/import`:
  1. `https://` a public page: the server goes out and comes back. Allowed.
  2. `http://localhost:9000/admin`: the arrow from the attacker stops at the server, then a second arrow starts *from the server* and reaches the admin port.
  3. `http://169.254.169.254/`: the same, to the metadata server.
  4. A public page that answers `302` to `http://169.254.169.254/`: out to the public page, then in to the metadata server.

  A switch, "checkUrl and `redirect: 'manual'`", off by default. On, it draws a gate on the server's outgoing side: cases 2 and 3 end at the gate with 400 before any connection, and case 4 ends when the 302 comes back (422) with no second hop.
- **First frame:** case 2 with the switch off, plus a crossed-out direct arrow from the attacker to the inside of the network. That still teaches the point: the attacker can't get in, and your server can.
- **Facts:** chapter lines 45 to 64 and 189 to 198; the starter's route at lines 178 to 187; the test file lines 132 to 145 (400 `blocked_url`, and the internal service is never contacted; the `/moved` page redirects to loopback). The metadata server's description is at line 49.
- **Accuracy notes:** the app keeps only the page's `<title>`, so for case 2 say "its title comes back in a note" (line 191 says exactly this about the test's admin panel). Don't claim that this route would hand over the metadata server's token: Google Cloud's also needs a `Metadata-Flavor: Google` header, and its answer has no title. Label that machine with what line 49 says it holds, and stop there.
- **Where it goes:** right after the bullet list, after the sentence that ends "Whoever reads that token can do anything your server is allowed to do", and before "In 2019, an attacker used SSRF". Beside it: "Start with `localhost`: the attacker's arrow stops at your server, and your server makes the second one."
- **Spoilers:** Check 2 asks why the check must resolve DNS, and Check 3 is DNS rebinding, whose fix is Hard problem 1. Leave out attacker-controlled names, alternative spellings (`2130706433`, `[::1]`, also Hint 3) and rebinding. The redirect chain with a check on each hop is Hard problem 2: show only the refusal.

### Candidate 7.3 · What a slash means: reading an address range (rank 2, interactive, S to M)

- **Where:** SSRF defense 2: "The ranges to refuse are wider than they look. The number after a slash says how many leading bits are fixed" (line 54).
- **Why words struggle:** one sentence teaches CIDR notation, which the book hasn't used before (Part I doesn't mention it), then nine ranges follow in shorthand such as 172.16/12 and 100.64/10. The two that cut a byte in half can't be read off the digits.
- **Likely mistake:** taking 172.16/12 as "starts with 172.16", or 100.64/10 as 100.64.x.x only. That's the bug the lab's edge cases catch.
- **What it shows:** 32 cells in four groups of eight, with the decimal byte above each group. A row of buttons, one per IPv4 range in the list (127.0.0.0/8, 10/8, 172.16/12, 192.168/16, 169.254/16, 100.64/10, 224/4, 240/4). Fixed bits are filled with the accent, free bits are outlined. Below: first address, last address, computed.
- **First frame:** 172.16/12, with first 172.16.0.0 and last 172.31.255.255, which line 54 already gives.
- **Facts:** chapter lines 54 to 60; computed bits (base and mask arithmetic). Check the function against the boundary addresses in `starters/ch07/test/ch07.test.mjs` lines 105 to 110.
- **Where it goes:** after the bulleted list of ranges, right before the paragraph that opens "An IPv4 address written as IPv6". If a widget can't be embedded inside a numbered list item, put it after the whole list of defenses and have line 54 point down to it. Beside it: "Pick 172.16/12: the boundary falls in the middle of the second byte, so it covers 172.16 to 172.31."
- **Spoilers:** Step 1's `isPrivateAddress` uses these ranges, but the picture shows notation, not code. Don't add a "type an address" box that answers private or not, and don't show IPv4 inside IPv6 (Break it 2's trap).

### Weaker ideas, not recommended

- **XSS: the three layers along the path** (lines 25 to 31): save, store, render, run, steal, with escaping, CSP and `HttpOnly` marked. Rank 1. The reader has eight years of frontend work, the section is clear, and Step 4 has them see it for real in the browser. If the owner wants all three attacks drawn, build a static, but expect it to do the Write-up's XSS part.
- **DNS rebinding as a timeline:** it would be a good picture, and it is exactly Check 3's answer and Hard problem 1's motive. If wanted, it can only go inside Check 3's toggle.

## Chapter 8 · Caching

### Existing picture

`ch08-cache-aside.png`, the read path and the write path as two flows. It matches lines 36 to 44 and the starter's TODOs (TTL 300 to 329, owner checked on every return, delete after the write). Legible, no overlaps, well placed right after the three steps. Nothing to fix. It shows one request at a time, so it can't show the chapter's hard part: two requests at once.

### Candidate 8.1 · Two clients, one key: why the order matters (rank 3, interactive, M)

- **Where:** heading "Cache-aside, step by step", the paragraph that opens "Delete rather than overwrite. Two writers can race: A writes the database, B writes the database" (line 46), with the end of line 44, "If you deleted the key first, a read could land before Postgres changed".
- **Why words struggle:** three different interleavings in about ten sentences, each with two actors and two stores whose contents change at every step. The reader has to keep "what's in Postgres" and "what's in Redis" in their head, three times over.
- **Likely mistake:** missing *why* A's cache write is older (A wrote Postgres first), or mixing the two-writer race (fixed by deleting) with the reader-writer race (not fixed).
- **What it shows:** two columns of actors, and two boxes, "Postgres" and "Redis", each holding a version number. Tabs pick the order of a write's two steps; Back and Next move through the interleaving; a strip at the bottom says "Redis agrees with Postgres" or "stale until the TTL ends".
  1. **Delete the key, then write Postgres** (line 44): writer deletes; reader misses, reads v1, stores v1; writer saves v2. End: Postgres v2, Redis v1.
  2. **Write Postgres, then overwrite the key** (line 46): A saves v2; B saves v3; B sets the key to v3; A sets it to v2. End: Postgres v3, Redis v2.
  3. **Write Postgres, then delete the key** (the lab): A saves v2; B saves v3; B deletes; A deletes; a read misses and loads v3. End: both v3.
  4. **The race that's left** (line 46): reader misses, reads v1; writer saves v2 and deletes the key (nothing there yet); reader stores v1. End: Postgres v2, Redis v1.
- **First frame:** tab 2 at its last step, both boxes visible with v3 and v2 and the four steps numbered on the lanes. As a still, that's the picture of the race. If a stepper must start at step 0, the still loses its point: start it at the end, with Back.
- **Facts:** chapter lines 40 to 46; DDIA chapter 11 pages 452 to 453 (the reference the chapter cites for tab 2). Version numbers are labels for old and new, not data.
- **Where it goes:** right after the sentence that ends "whichever write lands last, the next read loads it from Postgres." (splitting the paragraph before "One rarer race remains"), or after the whole paragraph. Beside it: "Step through each order and compare the two boxes at the end."
- **Words it makes redundant:** line 46's step list ("A writes the database, B writes the database, B updates the cache, then A updates the cache") could shrink to a sentence, but keep the DDIA citation on it.
- **Spoilers:** Check 1's answer is the two-writer race, and line 46 already gives it in full, so the picture adds nothing to it. Tab 4 must end at "stale until the TTL ends; Hard problem 1 closes this": no version check, no lease, no `WATCH`. Hard problem 1's extra observation, that single flight widens the window, stays out.

### Candidate 8.2 · Where p99 falls when 95% of reads are hits (rank 3, static, S)

- **Where:** heading "Hit rate and p99: what the cache buys", the paragraph that opens "Look at the p99 with one read at a time: the cache didn't improve it." (line 85).
- **Why words struggle:** a percentile is a position in a sorted list, and the paragraph asks the reader to sort a mixture of two kinds of read in their head. The result (a 95% hit rate, and no gain in p99) looks like a mistake in the table.
- **Likely mistake:** expecting p99 to improve in proportion to the hit rate, as an average would.
- **What it shows:** 100 small bars, one per read out of a hundred, sorted from fastest to slowest. The first 95 are short and labeled "hits: one Redis GET". The last five are tall and labeled "misses: a GET, the Postgres read, a SET". Markers at the 50th bar (p50, a hit) and the 99th (p99, a miss). A dashed line shows a Postgres read alone, between the two heights.
- **Facts:** the 95% hit rate (line 83); what a miss costs (line 85); bar heights from Hard problem 5's approximate costs, 0.05, 0.25 and 0.35 ms (line 345), labeled "approximate". Those are the chapter's own numbers for exactly this.
- **Where it goes:** right after the sentence that ends "a Redis GET, the Postgres read, then a Redis SET." Beside it: "Find the 99th bar: with five misses in a hundred, it's always a miss."
- **Spoilers:** static on purpose. A hit-rate slider would answer the Write-up's last question ("What hit rate would you need before the cache helped the p99 at one read at a time?") and most of Hard problem 5. Check 2 asks why p99 didn't improve; line 85 answers it word for word already.

### Candidate 8.3 · A thousand misses at once (rank 2, interactive, S to M)

- **Where:** heading "TTLs, jitter and stampedes", the paragraph that opens "A **stampede**, or thundering herd, happens when a popular key expires." (line 65).
- **Why words struggle:** four ideas in a row: the stampede, single flight in one process, several copies each with its own guard, and a lock with `NX EX`.
- **Likely mistake:** thinking the promise map protects the database once there are several copies of the app, or thinking waiting requests become hits.
- **What it shows:** a row of request dots reaching the app at the same moment a key expires, then the arrows that go on to Postgres. Buttons: "No guard" (every dot gets its own arrow) and "Single flight" (one arrow; the other dots gather around one promise, then all are answered). Label the dots "1,000 requests", as the text does.
- **First frame:** both states side by side as a static would be just as good. If the builder finds that the two panels fit in one still, make it static.
- **Facts:** chapter line 65; the starter's TODO, "Concurrent misses for the same note must share ONE store read ... Each of them still counts as a miss" (line 188 to 189).
- **Where it goes:** right after the sentence that ends "and every other miss for that key waits for the same promise." Beside it: "Same burst, one arrow to Postgres instead of a thousand."
- **Spoilers:** Check 4 asks what happens without the guard, and why it doesn't fully fix things with three copies. Leave the three-copies case out of the picture. Hint 1 (the `Map` and `.finally()`) isn't shown.

### Weaker ideas, not recommended

- **The four caching patterns** (table, lines 48 to 53): the table plus line 55 is enough. Rank 1.
- **Tail amplification**, 0.99^100 ≈ 37% (line 71): a small curve of "chance that at least one call is slow" against the number of calls would be pleasant. Rank 1: the arithmetic is short and clear.

## Chapter 9 · Background jobs and queues

### Existing picture

`ch09-job-lifecycle.png`, the life of a job: stream, worker, succeeded, dead letters, delayed retries, crash and takeover. Key names match `starters/ch09/queue.mjs` (`jobs`, `jobs:delayed`, `jobs:dead`), 60 s matches `claimIdleMs`. Legible, nothing overlaps, well placed. One label works against the text: the sentence under it says "Every path out of the worker ends in an ack, except a crash" (line 83), but only the Succeeded box shows an ack, and it says "XACK, only now". A reader can conclude that a failed or dead job isn't acked. Fix in place: add "then XACK" to the "fails, retry" arrow or the `jobs:delayed` box, and to the `jobs:dead` box.

### Candidate 9.1 · A stream, a group and its pending list (rank 3, interactive, M to L)

- **Where:** heading "Redis Streams in five commands", opening "A Redis stream is an append-only log: not log messages, but a list of entries that only grows at the end." (line 34).
- **Why words struggle:** five new commands act on three things that aren't visible: the log (which never shrinks), the group's place in it, and the pending list (who holds what, and for how long). The transcript at lines 48 to 67 shows replies, not state. The paragraph after it (line 69) describes the state in words, and the takeover only as a "would".
- **Likely mistake:** thinking `XREADGROUP` or `XACK` removes the entry from the stream (each removes nothing; the ack clears the *pending list*), or that `bob` gets `(nil)` because the stream is empty.
- **What it shows:** top, the stream as a row of entry boxes, with a marker "last given to the group". Under it, the pending list as a small table: entry, held by, idle for. At the sides, two workers, `anna` and `bob`. Buttons, each labeled with its command:
  - "XADD a job": appends a box.
  - "anna reads" and "bob reads" (`XREADGROUP ... >`): the next entry after the marker goes on the pending list under that name, and the marker moves. With none left, the reply is `(nil)`.
  - "anna acks" (`XACK`): the row leaves the pending list; the box stays in the stream, now dimmed.
  - "anna crashes": her row stays, and its idle time starts to count when the reader presses "wait 60 s".
  - "bob claims" (`XAUTOCLAIM ... 60000`): works only when the idle time has reached 60 s; the row changes hands.
  A line at the bottom shows the last reply, as the transcript does.
- **First frame:** three jobs in the stream (A, B, C), A acked, B held by `anna`, C not given out yet. That still shows all three states at once, which is the whole idea.
- **Facts:** chapter lines 34 to 71, the command table and the real transcript; `starters/ch09/queue.mjs` (group `workers`, start at `0`, 60,000 ms); Redis's docs for streams, `XREADGROUP`, `XAUTOCLAIM`.
- **Builder's check:** model it as pure functions (add, read, ack, claim) and run the same sequence of commands against the sandbox's Redis, comparing replies and `XPENDING`.
- **Where it goes:** right after the sentence that ends "`bob` could take it with `XAUTOCLAIM`. After the `XACK`, the list is empty." (line 69). Beside it: "Crash `anna`, wait, and let `bob` claim her job. Then look at the stream itself: nothing ever left it."
- **Words it makes redundant:** none; the transcript is worth typing.
- **Spoilers:** none of `processOnce` shows (attempts, dead letters, retries are left out). Don't offer "start the group at `$`" (Break it 3), trimming (Hard problem 2) or renewing a claim (Hard problem 3). The Write-up asks the learner to mark every crash point in *an import's* life; this shows only a worker dying while it holds an entry, which the existing picture shows too.

### Candidate 9.2 · Retries that spread out (rank 2, interactive, M)

- **Where:** same heading, the paragraph that opens "Retries wait longer each time, with randomness, which is called **exponential backoff with jitter**." (line 79).
- **Why words struggle:** a formula, four numbers, a total, and two separate reasons (why the wait grows, why it's random) in seven sentences. "A random time up to 2^(n−1) seconds" is easy to misread as "2^(n−1) seconds plus a bit".
- **What it shows:** a time axis from 0 to 15 seconds. Fifty dots, jobs that all failed at second 0. Buttons: "No randomness" (retries at exactly 1, 3, 7 and 15 s: four tall stacks) and "Full jitter" (each wait drawn from 0 to 1, 2, 4 and 8 s: a spread that thins out), and "Draw again".
- **First frame:** the two rows one above the other, one draw already made. If that reads well, buttons beyond "Draw again" aren't needed.
- **Facts:** chapter line 79; `backoff` in `starters/ch09/queue.mjs` lines 7 to 9, which is complete code in the starter: `Math.random() * Math.min(300_000, 1000 * 2 ** (attempt - 1))`. Four retries follow a first attempt when `maxAttempts` is 5. The "no randomness" row uses the top of each window: 1, then 1 + 2, and so on, reaching the chapter's 15 seconds. Fifty is a drawing choice, so label it "50 jobs that failed together", not as a measurement. Use a seeded generator so the still never changes.
- **Where it goes:** right after the sentence that ends "and hits the recovering service all at once." Beside it: "Each stack in the top row is a wave of requests hitting a service that's just coming back."
- **Spoilers:** Check 4 asks why the delay is random; line 79 answers it already. No lab code is given away (`backoff` ships complete).

### Candidate 9.3 · When the ack comes: three crashes (rank 2, static, S)

- **Where:** heading "At most once, at least once, exactly once", opening "A worker takes a job, does it, and then tells the queue it's done." (line 20), and "A crash can always land after the work but before the ack." (line 28).
- **Why words struggle:** the table's three rows differ only in *when* two events happen relative to a crash, which is a timeline.
- **What it shows:** three short timelines, one per row of the table, each with "take", "work", "ack" and a crash mark, then what a second worker sees:
  1. Ack first, crash during the work: nothing pending, the job is lost.
  2. Ack last, crash between work and ack: handed out again, the work happens twice.
  3. The same crash, with a handler that's safe to repeat: handed out again, the second run finds the work done and changes nothing.
- **Facts:** table at lines 22 to 26 and lines 28 to 30.
- **Where it goes:** right after the table. Beside it: "Rows two and three crash at the same moment; only the handler differs."
- **Spoilers:** Check 1 asks why the worker acks last and what it costs; the table answers it. The Write-up's crash points are per line of the learner's code, which this doesn't show. Keep row 3 generic: "finds the work done", not "the note already has the job's id".

### Weaker ideas, not recommended

- **How many workers?** Hard problem 5's answer. Leave out.
- **The outbox** (line 100): Chapter 26 builds it, and Hard problem 1 asks for it here.
- **Snapshots against the append-only file** (lines 91 to 93): two sentences do it. Rank 1.

## Chapter 10 · API design

### Existing picture

`ch10-idempotency-keys.png`, a decision flow: claim the key, then run, replay, 422 or 409. It matches the table at lines 45 to 51 and `starters/ch10/idempotency.mjs`'s TODO. Legible, no overlaps. Two small points: the arrow to "Replay the saved answer" leaves the box slightly above its middle, and there's no label on it (the words "key already taken: read the saved row" sit under the box instead of beside the arrow). Neither misleads. It shows one request choosing a branch, not two requests racing, and the race is what the next paragraph has to explain.

### Candidate 10.1 · Two requests, one key: check-then-insert against one INSERT (rank 3, interactive, M)

- **Where:** heading "Idempotency keys: safe retries for POST", the bullet that opens "**Claim the key in one statement.** `INSERT ... ON CONFLICT DO NOTHING` lets exactly one request insert the row." (line 59).
- **Why words struggle:** seven sentences describe two interleavings, a unique index, a wait, and what an uncommitted row looks like to someone else, before the book has taught isolation (Chapter 21). It's the hardest paragraph in the chapter for a newcomer to databases.
- **Likely mistake:** "Node runs one thing at a time, so check-then-insert is safe" (the two `await`s interleave), or "put it in a transaction and it's fixed", which the bullet denies in one dense sentence.
- **What it shows:** two lanes, "Request 1" and "Request 2", with the same key, and the `idempotency_keys` table between them with its one possible row. Two tabs; Back and Next.
  - **SELECT, then INSERT:** 1 selects: no row. 2 selects: no row. 1 goes on to insert. 2 goes on to insert too. End: "Both saw no key, so both believed they were first."
  - **INSERT ... ON CONFLICT DO NOTHING:** 1 inserts: the index checks the key as the row goes in, 1 row. 2 inserts the same key: it waits for 1's commit, then 0 rows. End: "1 claimed the key and runs. 2 reads the saved row instead."
- **First frame:** the first tab after both `SELECT`s: two lanes that both read "no row", table empty. It shows the gap as a still.
- **Facts:** chapter line 59; `starters/ch10/migrations/003_idempotency_keys.sql` (primary key on owner and key); PostgreSQL docs, `INSERT`, "ON CONFLICT Clause", and "Read Committed Isolation Level" (a `SELECT` sees only rows committed before it began).
- **Where it goes:** right after the bullet, that is, after "Chapter 21 covers isolation levels." If a widget can't sit inside a list, put it right before "Four details make it correct:" and add "the first of them, in slow motion". Beside it: "Step both requests to the moment each one looks for the key."
- **Accuracy:** with this table, the second plain `INSERT` fails on the primary key, so check-then-insert ends in an error, not in two notes. Don't draw two notes.
- **Spoilers:** Break it 2 has the learner find that failure (`duplicate key value`, answered as 500). End the first tab at "both believed they were first" and let the lab show the rest. The starter's TODO already names the `INSERT ... ON CONFLICT` claim. Nothing about leases (Hard problem 1).

### Candidate 10.2 · A list that moves under you: offset and cursor (rank 2, interactive, M)

- **Where:** heading "Pagination: offsets shift, cursors don't", the table (lines 18 to 23), row "A note added while you scroll".
- **Why words struggle:** it's a change between two requests. The reader knows the symptom ("An infinite scroll that showed the same post twice") and has to work out the cause from a table cell.
- **What it shows:** a feed of seven notes, n7 at the top to n1, three per page (the lab's own test data). A bracket marks page 1 on two copies of the list, "offset" and "cursor". Buttons: "Someone adds a note", "Load page 2", "Start again". With offset, the bracket is "skip 3, take 3", counted from the top; with a cursor, it's an arrow pointing at the last note seen. Notes already seen are tinted; a repeated one is marked "again".
- **First frame:** page 1 loaded, one note added, page 2 loaded in both lists: the offset list has one note marked "again", the cursor list none.
- **Facts:** chapter lines 18 to 27; `starters/ch10/test/ch10.test.mjs` lines 59 to 90 (seven notes, limit 3).
- **Where it goes:** right after the table (before "The lab's cursor marks the last note of a page"). Beside it: "Add a note, then load page 2 in each list."
- **Spoilers:** Check 1 asks why you see a note twice with offsets but not with a cursor, and the table two lines above has already said it. Keep deletion out: that offsets also *skip* rows is Break it 1's finding. Don't show SQL or the cursor's fields (Hint 1).

### Candidate 10.3 · Four bytes on the wire (rank 2, static, S)

- **Where:** heading "Contracts: OpenAPI and protobuf", the paragraph that opens "On the wire, a field is sent as its number, not its name" (line 87).
- **Why words struggle:** "The first byte holds the field number, 2, and the kind of value" names a byte, `12`, that doesn't look like a 2. A reader who tries to check it can't.
- **What it shows:** the 14 characters of `{"title":"Hi"}` as 14 cells, and below them the four cells `12 02 48 69`. The first byte opens into its bits, `00010` (field 2, `title`) and `010` (a value with a length). Then `02` is the length, `48` is H and `69` is i. A line links `title` in the JSON to the field number.
- **Facts:** chapter line 87; the `.proto` at lines 76 to 85 (`title = 2`); protobuf's encoding guide, and Chapter 18 line 37, `field_number << 3 | wire_type`. `2 << 3 | 2` is 18, which is `0x12`.
- **Where it goes:** right after the sentence that ends "The JSON `{\"title\":\"Hi\"}` takes 14 bytes." Beside it: "The name `title` never leaves your machine: only its number does." That also prepares the next sentences about reusing a number.
- **Spoilers:** none in this chapter. Chapter 18's lab decodes these bytes by hand; its lesson gives the same formula, so one worked byte here takes nothing away. Don't make it a decoder for typed input: that is Chapter 18's Step 1.

### Weaker ideas, not recommended

- **Page 1,000 in the index:** a strip of rows read and thrown away against one jump down a B-tree (lines 22 and 27). Rank 1 beside 10.2, and a page-number slider would answer Hard problem 5.
- **A GraphQL query as a tree of resolvers** (lines 100 to 102): Hard problem 4 asks the learner to count those queries.
- **REST, gRPC, GraphQL:** the table does the job.

## Chapter 11 · Observability

### Existing picture

`ch11-request-signals.png`, a real cache miss as a waterfall, with its log line and its metric. The ids, 7.1 ms and 7.2 ms match the log line at line 26 and the text at line 19. Two problems:

1. **The title contradicts the text and the picture.** "One request, three signals, joined by one trace id", but line 15 says "Metrics don't carry trace ids", and the picture's own arrow says "counted by route and time, with no id". Better: "One request, three signals: a trace id joins the first two". The same words are in the caption (line 17) and in `DIAGRAMS` in `tools/postprocess_book.py`.
2. Small: the 2 ms gridline runs through "no span: mostly the sign-in check", and that label's end sits almost against the `cache.get` bar.

### Candidate 11.1 · Reading the p99 query from the inside out (rank 3, interactive, M)

- **Where:** heading "Metrics, histograms and cardinality", the paragraph that opens "These are the queries you'll run in Grafana. Prometheus renames OpenTelemetry's metrics on the way in" (line 73), and the first row of the table after it (line 77).
- **Why words struggle:** `histogram_quantile(0.99, sum by (le, http_route) (rate(..._bucket[5m])))` is four nested steps, and the paragraph explains them in prose, in a different order from the one they run in, with cumulative buckets explained in the middle. A frontend engineer reads nested calls well, but not without seeing the value each one returns.
- **Likely mistake:** taking `le` buckets as separate rather than cumulative; not knowing what `sum by (le)` keeps; believing the query averages the copies.
- **What it shows:** the query on top, with one layer highlighted at a time, and under it the small table that layer returns. Back and Next. Use the chapter's own two copies (line 67): copy A answered 990 requests in 10 ms, copy B 10 requests in 1 second.
  1. `..._bucket[5m]`: one counter per copy and bucket, cumulative. A: `le="0.01"` 990, `le="1"` 990. B: `le="0.01"` 0, `le="1"` 10. (Show the buckets 0.01, 0.75, 1 and +Inf; say the rest are folded away.)
  2. `rate(...)`: the increase per second over five minutes. Show the counts as "per 5 minutes", so the numbers stay whole.
  3. `sum by (le)`: the copies' rows merge. `le="0.01"` 990, `le="1"` 1,000.
  4. `histogram_quantile(0.99, ...)`: 99% of 1,000 is the 990th request, and it falls at the end of the bucket up to 0.01 s. Answer: 10 ms, the chapter's "real p99". A crossed-out "average of the two p99s: 505 ms" sits beside it.
- **First frame:** all four small tables stacked in order, with step 1 highlighted. If four don't fit legibly, start at step 3, where the merge is visible.
- **Facts:** chapter lines 63, 67 and 73 to 77; `DURATION_BUCKETS` in `starters/ch11/telemetry.mjs` (0.005, 0.01, ... 0.75, 1, ...); Prometheus docs for `rate`, `histogram_quantile` and cumulative `le`.
- **Builder's check:** implement `histogram_quantile` as a pure function (linear interpolation inside the bucket) and compare with Prometheus in `otel-lgtm`, or with its documented rule. With all 990 in the bucket from 0.005 to 0.01, the 990th interpolates to exactly 0.01.
- **Where it goes:** right after the table of queries (line 80), before "The last query uses `max`". Beside it: "Step through the first query from the innermost call outward."
- **Spoilers:** Check 3 asks how to get one p99 from three copies, and line 67 has said it: add the bucket counts, then take the percentile. Nothing new. Hard problem 3 (the alert) isn't touched.

### Candidate 11.2 · Whose span is current? One thread, two requests (rank 3, interactive, M)

- **Where:** heading "Traces and spans", opening "Inside one process, the hard part is knowing which span is current, so that a new span gets the right parent." (line 43).
- **Why words struggle:** it's interleaving in time. "A global variable for the current span would hold Bob's by the time Ada's request resumes" is one sentence for a five-step sequence, and the fix, `AsyncLocalStorage`, is unknown to most frontend engineers.
- **Likely mistake:** thinking a single-threaded server can't mix up two requests.
- **What it shows:** one horizontal strip, "Node's one thread", with blocks in order. Below it, two rows: "a global variable" and "the context", each showing which span is current at that moment. Steps:
  1. Ada's request starts. Global: Ada. Context: Ada.
  2. Ada's sign-in check waits for Postgres. The thread is free.
  3. Bob's request starts. Global: **Bob**. Context: Bob, in Bob's chain of calls.
  4. Bob waits for Postgres.
  5. Ada resumes and calls `store.get`. Global: Bob, so Ada's `store.get` lands under Bob's request. Context: Ada, so it lands under hers.
- **First frame:** step 5, with all blocks drawn and both rows' answers for `store.get`: "parent: Bob's request" in one, "parent: Ada's request" in the other.
- **Facts:** chapter lines 41 to 45; Node's docs for `AsyncLocalStorage`.
- **Where it goes:** right after the sentence that ends "Whatever you start inside `context.with(...)` sees that context, through every `await` and callback." Beside it: "At step 5, ask each row who Ada's `store.get` belongs to."
- **Words it makes redundant:** none. The React context comparison should stay.
- **Spoilers:** Break it 1 calls `next()` outside `context.with`, and line 45 already says what happens. Don't show the middleware's code (Step 2, Hint 2). Following a job into the worker is Hard problem 1.

### Candidate 11.3 · What a histogram keeps, and what it guesses (rank 2, interactive, M)

- **Where:** same heading as 11.1, the paragraph that opens "**Histograms estimate percentiles.** In Chapter 8 you kept every latency and computed an exact p99." (line 63).
- **Why words struggle:** "assuming values spread evenly inside the bucket" is a geometric statement. The worked example (22 ms) is clear once drawn: it's four fifths of the way across a bar.
- **What it shows:** three bars side by side on a millisecond axis, 0 to 5, 5 to 10 and 10 to 25, holding 60, 35 and 5 requests. A slider picks the percentile from p1 to p99. A marker counts requests from the left, finds the bucket, and slides across it in proportion. A readout: "p99: 10 + 4/5 × 15 = 22 ms. The true value is somewhere from 10 to 25 ms."
- **First frame:** p99, with the marker four fifths across the last bucket and the whole bucket shaded as "it could be anywhere here".
- **Facts:** chapter line 63, all three counts and the arithmetic.
- **Where it goes:** right after the sentence that ends "The true p99 could be anything from 10 to 25 ms." Beside it: "Drag from p95 to p99: the answer more than doubles, on the word of four requests." (p95 is exactly 10 ms, p99 is 22 ms.)
- **Spoilers:** Check 4 asks *why* 2 ms reads showed a p99 of 4.95 s with the default buckets, and Break it 3 returns to it. Don't add a bucket switch: with this picture, the learner can work that answer out alone.
- **Overlap:** 11.1's step 4 uses the same interpolation. If only one is built, build 11.1.

### Candidate 11.4 · What Grafana will look like (rank 2, image, M)

- **Where:** heading "Step 6: see it in Grafana", the bullet that opens "**A trace:** open Explore, in the left menu, and choose Tempo in the list at the top." (line 336).
- **Why words struggle:** it's a tour of an unfamiliar tool in words: a left menu, a list at the top, a blue button at the top right, a Trace ID link. The learner also needs to know what a *right* result looks like.
- **What it shows:** one real screenshot of Tempo in Explore with a `GET /notes/:id` trace open, `cache.get` and `postgres.get` nested, taken from a run of the reference app against `grafana/otel-lgtm` in the sandbox. A second, of the p99 query in Prometheus with one line per route, is worth it only if the first earns its place. Crop to the panel, and number the three clicks if the image is drawn over.
- **Facts:** a real run; line 336 to 338 for the clicks. Note the image's version in the caption, since Grafana's layout changes.
- **Where it goes:** right after that bullet. Beside it: "You should see something close to this. The gap before `cache.get` is the sign-in check."
- **Spoilers:** none, but it shows the first read the learner is about to make, so keep the second read (`cache.get` alone) in words.

### Weaker ideas, not recommended

- **Where each signal goes** (line 88): app to the Collector on 4318, then Prometheus, Tempo and Loki, then Grafana on 3000, with logs leaving through stdout. A small static. Rank 1: the paragraph is clear, though it would help someone debugging Step 6.
- **`traceparent` taken apart** (line 47): four labeled pieces. Rank 1.
- **Cardinality** (line 69): 36 combinations × 17 series = 612, against 3.4 million. The numbers speak in text. Rank 1.
- **Averaging p99s** (line 67): covered by 11.1.

## Chapter 12 · Load testing and finding bottlenecks

### Existing picture

`ch12-knee.png`, p99 of tag pages against load, for the three versions. The quoted points match the text: 306 ms at 200, 212 and 707 ms at 250 before the fixes, a pass at 300 and a fail at 400 with the index, about 8 ms at 400 and just over 200 ms at 800 with both. Legible, nothing overlaps, well placed. One label is loose: the axis says "Requests per second the test sent", but the chapter names runs by `RATE`, which counts only the reads (line 42: `RATE=200` sends about 220 in all). "Reads a second (`RATE`)" would be exact. Chapter 25's knee chart says "Requests a second, in all", so the two axes really do differ.

### Candidate 12.1 · The one-second freeze, seen by two tests (rank 3, interactive, M)

- **Where:** heading "Open and closed load models", the paragraph that opens "Say a server answers every request in 10 ms, but freezes for 1 second in the middle of a 10-second test." (line 30).
- **Why words struggle:** the finding is about requests that were *never sent*, over time. Words can only list the totals (900 and 1,000, 10 ms and 900 ms), and the reader has to rebuild the timeline to believe them.
- **Likely mistake:** thinking the closed test is wrong because it has fewer requests, not because it goes quiet exactly when the server is slow.
- **What it shows:** time on the x-axis, 0 to 10 seconds, with the freeze as a shaded band from 4.5 to 5.5. Latency on the y-axis. Each request is a dot at the moment it was (or should have been) sent. Buttons: "Closed: one user, next request after the answer" and "Open: 100 a second, whatever happens".
  - Closed: a flat row of dots at 10 ms, one dot near 1 second at the start of the freeze, then a gap with no dots at all, then flat again. Readout: 900 sent, 1 slow, p99 10 ms.
  - Open: the same flat row, and during the freeze a sloping line of 100 dots, from about 1 second down to 10 ms. Readout: 1,000 sent, 100 slow, p99 about 900 ms.
  In the closed view, draw the 99 missing requests as hollow dots, labeled "never sent".
- **First frame:** the open view on top and the closed view under it, sharing the time axis, both complete. As a still, the pair is the whole lesson. The control can then be a slider for the freeze's length (0 to 2 seconds) with the readouts recomputed.
- **Facts:** chapter lines 23 to 30; DDIA chapter 1 page 16, cited there.
- **Builder's check:** compute it, don't draw it by hand: closed gives 900 (9 seconds of back-to-back 10 ms requests, one of them caught), open gives 1,000, with waits that shrink evenly through the freeze. Nearest-rank p99 over 1,000 is about 0.91 s, the text's "about 900 ms". **Assumption to state in the code:** after the freeze, the server answers all waiting requests at once, 10 ms each. A server that took them one at a time at 100 a second would never clear the line, and the text's numbers don't describe that.
- **Where it goes:** right after the sentence that ends "The closed test left out the other 99 slow requests that real users would have sent. That's the omission." Beside it: "Count the hollow dots: those are the slow requests the closed test never reported."
- **Spoilers:** Check 1 asks why a closed test reports better latency; lines 25 to 32 already say. Break it 1 is measured on the real app, so it isn't spoiled.

### Candidate 12.2 · What Postgres had to read for one page (rank 3, interactive, M)

- **Where:** heading "Finding the bottleneck", the three paragraphs from "The `Seq Scan` read every tag link of every user." (line 78) to "The index lets Postgres find a tag's notes without reading the whole table, which fixes rare tags." (line 96).
- **Why words struggle:** it's the densest page of Part II: a plan with a hashed subplan, two causes, planner statistics, and a two-by-three table whose cells each stand for a different access path. The counts (378,621, 80,401, 2,343, 2,000, about 50, 21) are spread over four paragraphs.
- **Likely mistake:** believing the index alone fixed everything, or that the rewrite is faster because it's "less SQL", rather than because it lets Postgres start from the user's notes and stop early.
- **What it shows:** two strips. Top: "tag links, every user's", 378,621 long, with the tag's share marked. Bottom: "this user's 2,000 notes, newest first". Two controls: version (Before, With the index, Index and rewrite) and tag (`work`, `astronomy`). The part of each strip that Postgres reads is filled with the accent, and a line says what it does and how long it took:

  | | `work` (80,401 links) | `astronomy` (2,343 links) |
  | --- | --- | --- |
  | Before | reads all 378,621 links, hashes 80,401, then walks the notes. 97 ms | reads all 378,621, hashes 2,343, then walks the notes. 66 ms |
  | With the index | jumps to the tag's 80,401 links and hashes them. 43–52 ms | jumps to 2,343 links and hashes them. 3–4 ms |
  | Index and rewrite | walks the newest 50 or so notes, checks each, stops at 21. 0.5–0.7 ms | reads the tag's 2,343 links once and matches them with the user's notes. 2–3 ms |

- **First frame:** Before, `work`: the top strip fully filled, for a page of 20 notes.
- **Facts:** chapter lines 59 to 96: the plan, the counts and the table of times. Draw the strips to scale, and let 50 out of 2,000 be a sliver; that's the point. Don't invent buffer counts or plan node times beyond the quoted plan.
- **Where it goes:** right after the paragraph that ends "Reading the tag's 2,343 links once, and matching them with the user's notes, costs less." Beside it: "Switch the version with `work` selected and watch where Postgres starts reading."
- **Words it makes redundant:** possibly the last three sentences of line 96, which narrate the same comparison. Trim only if the widget carries the counts.
- **Spoilers:** Check 4 asks why the index fixed rare tags but not popular ones, and line 96 has answered it with the same numbers. No SQL is shown; Step 5 and Hint 2 give the shape of the rewrite anyway. Break it 3 and 4 use the tests' smaller data set, so no overlap.

### Candidate 12.3 · One slow query, everyone waits (rank 2, static, S)

- **Where:** heading "Each fix moved the knee", the bullet that opens "**One slow query slows every route.** At 200 a second, before the fixes" (line 106).
- **Why words struggle:** "head-of-line blocking" is named by reference to Chapter 2's lost packet, and the queue is invisible. The surprise (a 2 ms cache hit with a p99 of 173 ms) needs a picture of where it waited.
- **What it shows:** the pool as ten slots, all held by tag queries, and a line in front of it: more tag queries, with one small "single note, about 2 ms" request behind them. Next to it, its latency split into two pieces, waiting and working.
- **Facts:** this chapter's line 106; Chapter 8's line 85 for how a full pool of 10 makes queries queue.
- **Where it goes:** right after the bullet, or right after the sentence "The tag query held Postgres's CPU and the pool's 10 connections, and everything else waited behind it." Beside it: "The fast request did 2 ms of work; the rest of its time it stood in line."
- **Spoilers:** Check 3 asks why single-note reads slowed though they came from the cache. Its answer adds a fact the lesson doesn't state: each read still checks the *session* in Postgres. Don't label the request with that. Hard problem 5's averages (2.7 and 5.3 connections) stay out: write "a busy moment", not a count of how often it happens.

### Weaker ideas, not recommended

- **Latency against utilization**, 20 ms at 50%, 100 ms at 90%, 1 s at 99% (line 17): a natural slider, but "Chapter 25 gives the formula" and has a knee chart of its own, and this chapter's picture is a knee too. Rank 1.
- **A real k6 summary as an image** (Step 3, line 202): the learner sees it in their own terminal minutes later. Rank 1.

## Chapter 13 · Containers, scaling and how services run

### Existing picture

`ch13-compose.png`, the Compose stack: browser, nginx, three app copies, two workers, Postgres and Redis. Copies, names and arrows match `starters/ch13/compose.yaml`. Legible, no overlaps, well placed. One gap: the subtitle says "compose.yaml as it runs", and line 303 has the reader count nine containers, but the picture has eight. Grafana's `lgtm`, with its own port 3000 and the telemetry arrow into it, is missing. Add the box, or say "Grafana's container isn't shown". The box line "restarts any that exits by itself" is true of every box shown (each has `restart: unless-stopped`).

### Candidate 13.1 · Where SIGTERM stops: three ways to write CMD (rank 3, interactive, M)

- **Where:** heading "PID 1 and signals", the table (lines 52 to 56) and the two paragraphs after it, from "Normally, SIGTERM ends a process that has no handler for it. Linux makes an exception for PID 1" (line 60) to "Of these three, only the exec form lets your shutdown code run." (line 62).
- **Why words struggle:** three process trees and one signal moving through them, with a rule (PID 1 is special) that turns the reader's intuition upside down. The table gives the outcomes, and the paragraphs give the causes, for each tree in turn.
- **Likely mistake:** thinking `npm start` works because the container stops quickly, or that the shell form fails because the shell "blocks" the signal rather than ignoring it as PID 1.
- **What it shows:** a container box holding a process tree, with PID 1 at the root. Three tabs. Next steps through `docker stop`:
  - **Exec form:** Docker sends SIGTERM to PID 1, which is Node. Node runs its shutdown, exits 0. Measured: 0.19 s.
  - **Shell form:** PID 1 is `/bin/sh -c node server.mjs`, with Node as its child. SIGTERM reaches the shell, which has no handler, and as PID 1 it never gets it. Nothing moves. Ten seconds later, SIGKILL. Measured: 10.2 s, exit code 137. Node never heard a thing.
  - **`npm start`:** npm is PID 1, then a shell, then Node. SIGTERM reaches npm, npm passes it to its shell, the shell dies, npm exits, and Linux kills Node with it. Measured: 0.7 s, exit code 1. Node never heard a thing.
- **First frame:** all three trees side by side, each with the SIGTERM arrow drawn to the process where it stops, and the measured time and exit code under it. That still is the table and both paragraphs at once; the stepping is a bonus. If size has to give, build this as a static (S).
- **Facts:** chapter lines 50 to 62 (all six measurements); Linux `kill(2)` and `pid_namespaces(7)` for PID 1's signals.
- **Where it goes:** right after the table, before "An exit code of 0 means success." Beside it: "In each tree, find the last process the signal reaches."
- **Words it makes redundant:** little. Keep both paragraphs; the picture lacks the *why* for PID 1.
- **Spoilers:** Check 1 asks about the 10 seconds and 137, and the table answers it. The starter `Dockerfile` already says to use the exec form. Zombies and `init: true` stay in text.

### Candidate 13.2 · Which layers rebuild (rank 2, interactive, S to M)

- **Where:** heading "Images and layers", opening "A Dockerfile is a list of steps for building an image, and each step that changes files makes a **layer**" (line 21).
- **Why words struggle:** "reuses one as long as that step and everything before it are unchanged" is a rule about order. The reader has to run it in their head for two orders and two kinds of change.
- **What it shows:** two stacks of layers side by side. Left: base image, `package*.json`, `npm ci` (69 MB), your code (under half a megabyte). Right: base image, your code, `npm ci`. Buttons: "Change one line of code" and "Change a dependency". Reused layers keep a quiet outline; rebuilt ones fill with the accent, from the changed one upward. A readout gives the chapter's two times for the code change: 0.36 s and 7.2 s. For the dependency change, both stacks rebuild `npm ci`, with no time shown, since the chapter has none.
- **First frame:** after "Change one line of code": left, one layer rebuilt; right, two.
- **Facts:** chapter line 21 (sizes, times, the rule). The base is most of the image's 408 MB (line 44).
- **Where it goes:** right after the sentence that ends "because every rebuild ran `npm ci` again." Beside it: "Change a line of code in both, and count what rebuilds."
- **Spoilers:** Check 2 asks why `npm ci` goes before the code; line 21 answers it. The starter's TODO spells out the order. Show layer names, not finished Dockerfile lines.

### Candidate 13.3 · A container isn't a small computer (rank 2, static, S)

- **Where:** heading "You already ship bundles", the paragraphs from "A running container is an ordinary Linux process with a private view of the machine." (line 15) to "and your containers run inside it." (line 17).
- **Why words struggle:** nesting. On the learner's Mac there are four levels (macOS, a Linux virtual machine, its kernel, containers), and the text has to say that a container isn't a virtual machine and then, in the same paragraph, that your containers run inside one.
- **What it shows:** two stacks. Left, "a Linux server": hardware, one kernel, and on it three containers, each a box around one process with "private: process ids, files, network". One process carries both of its names: "process 1 in here, 48213 out there". Right, "your Mac": macOS, one Linux virtual machine (Colima or Docker Desktop) with its own kernel, and the same three containers inside it.
- **Facts:** chapter lines 15 to 17 (48213 is the chapter's example).
- **Where it goes:** right after line 17's paragraph. Beside it: "Look for the kernel: containers share one, and on a Mac it's the virtual machine's."
- **Spoilers:** none.

### Weaker ideas, not recommended

- **A copy dies mid-request: what nginx does** (lines 90 to 92): it's a real decision (did the request go out yet, and is the method safe to repeat?), and a small picture would help. But the Write-up asks the learner to tell exactly that story, "what nginx sees, what Docker does, what the user sees for a GET and for a POST", Check 4 asks why not for a POST, and Hard problem 1 has them build the rule. Rank 2 for the reader, but leave it to them.
- **Restart waits, Docker's and the supervisor's** (line 72): Hard problem 5's answer.
- **The table that maps Compose to Kubernetes and Cloud Run** (lines 108 to 114): works as a table.

## Chapter 14 · Designing code

### Existing picture

`ch14-event-loop.png`, the call stack, the microtask queue, the task queue, libuv's pool and the kernel. Legible, well placed, no overlaps. Two gaps against the text:

1. Line 54 says "the diagram draws all three as one task queue", naming poll, check and timers. The Task queue box lists timers, finished I/O and ready sockets, but not `setImmediate`, the check phase. Add "`setImmediate`".
2. The call stack has an arrow to the thread pool, but none to the kernel, though sockets are where nearly all of the notes app's waiting happens (line 48). A reader can wonder how a query gets there. Add the arrow.

### Candidate 14.1 · One thread's timeline: waiting overlaps, working doesn't (rank 3, interactive, M)

- **Where:** heading "One thread, many requests", from "Take a handler that makes one Postgres query." (line 50) to "**Blocking.** Any callback that keeps the thread busy delays every other request." (line 64).
- **Why words struggle:** both paragraphs describe overlapping work over time. Line 64 has more than a dozen numbers, and its key claim (one hash takes 25 to 42 ms, yet the delay is 182 to 421 ms) needs the reader to see hashes lined up back to back. The existing picture shows *places*, not time.
- **Likely mistake:** expecting the delay to equal one hash; thinking `async` in front of a function moves it off the thread.
- **What it shows:** a time axis. Top row, the main thread. Under it, four rows, the thread pool. Small marks show sign-ins arriving 5 ms apart. Two buttons:
  - **`scrypt`:** each arrival takes a sliver of the main thread, then a hash block in a free pool row; the fifth and later ones wait for a row. The main thread stays almost empty.
  - **`scryptSync`:** the pool is empty. The hashes sit on the main thread, back to back, and every later arrival waits.
  A slider sets one hash's length within the chapter's measured range, 25 to 42 ms. A readout gives the total for all 40: hash × 40 on one thread, hash × 40 ÷ 4 on the pool, 1.0 to 1.7 s against 0.25 to 0.42 s. The chapter measured 1.0 to 1.7 s and 0.3 to 0.5 s.
- **First frame:** the two versions one above the other, for the first eight sign-ins, at 25 ms a hash.
- **Facts:** chapter lines 48 to 64; `labs/ch14-machine-coding/event-loop-demo.mjs` (40 sign-ins, 5 ms apart, one hash each, 64-byte keys, default cost). The thread pool's size, 4, is line 48.
- **Builder's note:** compute the schedule (first free lane), and quote the event-loop delays (about 2 ms against 182 to 421 ms) as the sandbox's measurement. Don't simulate the delay: it depends on how Node runs due timers in one go, which a simple model gets wrong.
- **Where it goes:** right after the sentence that ends "and the loop then runs their hashes back to back, before anything else gets a turn." Beside it: "Same work, same machine: look at how much of the top row is free."
- **Spoilers:** Step 3 and Break it 4 run this demo, and line 64 already quotes the results. Check 5 (why measure delay, not CPU) isn't answered. Say nothing about more than 4 threads (Chapter 12's Hard problem 3).

### Candidate 14.2 · An LRU cache's list, and the holes in Map (rank 2, interactive, M)

- **Where:** heading "The LRU cache, and a surprise inside Map", opening "An LRU cache keeps the most recently used entries and drops the least recently used one when it's full." (line 80), and "V8, the engine in Node and Chrome, leaves a hole where each deleted entry was" (line 91).
- **Why words struggle:** "A get moves its entry to the tail, and eviction drops the head" is pointer work described in prose, and the hole explanation is spatial.
- **What it shows:** two rows for the same cache of four entries, with buttons "get B", "set E" and "start again".
  - Top: a hash map box pointing into a doubly linked list, head (least recent) to tail (most recent). A get slides one entry to the tail; a set on a full cache drops the head. A counter: "entries touched".
  - Bottom: the `Map` alone, as a row of slots. Moving a key means deleting it and adding it at the end, so its old slot stays as a hole. A pointer for "find the oldest key" walks from the left past each hole, and a counter shows how many it passed.
- **First frame:** after several gets: the list has four entries in order, and the `Map` row has a run of holes at its left, with the pointer walking over them.
- **Facts:** chapter lines 80 to 91, the table and the 4.7 µs against 0.05 µs measurement. V8 rebuilds the table when it fills, so the holes don't grow forever: say so in the caption, as line 91 does.
- **Builder's check:** compare the order after random gets and sets with the reference `LruCache` (its keys from least to most recent).
- **Where it goes:** right after the sentence that ends "finding the first live key walks past the holes." Beside it: "Press get a few times, then watch the bottom row look for its oldest key."
- **Spoilers:** Step 1 asks for this cache. Show what moves, never code, and never Hint 1's sentinel nodes or the number of pointer assignments. Evicting by size is Hard problem 3. The Write-up asks why a `Map` alone isn't constant time, "with your own measurements", so the picture doesn't replace it.

### Candidate 14.3 · One round of the loop (rank 2, static, S)

- **Where:** heading "One thread, many requests", from "The event loop goes round in phases, and each phase runs the callbacks that are ready for it." (line 54) to "Two queues don't wait for a phase." (line 62).
- **Why words struggle:** a cycle told as a table, and then a rule about what happens *between* two callbacks. The reader knows tasks and microtasks from the browser, where there's one task queue and no `nextTick`; three phases are new.
- **What it shows:** a ring of three stations, poll, check and timers, in Node 22's order, each with its example from the table and "the loop waits here" at poll. Beside one station, a close-up: callback, then all of `nextTick`, then all promise callbacks, then the next callback of the same phase.
- **Facts:** chapter lines 54 to 62; Node's event-loop guide, cited in the reading.
- **Where it goes:** right after line 62's sentence "Then it runs every promise callback, and only then the next callback of the phase." Beside it: "The small loop runs after every callback, not once a round."
- **Alternative:** redraw the existing picture's Task queue box as these three phases, in place, and drop the parenthesis "(the diagram draws all three as one task queue)". Cheaper, but the box is small.
- **Spoilers:** Hard problem 5 has the reader predict an order. Show the rule only: no code sample, and not the exception for ES modules that line 62 leaves to it.

### Weaker ideas, not recommended

- **Check, then act across an `await`** (line 66): Candidate 10.1 is this race, on the example the text itself cites. Point back to it instead.
- **The notes app's parts and seams:** the Write-up asks the learner to draw exactly that.
- **The task pool's slots and queue** (Step 2): the starter's comment is a clear specification. Rank 1.

## The part's page

A map would help here more than a dependency graph of chapter numbers. Chapters 6 to 13 add parts to *one app*, and the page (`README.md`) only says so in a sentence. Nowhere in Part II does the reader see the whole app grow; the first picture of it is Chapter 13's, at the end.

**What it would show (rank 2, S as a static, M with a stepper):** the app's architecture with each part labeled by the chapter that adds it, everything taken from the chapters' own text.

| Chapter | What appears on the map | Source |
| --- | --- | --- |
| Before | Browser, the Express app, Postgres with notes and tags | Part I |
| 6 | `users` and `sessions` tables, an owner on each note, Google beside the app | Ch 6 lines 116 to 134 |
| 7 | A gate in front of the app: headers, `Origin` check, JSON only; `checkUrl` on outgoing fetches | Ch 7 lines 162 to 198 |
| 8 | Redis, with the cache between the app and Postgres | Ch 8 lines 201 to 225 |
| 9 | The job queue in the same Redis, and the worker, a second process | Ch 9 lines 121 to 137 |
| 10 | Cursors, the `idempotency_keys` table, and a gRPC port beside HTTP | Ch 10 lines 138 to 156 |
| 11 | Arrows from the app and the worker to Grafana's stack, including the cache's hits (8) and the queue's depth (9) | Ch 11 lines 220 to 226 |
| 12 | k6 on the left, and one new index on `note_tags` | Ch 12 lines 128 to 156 |
| 13 | nginx, three copies of the app, two workers, all inside Docker | Ch 13 lines 259 to 295 |
| 14 | Nothing new in the app: it names the patterns already there | Ch 14 lines 5 to 16; its lab stands alone |

- **First frame:** the finished app at the end of Chapter 13, each part wearing its chapter's number. A stepper that shows the app at the end of each chapter is a pleasant extra; the still works alone.
- **Keep it consistent** with `ch13-compose.png`, so the learner recognizes it when they get there.
- **Where it goes:** right after the sentence that ends "and its tests join the suite, so all earlier tests keep running on every push." Beside it: "Each number is the chapter that adds that part."
- **Spoilers:** none. It shows parts, not code. Chapter 13's Write-up asks the learner to draw the compose setup, which that chapter's own picture already shows.

## Errors noticed

In the pictures:

1. **Chapter 11, title and caption:** "One request, three signals, joined by one trace id". Line 15 says "Metrics don't carry trace ids", and the picture's own arrow says "with no id". Only the log line and the trace are joined.
2. **Chapter 9:** the Succeeded box says "XACK, only now", and no other box mentions an ack, while line 83 says "Every path out of the worker ends in an ack, except a crash".
3. **Chapter 13, subtitle:** "compose.yaml as it runs." Grafana's container (`lgtm`) isn't drawn; line 303 counts nine containers, the picture eight.
4. **Chapter 14:** the Task queue box leaves out `setImmediate`, though line 54 says "the diagram draws all three as one task queue". The arrow from the call stack to the kernel is missing.
5. **Chapter 12, x-axis:** "Requests per second the test sent". The points are at `RATE`, and "`RATE` counts only the reads, so `RATE=200` sends about 220 requests a second in all" (line 42).
6. **Chapter 6:** line 64 says of the picture's flow, "Each check in it stops a specific attack", but the picture draws only the ID token check. The `state` and PKCE comparisons, the first two rows of the table under that sentence, aren't on it.

In the text:

7. **Chapter 12, line 30, an unstated assumption.** "Say a server answers every request in 10 ms, but freezes for 1 second in the middle of a 10-second test. ... An open model at 100 a second sends 1,000. The 100 that arrive during the freeze all wait, so the p99 is about 900 ms." That's right only if the server answers many requests at once, so the 100 waiting ones all finish 10 ms after the freeze. But line 17, a few paragraphs earlier, has just used the same numbers for a resource that serves one at a time: "Say each request needs it for about 10 ms, so it can do at most 100 a second", and "At 100%, the line never empties." A careful reader applies that here and gets a different answer: every request after the freeze also waits about a second. A clause fixes it, such as "Say a server answers every request in 10 ms, however many arrive together, ...". Settle it before building 12.1, whose simulation has to pick one.

I found no wrong technical claim in the sequences I checked: the OpenID Connect flow, the cache races, the stream commands, the two `INSERT` paths, the retry schedule, the histogram arithmetic, PID 1 and signals, nginx's retry rule, the event loop's order, and the arithmetic of the skew (13% and 39%), the page offsets, the wire bytes, the bucket series and the restart schedules.

## Every candidate

| Chapter | Candidate | Kind | Rank | Size |
| --- | --- | --- | --- | --- |
| 6 | 6.1 Who holds which secret in Sign in with Google (upgrade of the existing picture) | Interactive | 3 | M |
| 6 | 6.2 Google sign-in meets an existing email | Static | 2 | S |
| 6 | 6.3 After sign-out: session and JWT | Interactive | 2 | M |
| 7 | 7.1 What the browser sends, by whose page asks (CSRF) | Interactive | 3 | M |
| 7 | 7.2 Your server's view of the network (SSRF) | Interactive | 3 | M |
| 7 | 7.3 Reading an address range | Interactive | 2 | S to M |
| 8 | 8.1 Two clients, one key: why the order matters | Interactive | 3 | M |
| 8 | 8.2 Where p99 falls at a 95% hit rate | Static | 3 | S |
| 8 | 8.3 A thousand misses at once | Interactive | 2 | S to M |
| 9 | 9.1 A stream, a group and its pending list | Interactive | 3 | M to L |
| 9 | 9.2 Retries that spread out | Interactive | 2 | M |
| 9 | 9.3 When the ack comes: three crashes | Static | 2 | S |
| 10 | 10.1 Two requests, one key | Interactive | 3 | M |
| 10 | 10.2 A list that moves under you | Interactive | 2 | M |
| 10 | 10.3 Four bytes on the wire | Static | 2 | S |
| 11 | 11.1 The p99 query from the inside out | Interactive | 3 | M |
| 11 | 11.2 Whose span is current? | Interactive | 3 | M |
| 11 | 11.3 What a histogram keeps, and guesses | Interactive | 2 | M |
| 11 | 11.4 What Grafana will look like | Image | 2 | M |
| 12 | 12.1 The one-second freeze, seen by two tests | Interactive | 3 | M |
| 12 | 12.2 What Postgres had to read for one page | Interactive | 3 | M |
| 12 | 12.3 One slow query, everyone waits | Static | 2 | S |
| 13 | 13.1 Where SIGTERM stops | Interactive | 3 | M |
| 13 | 13.2 Which layers rebuild | Interactive | 2 | S to M |
| 13 | 13.3 A container isn't a small computer | Static | 2 | S |
| 14 | 14.1 One thread's timeline | Interactive | 3 | M |
| 14 | 14.2 An LRU cache's list, and Map's holes | Interactive | 2 | M |
| 14 | 14.3 One round of the loop | Static | 2 | S |
| Part page | How the app grows, chapter by chapter | Static, stepper optional | 2 | S to M |

**The part's top five, in order:** 8.1, 12.1, 7.2, 9.1, 6.1. Next in line: 7.1, 13.1, 11.1, 12.2, 10.1. Chapter 7 needs at least one of 7.1 and 7.2, because it has no picture today.

**If the pilot comes from Part II:** Chapter 8 is a good size for it. Its existing picture is right and stays, 8.1 is an interactive stepper with small, checkable logic, and 8.2 is a static built on numbers the chapter already quotes.
