package ledger

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"math"
	"math/rand/v2"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"
)

// move debits from and credits to: between wallets, it moves money from one to the other.
func move(from, to string, amount int64) []Posting {
	return []Posting{{Account: from, Amount: amount}, {Account: to, Amount: -amount}}
}

// Step 1

func TestPostMovesMoney(t *testing.T) {
	ctx := reset(t)
	fund(t, ctx, "wallet:alice", 1000)
	// Alice pays Bob 300: her wallet is debited (we owe her less), his credited (we owe him more).
	tr, err := Post(ctx, db, "pay-1", move("wallet:alice", "wallet:bob", 300))
	if err != nil {
		t.Fatalf("Post: %v", err)
	}
	if tr.ID == 0 || tr.Key != "pay-1" || tr.Replayed || len(tr.Postings) != 2 {
		t.Fatalf("Post returned %+v, want an ID, the key, its 2 postings, and Replayed false", tr)
	}
	wantBalances(t, ctx, "after Alice paid Bob 300", map[string]int64{"wallet:alice": 700, "wallet:bob": 300, "cash": 1000})
	// A transfer can have more than two postings: Alice pays Bob 100 and Carol 50, and a fee of 5.
	_, err = Post(ctx, db, "pay-2", []Posting{
		{"wallet:alice", 155}, {"wallet:bob", -100}, {"wallet:carol", -50}, {FeesAccount, -5},
	})
	if err != nil {
		t.Fatalf("Post with four postings: %v", err)
	}
	wantBalances(t, ctx, "after the four-way transfer", map[string]int64{
		"wallet:alice": 545, "wallet:bob": 400, "wallet:carol": 50, FeesAccount: -5,
	})
	if n := count(t, ctx, `SELECT count(*) FROM postings`); n != 2+2+4 {
		t.Fatalf("%d postings, want 8 (2 from funding, 2 and 4 from the transfers)", n)
	}
	// Two equal postings are two postings: Bob gets 5 twice.
	if _, err := Post(ctx, db, "pay-3", []Posting{{"wallet:alice", 10}, {"wallet:bob", -5}, {"wallet:bob", -5}}); err != nil {
		t.Fatalf("Post with two equal postings to Bob: %v", err)
	}
	wantBalances(t, ctx, "after two equal postings", map[string]int64{"wallet:alice": 535, "wallet:bob": 410})

	// The schema keeps its own rules, whoever writes the rows, and Check finds a balance changed alone.
	if _, err := db.Exec(ctx, `INSERT INTO postings (transfer_id, account_id, amount) VALUES ($1, 'cash', 5)`, tr.ID); err == nil {
		t.Fatal("Postgres accepted a posting that leaves its transfer unbalanced")
	}
	for _, q := range []string{`UPDATE postings SET amount = amount + 1`, `DELETE FROM postings`} {
		if _, err := db.Exec(ctx, q); err == nil {
			t.Fatalf("Postgres accepted %s, though postings never change", q)
		}
	}
	if _, err := db.Exec(ctx, `UPDATE accounts SET balance = balance + CASE id WHEN 'cash' THEN 1 ELSE -1 END WHERE id IN ('cash', 'wallet:alice')`); err != nil {
		t.Fatal(err)
	}
	if Check(ctx, db) == nil {
		t.Fatal("Check passed two balances that aren't the sums of their postings")
	}
}

func TestPostRejectsBadTransfers(t *testing.T) {
	ctx := reset(t)
	fund(t, ctx, "wallet:alice", 1000)
	cases := []struct {
		name     string
		key      string
		postings []Posting
		want     error
	}{
		{"no key", "", move("wallet:alice", "wallet:bob", 1), ErrInvalidPosting},
		{"no postings", "k0", nil, ErrInvalidPosting},
		{"one posting", "k1", []Posting{{"wallet:alice", 5}}, ErrInvalidPosting},
		{"a zero posting", "k2", []Posting{{"wallet:alice", 5}, {"wallet:bob", -5}, {"wallet:carol", 0}}, ErrInvalidPosting},
		{"postings that don't sum to zero", "k3", []Posting{{"wallet:alice", 100}, {"wallet:bob", -99}}, ErrUnbalanced},
		{"an account that doesn't exist", "k4", move("wallet:alice", "wallet:zoe", 10), ErrUnknownAccount},
		{"dollars and euros", "k5", move("wallet:alice", "wallet:dana", 10), ErrCurrencyMismatch},
		{"postings a cent apart, at $167,772.17", "k6", []Posting{{"cash", 16_777_217}, {BankAccount, -16_777_216}}, ErrUnbalanced},
	}
	for _, c := range cases {
		if _, err := Post(ctx, db, c.key, c.postings); !errors.Is(err, c.want) {
			t.Fatalf("%s: Post returned %v, want %v", c.name, err, c.want)
		}
	}
	// Added up as int64s, both of these come to zero, because the sums wrap around. The first isn't
	// balanced, and the second would move 2 cents the wrong way.
	const most = math.MaxInt64
	for i, postings := range [][]Posting{
		{{"cash", most}, {BankAccount, most}, {FeesAccount, 2}},
		{{"cash", most}, {"cash", most}, {BankAccount, -most}, {BankAccount, -most}},
	} {
		if _, err := Post(ctx, db, fmt.Sprintf("huge-%d", i), postings); !errors.Is(err, ErrUnbalanced) && !errors.Is(err, ErrInvalidPosting) {
			t.Fatalf("a transfer of more cents than an int64 holds, %v, got %v, want ErrInvalidPosting or ErrUnbalanced: an int64 that gets too big wraps around to a wrong sum", postings, err)
		}
	}
	if n := count(t, ctx, `SELECT count(*) FROM transfers`); n != 1 {
		t.Fatalf("%d transfers after ten refused ones, want only the funding", n)
	}
	wantBalances(t, ctx, "after ten refused transfers", map[string]int64{"wallet:alice": 1000, "wallet:bob": 0, "wallet:dana": 0, "cash": 1000})
}

func TestPostInsufficientFunds(t *testing.T) {
	ctx := reset(t)
	fund(t, ctx, "wallet:alice", 100)
	_, err := Post(ctx, db, "big", move("wallet:alice", "wallet:bob", 150))
	if !errors.Is(err, ErrInsufficientFunds) {
		t.Fatalf("Alice paying 150 from 100 got %v, want ErrInsufficientFunds", err)
	}
	wantBalances(t, ctx, "after the refused payment", map[string]int64{"wallet:alice": 100, "wallet:bob": 0})
	if n := count(t, ctx, `SELECT count(*) FROM transfers WHERE key = 'big'`); n != 0 {
		t.Fatal("a refused transfer left its key behind: a retry after a top-up would be refused as a repeat")
	}
	// The cash account may go below zero; a wallet may reach exactly zero.
	if _, err := Post(ctx, db, "cash-out", move(FeesAccount, "cash", 5000)); err != nil {
		t.Fatalf("crediting 5,000 to cash, which has 100 and no overdraft limit: %v", err)
	}
	fund(t, ctx, "wallet:alice", 50)
	if _, err := Post(ctx, db, "big", move("wallet:alice", "wallet:bob", 150)); err != nil {
		t.Fatalf("the same key after Alice had 150: %v", err)
	}
	wantBalances(t, ctx, "after the retry", map[string]int64{"wallet:alice": 0, "wallet:bob": 150, "cash": 150 - 5000})
	// Two postings on one wallet count as their sum: Alice, at 0, ends up 10 richer, though her
	// first posting alone would overdraw her.
	if _, err := Post(ctx, db, "netted", []Posting{{"wallet:alice", 50}, {"wallet:alice", -60}, {"wallet:bob", 10}}); err != nil {
		t.Fatalf("a transfer that debits Alice's empty wallet 50 and credits it 60 got %v, want it to go through: change each account's balance once, by its net change", err)
	}
	wantBalances(t, ctx, "after a transfer with two postings on Alice's wallet", map[string]int64{"wallet:alice": 10, "wallet:bob": 140})

	// 60 payments of 30 at once from Carol's 1,000: 33 go through, and every other one is
	// refused with ErrInsufficientFunds, however the transfers interleave.
	fund(t, ctx, "wallet:carol", 1000)
	errs := all(60, func(i int) error {
		_, err := Post(ctx, db, fmt.Sprintf("edge-%d", i), move("wallet:carol", []string{"wallet:alice", "wallet:bob"}[i%2], 30))
		return err
	})
	paid := 0
	for i, err := range errs {
		switch {
		case err == nil:
			paid++
		case strings.Contains(err.Error(), "40P01"):
			t.Fatalf("payment %d of 60 at once from 1,000: %v. Change the balances in one order, such as by account id.", i, err)
		case !errors.Is(err, ErrInsufficientFunds):
			t.Fatalf("payment %d of 60 at once from 1,000 got %v, want success or ErrInsufficientFunds: let the database decide, and turn its refusal into ErrInsufficientFunds", i, err)
		}
	}
	if paid != 33 {
		t.Fatalf("%d payments of 30 from 1,000 went through, want 33", paid)
	}
	wantBalances(t, ctx, "after 60 payments at once", map[string]int64{"wallet:carol": 10})

	// Any other refusal is reported as it is: here, another rule on Carol's account.
	fund(t, ctx, "wallet:alice", 1000)
	if _, err := db.Exec(ctx, `ALTER TABLE accounts ADD CONSTRAINT carol_is_small CHECK (id <> 'wallet:carol' OR balance > -100)`); err != nil {
		t.Fatal(err)
	}
	if _, err := Post(ctx, db, "too-rich", move("wallet:alice", "wallet:carol", 500)); err == nil || errors.Is(err, ErrInsufficientFunds) {
		t.Fatalf("a transfer refused by a constraint that isn't no_overdraft got %v, want Postgres's error: only no_overdraft means insufficient funds", err)
	}
}

func TestPostNoDeadlock(t *testing.T) {
	ctx := reset(t)
	fund(t, ctx, "wallet:alice", 10_000)
	fund(t, ctx, "wallet:bob", 10_000)
	fund(t, ctx, "wallet:carol", 10_000)
	// Two transfers in opposite directions, paused after each changes its first account.
	pair := pairUp("updated", 500*time.Millisecond)
	var mu sync.Mutex
	updates := 0
	testHook = func(e string) {
		if e == "updated" {
			mu.Lock()
			updates++
			mu.Unlock()
		}
		pair(e)
	}
	errs := all(2, func(i int) error {
		if i == 0 {
			_, err := Post(ctx, db, "a-to-b", move("wallet:alice", "wallet:bob", 10))
			return err
		}
		_, err := Post(ctx, db, "b-to-a", move("wallet:bob", "wallet:alice", 20))
		return err
	})
	for _, err := range errs {
		if err != nil {
			t.Fatalf("two transfers between Alice and Bob in opposite directions: %v. Change the balances in one order, such as by account id.", err)
		}
	}
	if updates != 4 {
		t.Fatalf(`testHook("updated") ran %d times for two transfers of two accounts each, want 4: call it after changing each account's balance`, updates)
	}
	testHook = func(string) {}
	// Then 300 at once, around three wallets, with 10 seconds to finish.
	busy, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	wallets := []string{"wallet:alice", "wallet:bob", "wallet:carol"}
	errs = all(300, func(i int) error {
		from, to := wallets[i%3], wallets[(i+1+i/3%2)%3]
		_, err := Post(busy, db, fmt.Sprintf("t%d", i), move(from, to, int64(1+i%7)))
		return err
	})
	for i, err := range errs {
		if err != nil {
			t.Fatalf("transfer %d of 300 at once: %v. Transfers that change balances in different orders deadlock: change them in one order, such as by account id.", i, err)
		}
	}
	want := map[string]int64{"wallet:alice": 10_000 - 10 + 20, "wallet:bob": 10_000 + 10 - 20, "wallet:carol": 10_000}
	for i := range 300 {
		from, to := wallets[i%3], wallets[(i+1+i/3%2)%3]
		want[from] -= int64(1 + i%7)
		want[to] += int64(1 + i%7)
	}
	wantBalances(t, ctx, "after 302 transfers", want)
}

// Step 2

func TestPostReplay(t *testing.T) {
	ctx := reset(t)
	fund(t, ctx, "wallet:alice", 1000)
	first, err := Post(ctx, db, "rent", move("wallet:alice", "wallet:bob", 400))
	if err != nil {
		t.Fatal(err)
	}
	// The client timed out and sends it again, with its postings in another order.
	again, err := Post(ctx, db, "rent", []Posting{{"wallet:bob", -400}, {"wallet:alice", 400}})
	if err != nil {
		t.Fatalf("the same transfer sent again: %v", err)
	}
	if again.ID != first.ID || !again.Replayed || len(again.Postings) != 2 {
		t.Fatalf("the repeat returned %+v, want transfer %d again, with its postings and Replayed true", again, first.ID)
	}
	wantBalances(t, ctx, "after one transfer sent twice", map[string]int64{"wallet:alice": 600, "wallet:bob": 400})
	if n := count(t, ctx, `SELECT count(*) FROM postings WHERE transfer_id = $1`, first.ID); n != 2 {
		t.Fatalf("transfer %d has %d postings after a repeat, want 2", first.ID, n)
	}
	// A repeat gets the first transfer's postings as they were sent, even two on one account.
	sent := []Posting{{"wallet:alice", 50}, {"wallet:alice", -60}, {"wallet:bob", 10}}
	if _, err := Post(ctx, db, "swap", sent); err != nil {
		t.Fatal(err)
	}
	again, err = Post(ctx, db, "swap", []Posting{sent[2], sent[0], sent[1]})
	if err != nil || !again.Replayed || !slices.Equal(again.Postings, sent) {
		t.Fatalf("the repeat returned %+v, %v, want the first transfer's postings, %v: store every posting as it was sent, and read them back with postingsOf", again, err, sent)
	}
}

func TestPostKeyReused(t *testing.T) {
	ctx := reset(t)
	fund(t, ctx, "wallet:alice", 1000)
	if _, err := Post(ctx, db, "rent", move("wallet:alice", "wallet:bob", 400)); err != nil {
		t.Fatal(err)
	}
	for _, p := range [][]Posting{
		move("wallet:alice", "wallet:bob", 401),
		move("wallet:alice", "wallet:carol", 400),
		move("wallet:bob", "wallet:alice", 400),
		append(move("wallet:alice", "wallet:bob", 400), move("wallet:bob", "wallet:carol", 5)...),
	} {
		if _, err := Post(ctx, db, "rent", p); !errors.Is(err, ErrKeyReused) {
			t.Fatalf("the key \"rent\" with %v got %v, want ErrKeyReused", p, err)
		}
	}
	wantBalances(t, ctx, "after four refused reuses of a key", map[string]int64{"wallet:alice": 600, "wallet:bob": 400, "wallet:carol": 0})
}

func TestPostSameKeyAtOnce(t *testing.T) {
	ctx := reset(t)
	fund(t, ctx, "wallet:alice", 1000)
	ids := make([]int64, 20)
	errs := all(20, func(i int) error {
		tr, err := Post(ctx, db, "double-click", move("wallet:alice", "wallet:bob", 250))
		ids[i] = tr.ID
		return err
	})
	for i, err := range errs {
		if err != nil {
			t.Fatalf("copy %d of 20 at once: %v", i, err)
		}
		if ids[i] != ids[0] {
			t.Fatalf("20 copies of one transfer got transfer ids %v, want one id", ids)
		}
	}
	wantBalances(t, ctx, "after 20 copies at once", map[string]int64{"wallet:alice": 750, "wallet:bob": 250})
}

// Step 3

func TestStartTopUpOnce(t *testing.T) {
	ctx := reset(t)
	p := NewProvider(func() time.Time { return t0 })
	// Refused before the card is charged: a wallet in euros, which the provider's dollars can't be
	// credited to, a wallet that doesn't exist, one of our own accounts, and a top-up with no key.
	for _, c := range []struct{ what, wallet, key string }{
		{"a top-up of a wallet in euros", "wallet:dana", "topup-0"},
		{"a top-up of a wallet that doesn't exist", "wallet:zoe", "topup-0"},
		{"a top-up of our bank account", BankAccount, "topup-0"},
		{"a top-up of the provider's account", ProviderAccount, "topup-0"},
		{"a top-up of the fees account", FeesAccount, "topup-0"},
		{"a top-up of the suspense account", SuspenseAccount, "topup-0"},
		{"a top-up with no key", "wallet:alice", ""},
	} {
		if _, err := StartTopUp(ctx, db, p, c.wallet, 700, c.key); err == nil || p.Calls() != 0 {
			t.Fatalf("%s got %v, and the provider was asked %d times, want an error and none: check the key, that the account is a wallet, and its currency before you charge the card", c.what, err, p.Calls())
		}
	}
	idle := &idleCheck{Charger: p}
	pay, err := StartTopUp(ctx, db, idle, "wallet:alice", 2000, "topup-1")
	if err != nil {
		t.Fatal(err)
	}
	if idle.held != 0 {
		t.Fatalf("StartTopUp held %d database connections while it waited for the provider, want none: a provider that answers slowly would use up the pool", idle.held)
	}
	if pay.ID == 0 || pay.ChargeID == "" || pay.Status != "pending" || pay.Amount != 2000 || pay.Wallet != "wallet:alice" {
		t.Fatalf("StartTopUp returned %+v, want a pending payment of 2000 with a charge id", pay)
	}
	again, err := StartTopUp(ctx, db, p, "wallet:alice", 2000, "topup-1")
	if err != nil || again.ID != pay.ID || again.ChargeID != pay.ChargeID {
		t.Fatalf("StartTopUp again with the key returned %+v, %v, want the same payment and charge", again, err)
	}
	if n := p.Calls(); n != 1 {
		t.Fatalf("two StartTopUps with one key asked the provider %d times, want once: a payment that has a charge id needs no new call. A real provider forgets keys after a day or so, and then a late retry charges the card again.", n)
	}
	// Later the payment has moved on, and a late retry still mustn't charge the card.
	for _, s := range []string{"succeeded", "failed", "refunded", "pending"} {
		if _, err := db.Exec(ctx, `UPDATE payments SET status = $1 WHERE key = 'topup-1'`, s); err != nil {
			t.Fatal(err)
		}
		if again, err := StartTopUp(ctx, db, p, "wallet:alice", 2000, "topup-1"); err != nil || again.Status != s || p.Calls() != 1 {
			t.Fatalf("StartTopUp again, once the payment is %s, returned %+v, %v and asked the provider %d times in all, want the payment as it is and no new call", s, again, err, p.Calls())
		}
	}
	// The provider makes a charge, but its answer is lost; the retry must find that charge.
	p.LoseNextResponse()
	if _, err := StartTopUp(ctx, db, p, "wallet:bob", 500, "topup-2"); err == nil {
		t.Fatal("StartTopUp returned no error when the provider's answer was lost")
	}
	if s := status(t, ctx, "topup-2"); s != "created" {
		t.Fatalf("after the lost answer, the payment is %s, want created: we don't know the charge yet", s)
	}
	retry, err := StartTopUp(ctx, db, p, "wallet:bob", 500, "topup-2")
	if err != nil || retry.Status != "pending" || retry.ChargeID == "" {
		t.Fatalf("the retry returned %+v, %v, want a pending payment with a charge id", retry, err)
	}
	if p.Charges() != 2 {
		t.Fatalf("the provider has %d charges for two top-ups, one retried twice, want 2", p.Charges())
	}
	if _, err := StartTopUp(ctx, db, p, "wallet:alice", 2500, "topup-1"); !errors.Is(err, ErrKeyReused) {
		t.Fatalf("the key topup-1 with another amount got %v, want ErrKeyReused", err)
	}
	if _, err := StartTopUp(ctx, db, p, "wallet:bob", 2000, "topup-1"); !errors.Is(err, ErrKeyReused) {
		t.Fatalf("the key topup-1 with the same amount for another wallet got %v, want ErrKeyReused", err)
	}
	// A double-click: ten copies of a new top-up at once make one payment and one charge.
	ids := make([]int64, 10)
	errs := all(10, func(i int) error {
		pay, err := StartTopUp(ctx, db, p, "wallet:carol", 700, "topup-3")
		ids[i] = pay.ID
		return err
	})
	for i, err := range errs {
		if err != nil {
			t.Fatalf("copy %d of 10 at once: %v. Insert the payment with ON CONFLICT DO NOTHING, then read it back.", i, err)
		}
		if ids[i] != ids[0] {
			t.Fatalf("10 copies of one top-up got payment ids %v, want one", ids)
		}
	}
	if p.Charges() != 3 {
		t.Fatalf("the provider has %d charges for three top-ups, want 3", p.Charges())
	}
	if n := count(t, ctx, `SELECT count(*) FROM postings`); n != 0 {
		t.Fatalf("%d postings before any webhook, want 0: money moves only when the charge succeeds", n)
	}
	// The provider repeats our reference in every event about a charge: Step 4's webhooks need the key there.
	if ev := p.Succeed(pay.ChargeID); ev.Reference != "topup-1" {
		t.Fatalf("the charge for topup-1 carries the reference %q, want its key: pass the key as Charge's reference", ev.Reference)
	}
}

// idleCheck is a Charger that notes how many of db's connections are in use while the provider works.
type idleCheck struct {
	Charger
	held int32
}

func (c *idleCheck) Charge(ctx context.Context, key string, amount int64, reference string) (string, error) {
	c.held = db.Stat().AcquiredConns()
	return c.Charger.Charge(ctx, key, amount, reference)
}

// Step 4

func TestWebhookCreditsOnce(t *testing.T) {
	ctx := reset(t)
	p := NewProvider(func() time.Time { return t0 })
	pay, err := StartTopUp(ctx, db, p, "wallet:alice", 2000, "topup-1")
	if err != nil {
		t.Fatal(err)
	}
	ev := p.Succeed(pay.ChargeID)
	// The provider confirms another amount than we asked for. That says nothing we can credit.
	wrong := ev
	wrong.ID, wrong.Amount = "evt_wrong", 1900
	wantMismatch(t, ctx, wrong, "topup-1", "pending")
	for i := range 3 {
		if err := HandleWebhook(ctx, db, ev); err != nil {
			t.Fatalf("delivery %d of the success: %v", i+1, err)
		}
	}
	// A provider can also send a second event, with a new id, about the same success.
	again := ev
	again.ID = ev.ID + "-resent"
	if err := HandleWebhook(ctx, db, again); err != nil {
		t.Fatal(err)
	}
	if s := status(t, ctx, "topup-1"); s != "succeeded" {
		t.Fatalf("after the success, the payment is %s, want succeeded", s)
	}
	if n := count(t, ctx, `SELECT count(*) FROM webhook_events WHERE event_id IN ($1, $2)`, ev.ID, again.ID); n != 2 {
		t.Fatalf("%d of the 2 events handled are in webhook_events, want both: record each event id you handle", n)
	}
	wantBalances(t, ctx, "after one success, delivered four times", map[string]int64{"wallet:alice": 2000, ProviderAccount: 2000})
	if n := count(t, ctx, `SELECT count(*) FROM transfers WHERE key = $1`, fmt.Sprintf("payment:%d:topup", pay.ID)); n != 1 {
		t.Fatalf("no transfer has the key payment:%d:topup: a key made from the payment's id credits it once, whatever else goes wrong", pay.ID)
	}
	// The provider made a second charge under our key, ch_77, noticed, and refunded that one. Then it
	// refunds a quarter of Alice's charge.
	refund := Event{ID: "evt_77", Type: "charge.refunded", ChargeID: "ch_77", Reference: "topup-1", Amount: 2000, Created: t0}
	wantMismatch(t, ctx, refund, "topup-1", "succeeded")
	refund.ID, refund.ChargeID, refund.Amount = "evt_part", pay.ChargeID, 500
	wantMismatch(t, ctx, refund, "topup-1", "succeeded")
	if n := count(t, ctx, `SELECT count(*) FROM payments WHERE key = 'topup-1' AND charge_id = $1`, pay.ChargeID); n != 1 {
		t.Fatal("an event for another charge changed the payment's charge id")
	}
	wantBalances(t, ctx, "after two refunds that aren't of this charge, or not of all of it", map[string]int64{"wallet:alice": 2000, ProviderAccount: 2000})
}

// wantMismatch delivers an event that names a payment but doesn't match it, and checks that the
// handler refuses it, records nothing and leaves the payment as it was.
func wantMismatch(t *testing.T, ctx context.Context, ev Event, key, want string) {
	t.Helper()
	if err := HandleWebhook(ctx, db, ev); !errors.Is(err, ErrEventMismatch) {
		t.Fatalf("a %s event for charge %s, of %d, got %v, want ErrEventMismatch: compare the event's charge id and amount with the payment's", ev.Type, ev.ChargeID, ev.Amount, err)
	}
	if s := status(t, ctx, key); s != want {
		t.Fatalf("an event that doesn't match payment %s left it %s, want %s", key, s, want)
	}
	if n := count(t, ctx, `SELECT count(*) FROM webhook_events WHERE event_id = $1`, ev.ID); n != 0 {
		t.Fatalf("event %s, which was refused, was recorded as handled: record nothing, so the provider sends it again", ev.ID)
	}
}

func TestWebhookOutOfOrder(t *testing.T) {
	ctx := reset(t)
	p := NewProvider(func() time.Time { return t0 })
	pay, err := StartTopUp(ctx, db, p, "wallet:alice", 2000, "topup-1")
	if err != nil {
		t.Fatal(err)
	}
	succeeded := p.Succeed(pay.ChargeID)
	refunded := p.Refund(pay.ChargeID)
	// An event of a type we don't handle comes first: it changes nothing, and it's no error.
	other := Event{ID: "evt_other", Type: "dispute.created", ChargeID: pay.ChargeID, Reference: "topup-1", Amount: 2000, Created: t0}
	if err := HandleWebhook(ctx, db, other); err != nil {
		t.Fatalf("an event of a type we don't handle got %v, want nil: an error makes the provider send it again and again", err)
	}
	if s := status(t, ctx, "topup-1"); s != "pending" {
		t.Fatalf("an event of a type we don't handle left the payment %s, want pending", s)
	}
	// The refund arrives first; the success an hour later.
	if err := HandleWebhook(ctx, db, refunded); err != nil {
		t.Fatalf("the refund, before the success: %v", err)
	}
	if s := status(t, ctx, "topup-1"); s != "refunded" {
		t.Fatalf("after the refund, the payment is %s, want refunded", s)
	}
	if err := HandleWebhook(ctx, db, succeeded); err != nil {
		t.Fatalf("the late success: %v", err)
	}
	if s := status(t, ctx, "topup-1"); s != "refunded" {
		t.Fatalf("a late success moved the payment back to %s", s)
	}
	resent := refunded
	resent.ID = refunded.ID + "-resent"
	if err := HandleWebhook(ctx, db, resent); err != nil {
		t.Fatal(err)
	}
	wantBalances(t, ctx, "after a refund, a late success and the refund again", map[string]int64{"wallet:alice": 0, ProviderAccount: 0})
	if n := count(t, ctx, `SELECT count(*) FROM transfers`); n != 2 {
		t.Fatalf("%d transfers, want 2: the top-up and its refund, both on the record", n)
	}

	// A failure that comes late, after the money moved, is old news too.
	kept, err := StartTopUp(ctx, db, p, "wallet:carol", 800, "topup-3")
	if err != nil {
		t.Fatal(err)
	}
	if err := HandleWebhook(ctx, db, p.Succeed(kept.ChargeID)); err != nil {
		t.Fatal(err)
	}
	for _, c := range []struct {
		pay  Payment
		want string
	}{{kept, "succeeded"}, {pay, "refunded"}} {
		late := Event{ID: "evt_late_" + c.want, Type: "charge.failed", ChargeID: c.pay.ChargeID, Reference: c.pay.Key, Amount: c.pay.Amount, Created: t0}
		if err := HandleWebhook(ctx, db, late); err != nil {
			t.Fatal(err)
		}
		if s := status(t, ctx, c.pay.Key); s != c.want {
			t.Fatalf("a failure that arrived after the payment was %s left it %s, want %s: a payment's state only moves forward", c.want, s, c.want)
		}
	}
	wantBalances(t, ctx, "after two late failures", map[string]int64{"wallet:carol": 800, ProviderAccount: 800})

	// A failure moves no money, and nothing after it does either.
	failing, err := StartTopUp(ctx, db, p, "wallet:bob", 700, "topup-2")
	if err != nil {
		t.Fatal(err)
	}
	if err := HandleWebhook(ctx, db, p.Fail(failing.ChargeID)); err != nil {
		t.Fatal(err)
	}
	stale := succeeded
	stale.ID, stale.ChargeID, stale.Reference, stale.Amount = "evt_stale", failing.ChargeID, "topup-2", 700
	if err := HandleWebhook(ctx, db, stale); err != nil {
		t.Fatal(err)
	}
	if s := status(t, ctx, "topup-2"); s != "failed" {
		t.Fatalf("after a failure and then a success event, the payment is %s, want failed", s)
	}
	staleRefund := refunded
	staleRefund.ID, staleRefund.ChargeID, staleRefund.Reference, staleRefund.Amount = "evt_stale_refund", failing.ChargeID, "topup-2", 700
	if err := HandleWebhook(ctx, db, staleRefund); err != nil {
		t.Fatalf("a refund event for a failed payment got %v, want it ignored: a failed charge moved no money, so there's nothing to give back", err)
	}
	if s := status(t, ctx, "topup-2"); s != "failed" {
		t.Fatalf("after a failure and then a refund event, the payment is %s, want failed: only a succeeded payment can be refunded", s)
	}
	wantBalances(t, ctx, "after a failed top-up", map[string]int64{"wallet:bob": 0, ProviderAccount: 800})
}

func TestWebhookBeforeChargeRecorded(t *testing.T) {
	ctx := reset(t)
	p := NewProvider(func() time.Time { return t0 })
	// The provider makes the charge and sends the webhook before we've recorded its id.
	p.LoseNextResponse()
	if _, err := StartTopUp(ctx, db, p, "wallet:alice", 900, "topup-1"); err == nil {
		t.Fatal("want the lost answer's error")
	}
	if p.Charges() != 1 {
		t.Fatalf("the provider has %d charges, want 1: StartTopUp should ask it to charge the card", p.Charges())
	}
	if err := HandleWebhook(ctx, db, p.Succeed("ch_1")); err != nil {
		t.Fatalf("a success for a payment whose charge id we haven't recorded: %v. Find the payment by its key, the event's Reference.", err)
	}
	var recorded *string
	if err := db.QueryRow(ctx, `SELECT charge_id FROM payments WHERE key = 'topup-1'`).Scan(&recorded); err != nil {
		t.Fatal(err)
	}
	if recorded == nil || *recorded != "ch_1" {
		t.Fatalf("after the webhook, the payment's charge id is %v, want ch_1: save the event's charge id, in case StartTopUp is never called again", recorded)
	}
	pay, err := StartTopUp(ctx, db, p, "wallet:alice", 900, "topup-1")
	if err != nil {
		t.Fatal(err)
	}
	if pay.Status != "succeeded" || pay.ChargeID != "ch_1" {
		t.Fatalf("StartTopUp after the webhook returned %+v, want charge ch_1, still succeeded", pay)
	}
	wantBalances(t, ctx, "after the early webhook", map[string]int64{"wallet:alice": 900, ProviderAccount: 900})

	// This time the webhook arrives while StartTopUp is still waiting for the provider's answer.
	racing := &webhookFirst{p: p, deliver: func(chargeID string) error { return HandleWebhook(ctx, db, p.Succeed(chargeID)) }}
	pay, err = StartTopUp(ctx, db, racing, "wallet:bob", 400, "topup-2")
	if err != nil {
		t.Fatal(err)
	}
	if pay.Status != "succeeded" || status(t, ctx, "topup-2") != "succeeded" {
		t.Fatalf("a success that arrived before the provider answered StartTopUp left the payment %s (returned %s), want succeeded: only a created payment becomes pending",
			status(t, ctx, "topup-2"), pay.Status)
	}
}

// webhookFirst is a Charger whose provider sends the success webhook, and has it handled, before
// it answers the charge.
type webhookFirst struct {
	p       *Provider
	deliver func(chargeID string) error
}

func (w *webhookFirst) Charge(ctx context.Context, key string, amount int64, reference string) (string, error) {
	id, err := w.p.Charge(ctx, key, amount, reference)
	if err != nil {
		return id, err
	}
	return id, w.deliver(id)
}

func TestWebhookRepeatsAtOnce(t *testing.T) {
	ctx := reset(t)
	p := NewProvider(func() time.Time { return t0 })
	pay, err := StartTopUp(ctx, db, p, "wallet:alice", 1500, "topup-1")
	if err != nil {
		t.Fatal(err)
	}
	ev := p.Succeed(pay.ChargeID)
	for i, err := range all(10, func(int) error { return HandleWebhook(ctx, db, ev) }) {
		if err != nil {
			t.Fatalf("delivery %d of 10 at once: %v", i, err)
		}
	}
	wantBalances(t, ctx, "after 10 deliveries at once", map[string]int64{"wallet:alice": 1500, ProviderAccount: 1500})

	// Ten more payments, each with its success and its refund delivered at the same moment.
	var pairs []Event
	for i := range 10 {
		pay, err := StartTopUp(ctx, db, p, "wallet:bob", 300, fmt.Sprintf("pair-%d", i))
		if err != nil {
			t.Fatal(err)
		}
		pairs = append(pairs, p.Succeed(pay.ChargeID), p.Refund(pay.ChargeID))
	}
	for i, err := range all(len(pairs), func(i int) error { return HandleWebhook(ctx, db, pairs[i]) }) {
		if err != nil {
			t.Fatalf("event %d of the pairs: %v", i, err)
		}
	}
	for i := range 10 {
		if s := status(t, ctx, fmt.Sprintf("pair-%d", i)); s != "refunded" {
			t.Fatalf("payment pair-%d, whose success and refund arrived together, is %s, want refunded. Lock the payment while you decide.", i, s)
		}
	}
	wantBalances(t, ctx, "after ten successes and refunds at once", map[string]int64{"wallet:bob": 0, ProviderAccount: 1500})

	// An event for a payment we don't know fails, so the provider sends it again later, and the
	// event isn't marked as handled.
	stray := Event{ID: "evt_stray", Type: "charge.succeeded", ChargeID: "ch_9", Reference: "topup-9", Amount: 100, Created: t0}
	if err := HandleWebhook(ctx, db, stray); !errors.Is(err, ErrUnknownPayment) {
		t.Fatalf("an event for an unknown payment got %v, want ErrUnknownPayment", err)
	}
	if n := count(t, ctx, `SELECT count(*) FROM webhook_events WHERE event_id = 'evt_stray'`); n != 0 {
		t.Fatal("the failed event was recorded as handled: when it comes again, it would be skipped")
	}
}

// Step 5

func settle(t *testing.T, p *Provider, batch string) Settlement {
	t.Helper()
	var buf bytes.Buffer
	if err := p.Settle(batch, &buf); err != nil {
		t.Fatal(err)
	}
	s, err := ParseSettlement(&buf)
	if err != nil {
		t.Fatal(err)
	}
	return s
}

func TestReconcileMatches(t *testing.T) {
	ctx := reset(t)
	p := NewProvider(func() time.Time { return t0 })
	var charges []string
	for i, amount := range []int64{1000, 2500, 400} {
		pay, err := StartTopUp(ctx, db, p, "wallet:alice", amount, fmt.Sprintf("topup-%d", i))
		if err != nil {
			t.Fatal(err)
		}
		if err := HandleWebhook(ctx, db, p.Succeed(pay.ChargeID)); err != nil {
			t.Fatal(err)
		}
		charges = append(charges, pay.ChargeID)
	}
	if err := HandleWebhook(ctx, db, p.Refund(charges[2])); err != nil {
		t.Fatal(err)
	}
	// A day with nothing settled still reports what's unsettled, and a file must name its batch.
	if empty, err := Reconcile(ctx, db, Settlement{Batch: "2027-09-11"}); err != nil || !slices.Equal(empty.Unsettled, charges) {
		t.Fatalf("a settlement with no lines got %+v, %v, want no error and %v unsettled", empty, err, charges)
	}
	s := settle(t, p, "2027-09-12")
	if _, err := Reconcile(ctx, db, Settlement{Lines: s.Lines}); err == nil {
		t.Fatal("a settlement with no batch was reconciled, want an error: the payout's key needs it")
	}
	report, err := Reconcile(ctx, db, s)
	if err != nil {
		t.Fatal(err)
	}
	if report.Matched != 4 || len(report.Recovered)+len(report.Mismatched)+len(report.Unknown)+len(report.Unsettled) != 0 {
		t.Fatalf("Reconcile reported %+v, want 4 lines matched (3 charges, 1 refund) and nothing else", report)
	}
	fees := Fee(1000) + Fee(2500) + Fee(400)
	want := map[string]int64{
		BankAccount: 3900 - fees - 400, FeesAccount: fees, ProviderAccount: 0, SuspenseAccount: 0, "wallet:alice": 3500,
	}
	wantBalances(t, ctx, "after reconciling the batch", want)
	if got := s.Payout(); got != want[BankAccount] {
		t.Fatalf("the payout is %d and the bank account has %d", got, want[BankAccount])
	}
	again, err := Reconcile(ctx, db, s)
	if err != nil {
		t.Fatalf("reconciling the batch again: %v", err)
	}
	if again.Matched != 4 {
		t.Fatalf("reconciling again reported %+v, want the same 4 lines matched", again)
	}
	wantBalances(t, ctx, "after reconciling the batch twice", want)

	// Two more runs at once, as when a job starts again while the first still runs. The test holds
	// the bank's row until both wait for a lock (or have finished): the second waits for the
	// first's payments, then changes nothing.
	for i, err := range whileHeld(t, ctx, `SELECT id FROM accounts WHERE id = 'bank:operating' FOR UPDATE`,
		func() error { return reconcileAgain(ctx, s, 4) }, func() error { return reconcileAgain(ctx, s, 4) }) {
		if err != nil {
			t.Fatalf("run %d of two runs of one file at once: %v. Lock the payments FOR UPDATE: two runs that both hold FOR SHARE locks deadlock when each goes on to change a payment.", i+1, err)
		}
	}
	wantBalances(t, ctx, "after two more runs at once", want)

	// The next day's file pays the first charge again, by mistake.
	repeat := Settlement{Batch: "2027-09-13", Lines: []Line{s.Lines[0]}}
	third, err := Reconcile(ctx, db, repeat)
	if err != nil {
		t.Fatal(err)
	}
	if third.Matched != 0 || !slices.Equal(third.Mismatched, []string{s.Lines[0].ChargeID}) {
		t.Fatalf("a line settled the day before, in a new batch, was reported as %+v, want it mismatched", third)
	}
	want[BankAccount] += s.Lines[0].Net
	want[FeesAccount] += s.Lines[0].Fee
	want[SuspenseAccount] = s.Lines[0].Gross
	wantBalances(t, ctx, "after a batch that pays a charge twice", want)

	// Two different files at once, each with a lost success: both wait for the bank's row, then one
	// must wait for the other.
	var files []Settlement
	for _, batch := range []string{"2027-09-14", "2027-09-15"} {
		pay, err := StartTopUp(ctx, db, p, "wallet:bob", 1000, "topup-"+batch)
		if err != nil {
			t.Fatal(err)
		}
		p.Succeed(pay.ChargeID) // lost
		files = append(files, settle(t, p, batch))
	}
	for i, err := range whileHeld(t, ctx, `SELECT id FROM accounts WHERE id = 'bank:operating' FOR UPDATE`,
		func() error { _, err := Reconcile(ctx, db, files[0]); return err },
		func() error { _, err := Reconcile(ctx, db, files[1]); return err }) {
		if err != nil {
			t.Fatalf("file %d of two different files at once: %v. Lock the accounts with FOR UPDATE or FOR NO KEY UPDATE: two runs that both hold FOR SHARE locks deadlock when each goes on to change a balance.", i+1, err)
		}
	}
	want["wallet:bob"] = 2000
	want[BankAccount] += files[0].Payout() + files[1].Payout()
	want[FeesAccount] += 2 * Fee(1000)
	wantBalances(t, ctx, "after two different files at once", want)
}

// reconcileAgain reconciles a settlement that was reconciled before, and checks that it matches
// as many lines as before.
func reconcileAgain(ctx context.Context, s Settlement, matched int) error {
	r, err := Reconcile(ctx, db, s)
	if err == nil && r.Matched != matched {
		err = fmt.Errorf("reported %+v, want the same %d lines matched", r, matched)
	}
	return err
}

func TestReconcileFindsDifferences(t *testing.T) {
	ctx := reset(t)
	p := NewProvider(func() time.Time { return t0 })
	start := func(wallet string, amount int64, key string) Payment {
		pay, err := StartTopUp(ctx, db, p, wallet, amount, key)
		if err != nil {
			t.Fatal(err)
		}
		return pay
	}
	matched := start("wallet:alice", 1000, "k-matched")
	missed := start("wallet:bob", 2000, "k-missed")
	wrong := start("wallet:carol", 3000, "k-wrong")
	late := start("wallet:alice", 500, "k-late")
	refundMissed := start("wallet:carol", 800, "k-refund-missed")
	failed := start("wallet:bob", 600, "k-failed")
	start("wallet:bob", 450, "k-undecided") // the provider hasn't decided yet
	bothMissed := start("wallet:alice", 350, "k-both-missed")
	lateRefunded := start("wallet:carol", 250, "k-late-refunded")
	wrongRefunded := start("wallet:bob", 300, "k-wrong-refunded")
	wrongMissed := start("wallet:alice", 1200, "k-wrong-missed")
	flipped := start("wallet:carol", 450, "k-flipped")
	if err := HandleWebhook(ctx, db, p.Succeed(matched.ChargeID)); err != nil {
		t.Fatal(err)
	}
	p.Succeed(missed.ChargeID) // its webhook never arrives
	if err := HandleWebhook(ctx, db, p.Succeed(wrong.ChargeID)); err != nil {
		t.Fatal(err)
	}
	if err := HandleWebhook(ctx, db, p.Succeed(refundMissed.ChargeID)); err != nil {
		t.Fatal(err)
	}
	p.Refund(refundMissed.ChargeID) // its refund webhook never arrives
	p.Succeed(bothMissed.ChargeID)  // neither of these two arrives
	p.Refund(bothMissed.ChargeID)
	if err := HandleWebhook(ctx, db, p.Fail(failed.ChargeID)); err != nil {
		t.Fatal(err)
	}
	for _, ev := range []Event{p.Succeed(wrongRefunded.ChargeID), p.Refund(wrongRefunded.ChargeID),
		p.Succeed(flipped.ChargeID), p.Refund(flipped.ChargeID)} {
		if err := HandleWebhook(ctx, db, ev); err != nil {
			t.Fatal(err)
		}
	}
	p.Succeed(wrongMissed.ChargeID) // its webhook never arrives
	s := settle(t, p, "2027-09-13")
	// The success for "late" arrives after the provider cut the file, so it's settled tomorrow,
	// and so does "late-refunded", refunded at once: both are unsettled.
	for _, ev := range []Event{p.Succeed(late.ChargeID), p.Succeed(lateRefunded.ChargeID), p.Refund(lateRefunded.ChargeID)} {
		if err := HandleWebhook(ctx, db, ev); err != nil {
			t.Fatal(err)
		}
	}
	// Edit the file: nothing promises its order, so put one refund before its charge; one line's
	// amount disagrees with ours; and one charge is a stranger's.
	for i := 0; i+1 < len(s.Lines); i++ {
		if s.Lines[i].ChargeID == bothMissed.ChargeID && s.Lines[i].Type == "charge" {
			s.Lines[i], s.Lines[i+1] = s.Lines[i+1], s.Lines[i]
			break
		}
	}
	for i, l := range s.Lines {
		if l.ChargeID == wrong.ChargeID {
			s.Lines[i].Gross, s.Lines[i].Net = 3100, 3100-l.Fee
		}
		// Its refund matches, but its charge line doesn't: it's still unsettled.
		if l.ChargeID == wrongRefunded.ChargeID && l.Type == "charge" {
			s.Lines[i].Gross, s.Lines[i].Net = 310, 310-l.Fee
		}
		// Its webhook never came, and its line's amount disagrees: the line proves nothing.
		if l.ChargeID == wrongMissed.ChargeID {
			s.Lines[i].Gross, s.Lines[i].Net = 1250, 1250-l.Fee
		}
		// Its charge line matches, but its refund line has the wrong sign.
		if l.ChargeID == flipped.ChargeID && l.Type == "refund" {
			s.Lines[i].Gross, s.Lines[i].Net = 450, 450
		}
	}
	s.Lines = append(s.Lines,
		Line{ChargeID: "ch_99", Reference: "k-stranger", Type: "charge", Gross: 700, Fee: Fee(700), Net: 700 - Fee(700)},
		Line{ChargeID: failed.ChargeID, Reference: "k-failed", Type: "charge", Gross: 600, Fee: Fee(600), Net: 600 - Fee(600)})

	report, err := Reconcile(ctx, db, s)
	if err != nil {
		t.Fatal(err)
	}
	sort := func(ids []string) []string { ids = slices.Clone(ids); slices.Sort(ids); return ids }
	check := func(what string, got, want []string) {
		t.Helper()
		if !slices.Equal(sort(got), sort(want)) {
			t.Fatalf("%s: %v, want %v (the whole report: %+v)", what, got, want, report)
		}
	}
	if s := status(t, ctx, "k-wrong-missed"); s != "pending" {
		t.Fatalf("a payment whose webhook never came, and whose line has another amount, is %s, want pending: a line that disagrees with the payment proves nothing, so don't apply it", s)
	}
	if !slices.Contains(report.Mismatched, flipped.ChargeID) {
		t.Fatalf("a refund line of +450 for a payment of 450 wasn't mismatched (the whole report: %+v): a refund's gross is minus the payment's amount", report)
	}
	check("Recovered", report.Recovered, []string{missed.ChargeID, refundMissed.ChargeID, bothMissed.ChargeID})
	check("Mismatched", report.Mismatched, []string{wrong.ChargeID, failed.ChargeID, wrongRefunded.ChargeID, wrongMissed.ChargeID, flipped.ChargeID})
	check("Unknown", report.Unknown, []string{"ch_99"})
	check("Unsettled", report.Unsettled, []string{wrong.ChargeID, late.ChargeID, lateRefunded.ChargeID, wrongRefunded.ChargeID})
	if want := []string{wrong.ChargeID, late.ChargeID, lateRefunded.ChargeID, wrongRefunded.ChargeID}; !slices.Equal(report.Unsettled, want) {
		t.Fatalf("Unsettled is %v, want %v: list them in payment id order, oldest first", report.Unsettled, want)
	}
	check("Blocked", report.Blocked, nil)
	if report.Matched != 5 {
		t.Fatalf("%d lines matched, want 5: the matched charge, the charge lines of the two missed refunds and of the refund with the wrong sign, and one refund line", report.Matched)
	}
	if s := status(t, ctx, "k-missed"); s != "succeeded" {
		t.Fatalf("the charge whose webhook never came is %s, want succeeded: the file proves it", s)
	}
	if s := status(t, ctx, "k-refund-missed"); s != "refunded" {
		t.Fatalf("the refund whose webhook never came is %s, want refunded", s)
	}
	if s := status(t, ctx, "k-both-missed"); s != "refunded" {
		t.Fatalf("the charge whose success and refund never came is %s, want refunded", s)
	}
	var suspense int64 = 3100 + 700 + 600 + 310 + 1250 + 450
	want := map[string]int64{
		"wallet:alice": 1000 + 500, "wallet:bob": 2000, "wallet:carol": 3000,
		BankAccount: s.Payout(), SuspenseAccount: suspense,
		// Still owed: the late charge, the one whose line didn't match, and the one whose refund
		// was cleared but whose charge line wasn't. Less the refund whose line had the wrong sign:
		// the provider took it back, but its line wasn't cleared.
		ProviderAccount: 500 + 3000 + 300 - 450,
	}
	wantBalances(t, ctx, "after reconciling a file with differences", want)
	if !strings.HasPrefix(report.Batch, "2027-09-13") {
		t.Fatalf("the report's batch is %q", report.Batch)
	}
	if n := count(t, ctx, `SELECT count(*) FROM settlement_lines WHERE charge_id = 'ch_99'`); n != 0 {
		t.Fatal("a line for a charge we don't know was recorded as settled: if we find its payment later, the provider's corrected line would look like a repeat")
	}
}

func TestReconcileHardCases(t *testing.T) {
	ctx := reset(t)
	p := NewProvider(func() time.Time { return t0 })
	topUp := func(wallet string, amount int64, key string) Payment {
		pay, err := StartTopUp(ctx, db, p, wallet, amount, key)
		if err != nil {
			t.Fatal(err)
		}
		return pay
	}
	deliver := func(evs ...Event) {
		for _, ev := range evs {
			if err := HandleWebhook(ctx, db, ev); err != nil {
				t.Fatal(err)
			}
		}
	}
	// A: an ordinary success, whose line the provider will put in the file twice.
	a := topUp("wallet:alice", 1000, "k-a")
	deliver(p.Succeed(a.ChargeID))
	// B: the provider's answer is lost, the client never tries again, and the webhook is lost too.
	p.LoseNextResponse()
	if _, err := StartTopUp(ctx, db, p, "wallet:bob", 900, "k-b"); err == nil {
		t.Fatal("want the lost answer's error")
	}
	p.Succeed("ch_2")
	// C: Carol spends most of her top-up, then the provider refunds it.
	c := topUp("wallet:carol", 1000, "k-c")
	deliver(p.Succeed(c.ChargeID))
	if _, err := Post(ctx, db, "carol-pays", move("wallet:carol", "wallet:alice", 900)); err != nil {
		t.Fatal(err)
	}
	cRefunded := p.Refund(c.ChargeID)
	if err := HandleWebhook(ctx, db, cRefunded); !errors.Is(err, ErrInsufficientFunds) {
		t.Fatalf("a refund of 1000 from a wallet holding 100 got %v, want ErrInsufficientFunds", err)
	}
	// D: refunded, but the file's refund line has the wrong amount.
	d := topUp("wallet:alice", 400, "k-d")
	deliver(p.Succeed(d.ChargeID), p.Refund(d.ChargeID))

	s := settle(t, p, "b1")
	for i, l := range s.Lines {
		if l.ChargeID == d.ChargeID && l.Type == "refund" {
			s.Lines[i].Gross, s.Lines[i].Net = -440, -440
		}
	}
	for _, l := range s.Lines {
		if l.ChargeID == a.ChargeID {
			s.Lines = append(s.Lines, l) // the provider pays A twice
			break
		}
	}
	report, err := Reconcile(ctx, db, s)
	if err != nil {
		t.Fatalf("Reconcile: %v. A refund the wallet can't cover mustn't stop the rest of the file: report it as blocked, and go on.", err)
	}
	sort := func(ids []string) []string { ids = slices.Clone(ids); slices.Sort(ids); return ids }
	check := func(what string, got, want []string) {
		t.Helper()
		if !slices.Equal(sort(got), sort(want)) {
			t.Fatalf("%s: %v, want %v (the whole report: %+v)", what, got, want, report)
		}
	}
	check("Recovered", report.Recovered, []string{"ch_2"})
	check("Mismatched", report.Mismatched, []string{a.ChargeID, d.ChargeID})
	check("Blocked", report.Blocked, []string{c.ChargeID})
	check("Unknown", report.Unknown, nil)
	check("Unsettled", report.Unsettled, nil)
	if report.Matched != 3 {
		t.Fatalf("%d lines matched, want 3: the charge lines of A, C and D", report.Matched)
	}
	if s := status(t, ctx, "k-b"); s != "succeeded" {
		t.Fatalf("B, found by its key, is %s, want succeeded: find a payment by the line's reference when no payment has its charge id", s)
	}
	if n := count(t, ctx, `SELECT count(*) FROM payments WHERE key = 'k-b' AND charge_id = 'ch_2'`); n != 1 {
		t.Fatal("B, found by its key, still has no charge id: record the line's charge id on it")
	}
	var fees int64
	for _, l := range s.Lines {
		fees += l.Fee
	}
	want := map[string]int64{
		"wallet:alice": 1000 + 900, "wallet:bob": 900, "wallet:carol": 100,
		BankAccount: s.Payout(), FeesAccount: fees,
		// A's second copy (1000), D's wrong refund (-440) and C's blocked refund (-1000) wait in
		// suspense; D's refund, which the provider made, isn't cleared from what it owes us.
		SuspenseAccount: 1000 - 440 - 1000, ProviderAccount: -400,
	}
	wantBalances(t, ctx, "after reconciling the hard cases", want)

	// Running the same file again changes nothing.
	if again, err := Reconcile(ctx, db, s); err != nil || again.Matched != 4 {
		t.Fatalf("reconciling the file again: %+v, %v, want 4 matched (B's line now matches too) and no error", again, err)
	}
	wantBalances(t, ctx, "after reconciling the hard cases twice", want)

	// A file that differs from the first under the same batch is refused, and writes nothing.
	e := topUp("wallet:bob", 500, "k-e")
	p.Succeed(e.ChargeID) // its webhook is lost
	eLines := settle(t, p, "b1").Lines
	wrong := Settlement{Batch: "b1", Lines: append(slices.Clone(s.Lines), eLines...)}
	lines := count(t, ctx, `SELECT count(*) FROM settlement_lines`)
	if _, err := Reconcile(ctx, db, wrong); !errors.Is(err, ErrKeyReused) {
		t.Fatalf("a different file under batch b1 got %v, want ErrKeyReused", err)
	}
	if s := status(t, ctx, "k-e"); s != "pending" {
		t.Fatalf("a refused Reconcile left E %s, want pending: Reconcile runs in one transaction, and a refusal writes nothing", s)
	}
	if n := count(t, ctx, `SELECT count(*) FROM settlement_lines`); n != lines {
		t.Fatalf("a refused Reconcile left %d settlement lines, want %d", n, lines)
	}

	// The next file pays E, takes C's refund again, and pays a charge we never made under A's key.
	var cRefund Line
	for _, l := range s.Lines {
		if l.ChargeID == c.ChargeID && l.Type == "refund" {
			cRefund = l
		}
	}
	stray := Line{ChargeID: "ch_77", Reference: "k-a", Type: "charge", Gross: 700, Fee: 50, Net: 650}
	s2 := Settlement{Batch: "b2", Lines: append(slices.Clone(eLines), cRefund, stray)}
	if report, err = Reconcile(ctx, db, s2); err != nil {
		t.Fatalf("Reconcile b2: %v", err)
	}
	check("b2: Recovered", report.Recovered, []string{e.ChargeID})
	if slices.Contains(report.Blocked, c.ChargeID) {
		t.Fatal("b2: C's refund, blocked in b1, came again and was blocked again, want mismatched: the provider took that money back in b1, so keep a blocked line recorded as settled there")
	}
	check("b2: Mismatched", report.Mismatched, []string{c.ChargeID})
	check("b2: Unknown", report.Unknown, []string{"ch_77"})
	check("b2: Blocked", report.Blocked, nil)
	if n := count(t, ctx, `SELECT count(*) FROM payments WHERE key = 'k-a' AND charge_id = $1`, a.ChargeID); n != 1 {
		t.Fatal("b2: a line for a charge we never made, under A's key, changed A's charge id: find a payment by its key only when it has no charge id yet")
	}
	want["wallet:bob"] += 500
	want[BankAccount] += s2.Payout()
	for _, l := range s2.Lines {
		want[FeesAccount] += l.Fee
	}
	want[SuspenseAccount] += cRefund.Gross + stray.Gross
	wantBalances(t, ctx, "after reconciling b2", want)

	// Only a refund the wallet can't cover is blocked. Any other refusal means something is broken,
	// such as a top-up of a wallet in euros, and fails the whole file.
	if err := CreateAccount(ctx, db, Account{ID: "wallet:dora", Currency: "EUR", Normal: "credit", NoOverdraft: true}); err != nil {
		t.Fatal(err)
	}
	// StartTopUp refuses such a wallet, so the test charges the card and writes the payment itself.
	fCharge, err := p.Charge(ctx, "k-f", 300, "k-f")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec(ctx, `
		INSERT INTO payments (key, wallet, amount, charge_id, status) VALUES ('k-f', 'wallet:dora', 300, $1, 'pending')`, fCharge); err != nil {
		t.Fatal(err)
	}
	p.Succeed(fCharge) // its webhook is lost
	if _, err := Reconcile(ctx, db, settle(t, p, "b3")); !errors.Is(err, ErrCurrencyMismatch) {
		t.Fatalf("a file whose one line tops up a wallet in euros got %v, want ErrCurrencyMismatch: block a line only for ErrInsufficientFunds, and return any other error", err)
	}
	wantBalances(t, ctx, "after a refused file", want)

	// G's charge id was lost too, and a line with G's key names another charge, of another amount. It
	// proves nothing about G, whose own webhook then arrives.
	p.LoseNextResponse()
	if _, err := StartTopUp(ctx, db, p, "wallet:bob", 600, "k-g"); err == nil {
		t.Fatal("want the lost answer's error")
	}
	gSucceeded := p.Succeed(fmt.Sprintf("ch_%d", p.Charges()))
	other := Line{ChargeID: "ch_88", Reference: "k-g", Type: "charge", Gross: 9999, Fee: 99, Net: 9900}
	if report, err = Reconcile(ctx, db, Settlement{Batch: "b4", Lines: []Line{other}}); err != nil {
		t.Fatal(err)
	}
	check("b4: Mismatched", report.Mismatched, []string{"ch_88"})
	if err := HandleWebhook(ctx, db, gSucceeded); err != nil {
		t.Fatalf("G's own success, after a line with its key and another amount, got %v: record a line's charge id on the payment only once the line's amount agrees", err)
	}
	want["wallet:bob"] += 600
	want[ProviderAccount] += 600
	want[BankAccount] += other.Net
	want[FeesAccount] += other.Fee
	want[SuspenseAccount] += other.Gross

	// C's refund was blocked in b1. Then Alice pays Carol back, so her wallet could cover it, and later
	// the refund's webhook gets through. The first file, run again after each, must report the same.
	if _, err := Post(ctx, db, "alice-pays-back", move("wallet:alice", "wallet:carol", 900)); err != nil {
		t.Fatal(err)
	}
	want["wallet:alice"] -= 900
	want["wallet:carol"] += 900
	again := func(when string) {
		t.Helper()
		r, err := Reconcile(ctx, db, s)
		if err != nil {
			t.Fatalf("reconciling b1 again %s got %v: a blocked line keeps its outcome, blocked in settlement_lines, or the payout under this batch's key changes", when, err)
		}
		if !slices.Equal(r.Blocked, []string{c.ChargeID}) || r.Matched != 4 || len(r.Recovered) != 0 {
			t.Fatalf("reconciling b1 again %s reported %+v, want 4 lines matched and C's refund blocked, as the first time", when, r)
		}
		wantBalances(t, ctx, "after reconciling b1 again "+when, want)
	}
	again("once Carol's wallet has the money")
	if err := HandleWebhook(ctx, db, cRefunded); err != nil {
		t.Fatalf("C's refund, sent again once the wallet has the money: %v", err)
	}
	want["wallet:carol"] -= 1000
	want[ProviderAccount] -= 1000
	again("once the refund's webhook got through")
}

func TestReconcileBesideWebhooks(t *testing.T) {
	ctx := reset(t)
	p := NewProvider(func() time.Time { return t0 })
	a, err := StartTopUp(ctx, db, p, "wallet:alice", 1000, "k-a")
	if err != nil {
		t.Fatal(err)
	}
	// B's answer from the provider is lost, so we don't know its charge id yet.
	p.LoseNextResponse()
	if _, err := StartTopUp(ctx, db, p, "wallet:bob", 500, "k-b"); err == nil {
		t.Fatal("want the lost answer's error")
	}
	p.Succeed(a.ChargeID) // lost: Reconcile recovers it
	evB := p.Succeed("ch_2")
	s := settle(t, p, "b1") // A's line, then B's
	// B's webhook and Reconcile both wait for B's payment, which the test holds. Then the webhook
	// gets it first, and goes on to provider:fake.
	var report Report
	errs := whileHeld(t, ctx, `SELECT id FROM payments WHERE key = 'k-b' FOR UPDATE`,
		func() error { return HandleWebhook(ctx, db, evB) },
		func() (err error) { report, err = Reconcile(ctx, db, s); return err })
	if errs[0] != nil || errs[1] != nil {
		t.Fatalf("Reconcile got %v and B's webhook got %v, want neither to fail. Lock the file's payments first (by charge id, or by key if they have none), in id order, before any account, as HandleWebhook locks a payment before any account.", errs[1], errs[0])
	}
	if !slices.Contains(report.Recovered, a.ChargeID) || report.Matched+len(report.Recovered) != 2 {
		t.Fatalf("Reconcile reported %+v, want A recovered, and B recovered or matched", report)
	}
	wantBalances(t, ctx, "after Reconcile and a webhook at once", map[string]int64{"wallet:alice": 1000, "wallet:bob": 500, ProviderAccount: 0})

	// Two more lost successes, Bob's then Alice's (whose answer from the provider was lost too),
	// while Alice pays Bob. The transfer has changed Alice's balance, so it holds her row, when
	// Reconcile starts; it goes on to Bob's row once Reconcile waits for a lock. Alice's wallet
	// changes last before that, so a lock taken without ORDER BY would find Bob's row first.
	c, err := StartTopUp(ctx, db, p, "wallet:bob", 700, "k-c")
	if err != nil {
		t.Fatal(err)
	}
	p.LoseNextResponse()
	if _, err := StartTopUp(ctx, db, p, "wallet:alice", 300, "k-d"); err == nil {
		t.Fatal("want the lost answer's error")
	}
	p.Succeed(c.ChargeID)    // lost
	p.Succeed("ch_4")        // D's, lost
	s2 := settle(t, p, "b2") // C's line, then D's
	fund(t, ctx, "wallet:alice", 200)
	transferErr, err := whilePaused(t, ctx,
		func() error {
			_, err := Post(ctx, db, "alice-pays-bob", move("wallet:alice", "wallet:bob", 500))
			return err
		},
		func() (err error) { report, err = Reconcile(ctx, db, s2); return err })
	if err != nil || transferErr != nil {
		t.Fatalf("Reconcile got %v and Alice's transfer to Bob got %v, want neither to fail. After the payments, lock every account the file may change, in id order, before any Post: the house accounts and those payments' wallets. Otherwise Reconcile can hold Bob's wallet while it waits for Alice's, which the transfer holds while it waits for Bob's.", err, transferErr)
	}
	if len(report.Recovered) != 2 {
		t.Fatalf("Reconcile reported %+v, want C and D recovered", report)
	}
	wantBalances(t, ctx, "after Reconcile and a transfer at once", map[string]int64{"wallet:alice": 1000, "wallet:bob": 1700, ProviderAccount: 0})

	// A webhook for a top-up of Bob's that the file doesn't name has changed provider:fake, and
	// will change Bob's wallet next, when Reconcile starts on a file with another of Bob's.
	e, err := StartTopUp(ctx, db, p, "wallet:bob", 250, "k-e")
	if err != nil {
		t.Fatal(err)
	}
	g, err := StartTopUp(ctx, db, p, "wallet:bob", 150, "k-g")
	if err != nil {
		t.Fatal(err)
	}
	p.Succeed(g.ChargeID) // lost
	s3 := settle(t, p, "b3")
	evE := p.Succeed(e.ChargeID)
	webhookErr, err := whilePaused(t, ctx,
		func() error { return HandleWebhook(ctx, db, evE) },
		func() (err error) { report, err = Reconcile(ctx, db, s3); return err })
	if err != nil || webhookErr != nil {
		t.Fatalf("Reconcile got %v and a webhook for another of Bob's top-ups got %v, want neither to fail. Lock the house accounts and the wallets in one id order: the webhook holds provider:fake and waits for Bob's wallet, so Reconcile mustn't hold Bob's wallet and wait for provider:fake.", err, webhookErr)
	}
	if !slices.Equal(report.Recovered, []string{g.ChargeID}) {
		t.Fatalf("Reconcile reported %+v, want G recovered", report)
	}
	wantBalances(t, ctx, "after Reconcile and another top-up's webhook at once", map[string]int64{"wallet:bob": 2100, ProviderAccount: 250})

	// Carol, whom the file doesn't name, is paid while Reconcile runs: that mustn't wait for the whole file.
	h, err := StartTopUp(ctx, db, p, "wallet:alice", 100, "k-h")
	if err != nil {
		t.Fatal(err)
	}
	p.Succeed(h.ChargeID) // lost
	s4 := settle(t, p, "b4")
	var beside error
	testHook = func(string) {
		testHook = func(string) {}
		soon, cancel := context.WithTimeout(ctx, 2*time.Second)
		defer cancel()
		_, beside = Post(soon, db, "cash-to-carol", move("cash", "wallet:carol", 5))
	}
	if _, err := Reconcile(ctx, db, s4); err != nil {
		t.Fatal(err)
	}
	if beside != nil {
		t.Fatalf("while Reconcile ran on a file that doesn't name Carol, a transfer to her got %v: lock only the wallets of the payments the file names", beside)
	}

	// Go sorts "wallet:Zed" before "wallet:adam", and an English collation the other way around. Zed
	// pays Adam while Reconcile applies a top-up of each. (A Postgres built without ICU skips this.)
	if _, err := db.Exec(ctx, `ALTER TABLE accounts ALTER COLUMN id TYPE text COLLATE "en-x-icu"`); err != nil {
		return
	}
	db.Reset() // new connections, because the old ones hold plans made for the column as it was
	t.Cleanup(db.Reset)
	for _, user := range []string{"adam", "Zed"} {
		if _, err := CreateWallet(ctx, db, user); err != nil {
			t.Fatal(err)
		}
		pay, err := StartTopUp(ctx, db, p, "wallet:"+user, 50, "k-"+user)
		if err != nil {
			t.Fatal(err)
		}
		p.Succeed(pay.ChargeID) // lost
	}
	s5 := settle(t, p, "b5")
	fund(t, ctx, "wallet:Zed", 10)
	transferErr, err = whilePaused(t, ctx,
		func() error {
			_, err := Post(ctx, db, "zed-pays-adam", move("wallet:Zed", "wallet:adam", 10))
			return err
		},
		func() error { _, err := Reconcile(ctx, db, s5); return err })
	if err != nil || transferErr != nil {
		t.Fatalf("in a database that sorts as English does, Reconcile got %v and Zed's transfer to Adam got %v, want neither to fail: lock the accounts in the order Post does, ORDER BY id COLLATE \"C\"", err, transferErr)
	}
}

// A last check, of everything together: random top-ups, transfers and refunds, events delivered
// twice and out of order, one settlement, and the ledger's invariants at the end.
func TestEverythingTogether(t *testing.T) {
	ctx := reset(t)
	p := NewProvider(func() time.Time { return t0 })
	rng := rand.New(rand.NewPCG(34, 34))
	var events []Event
	wallets := []string{"wallet:alice", "wallet:bob", "wallet:carol"}
	for i := range 30 {
		pay, err := StartTopUp(ctx, db, p, wallets[i%3], int64(100+rng.IntN(900)), fmt.Sprintf("topup-%d", i))
		if err != nil {
			t.Fatal(err)
		}
		switch i % 5 {
		case 0:
			events = append(events, p.Fail(pay.ChargeID))
		case 1:
			events = append(events, p.Succeed(pay.ChargeID), p.Refund(pay.ChargeID))
		default:
			events = append(events, p.Succeed(pay.ChargeID))
		}
	}
	rng.Shuffle(len(events), func(i, j int) { events[i], events[j] = events[j], events[i] })
	events = append(events, events[:10]...)
	for _, ev := range events {
		if err := HandleWebhook(ctx, db, ev); err != nil {
			t.Fatal(err)
		}
	}
	// 60 transfers, 20 of them sent twice, as clients that time out do.
	errs := all(60, func(i int) error {
		k := i % 40
		_, err := Post(ctx, db, fmt.Sprintf("tx-%d", k), move(wallets[k%3], wallets[(k+1)%3], int64(1+k)))
		if errors.Is(err, ErrInsufficientFunds) {
			return nil
		}
		return err
	})
	for _, err := range errs {
		if err != nil {
			t.Fatal(err)
		}
	}
	report, err := Reconcile(ctx, db, settle(t, p, "day-1"))
	if err != nil {
		t.Fatal(err)
	}
	if len(report.Recovered)+len(report.Mismatched)+len(report.Unknown)+len(report.Unsettled) != 0 {
		t.Fatalf("every webhook arrived, yet Reconcile reported %+v", report)
	}
	if err := Check(ctx, db); err != nil {
		t.Fatal(err)
	}
	if b := balance(t, ctx, ProviderAccount); b != 0 {
		t.Fatalf("after the settlement, the provider still owes %d", b)
	}
	var owed int64
	for _, w := range wallets {
		owed += balance(t, ctx, w)
	}
	bank, fees := balance(t, ctx, BankAccount), balance(t, ctx, FeesAccount)
	if bank+fees != owed {
		t.Fatalf("the bank (%d) plus the fees (%d) should equal what the wallets hold (%d)", bank, fees, owed)
	}
}
