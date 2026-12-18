package ledger

import (
	"context"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// Payment is a card top-up of a wallet.
type Payment struct {
	ID       int64
	Key      string
	Wallet   string
	Amount   int64
	ChargeID string // empty until the provider has answered
	Status   string // "created", "pending", "succeeded", "failed" or "refunded"
}

// Charger is the part of the payment provider that StartTopUp needs.
type Charger interface {
	Charge(ctx context.Context, key string, amount int64, reference string) (string, error)
}

// StartTopUp records a top-up under our key, then asks the provider to charge the card, with the
// same key. Calling it again with the key, after a timeout or a crash, charges the card once. The
// money moves only when the provider's webhook says the charge succeeded.
//
// TODO (Step 3).
func StartTopUp(ctx context.Context, db *pgxpool.Pool, provider Charger, wallet string, amount int64, key string) (Payment, error) {
	return Payment{}, errNotWritten
}

// HandleWebhook applies one event from the provider, once, in one transaction. Events can come
// late, twice, or out of order: a repeat changes nothing, and an event that's older than the
// payment's state is ignored. A refund that arrives before the success applies both.
//
// TODO (Step 4).
func HandleWebhook(ctx context.Context, db *pgxpool.Pool, ev Event) error {
	return errNotWritten
}

// creditTopUp records that the provider owes us the amount, and that we owe it to the wallet,
// under the key "payment:<id>:topup".
//
// TODO (Step 4).
func creditTopUp(ctx context.Context, tx pgx.Tx, p Payment) error {
	return errNotWritten
}

// debitRefund reverses a top-up: the wallet gives the amount back to the provider, under the key
// "payment:<id>:refund".
//
// TODO (Step 4).
func debitRefund(ctx context.Context, tx pgx.Tx, p Payment) error {
	return errNotWritten
}

// paymentByKey reads a payment.
func paymentByKey(ctx context.Context, db *pgxpool.Pool, key string) (Payment, error) {
	var p Payment
	var chargeID *string
	err := db.QueryRow(ctx, `SELECT id, key, wallet, amount, charge_id, status FROM payments WHERE key = $1`, key).
		Scan(&p.ID, &p.Key, &p.Wallet, &p.Amount, &chargeID, &p.Status)
	if chargeID != nil {
		p.ChargeID = *chargeID
	}
	return p, err
}
