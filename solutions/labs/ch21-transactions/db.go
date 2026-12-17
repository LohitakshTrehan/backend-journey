// Package transactions runs concurrent transactions against Postgres: a likes counter, note edits, a
// report on an on-call rota, a rule that keeps someone on call, a limit on pinned notes and a swap of
// two notes' positions. Each starts as a version with a concurrency bug, which you fix.
package transactions

import (
	"context"
	"errors"

	"github.com/jackc/pgx/v5/pgxpool"
)

// Schema makes the lab's tables.
const Schema = `
CREATE TABLE IF NOT EXISTS users (
	id       text PRIMARY KEY,
	name     text NOT NULL,
	max_pins int  NOT NULL DEFAULT 3 -- 1 on the free plan, 3 on the paid one
);
CREATE TABLE IF NOT EXISTS notes (
	id       text PRIMARY KEY,
	owner_id text NOT NULL REFERENCES users (id),
	body     text NOT NULL DEFAULT '',
	likes    int  NOT NULL DEFAULT 0,
	version  int  NOT NULL DEFAULT 1,
	position int  NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS pins (
	user_id text NOT NULL REFERENCES users (id),
	note_id text NOT NULL REFERENCES notes (id),
	PRIMARY KEY (user_id, note_id)
);
CREATE TABLE IF NOT EXISTS on_call (
	shift    text    NOT NULL,
	engineer text    NOT NULL,
	on_call  boolean NOT NULL DEFAULT true,
	PRIMARY KEY (shift, engineer)
);`

// Setup makes the tables, if they don't exist yet.
func Setup(ctx context.Context, db *pgxpool.Pool) error {
	_, err := db.Exec(ctx, Schema)
	return err
}

// maxAttempts is how many times InTx and Edit try before they give up.
const maxAttempts = 10

var (
	// ErrLastOnCall: taking this engineer off call would leave the shift with nobody on call.
	ErrLastOnCall = errors.New("at least one engineer must stay on call")
	// ErrTooManyPins: the user has already pinned as many notes as their plan allows.
	ErrTooManyPins = errors.New("too many pinned notes")
	// ErrConflict: Edit lost the race to other edits maxAttempts times in a row.
	ErrConflict = errors.New("the note kept changing: edit conflict")
)

// testHook lets the tests pause a transaction at a named point, so that two transactions run in the
// order that shows a bug. It does nothing outside the tests. Keep every call to it where it is.
var testHook = func(event string) {}
