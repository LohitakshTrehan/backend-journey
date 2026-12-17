// Command anomalies shows each concurrency bug of Chapter 21 happen in Postgres. It plays two users,
// each on their own connection, and runs their statements in the order that causes the bug. It works
// in a schema of its own, ch21_anomalies, which it drops and makes again each time.
//
//	go run ./cmd/anomalies
//	DATABASE_URL=postgres://localhost/notes_dev go run ./cmd/anomalies
package main

import (
	"context"
	"fmt"
	"os"
	"time"

	"github.com/jackc/pgx/v5"
)

var ctx = context.Background()

const setup = `
DROP SCHEMA IF EXISTS ch21_anomalies CASCADE;
CREATE SCHEMA ch21_anomalies;
SET search_path = ch21_anomalies;
CREATE TABLE notes (id text PRIMARY KEY, likes int NOT NULL, position int NOT NULL);
CREATE TABLE on_call (shift text, engineer text, on_call boolean NOT NULL, PRIMARY KEY (shift, engineer));
CREATE TABLE pins (user_id text, note_id text, PRIMARY KEY (user_id, note_id));`

const reset = `
TRUNCATE notes, on_call, pins;
INSERT INTO notes VALUES ('n1', 10, 1), ('n2', 0, 2);
INSERT INTO on_call VALUES ('mon', 'alice', true), ('mon', 'bob', true);`

func main() {
	url := os.Getenv("DATABASE_URL")
	if url == "" {
		url = "postgres://localhost/notes_dev"
	}
	a, b := connect(url), connect(url)
	defer a.Close(ctx)
	defer b.Close(ctx)
	must(a.Exec(ctx, setup))
	for _, c := range []*pgx.Conn{a, b} {
		must(c.Exec(ctx, "SET search_path = ch21_anomalies"))
	}

	fmt.Println("1. Lost update, at READ COMMITTED: A and B each like n1, which has 10 likes.")
	must(a.Exec(ctx, reset))
	likesA, likesB := 0, 0
	run(a, "BEGIN")
	run(b, "BEGIN")
	scan(a, &likesA, "SELECT likes FROM notes WHERE id = 'n1'")
	scan(b, &likesB, "SELECT likes FROM notes WHERE id = 'n1'")
	run(a, "UPDATE notes SET likes = $1 WHERE id = 'n1'", likesA+1)
	run(a, "COMMIT")
	run(b, "UPDATE notes SET likes = $1 WHERE id = 'n1'", likesB+1)
	run(b, "COMMIT")
	fmt.Printf("   Both read %d and wrote %d. n1 now has %d likes, not 12.\n\n", likesA, likesA+1, count(a, "SELECT likes FROM notes WHERE id = 'n1'"))

	fmt.Println("2. Read skew, at READ COMMITTED: in one transaction, A counts who is on call, B adds carol, A lists them.")
	must(a.Exec(ctx, reset))
	run(a, "BEGIN")
	n := count(a, "SELECT count(*) FROM on_call WHERE shift = 'mon' AND on_call")
	run(b, "INSERT INTO on_call VALUES ('mon', 'carol', true)")
	names := count(a, "SELECT count(*) FROM (SELECT engineer FROM on_call WHERE shift = 'mon' AND on_call) AS t")
	run(a, "COMMIT")
	fmt.Printf("   A's report: %d on call, then %d names.\n\n", n, names)

	for i, level := range []string{"REPEATABLE READ", "SERIALIZABLE"} {
		fmt.Printf("%d. Write skew, at %s: alice and bob both go off call.\n", 3+i, level)
		must(a.Exec(ctx, reset))
		run(a, "BEGIN ISOLATION LEVEL "+level)
		run(b, "BEGIN ISOLATION LEVEL "+level)
		onA := count(a, "SELECT count(*) FROM on_call WHERE shift = 'mon' AND on_call")
		onB := count(b, "SELECT count(*) FROM on_call WHERE shift = 'mon' AND on_call")
		fmt.Printf("   Both see %d and %d on call, so both may go.\n", onA, onB)
		run(a, "UPDATE on_call SET on_call = false WHERE shift = 'mon' AND engineer = 'alice'")
		if err := try(b, "UPDATE on_call SET on_call = false WHERE shift = 'mon' AND engineer = 'bob'"); err != nil {
			fmt.Printf("   B's UPDATE failed: %v\n", err)
			run(b, "ROLLBACK")
			run(a, "COMMIT")
		} else {
			run(a, "COMMIT")
			if err := try(b, "COMMIT"); err != nil {
				fmt.Printf("   A committed; B's COMMIT failed: %v\n", err)
			}
		}
		fmt.Printf("   On call now: %d.\n\n", count(a, "SELECT count(*) FROM on_call WHERE shift = 'mon' AND on_call"))
	}

	fmt.Println("5. A phantom, at READ COMMITTED: a free user may pin 1 note, and pins two at once.")
	must(a.Exec(ctx, reset))
	run(a, "BEGIN")
	run(b, "BEGIN")
	pa := count(a, "SELECT count(*) FROM pins WHERE user_id = 'u1'")
	pb := count(b, "SELECT count(*) FROM pins WHERE user_id = 'u1'")
	run(a, "INSERT INTO pins VALUES ('u1', 'n1')")
	run(b, "INSERT INTO pins VALUES ('u1', 'n2')")
	run(a, "COMMIT")
	run(b, "COMMIT")
	fmt.Printf("   Both counted %d and %d pins. The user now has %d.\n\n", pa, pb, count(a, "SELECT count(*) FROM pins WHERE user_id = 'u1'"))

	fmt.Println("6. A deadlock: A swaps n1 and n2, B swaps n2 and n1, each updating its first note first.")
	must(a.Exec(ctx, reset))
	run(a, "BEGIN")
	run(b, "BEGIN")
	run(a, "UPDATE notes SET position = 2 WHERE id = 'n1'")
	run(b, "UPDATE notes SET position = 1 WHERE id = 'n2'")
	start := time.Now()
	done := make(chan error, 1)
	go func() { done <- try(a, "UPDATE notes SET position = 1 WHERE id = 'n2'") }()
	time.Sleep(100 * time.Millisecond)
	errB := try(b, "UPDATE notes SET position = 2 WHERE id = 'n1'")
	if errB != nil {
		run(b, "ROLLBACK")
	}
	errA := <-done
	took := time.Since(start)
	if errA != nil {
		run(a, "ROLLBACK")
		run(b, "COMMIT")
	} else {
		run(a, "COMMIT")
	}
	fmt.Printf("   After %v: A got %v; B got %v.\n\n", took.Round(10*time.Millisecond), errText(errA), errText(errB))

	fmt.Println("7. Locks or optimism: alice and bob go off call at once, with locks this time.")
	must(a.Exec(ctx, reset))
	run(a, "BEGIN")
	run(b, "BEGIN")
	count(a, "SELECT count(*) FROM (SELECT * FROM on_call WHERE shift = 'mon' AND on_call FOR UPDATE) AS t")
	start = time.Now()
	seen := make(chan int, 1)
	go func() {
		seen <- count(b, "SELECT count(*) FROM (SELECT * FROM on_call WHERE shift = 'mon' AND on_call FOR UPDATE) AS t")
	}()
	time.Sleep(200 * time.Millisecond) // A takes its time before it writes
	run(a, "UPDATE on_call SET on_call = false WHERE shift = 'mon' AND engineer = 'alice'")
	run(a, "COMMIT")
	onB := <-seen
	run(b, "ROLLBACK")
	fmt.Printf("   With FOR UPDATE, B's read waited until A committed, %v later, then saw %d on call, so bob stays.\n",
		time.Since(start).Round(10*time.Millisecond), onB)
	fmt.Println("   At SERIALIZABLE (4 above), nobody waited: both read, and one was aborted instead.")
	must(a.Exec(ctx, "DROP SCHEMA ch21_anomalies CASCADE"))
}

func connect(url string) *pgx.Conn {
	c, err := pgx.Connect(ctx, url)
	if err != nil {
		fmt.Fprintf(os.Stderr, "connect to %s: %v\nIs Postgres running? Set DATABASE_URL to use another database.\n", url, err)
		os.Exit(1)
	}
	return c
}

// run runs a statement that must succeed.
func run(c *pgx.Conn, sql string, args ...any) {
	if err := try(c, sql, args...); err != nil {
		fmt.Fprintf(os.Stderr, "%s: %v\n", sql, err)
		os.Exit(1)
	}
}

// try runs a statement and returns its error.
func try(c *pgx.Conn, sql string, args ...any) error {
	_, err := c.Exec(ctx, sql, args...)
	return err
}

func scan(c *pgx.Conn, dst *int, sql string) {
	if err := c.QueryRow(ctx, sql).Scan(dst); err != nil {
		fmt.Fprintf(os.Stderr, "%s: %v\n", sql, err)
		os.Exit(1)
	}
}

func count(c *pgx.Conn, sql string) int {
	var n int
	scan(c, &n, sql)
	return n
}

func errText(err error) string {
	if err == nil {
		return "no error"
	}
	return err.Error()
}

func must(_ any, err error) {
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}
