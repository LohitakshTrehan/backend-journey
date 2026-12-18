package ledger

import (
	"context"
	"encoding/csv"
	"errors"
	"fmt"
	"io"
	"slices"
	"strconv"
	"sync"
	"time"
)

// Event is a webhook from the payment provider about one charge.
type Event struct {
	ID        string // unique per event, so a repeat can be spotted
	Type      string // "charge.succeeded", "charge.failed" or "charge.refunded"
	ChargeID  string
	Reference string // the idempotency key we charged with
	Amount    int64
	Created   time.Time
}

// ErrProviderKeyReused is what the provider answers to a key sent again with a different amount.
var ErrProviderKeyReused = errors.New("provider: idempotency key reused with a different amount")

// ErrProviderTimeout is what Charge returns when the provider made the charge but its answer was
// lost on the way back.
var ErrProviderTimeout = errors.New("provider: timed out waiting for the response")

// Provider is a fake card payment provider. Charge starts a charge; the tests and cmd/simulate
// decide what happens to it (Succeed, Fail, Refund), and deliver the events those return in any
// order, as often as they like. Settle writes a settlement file for what it hasn't settled yet.
type Provider struct {
	mu       sync.Mutex
	now      func() time.Time
	charges  map[string]*charge // by charge id
	byKey    map[string]*charge
	order    []*charge
	events   int
	calls    int
	loseNext bool
}

type charge struct {
	id, key, reference string
	amount             int64
	status             string // "pending", "succeeded", "failed", "refunded"
	settledCharge      bool
	settledRefund      bool
}

// NewProvider returns an empty provider that stamps events with now.
func NewProvider(now func() time.Time) *Provider {
	return &Provider{now: now, charges: map[string]*charge{}, byKey: map[string]*charge{}}
}

// Fee is what the provider keeps from a charge: 30 cents plus 2.9%, rounded to the nearest cent.
func Fee(amount int64) int64 {
	return 30 + (amount*29+500)/1000
}

// Charge starts a charge of amount cents and returns its id; the result comes later, by webhook.
// A key sent again returns the first charge's id, so a retry never charges twice.
func (p *Provider) Charge(ctx context.Context, key string, amount int64, reference string) (string, error) {
	if err := ctx.Err(); err != nil {
		return "", err
	}
	p.mu.Lock()
	defer p.mu.Unlock()
	p.calls++
	c, ok := p.byKey[key]
	if ok && c.amount != amount {
		return "", ErrProviderKeyReused
	}
	if !ok {
		c = &charge{id: fmt.Sprintf("ch_%d", len(p.order)+1), key: key, reference: reference, amount: amount, status: "pending"}
		p.charges[c.id] = c
		p.byKey[key] = c
		p.order = append(p.order, c)
	}
	if p.loseNext {
		p.loseNext = false
		return "", ErrProviderTimeout
	}
	return c.id, nil
}

// LoseNextResponse makes the next Charge make its charge, then return ErrProviderTimeout.
func (p *Provider) LoseNextResponse() {
	p.mu.Lock()
	defer p.mu.Unlock()
	p.loseNext = true
}

// Calls returns how many times Charge was called; Charges, how many charges exist.
func (p *Provider) Calls() int {
	p.mu.Lock()
	defer p.mu.Unlock()
	return p.calls
}

func (p *Provider) Charges() int {
	p.mu.Lock()
	defer p.mu.Unlock()
	return len(p.order)
}

// Succeed, Fail and Refund decide a charge's fate, and return the event that reports it. A
// refund is only for a charge that succeeded.
func (p *Provider) Succeed(chargeID string) Event { return p.move(chargeID, "pending", "succeeded") }
func (p *Provider) Fail(chargeID string) Event    { return p.move(chargeID, "pending", "failed") }
func (p *Provider) Refund(chargeID string) Event  { return p.move(chargeID, "succeeded", "refunded") }

func (p *Provider) move(chargeID, from, to string) Event {
	p.mu.Lock()
	defer p.mu.Unlock()
	c, ok := p.charges[chargeID]
	if !ok || c.status != from {
		panic(fmt.Sprintf("provider: charge %s can't go from %s to %s", chargeID, from, to))
	}
	c.status = to
	p.events++
	types := map[string]string{"succeeded": "charge.succeeded", "failed": "charge.failed", "refunded": "charge.refunded"}
	return Event{
		ID: fmt.Sprintf("evt_%d", p.events), Type: types[to], ChargeID: c.id, Reference: c.reference,
		Amount: c.amount, Created: p.now(),
	}
}

// Line is one row of a settlement file: a charge paid out (gross is the amount, net is gross minus
// the fee), or a refund taken back (gross and net are minus the amount, and there's no fee).
type Line struct {
	ChargeID  string
	Reference string
	Type      string // "charge" or "refund"
	Gross     int64
	Fee       int64
	Net       int64
}

// Settlement is one payout: the provider paid the sum of its lines' net into our bank.
type Settlement struct {
	Batch string
	Lines []Line
}

// Payout is what the provider sent the bank for a settlement.
func (s Settlement) Payout() int64 {
	var n int64
	for _, l := range s.Lines {
		n += l.Net
	}
	return n
}

var header = []string{"batch", "charge_id", "reference", "type", "gross", "fee", "net"}

// Settle writes a settlement file, as CSV, for every succeeded charge and every refund not yet
// settled, and marks them settled.
func (p *Provider) Settle(batch string, w io.Writer) error {
	p.mu.Lock()
	defer p.mu.Unlock()
	cw := csv.NewWriter(w)
	if err := cw.Write(header); err != nil {
		return err
	}
	for _, c := range p.order {
		var lines []Line
		if (c.status == "succeeded" || c.status == "refunded") && !c.settledCharge {
			fee := Fee(c.amount)
			lines = append(lines, Line{c.id, c.reference, "charge", c.amount, fee, c.amount - fee})
			c.settledCharge = true
		}
		if c.status == "refunded" && !c.settledRefund {
			lines = append(lines, Line{c.id, c.reference, "refund", -c.amount, 0, -c.amount})
			c.settledRefund = true
		}
		for _, l := range lines {
			err := cw.Write([]string{batch, l.ChargeID, l.Reference, l.Type,
				strconv.FormatInt(l.Gross, 10), strconv.FormatInt(l.Fee, 10), strconv.FormatInt(l.Net, 10)})
			if err != nil {
				return err
			}
		}
	}
	cw.Flush()
	return cw.Error()
}

// ParseSettlement reads a settlement file. Every line must name the same batch, and every
// amount must be a whole number of cents. A file with no lines names no batch: set Batch yourself
// before reconciling it, so that day's report still lists what's unsettled.
func ParseSettlement(r io.Reader) (Settlement, error) {
	records, err := csv.NewReader(r).ReadAll()
	if err != nil {
		return Settlement{}, err
	}
	if len(records) == 0 || !slices.Equal(records[0], header) {
		return Settlement{}, fmt.Errorf("settlement: want the header %v", header)
	}
	var s Settlement
	for i, rec := range records[1:] {
		if s.Batch == "" {
			s.Batch = rec[0]
		}
		if rec[0] != s.Batch {
			return Settlement{}, fmt.Errorf("settlement line %d: batch %q in a file for batch %q", i+2, rec[0], s.Batch)
		}
		var nums [3]int64
		for j := range nums {
			if nums[j], err = strconv.ParseInt(rec[4+j], 10, 64); err != nil {
				return Settlement{}, fmt.Errorf("settlement line %d: %w", i+2, err)
			}
		}
		l := Line{ChargeID: rec[1], Reference: rec[2], Type: rec[3], Gross: nums[0], Fee: nums[1], Net: nums[2]}
		if l.Type != "charge" && l.Type != "refund" {
			return Settlement{}, fmt.Errorf("settlement line %d: type %q", i+2, l.Type)
		}
		if l.Gross-l.Fee != l.Net {
			return Settlement{}, fmt.Errorf("settlement line %d: %d minus %d isn't %d", i+2, l.Gross, l.Fee, l.Net)
		}
		s.Lines = append(s.Lines, l)
	}
	return s, nil
}
