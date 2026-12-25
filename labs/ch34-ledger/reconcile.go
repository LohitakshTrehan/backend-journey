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
	Mismatched []string // charge ids whose line disagrees with the payment: amount, state, or a repeat
	Unknown    []string // charge ids with no payment at all
	Blocked    []string // charge ids whose missed refund the wallet can't cover: for a person to settle
	Unsettled  []string // our succeeded or refunded charges that no settlement has paid yet, in payment id order
}

// Reconcile checks a settlement against the ledger, in one transaction. It locks the payments the
// file names first, in id order, as HandleWebhook locks a payment before any account, so the two
// can't deadlock. Then it locks every account the file may change, in id order, as Post does, so a
// transfer, or a webhook for another payment, can't deadlock with it either. A line that agrees
// with its payment is matched; a line for a charge whose webhook never came first applies it,
// finding the payment by our key (the line's reference) if we never learned its charge id. A line
// repeated in the file, or settled in an earlier batch, is mismatched. A missed refund the wallet
// can no longer cover is blocked: its line is recorded as settled, as the provider settled it, and
// as blocked, and the rest of the file still posts. Then it posts the payout under the key "settlement:" and the
// batch: the bank gets every line's net, the fees account every fee, the provider account is
// cleared of the matched and recovered lines' gross, and the gross of every other line goes to the
// suspense account to be looked into. Running it again for the same batch changes nothing: a line
// that was blocked stays blocked, even if the wallet could cover it now.
//
// TODO (Step 5): record each line in settlement_lines as you match it, and set blocked on one whose
// refund the wallet can't cover.
func Reconcile(ctx context.Context, db *pgxpool.Pool, s Settlement) (Report, error) {
	return Report{Batch: s.Batch}, errNotWritten
}
