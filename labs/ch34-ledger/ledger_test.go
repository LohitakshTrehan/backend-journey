package ledger

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"math/rand/v2"
	"slices"
	"strings"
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
		{"one posting", "k1", []Posting{{"wallet:alice", 0}}, ErrInvalidPosting},
		{"a zero posting", "k2", []Posting{{"wallet:alice", 5}, {"wallet:bob", -5}, {"wallet:carol", 0}}, ErrInvalidPosting},
		{"postings that don't sum to zero", "k3", []Posting{{"wallet:alice", 100}, {"wallet:bob", -99}}, ErrUnbalanced},
		{"an account that doesn't exist", "k4", move("wallet:alice", "wallet:zoe", 10), ErrUnknownAccount},
		{"dollars and euros", "k5", move("wallet:alice", "wallet:dana", 10), ErrCurrencyMismatch},
	}
	for _, c := range cases {
		if _, err := Post(ctx, db, c.key, c.postings); !errors.Is(err, c.want) {
			t.Fatalf("%s: Post returned %v, want %v", c.name, err, c.want)
		}
	}
	if n := count(t, ctx, `SELECT count(*) FROM transfers`); n != 1 {
		t.Fatalf("%d transfers after six refused ones, want only the funding", n)
	}
	wantBalances(t, ctx, "after six refused transfers", map[string]int64{"wallet:alice": 1000, "wallet:bob": 0, "wallet:dana": 0})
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
}

func TestPostNoDeadlock(t *testing.T) {
	ctx := reset(t)
	fund(t, ctx, "wallet:alice", 10_000)
	fund(t, ctx, "wallet:bob", 10_000)
	fund(t, ctx, "wallet:carol", 10_000)
	// Two transfers in opposite directions, paused after each changes its first account.
	testHook = pairUp("updated", 500*time.Millisecond)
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
	testHook = func(string) {}
	// Then 300 at once, around three wallets.
	wallets := []string{"wallet:alice", "wallet:bob", "wallet:carol"}
	errs = all(300, func(i int) error {
		from, to := wallets[i%3], wallets[(i+1+i/3%2)%3]
		_, err := Post(ctx, db, fmt.Sprintf("t%d", i), move(from, to, int64(1+i%7)))
		return err
	})
	for i, err := range errs {
		if err != nil {
			t.Fatalf("transfer %d of 300: %v", i, err)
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
	} {
		if _, err := Post(ctx, db, "rent", p); !errors.Is(err, ErrKeyReused) {
			t.Fatalf("the key \"rent\" with %v got %v, want ErrKeyReused", p, err)
		}
	}
	wantBalances(t, ctx, "after two refused reuses of a key", map[string]int64{"wallet:alice": 600, "wallet:bob": 400, "wallet:carol": 0})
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
	pay, err := StartTopUp(ctx, db, p, "wallet:alice", 2000, "topup-1")
	if err != nil {
		t.Fatal(err)
	}
	if pay.ID == 0 || pay.ChargeID == "" || pay.Status != "pending" || pay.Amount != 2000 || pay.Wallet != "wallet:alice" {
		t.Fatalf("StartTopUp returned %+v, want a pending payment of 2000 with a charge id", pay)
	}
	again, err := StartTopUp(ctx, db, p, "wallet:alice", 2000, "topup-1")
	if err != nil || again.ID != pay.ID || again.ChargeID != pay.ChargeID {
		t.Fatalf("StartTopUp again with the key returned %+v, %v, want the same payment and charge", again, err)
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
	if n := count(t, ctx, `SELECT count(*) FROM postings`); n != 0 {
		t.Fatalf("%d postings before any webhook, want 0: money moves only when the charge succeeds", n)
	}
}

func TestWebhookCreditsOnce(t *testing.T) {
	ctx := reset(t)
	p := NewProvider(func() time.Time { return t0 })
	pay, err := StartTopUp(ctx, db, p, "wallet:alice", 2000, "topup-1")
	if err != nil {
		t.Fatal(err)
	}
	ev := p.Succeed(pay.ChargeID)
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
	wantBalances(t, ctx, "after a failed top-up", map[string]int64{"wallet:bob": 0, ProviderAccount: 0})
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

// Step 4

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
	s := settle(t, p, "2027-09-12")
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
	s := settle(t, p, "2027-09-13")
	// The success for "late" arrives after the provider cut the file, so it's settled tomorrow.
	if err := HandleWebhook(ctx, db, p.Succeed(late.ChargeID)); err != nil {
		t.Fatal(err)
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
	check("Recovered", report.Recovered, []string{missed.ChargeID, refundMissed.ChargeID, bothMissed.ChargeID})
	check("Mismatched", report.Mismatched, []string{wrong.ChargeID, failed.ChargeID})
	check("Unknown", report.Unknown, []string{"ch_99"})
	check("Unsettled", report.Unsettled, []string{wrong.ChargeID, late.ChargeID})
	if report.Matched != 3 {
		t.Fatalf("%d lines matched, want 3: the matched charge, and the charge lines of the two missed refunds", report.Matched)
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
	var suspense int64 = 3100 + 700 + 600
	want := map[string]int64{
		"wallet:alice": 1000 + 500, "wallet:bob": 2000, "wallet:carol": 3000,
		BankAccount: s.Payout(), SuspenseAccount: suspense,
		// Still owed: the late charge, and the one whose line didn't match.
		ProviderAccount: 500 + 3000,
	}
	wantBalances(t, ctx, "after reconciling a file with differences", want)
	if !strings.HasPrefix(report.Batch, "2027-09-13") {
		t.Fatalf("the report's batch is %q", report.Batch)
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
