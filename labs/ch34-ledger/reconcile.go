package ledger

import (
	"context"

	"github.com/jackc/pgx/v5/pgxpool"
)

// Report says what reconciling one settlement found.
type Report struct {
	Batch      string
	Matched    int      // lines that agreed with the ledger
	Recovered  []string // charge ids whose webhook we'd missed: the line proved what happened
	Mismatched []string // charge ids whose line disagrees with the payment: amount or state
	Unknown    []string // charge ids with no payment at all
	Unsettled  []string // our succeeded charges that no settlement has paid yet, in id order
}

// Reconcile checks a settlement against the ledger, in one transaction. A line that agrees with
// its payment is matched; a line for a charge whose webhook never came first applies it. Then it
// posts the payout under the key "settlement:" and the batch: the bank gets every line's net, the
// fees account every fee, the provider account is cleared of the matched lines' gross, and the
// gross of every line that didn't match goes to the suspense account to be looked into. Running
// it again for the same batch changes nothing.
//
// TODO (Step 5): record each line in settlement_lines as you match it.
func Reconcile(ctx context.Context, db *pgxpool.Pool, s Settlement) (Report, error) {
	return Report{Batch: s.Batch}, errNotWritten
}
