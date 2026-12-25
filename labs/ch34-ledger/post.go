package ledger

import (
	"context"
	"errors"
)

// errNotWritten is what each function you write returns until you write it.
var errNotWritten = errors.New("not written yet")

// Post writes a transfer: its postings, and each account's new balance, in one transaction. The
// postings must sum to zero, and no account may end up overdrawn if it can't be. Posting a key
// again with the same postings, in any order, returns the first transfer with Replayed set and
// writes nothing; with different postings, it returns ErrKeyReused. A transfer that fails leaves
// no trace, so its key can be used again.
//
// TODO (Step 1): check the postings, insert the transfer with its key and requestHash, change
// each account's balance in account id order (calling testHook("updated") after each), and
// insert the postings as they were sent. Turn a violation of the no_overdraft constraint into
// ErrInsufficientFunds. Go's integers wrap around, so amounts too big to add up in an int64 could
// seem to sum to zero: refuse them.
//
// TODO (Step 2): when the key is already there, return the first transfer, or ErrKeyReused.
func Post(ctx context.Context, db Beginner, key string, postings []Posting) (Transfer, error) {
	return Transfer{}, errNotWritten
}
