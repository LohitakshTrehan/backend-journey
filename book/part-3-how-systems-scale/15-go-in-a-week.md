# 15 · Go in a week

You'll learn Go by porting one endpoint of your notes app, `GET /notes/{id}`, to a Go service that reads the same database and answers with the same JSON. On the way you'll meet goroutines, the race detector and a semaphore made of a channel, and you'll cap how much work the service accepts at once.

## Why Go, and what changes from Node

Go was designed at Google from 2007, and released as open source in 2009. It's built for network services: a fast compiler, one static binary to deploy, a standard library with a production HTTP server, and concurrency in the language itself. A static binary is one file with your code, every package it uses and Go's own runtime. The server it runs on needs no Go and no `node_modules`. Kubernetes and Docker are written in Go, and so are many backends you call.

Most of what you know carries over. These are the differences that bite first:

|  | Node | Go |
| --- | --- | --- |
| Concurrency | One thread runs your JavaScript; `await` lets others in | Many goroutines run at once, on every core |
| Errors | `throw` and `try`/`catch` | A function returns an `error` value beside its result, as in `id, err := save(n)`, and you check it with `if err != nil`. Nothing is thrown, so if you don't check, the code goes on. A panic, Go's closest thing to `throw`, is for bugs |
| Types | TypeScript, optional, checked before you run | Static, and enforced by the compiler. A type fits an interface by having its methods, much as in TypeScript, with no `implements` |
| Missing values | `undefined` and `null` | Zero values: a variable you never set starts at its type's zero value, such as `""`, `0` or `false`. `nil` is that value for pointers, slices and errors, and means there is none |
| Dependencies | `package.json`, `npm install` | `go.mod`, `go get`. A module is a folder tree with a `go.mod` at its top, as an npm package has a `package.json` |
| JSON | `JSON.stringify` of any object | A struct, a type with a fixed list of named fields, which come out in the struct's order. A tag after a field, such as `json:"id"`, gives its name in the JSON. A field whose own name starts with a small letter is left out |
| An HTTP server | Express | `net/http`, in the standard library |
| Tests | `node --test` | `go test`, and `go test -race` to catch data races |

## Goroutines, and why Go needs locks

A goroutine is a function running at the same time as others, started with `go f()`. It starts with a few kilobytes for its stack, the memory that holds its calls and local variables, and Go grows that when needed. So a program can run many thousands at once. With as many operating system threads, a machine would run out much sooner. Go's scheduler, which is part of every Go program, spreads them over threads. How many threads run Go code at once is a setting, `GOMAXPROCS`, which defaults to your number of CPUs; since Go 1.25 it also respects a container's CPU limit, the cgroup cap from Chapter 13. `net/http` serves each connection in its own goroutine, so requests on different connections run in parallel.

That's the difference from Chapter 14's event loop. Two goroutines can touch the same memory at the same instant, so `n++` on a shared counter is a data race: both read 5, both write 6. Go gives you three tools:

- **A mutex**, `sync.Mutex` or `sync.RWMutex`, which is a lock. A goroutine calls `mu.Lock()` before it touches the shared data and `mu.Unlock()` after, and only one at a time runs the code in between. An `RWMutex` also has a read lock, which many readers can hold at once, while a writer still gets the data to itself. A mutex is the simplest guard for a cache or a map that many requests share. The price is waiting in line, and nothing stops code that forgets to lock.
- **Channels**, which pass values between goroutines. `ch <- v` sends `v`, and `<-ch` receives the next value. On a plain channel, a send waits until another goroutine receives. A buffered one, such as `make(chan int, 64)`, has room for 64 values, and a send waits only while it's full. Go's own advice is "Do not communicate by sharing memory; instead, share memory by communicating." Instead of several goroutines guarding one variable with a lock, one goroutine owns the value and the others send it messages. That suits work handed from one goroutine to the next. For a shared counter it's more code than a lock, and [Go's wiki](https://go.dev/wiki/MutexOrChannel) warns newcomers not to use channels for everything.
- **Atomics**, in `sync/atomic`, for a single counter or flag. `n.Add(1)` on an `atomic.Int64` reads, adds and writes in one step that no other goroutine can split. There's no lock to forget, but it protects only that one value. Two counters that must agree still need a mutex.

The picture runs `n++` once in each of two goroutines. Press **Start again**, then use **A's next step** and **B's next step** to find an order that gives 7. Then turn on **With a mutex**, press **Start again**, and try to lose one.

![Two increments can add up to one, unless a lock keeps them apart](../images/ch15-two-increments.png)

*[Click here to play with this interaction](../assets/ch15-two-increments/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#b8253e66-0510).*

The **race detector** finds what you missed. Build or test with `-race`, and Go watches every memory access. It looks for two goroutines that touch the same memory, at least one of them writing, with nothing that puts one before the other. An unlock before the next lock does that, and so does a send before its receive. When it finds a pair with no such order, it prints `WARNING: DATA RACE` and both goroutines' stack traces. It only sees races that happen during the run, so it needs tests that run goroutines at once.

A **deadlock** is goroutines waiting for each other forever. Go detects it only when every goroutine is stuck: a two-line program that sends on a channel nobody reads dies with `fatal error: all goroutines are asleep - deadlock!`. A server always has goroutines waiting for connections, so its deadlocks are never reported. Its requests just hang, and that's Break it 4.

## Two limits between a request and Postgres

A semaphore is a counter of permits: taking one waits while none is left, and finishing gives it back, so at most N callers are inside at once. The task pool in Chapter 14 was one, built from promises. The service has two semaphores, and each hands out a fixed number of something and takes it back:

![Two limits stand between a request and Postgres](../images/ch15-two-limits.png)

- **The connection pool.** `pgxpool`, the pool that comes with pgx, the Go driver for Postgres, opens at most 4 connections, or one per CPU if that's more. (It counts the machine's CPUs, even in a container limited to fewer, so set `pool_max_conns` there.) A request that needs one while all are busy waits in line. Chapter 12 found the Node app's 10 connections were where its load piled up.
- **The in-flight limit.** You'll build it this chapter, in `limit.go`. At most `MAX_IN_FLIGHT` requests, 64 by default, get past it at once. A request that finds every slot taken waits up to 100 ms, then gets a 503 with `Retry-After: 1`. The short wait is for bursts: most requests finish sooner than that, so a slot often comes free in time.

Why turn requests away? Chapter 12's knee showed that past saturation, a queue grows and every request in it gets slower. A request that waits 2 seconds has usually been abandoned by its user, and the server still does all its work. Refusing quickly, which is called load shedding, keeps the requests it accepts fast, and tells the client when to retry. It's different from Chapter 27's rate limiter, which counts each client's requests over time; an in-flight limit counts work in progress, whoever sent it. `/health` skips the limit, so a load balancer doesn't take a busy copy for a dead one.

The limit is a buffered channel of `max` slots: sending takes a slot, receiving gives one back. What's sent doesn't matter, so Go programs send `struct{}{}`, an empty value that takes no memory. Go's `select` waits on several channel operations at once, and does the first one that can go ahead. It's like `Promise.race`, except that the losers never happen: a request that gave up can't take a slot afterward. That's how a request waits for "a slot, or the timer, or the client giving up", whichever comes first. One detail: when more than one case is ready, `select` picks one at random. So the limiter first tries for a free slot without waiting, and only then starts the timer.

This channel has three slots, and one request is waiting for one. Decide what happens to it first: **One finishes**, **100 ms pass**, or **One hangs up**, when a waiting client gives up. Send more requests with **One arrives**.

![The buffer is the limit: once it's full, the next request can only wait](../images/ch15-channel-slots.png)

*[Click here to play with this interaction](../assets/ch15-channel-slots/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#b8253e66-0510).*

## Porting without surprises

The Go service must give the same answers as the Node app. Most differences are small, and each one would break a client. The table uses three Go words. A slice, such as `[]string`, is a list that can grow, as a JavaScript array can. One you never set is `nil`: it has length 0, like an empty slice, and only the JSON gives it away. A pointer, such as `*string`, holds the address of a value, or `nil` for none, so it can say that a note has no owner. A plain `string` can't. To scan is to copy a row's columns into your variables:

|  | The Node app does | A first Go version does | The fix |
| --- | --- | --- | --- |
| A note without tags | `"tags": []` | `"tags": null` if it appends the tags to a nil slice, which encodes as null | Make the slice empty, not nil |
| Times | `toISOString()`: UTC, 3 digits, `Z` | `time.RFC3339Nano`: up to 9 digits | `t.UTC().Format("2006-01-02T15:04:05.000Z07:00")` |
| A note with no owner | `"ownerId": null` | A scan error, or `""` | Scan into a `*string` |
| `/notes/not-a-uuid` | 404 | 500, because Postgres rejects the value | Check the id's shape first |
| `<`, `>` and `&` in a body | Sent as they are | Sent as `\u003c`, `\u003e`, `\u0026` | Nothing: it's the same JSON value |

The last row is worth knowing, not fixing. Go's JSON encoder escapes those characters so its output is safe to embed in an HTML script tag. A client that parses JSON sees the same string. A test that compares bytes would see a difference, which is why this lab's parity test, which sends the same requests to both services, compares parsed JSON.

The date from 2006 in the table is no mistake. Go has no `YYYY-MM-DD` patterns. You describe a format by writing how one fixed moment, January 2, 2006 at 15:04:05, would look in it. So `01` always means the month and `15` the hour. `.000` asks for three digits after the second, and `Z07:00` prints `Z` for UTC, or an offset such as `+05:30`.

Times have a trap of their own, too. Postgres stores microseconds, and JavaScript's `Date` keeps milliseconds. The Node app prints a note created at `.123987` seconds as `.123Z`, cutting the extra digits. Go's `.000` layout also cuts, but `t.Round(time.Millisecond)` would print `.124Z`.

## Read alongside

**Core, this week:**

- **[A Tour of Go](https://go.dev/tour)**: Basics, Methods and interfaces, and Concurrency. Take it before the lab: it teaches the syntax this chapter only touches on, a page at a time, with code you run in the browser. Skip Generics for now.
- **DDIA** chapter 4, section "Modes of Dataflow", subsection "Dataflow Through Services: REST and RPC", page 131-136: a service is a contract that clients depend on, whatever language is behind it.
- **AlgoMaster** Go: [Goroutine Basics](https://algomaster.io/learn/go/goroutine-basics), [Goroutines vs Threads](https://algomaster.io/learn/go/goroutine-vs-threads), [Channel Basics](https://algomaster.io/learn/go/channel-basics), [Buffered Channels](https://algomaster.io/learn/go/buffered-channels), [Select Statement](https://algomaster.io/learn/go/select-statement), [Mutex](https://algomaster.io/learn/go/mutex), [Race Detector](https://algomaster.io/learn/go/race-detector), [Context Basics](https://algomaster.io/learn/go/context-basics), [HTTP Middleware](https://algomaster.io/learn/go/http-middleware) and [Enhanced ServeMux](https://algomaster.io/learn/go/enhanced-servemux).
- **Free:** [Effective Go](https://go.dev/doc/effective_go), the Go blog's [Share Memory By Communicating](https://go.dev/blog/codelab-share), and the [Data Race Detector](https://go.dev/doc/articles/race_detector) docs.

**Go deeper:**

- **DDIA** chapter 4, "Modes of Dataflow", subsection "Dataflow Through Databases", page 129-131: two programs that share one database share its schema too.
- **AlgoMaster** Go: [errors.Is & errors.As](https://algomaster.io/learn/go/errors-is-as), [Nil vs Empty Slices](https://algomaster.io/learn/go/nil-vs-empty-slices), [defer](https://algomaster.io/learn/go/defer), [Goroutine Leaks](https://algomaster.io/learn/go/goroutine-leaks), [GMP Scheduler](https://algomaster.io/learn/go/gmp-scheduler), [Request Context](https://algomaster.io/learn/go/request-context), [Graceful Shutdown](https://algomaster.io/learn/go/graceful-shutdown), [httptest](https://algomaster.io/learn/go/httptest), [Table-Driven Tests](https://algomaster.io/learn/go/table-driven-tests), [Connection Pooling](https://algomaster.io/learn/go/connection-pooling), [Worker Pools](https://algomaster.io/learn/go/worker-pools) and [Common Mistakes](https://algomaster.io/learn/go/common-mistakes). Operating Systems: [Processes vs Threads](https://algomaster.io/learn/operating-systems/processes-vs-threads), [Deadlock: Conditions, Detection, and Prevention](https://algomaster.io/learn/operating-systems/deadlock) and [Buffering and Backpressure](https://algomaster.io/learn/operating-systems/buffering-and-backpressure). System Design: [Circuit Breaker Pattern](https://algomaster.io/learn/system-design/circuit-breaker-pattern).
- **Free:** the Go blog on [Context](https://go.dev/blog/context), [Pipelines and cancellation](https://go.dev/blog/pipelines), [Routing Enhancements for Go 1.22](https://go.dev/blog/routing-enhancements) and [Structured Logging with slog](https://go.dev/blog/slog). Rob Pike's talk [Go Concurrency Patterns](https://go.dev/talks/2012/concurrency.slide). [The Go Memory Model](https://go.dev/ref/mem). The docs for [net/http](https://pkg.go.dev/net/http) and [pgxpool](https://pkg.go.dev/github.com/jackc/pgx/v5/pgxpool). The SRE book's [Handling Overload](https://sre.google/sre-book/handling-overload/), on why a server should refuse work it can't finish in time.

## Lab

Install Go 1.25 or later (`brew install go`; on Linux, from [go.dev/dl](https://go.dev/dl/)), and check it with `go version`. Then, from the repo root:

```bash
cp -R starters/ch15/. notes-app/
cd notes-app/go
go test ./...
```

`./...` means this folder and every folder below it. The first run downloads pgx, the Postgres driver, into Go's module cache, one folder in your home directory that all your projects share, so there's no `node_modules`. The copy adds a Go module in `notes-app/go/` and changes nothing else, so `npm test` and its 108 tests are unaffected:

- `main.go` and `server.go`, which are complete: the server, its middleware, and a graceful shutdown like Chapter 5's
- `auth.go`, `notes.go` and `limit.go`, the starters
- `helpers_test.go`, `notes_test.go`, `limit_test.go` and `parity_test.go`, the 19 tests, and `testdata/node-server.mjs`
- `go.mod` and `go.sum`, which pin pgx: the first names its version, and the second holds a hash of its files, so a changed download is refused

The tests use `TEST_DATABASE_URL`, as the Node tests do, and make their own database, `notes_test_ch15_go`. The parity test starts your Node app from Chapters 3 to 13 against that database, so `node` must be on your PATH, and `npm ci` must have run in `notes-app/`. All 19 tests fail.

A few rules make the starters readable. A type comes after its name, so `func userFrom(ctx context.Context) *user` takes a `ctx` and returns a `*user`, a pointer to a user. `func (s *server) getNote(...)` is a method of `server`, and `s` plays the part of `this`. `:=` declares a variable and sets it, and `_` throws away a result you don't need. A name that starts with a capital letter can be used from other packages. Any other name stays inside its own package, which is one folder of files.

### Step 1: who is asking

In `auth.go`, write `userForToken` and `requireUser`. They do what the Node app's `userForToken` and `requireUser` do: read the `sid` cookie, hash it with SHA-256, and find a live session. Each connection gets its own goroutine, which runs its requests one after another. `r.Context()` returns the request's context, Go's version of an `AbortSignal`: you pass it to anything that waits, and it says when to give up. `net/http` cancels it when the client hangs up. So pass it to every query, and a request nobody is waiting for stops its queries too: pgx asks Postgres to cancel the one that runs, and closes that connection. A context can carry values as well, which is how `requireUser` hands the user on, as the Node app sets `req.user`. A context never changes. `context.WithValue` makes a new one that also holds the user, `r.WithContext` makes a copy of the request with it, and `userFrom` reads the user back.

`QueryRow(...).Scan(...)` reads one row into your variables, in the order of the columns. It needs their addresses, as in `Scan(&title, &body)`: `&title` is a pointer to `title`, and given a plain `title`, `Scan` would get only a copy. It returns `pgx.ErrNoRows` when there is no row, and `errors.Is(err, pgx.ErrNoRows)` tells you so.

### Step 2: the note

`notes.go`, the starter. A string in backquotes is not a template: it keeps every character as written. `(?i)` in the pattern is JavaScript's `i` flag:

```go
package main

import (
	"net/http"
	"regexp"
)

var uuidPattern = regexp.MustCompile(`^(?i)[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$`)

// jsTime is the layout of JavaScript's Date.toISOString(): UTC, milliseconds, a Z. Format a time with
// t.UTC().Format(jsTime).
const jsTime = "2006-01-02T15:04:05.000Z07:00"

// note is the JSON the Node app sends for a note, field for field and in the same order.
type note struct {
	ID        string   `json:"id"`
	Title     string   `json:"title"`
	Body      string   `json:"body"`
	Tags      []string `json:"tags"`
	OwnerID   *string  `json:"ownerId"` // a pointer, because notes from before Chapter 6 have no owner: null
	CreatedAt string   `json:"createdAt"`
	UpdatedAt string   `json:"updatedAt"`
}

// getNote answers GET /notes/{id}, exactly as the Node app does:
//   - The note, as a note, with 200, if this user may read it. Admins may read any note.
//   - Otherwise, and for an id that isn't a UUID, 404 with
//     writeError(w, http.StatusNotFound, "not_found", "No such note or route").
//   - An unexpected database error: s.fail(w, r, err).
//
// TODO: write it. userFrom(r.Context()) is the user, and r.PathValue("id") is the id. Take the query
// from store-pg.mjs: SELECT_NOTES, which aggregates the tags, with getWith()'s WHERE clause. Tags must
// be [] in the JSON when a note has none, never null.
func (s *server) getNote(w http.ResponseWriter, r *http.Request) {
	writeError(w, http.StatusNotImplemented, "not_implemented", "getNote is not written yet")
}
```

Take the SQL from `store-pg.mjs`: `SELECT_NOTES`, with the `WHERE` clause of `getWith()`. Run `go test -skip Limit ./...` as you go: it runs every test but the limiter's.

### Step 3: both services, side by side

Start the Node app as usual, on port 8080, and the Go service beside it, on port 8090. `go run .` compiles the program in the current folder and starts it:

```bash
DATABASE_URL=postgres://localhost/notes_dev go run .
```

In a third terminal, sign up, keep the session cookie's value, create a note, and fetch it from both. `-D -` prints the answer's headers, and `grep` and `cut` pick the cookie's value out of them:

```bash
SID=$(curl -s -D - -o /dev/null -H 'Content-Type: application/json' \
  -d '{"email":"ada@example.com","password":"correct horse battery"}' \
  localhost:8080/auth/signup | grep -i -o 'sid=[^;]*' | cut -d= -f2)
ID=$(curl -s -b "sid=$SID" -H 'Content-Type: application/json' \
  -d '{"title":"Ported","body":"<b>bold</b> & more","tags":["go","port"]}' localhost:8080/notes | grep -o '"id":"[^"]*"' | cut -d'"' -f4)
curl -s -b "sid=$SID" localhost:8080/notes/$ID
curl -s -b "sid=$SID" localhost:8090/notes/$ID
```

The two answers are the same JSON, apart from Go's `\u003cb\u003e` for `<b>`, and `\u0026` for `&`. Each request also prints a JSON log line in the Go service's terminal. When the client hung up before the answer, that line is a `WARN` with `"aborted":true`. If the email is taken, sign in at `/auth/login` instead.

### Step 4: the in-flight limit

`limit.go`, the starter. `limitInFlight` returns a middleware, which in Go is a function that takes a handler and returns another one around it. A handler is anything with a `ServeHTTP(w, r)` method, and `http.HandlerFunc` makes one out of a plain function. `w` and `r` are Express's `res` and `req`, and `next.ServeHTTP(w, r)` is its `next()`. Unlike `next()`, it returns only when the handler is done, so code can also run on the way back:

```go
package main

import (
	"net/http"
	"time"
)

// limitInFlight lets at most max requests through at once. A request that finds every slot taken
// waits up to maxWait for one, then gets a 503: load shedding. Under a spike, a quick "try again" is
// better than a queue that makes every request slow.
//
// TODO: write it. Make the slots a buffered channel, created once, outside the handler: sending takes
// a slot, and receiving gives one back. For each request:
//   - Take a free slot at once if there is one. A select with a default case tries without waiting.
//   - Otherwise wait, in one select, for whichever comes first: a slot, maxWait (time.NewTimer), or the
//     client giving up (r.Context().Done()). When maxWait runs out, set the Retry-After header to "1"
//     and writeError(w, http.StatusServiceUnavailable, "overloaded",
//     "Too many requests in flight. Try again shortly."). When the client gives up, just return.
//   - Give the slot back however the handler ends, a panic included.
func limitInFlight(max int, maxWait time.Duration) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			writeError(w, http.StatusNotImplemented, "not_implemented", "limitInFlight is not written yet")
		})
	}
}
```

`newServer` wraps the note route in your limiter, and `main.go` gives it `MAX_IN_FLIGHT` slots, 64 unless you set it, and 0 turns the limit off. The limiter's tests use a handler that holds requests until the test lets them go, and a fake clock, [testing/synctest](https://go.dev/blog/synctest), on which a wait of 2 seconds takes no time. So they check exactly when a request is let in, turned away, or never run.

### Step 5: the race detector

Run everything once more with the race detector, and with `go vet`, which catches mistakes the compiler allows, such as a `Printf` whose values don't match its format:

```bash
go vet ./...
go test -race ./...
```

All 19 tests pass. `-race` typically makes a program 2 to 20 times slower, with 5 to 10 times the memory, so most teams run it in CI rather than on every save.

<details><summary>Hint 1: a pointer for "no filter"</summary>

An admin reads every owner's notes. Pass the owner filter as a `*string`: `nil` for admins, which Postgres receives as `NULL`, and `&u.ID` for everyone else. Then the same `WHERE` clause as in `store-pg.mjs` does the rest:

```sql
WHERE n.id = $1 AND ($2::uuid IS NULL OR n.owner_id = $2)
```

</details>

<details><summary>Hint 2: what defer guarantees</summary>

`defer` runs a function call when the surrounding function returns, however it returns: normally, early, or by a panic. Put the line that gives the slot back in a `defer`, right after taking the slot, and no path can forget it. `defer` takes a call, and receiving from a channel isn't one, so wrap it in a function: `defer func() { <-slots }()`.

</details>

<details><summary>Hint 3: when the parity test fails</summary>

It prints both answers. If the Node app didn't start, it prints the Node app's error: usually `npm ci` hasn't run in `notes-app/`, or `node` isn't on your PATH. If only the bytes differ in `<` or `&`, that's not the failure: the test compares parsed JSON. Look for `null`, a time with more than 3 digits, or a status that differs.

</details>

## Break it

1. **No id check.** Remove the `uuidPattern` check from `getNote`. The malformed-id test fails with `GET /notes/not-a-uuid: got 500, want 404`, and the parity test fails too. Run the service and request that path: its log line shows the cause, with Postgres's error code after `SQLSTATE`: `ERROR: invalid input syntax for type uuid: "not-a-uuid" (SQLSTATE 22P02)`.
2. **Give the slot back without `defer`.** In `limitInFlight`, call `next.ServeHTTP(w, r)` and then take from the channel on the next line. The panic test fails with `after a handler panicked, the next request got 503: the panic skipped the code that gives the slot back. Use defer`. With a limit of 1, one crash makes the service refuse everything. The process itself lives on: a panic is Go's version of `throw`, and `net/http` recovers a handler's panic, logs it and closes that connection, so only the slot is lost.
3. **Count with a plain `int`.** Replace the channel with an `inFlight` counter. A loop looks at it every millisecond until there's room or `maxWait` has passed, then adds 1, and a `defer` subtracts it. Two tests fail. The gave-up test does because the loop never looks at the request's context. `TestLimitNeverLetsMoreThanMaxIn` fails with `a limit of 1 let two requests in at once, 9341 times in 20000` (your count will differ): both found the slot free before either took it. With `go test -race`, three tests fail, and the output shows `WARNING: DATA RACE` about ten times, each with the lines that collide. An `atomic.Int64` would quiet the race detector and still let two in, because checking and adding are two steps. A send on a channel is one.
4. **A deadlock nobody reports.** In `requireUser`, take a connection with `s.db.Acquire(r.Context())`, and keep it, with a deferred `Release`, while `next.ServeHTTP` runs. Start the service with a pool of one connection, `DATABASE_URL='postgres://localhost/notes_dev?pool_max_conns=1'`, and request a note. The request holds the only connection and waits for a second one. In this book's sandbox, `curl -m 5` gave up with `curl: (28) Operation timed out after 5002 milliseconds with 0 bytes received`, and the service logged `context canceled` when curl hung up, 5 seconds after the request began. Go reported nothing, because the server's other goroutines were still alive.

## Check

**1. Two goroutines each run `n++` on a shared `int`, 1,000 times. Why can the result be less than 2,000?**

<details><summary>Answer</summary>

`n++` is three steps: read `n`, add 1, write it back. Two goroutines can both read 5 and both write 6, losing an increment. On Node this can't happen, because no other code runs in the middle of a synchronous step. In Go, guard the counter with a mutex, or use `atomic.Int64`. If you try it, you may see 2,000 every time, because the first goroutine often finishes before the second one starts. `go run -race` reports the race anyway.

</details>

**2. Why does the parity test compare parsed JSON instead of bytes?**

<details><summary>Answer</summary>

Clients parse JSON, so the contract is the value, not the bytes. Go escapes `<`, `>` and `&` as `\u003c`, `\u003e` and `\u0026`, and both encoders may order or space things differently. A byte comparison would fail on differences no client can see, and it would catch nothing a client could notice that a value comparison misses.

</details>

**3. A request waits for a slot, and its client hangs up. Why should the limiter stop waiting at once?**

<details><summary>Answer</summary>

Otherwise it takes the next free slot and does all the work for a response nobody will read, while a live request waits behind it. Under overload that's exactly the wrong trade. Waiting on `r.Context().Done()` in the same `select` drops the request the moment the server notices the hang-up.

</details>

**4. Why does the limiter try for a slot before it starts the timer, instead of one `select` with both?**

<details><summary>Answer</summary>

When several cases of a `select` are ready, Go picks one at random. With a very short `maxWait`, the timer can already have fired when a slot is free too, and the request would be refused half the time for no reason. The first, non-blocking try takes any free slot, and the timer only matters when there's none.

</details>

**5. Go detects some deadlocks and crashes the program. Why didn't it detect Break it 4's?**

<details><summary>Answer</summary>

The runtime reports a deadlock only when every goroutine is blocked. In a server, goroutines waiting on the network, for new connections or for the timer that ends a request, are still alive, so the program as a whole isn't stuck. The stuck request just hangs. Timeouts, and metrics such as the pool's wait count, are how you find these in production.

</details>

## Hard problems

**1. Port the list, with shared cursors.** Port `GET /notes` with `limit`, `cursor` and `tag`, as in Chapter 10. A cursor is a contract too: a cursor that the Node app made must work in the Go service, and the other way round. Done when the parity test covers the first page, the next page by each service's cursor, a tag filter, and a cursor used with the wrong tag.

**2. Strangle one route.** Put the Go service in Chapter 13's `compose.yaml`, with a multi-stage `Dockerfile`: a first image has Go and builds the program, and only the finished binary is copied into a second, small one. Build with `CGO_ENABLED=0` to get a static binary. Otherwise Go may link it to the C library of the first image, which the second may not have. Then route only `GET /notes/{id}` to it in `deploy/nginx.conf`, and everything else to the Node copies, which is how a strangler-fig migration starts. It's named after a plant that grows around a tree until the tree is gone: new code takes over an old system one route at a time. First list what else differs: Express also sends a weak `ETag` and answers 304 to `If-None-Match`, and it accepts a trailing slash, which the Go mux, the router in `net/http`, answers with a plain-text 404. An nginx `location` matches a path, whatever the method, so `PATCH` and `DELETE` on a note, and `POST /notes/import`, would reach the Go service too, and get a 405. Send it only `GET` and `HEAD`, for example with a `map` on nginx's `request_method` variable. Done when editing, deleting and importing a note still work through nginx, Chapter 12's load test passes, and the Go service's logs show it served the single-note reads.

**3. Node or Go, measured.** Run Chapter 12's k6 test against `GET /notes/{id}` alone, at the same rates, once against the Node app and once against the Go service, on the same database. Done when your write-up gives both knees, both p99s below the knee, and the CPU each used, and explains the difference by where each spends its time.

**4. Shed load, and prove it.** Start the Go service with `MAX_IN_FLIGHT=4`, and drive it past its knee with k6. Done when your write-up compares the p99 of the requests that got a 200, with the limit and without it (`MAX_IN_FLIGHT=0`), at the same rate, and says how many got a 503.

**5. A goroutine leak.** A goroutine that never ends is a leak: nothing cleans it up, and its memory stays in use. This handler is meant to give up after one second:

```go
func slow(w http.ResponseWriter, r *http.Request) {
	result := make(chan string)
	go func() { result <- expensiveCall() }() // takes 5 seconds
	select {
	case v := <-result:
		fmt.Fprint(w, v)
	case <-time.After(time.Second):
		http.Error(w, "timeout", http.StatusGatewayTimeout)
	}
}
```

What happens to each goroutine it starts when the timeout wins, and how do you fix it? Done when a test that calls it 100 times, with an `expensiveCall` that takes 5 seconds, shows 100 more goroutines alive after 6 seconds, and none more with your fix. `runtime.NumGoroutine()` counts them.

<details><summary>Answer</summary>

When the timeout wins, nobody ever receives from `result`. The goroutine finishes `expensiveCall()` after 5 seconds, then blocks forever on `result <- ...`, because an unbuffered send waits for a receiver. Every timed-out request leaks one goroutine, and its memory, until the process restarts. Make the channel buffered, `make(chan string, 1)`, so the send always completes. Also pass `r.Context()` to `expensiveCall`, so it stops working when nobody wants the answer. The context alone is not enough: the goroutine would still block forever on its send. Since Go 1.27, `pprof.Lookup("goroutineleak").WriteTo(os.Stdout, 1)`, from `runtime/pprof`, lists the goroutines blocked on something that nothing else can reach.

</details>

## Write-up

In `notes/ch15.md`, compare the Node and Go versions of the endpoint, line by line where it helps: errors, types, JSON and concurrency. Then explain the two limits in front of Postgres, and what happens to a request at each one when the service is overloaded.

## At work

For a service you work with that's written in Go, Java or C++, or for any you can read:

1. Find how it limits work in flight: a semaphore, a bounded queue, a thread pool's size, or nothing.
2. Find what it does when that limit is reached: wait, reject, or fall over. Look for the status code it returns.
3. Find how its tests catch data races, if they do.
4. Ask its owner what happened the last time a dependency got slow, and whether requests piled up.

Log what you found, without system names.
