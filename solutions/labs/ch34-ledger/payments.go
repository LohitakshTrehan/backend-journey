package ledger

import (
	"context"
	"errors"
	"fmt"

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
// money moves only when the provider's webhook says the charge succeeded. A top-up is refused before
// the card is charged if it has no key, if its account isn't a wallet (credit-normal, and never
// overdrawn, as CreateWallet makes them), or if the wallet isn't in the provider account's currency.
func StartTopUp(ctx context.Context, db *pgxpool.Pool, provider Charger, wallet string, amount int64, key string) (Payment, error) {
	if key == "" {
		return Payment{}, errors.New("a top-up needs a key")
	}
	// Post would refuse to credit a wallet in another currency, and by then the card is charged. And it
	// would credit one of our own accounts: the books would balance, with the customer's money in none.
	var sameCurrency bool
	err := db.QueryRow(ctx, `
		SELECT currency = (SELECT currency FROM accounts WHERE id = $2)
		FROM accounts WHERE id = $1 AND normal = 'credit' AND no_overdraft`,
		wallet, ProviderAccount).Scan(&sameCurrency)
	if errors.Is(err, pgx.ErrNoRows) {
		return Payment{}, fmt.Errorf("%w: no wallet %s", ErrUnknownAccount, wallet)
	}
	if err != nil {
		return Payment{}, err
	}
	if !sameCurrency {
		return Payment{}, fmt.Errorf("%w: %s", ErrCurrencyMismatch, wallet)
	}
	if _, err := db.Exec(ctx, `
		INSERT INTO payments (key, wallet, amount) VALUES ($1, $2, $3) ON CONFLICT (key) DO NOTHING`,
		key, wallet, amount); err != nil {
		return Payment{}, err
	}
	p, err := paymentByKey(ctx, db, key)
	if err != nil {
		return Payment{}, err
	}
	if p.Wallet != wallet || p.Amount != amount {
		return Payment{}, ErrKeyReused
	}
	if p.ChargeID != "" {
		return p, nil
	}
	chargeID, err := provider.Charge(ctx, key, amount, key)
	if err != nil {
		return p, err
	}
	// A webhook may already have moved the payment on: only a new payment becomes pending.
	err = db.QueryRow(ctx, `
		UPDATE payments SET charge_id = $2, status = CASE status WHEN 'created' THEN 'pending' ELSE status END
		WHERE id = $1 RETURNING status`, p.ID, chargeID).Scan(&p.Status)
	if err != nil {
		return p, err
	}
	p.ChargeID = chargeID
	return p, nil
}

// HandleWebhook applies one event from the provider, once, in one transaction. Events can come
// late, twice, or out of order: a repeat changes nothing, and an event that's older than the
// payment's state is ignored. A refund that arrives before the success applies both. An event for
// another charge than the payment's, or for another amount, returns ErrEventMismatch and records
// nothing, so the provider sends it again, and a person can look into it.
func HandleWebhook(ctx context.Context, db *pgxpool.Pool, ev Event) error {
	return pgx.BeginFunc(ctx, db, func(tx pgx.Tx) error {
		tag, err := tx.Exec(ctx, `INSERT INTO webhook_events (event_id, type) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
			ev.ID, ev.Type)
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			return nil // handled before
		}
		var p Payment
		var chargeID *string
		err = tx.QueryRow(ctx, `
			SELECT id, key, wallet, amount, charge_id, status FROM payments WHERE key = $1 FOR UPDATE`,
			ev.Reference).Scan(&p.ID, &p.Key, &p.Wallet, &p.Amount, &chargeID, &p.Status)
		if errors.Is(err, pgx.ErrNoRows) {
			return fmt.Errorf("%w: %s", ErrUnknownPayment, ev.Reference)
		}
		if err != nil {
			return err
		}
		// The key names the payment, not the charge: the provider may have made a second charge under
		// it, and that one's refund isn't this one's. And a refund of part of the money is another
		// amount, which this handler doesn't know how to post.
		if (chargeID != nil && *chargeID != ev.ChargeID) || ev.Amount != p.Amount {
			return fmt.Errorf("%w: event %s is for charge %s of %d, and payment %s is for %d", ErrEventMismatch, ev.ID, ev.ChargeID, ev.Amount, p.Key, p.Amount)
		}
		open := p.Status == "created" || p.Status == "pending"
		status := p.Status
		switch ev.Type {
		case "charge.succeeded":
			if open {
				if err := creditTopUp(ctx, tx, p); err != nil {
					return err
				}
				status = "succeeded"
			}
		case "charge.failed":
			if open {
				status = "failed"
			}
		case "charge.refunded":
			if open {
				if err := creditTopUp(ctx, tx, p); err != nil {
					return err
				}
			}
			if open || p.Status == "succeeded" {
				if err := debitRefund(ctx, tx, p); err != nil {
					return err
				}
				status = "refunded"
			}
		}
		_, err = tx.Exec(ctx, `UPDATE payments SET status = $2, charge_id = coalesce(charge_id, $3) WHERE id = $1`,
			p.ID, status, ev.ChargeID)
		return err
	})
}

// creditTopUp records that the provider owes us the amount, and that we owe it to the wallet.
func creditTopUp(ctx context.Context, tx pgx.Tx, p Payment) error {
	_, err := Post(ctx, tx, fmt.Sprintf("payment:%d:topup", p.ID), []Posting{
		{Account: ProviderAccount, Amount: p.Amount},
		{Account: p.Wallet, Amount: -p.Amount},
	})
	return err
}

// debitRefund reverses a top-up: the wallet gives the amount back to the provider.
func debitRefund(ctx context.Context, tx pgx.Tx, p Payment) error {
	_, err := Post(ctx, tx, fmt.Sprintf("payment:%d:refund", p.ID), []Posting{
		{Account: p.Wallet, Amount: p.Amount},
		{Account: ProviderAccount, Amount: -p.Amount},
	})
	return err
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
