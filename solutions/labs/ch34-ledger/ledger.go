// Package ledger keeps money in a double-entry ledger on Postgres, takes card top-ups through a
// payment provider, and reconciles the provider's settlement files (Chapter 34).
package ledger

import (
	"context"
	"crypto/sha256"
	_ "embed"
	"encoding/hex"
	"errors"
	"fmt"
	"slices"
	"strings"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

//go:embed schema.sql
var schema string

var (
	// ErrInvalidPosting means a transfer has no key, fewer than two postings, a posting of zero, or
	// more money in all than an int64 holds.
	ErrInvalidPosting = errors.New("invalid posting")
	// ErrUnbalanced means a transfer's postings don't sum to zero.
	ErrUnbalanced = errors.New("postings don't sum to zero")
	// ErrUnknownAccount means a posting names an account that doesn't exist.
	ErrUnknownAccount = errors.New("unknown account")
	// ErrCurrencyMismatch means a transfer's accounts don't all use one currency.
	ErrCurrencyMismatch = errors.New("accounts in different currencies")
	// ErrInsufficientFunds means a posting would overdraw an account that can't be overdrawn.
	ErrInsufficientFunds = errors.New("insufficient funds")
	// ErrKeyReused means a key was sent again with a different request.
	ErrKeyReused = errors.New("idempotency key reused with a different request")
	// ErrUnknownPayment means a webhook names a payment we have no record of.
	ErrUnknownPayment = errors.New("unknown payment")
	// ErrEventMismatch means a webhook names one of our payments, but for another charge than the
	// one we recorded, or for another amount.
	ErrEventMismatch = errors.New("event doesn't match its payment")
)

// testHook lets the tests pause a transfer. Post calls testHook("updated") after it changes each
// account's balance.
var testHook = func(string) {}

// Beginner is a pool or a transaction: anything that can begin a (nested) transaction.
type Beginner interface {
	Begin(ctx context.Context) (pgx.Tx, error)
}

// Posting moves an amount, in minor units such as cents, into or out of one account: a debit is
// positive, a credit negative.
type Posting struct {
	Account string
	Amount  int64
}

// Transfer is a set of postings that sum to zero, posted once under its key.
type Transfer struct {
	ID       int64
	Key      string
	Postings []Posting
	// Replayed is true when the key had been posted before, and nothing new was written.
	Replayed bool
}

// The accounts a top-up and a settlement use. Each wallet is "wallet:" and its owner.
const (
	ProviderAccount = "provider:fake"       // what the provider owes us: debit-normal
	BankAccount     = "bank:operating"      // our bank account: debit-normal
	FeesAccount     = "fees:provider"       // what the provider charged us: debit-normal
	SuspenseAccount = "suspense:settlement" // money a settlement paid that we can't explain yet
)

// Migrate creates the tables, if they're missing.
func Migrate(ctx context.Context, db *pgxpool.Pool) error {
	return pgx.BeginFunc(ctx, db, func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx, `SELECT pg_advisory_xact_lock(34034)`); err != nil {
			return err
		}
		_, err := tx.Exec(ctx, schema)
		return err
	})
}

// Account describes an account to create.
type Account struct {
	ID          string
	Currency    string
	Normal      string // "debit" or "credit"
	NoOverdraft bool
}

// CreateAccount creates an account with a zero balance.
func CreateAccount(ctx context.Context, db *pgxpool.Pool, a Account) error {
	_, err := db.Exec(ctx, `INSERT INTO accounts (id, currency, normal, no_overdraft) VALUES ($1, $2, $3, $4)`,
		a.ID, a.Currency, a.Normal, a.NoOverdraft)
	return err
}

// CreateWallet creates a user's wallet: money we owe them, in US cents, never overdrawn.
func CreateWallet(ctx context.Context, db *pgxpool.Pool, user string) (string, error) {
	id := "wallet:" + user
	return id, CreateAccount(ctx, db, Account{ID: id, Currency: "USD", Normal: "credit", NoOverdraft: true})
}

// CreateHouseAccounts creates the provider, bank, fees and suspense accounts, in US cents.
func CreateHouseAccounts(ctx context.Context, db *pgxpool.Pool) error {
	for _, a := range []Account{
		{ID: ProviderAccount, Currency: "USD", Normal: "debit"},
		{ID: BankAccount, Currency: "USD", Normal: "debit"},
		{ID: FeesAccount, Currency: "USD", Normal: "debit"},
		{ID: SuspenseAccount, Currency: "USD", Normal: "credit"},
	} {
		if err := CreateAccount(ctx, db, a); err != nil {
			return err
		}
	}
	return nil
}

// Balance returns an account's balance in its normal direction: what a debit-normal account
// holds, or what a credit-normal account (a wallet) is owed.
func Balance(ctx context.Context, db *pgxpool.Pool, account string) (int64, error) {
	var b int64
	err := db.QueryRow(ctx, `
		SELECT CASE normal WHEN 'debit' THEN balance ELSE -balance END FROM accounts WHERE id = $1`,
		account).Scan(&b)
	if errors.Is(err, pgx.ErrNoRows) {
		return 0, fmt.Errorf("%w: %s", ErrUnknownAccount, account)
	}
	return b, err
}

// Check verifies the ledger's invariants: every account's stored balance equals the sum of its
// postings, every transfer sums to zero, and so all balances together sum to zero.
func Check(ctx context.Context, db *pgxpool.Pool) error {
	var account string
	var stored, summed int64
	err := db.QueryRow(ctx, `
		SELECT a.id, a.balance, coalesce(sum(p.amount), 0)::bigint FROM accounts a
		LEFT JOIN postings p ON p.account_id = a.id
		GROUP BY a.id HAVING a.balance <> coalesce(sum(p.amount), 0) LIMIT 1`).Scan(&account, &stored, &summed)
	if err == nil {
		return fmt.Errorf("account %s stores a balance of %d, but its postings sum to %d", account, stored, summed)
	}
	if !errors.Is(err, pgx.ErrNoRows) {
		return err
	}
	var transfer int64
	err = db.QueryRow(ctx, `SELECT transfer_id, sum(amount)::bigint FROM postings GROUP BY transfer_id HAVING sum(amount) <> 0 LIMIT 1`).
		Scan(&transfer, &summed)
	if err == nil {
		return fmt.Errorf("transfer %d's postings sum to %d", transfer, summed)
	}
	if !errors.Is(err, pgx.ErrNoRows) {
		return err
	}
	var total int64
	if err := db.QueryRow(ctx, `SELECT coalesce(sum(balance), 0)::bigint FROM accounts`).Scan(&total); err != nil {
		return err
	}
	if total != 0 {
		return fmt.Errorf("all balances sum to %d, not 0", total)
	}
	return nil
}

// requestHash identifies what a transfer asks for, whatever the order of its postings.
func requestHash(postings []Posting) string {
	lines := make([]string, len(postings))
	for i, p := range postings {
		lines[i] = fmt.Sprintf("%s %d", p.Account, p.Amount)
	}
	slices.Sort(lines)
	sum := sha256.Sum256([]byte(strings.Join(lines, "\n")))
	return hex.EncodeToString(sum[:])
}

// postingsOf reads a transfer's postings, in the order they were written.
func postingsOf(ctx context.Context, tx pgx.Tx, transferID int64) ([]Posting, error) {
	rows, err := tx.Query(ctx, `SELECT account_id, amount FROM postings WHERE transfer_id = $1 ORDER BY id`, transferID)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, func(row pgx.CollectableRow) (Posting, error) {
		var p Posting
		err := row.Scan(&p.Account, &p.Amount)
		return p, err
	})
}
