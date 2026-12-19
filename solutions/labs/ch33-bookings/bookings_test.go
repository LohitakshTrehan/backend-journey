package bookings

import (
	"context"
	"errors"
	"sync"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgconn"
	"github.com/redis/go-redis/v9"
)

const (
	buyers = 1000
	seats  = 100
)

// t0 is when the tests' holds start.
var t0 = time.Date(2027, 9, 5, 10, 0, 0, 0, time.UTC)

// Step 1

func TestLockedTwoBuyersForTheLastSeat(t *testing.T) {
	ctx := reset(t)
	show := newShow(t, ctx, 1)
	held := false
	hook, calls := pairUp("chose", 500*time.Millisecond, func() {
		held = lockedElsewhere(t, ctx, `SELECT 1 FROM shows WHERE id = $1 FOR UPDATE NOWAIT`, show.ID)
	})
	testHook = hook
	out := rush(ctx, 2, func(ctx context.Context, buyer int64) (Ticket, error) {
		return BuyLocked(ctx, db, show.ID, buyer)
	})
	if calls() == 0 {
		t.Fatal(`BuyLocked never called testHook("chose"): call it after choosing the seat, before writing it`)
	}
	if !held {
		t.Fatal("when the first buyer had chosen a seat, nothing held a lock on the show's row: lock it with FOR UPDATE when you read the counter")
	}
	if calls() != 1 {
		t.Fatalf(`testHook("chose") ran %d times for the last seat: the second buyer should wait for the lock, then find the show sold out`, calls())
	}
	checkSale(t, ctx, show, out)
}

func TestLockedThousandBuyers(t *testing.T) {
	ctx := reset(t)
	other := bystander(t, ctx)
	show := newShow(t, ctx, seats)
	out := rush(ctx, buyers, func(ctx context.Context, buyer int64) (Ticket, error) {
		return BuyLocked(ctx, db, show.ID, buyer)
	})
	checkSale(t, ctx, show, out)
	if r, _ := ReportFor(ctx, db, show.ID); r.Counter != seats {
		t.Fatalf("the show's counter is %d after a sellout, want %d", r.Counter, seats)
	}
	checkBystander(t, ctx, other)
	checkFailures(t, ctx, "BuyLocked", func(ctx context.Context, showID, buyer int64) (Ticket, error) {
		return BuyLocked(ctx, db, showID, buyer)
	})
}

// checkFailures checks that a buy whose ticket the database refuses changes nothing, and that a
// failure isn't reported as ErrSoldOut, which BuyThroughGate would trust.
func checkFailures(t *testing.T, ctx context.Context, name string, buy func(ctx context.Context, showID, buyer int64) (Ticket, error)) {
	t.Helper()
	show := newShow(t, ctx, 2)
	refuseBuyer(t, ctx)
	if _, err := buy(ctx, show.ID, refused); !isRefusal(err) {
		t.Fatalf("%s for a buyer whose ticket the database refuses got %v, want that error", name, err)
	}
	if r, _ := ReportFor(ctx, db, show.ID); r.Counter != 0 || r.Tickets != 0 {
		t.Fatalf("%s whose ticket was refused left %v, want nothing changed: the counter and the ticket go in one transaction", name, r)
	}
	if _, err := buy(canceled(ctx), show.ID, 1); !errors.Is(err, context.Canceled) {
		t.Fatalf("%s with a canceled context got %v, want context.Canceled: report a failure as it is, not as sold out", name, err)
	}
}

// Step 2

func TestConditionalOneStatement(t *testing.T) {
	ctx := reset(t)
	other := bystander(t, ctx)
	show := newShow(t, ctx, 3)
	for i := 1; i <= 4; i++ {
		before := statements.Load()
		tk, err := BuyConditional(ctx, db, show.ID, int64(i))
		if sent := statements.Load() - before; sent != 1 {
			t.Fatalf("buy %d sent %d statements, want 1: the UPDATE and the INSERT go in one statement, so the row is locked only while it runs", i, sent)
		}
		if i == 4 {
			if !errors.Is(err, ErrSoldOut) {
				t.Fatalf("a fourth buyer for 3 seats got %+v, %v, want ErrSoldOut", tk, err)
			}
			break
		}
		if err != nil || tk.SeatNo != i || tk.BuyerID != int64(i) || tk.ShowID != show.ID {
			t.Fatalf("buyer %d got %+v, %v, want seat %d", i, tk, err, i)
		}
		var seatNo int
		if err := db.QueryRow(ctx, `SELECT seat_no FROM tickets WHERE id = $1 AND show_id = $2 AND buyer_id = $3`,
			tk.ID, show.ID, i).Scan(&seatNo); err != nil || seatNo != i {
			t.Fatalf("buyer %d was told ticket %d, seat %d, but Postgres has no such ticket for them (%v)", i, tk.ID, tk.SeatNo, err)
		}
	}
	if r, _ := ReportFor(ctx, db, show.ID); r.Tickets != 3 || r.Counter != 3 {
		t.Fatalf("after 3 seats sold and one buyer turned away: %v, want 3 tickets and the counter at 3", r)
	}
	checkBystander(t, ctx, other)
}

func TestConditionalThousandBuyers(t *testing.T) {
	ctx := reset(t)
	other := bystander(t, ctx)
	show := newShow(t, ctx, seats)
	out := rush(ctx, buyers, func(ctx context.Context, buyer int64) (Ticket, error) {
		return BuyConditional(ctx, db, show.ID, buyer)
	})
	checkSale(t, ctx, show, out)
	if r, _ := ReportFor(ctx, db, show.ID); r.Counter != seats {
		t.Fatalf("the show's counter is %d after a sellout, want %d", r.Counter, seats)
	}
	checkBystander(t, ctx, other)
	checkFailures(t, ctx, "BuyConditional", func(ctx context.Context, showID, buyer int64) (Ticket, error) {
		return BuyConditional(ctx, db, showID, buyer)
	})
}

// Step 3

func TestSeatConstraint(t *testing.T) {
	ctx := reset(t)
	show := newShow(t, ctx, 2)
	for range 2 {
		if err := AddSeatConstraint(ctx, db); err != nil {
			t.Fatalf("AddSeatConstraint: %v (it should be safe to run twice)", err)
		}
	}
	insert := `INSERT INTO tickets (show_id, seat_no, buyer_id) VALUES ($1, $2, $3)`
	if _, err := db.Exec(ctx, insert, show.ID, 1, 1); err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec(ctx, insert, show.ID, 2, 2); err != nil {
		t.Fatalf("a ticket for seat 2 after one for seat 1: %v", err)
	}
	other := newShow(t, ctx, 2)
	if _, err := db.Exec(ctx, insert, other.ID, 1, 3); err != nil {
		t.Fatalf("a ticket for seat 1 of another show: %v (the constraint is per show and seat)", err)
	}
	_, err := db.Exec(ctx, insert, show.ID, 1, 4)
	var pgErr *pgconn.PgError
	if !errors.As(err, &pgErr) || pgErr.Code != "23505" {
		t.Fatalf("a second ticket for seat 1 got %v, want a unique violation (23505)", err)
	}

	// On a table that already sold a seat twice, the constraint can't be built: say so.
	ctx = reset(t)
	show = newShow(t, ctx, 2)
	for range 2 {
		if _, err := db.Exec(ctx, insert, show.ID, 1, 1); err != nil {
			t.Fatal(err)
		}
	}
	if err := AddSeatConstraint(ctx, db); !errors.As(err, &pgErr) || pgErr.Code != "23505" {
		t.Fatalf("AddSeatConstraint on a table with seat 1 sold twice got %v, want its unique violation (23505)", err)
	}
	// A failed CREATE UNIQUE INDEX CONCURRENTLY leaves an invalid index that enforces nothing,
	// and that IF NOT EXISTS skips. AddSeatConstraint must leave a working constraint anyway.
	if _, err := db.Exec(ctx, `CREATE UNIQUE INDEX CONCURRENTLY tickets_one_per_seat ON tickets (show_id, seat_no)`); err == nil {
		t.Fatal("CREATE UNIQUE INDEX CONCURRENTLY on a seat sold twice succeeded")
	}
	if _, err := db.Exec(ctx, `DELETE FROM tickets WHERE id = (SELECT max(id) FROM tickets)`); err != nil {
		t.Fatal(err)
	}
	if err := AddSeatConstraint(ctx, db); err != nil {
		t.Fatalf("AddSeatConstraint, with an invalid index left by a failed CONCURRENTLY build: %v", err)
	}
	if _, err := db.Exec(ctx, insert, show.ID, 1, 5); !errors.As(err, &pgErr) || pgErr.Code != "23505" {
		t.Fatalf("after AddSeatConstraint replaced an invalid index, a second ticket for seat 1 got %v, want 23505: the invalid index enforces nothing", err)
	}
}

func TestUniqueTwoBuyersForOneSeat(t *testing.T) {
	ctx := reset(t)
	if err := AddSeatConstraint(ctx, db); err != nil {
		t.Fatal(err)
	}
	show := newShow(t, ctx, 3)
	if tk, err := BuyUnique(ctx, db, show.ID, 9); err != nil || tk.SeatNo != 1 {
		t.Fatalf("the first buyer got %+v, %v, want seat 1, the lowest free seat", tk, err)
	}
	hook, calls := pairUp("chose", 2*time.Second, nil)
	testHook = hook
	out := rush(ctx, 2, func(ctx context.Context, buyer int64) (Ticket, error) {
		return BuyUnique(ctx, db, show.ID, buyer)
	})
	for _, o := range out {
		if o.err != nil {
			t.Fatalf("buyer %d got %v: with seats 2 and 3 free, both buyers should get one", o.buyer, o.err)
		}
	}
	if out[0].ticket.SeatNo == out[1].ticket.SeatNo {
		t.Fatalf("both buyers were told seat %d", out[0].ticket.SeatNo)
	}
	if calls() < 3 {
		t.Fatalf(`testHook("chose") ran %d times: both buyers chose seat 2, so the one who lost it should choose again (and call the hook again)`, calls())
	}
	tickets, _ := TicketsFor(ctx, db, show.ID)
	if got := seatsOf(tickets); len(got) != 3 || got[0] != 1 || got[1] != 2 || got[2] != 3 {
		t.Fatalf("seats sold: %v, want [1 2 3]", got)
	}

	// Only losing the seat means "choose again": any other error ends the buy at once.
	testHook = func(string) {}
	refuseBuyer(t, ctx)
	soon, cancel := context.WithTimeout(ctx, 3*time.Second)
	defer cancel()
	more := newShow(t, ctx, 2)
	if _, err := BuyUnique(soon, db, more.ID, refused); !isRefusal(err) {
		t.Fatalf("BuyUnique for a buyer whose ticket the database refuses got %v, want that error at once: choose again only when another buyer got the seat", err)
	}
	if _, err := BuyUnique(canceled(ctx), db, more.ID, 1); !errors.Is(err, context.Canceled) {
		t.Fatalf("BuyUnique with a canceled context got %v, want context.Canceled", err)
	}
}

func TestUniqueThousandBuyers(t *testing.T) {
	ctx := reset(t)
	if err := AddSeatConstraint(ctx, db); err != nil {
		t.Fatal(err)
	}
	other := bystander(t, ctx)
	show := newShow(t, ctx, seats)
	var mu sync.Mutex
	chosen := 0
	testHook = func(e string) {
		if e == "chose" {
			mu.Lock()
			chosen++
			mu.Unlock()
		}
	}
	out := rush(ctx, buyers, func(ctx context.Context, buyer int64) (Ticket, error) {
		return BuyUnique(ctx, db, show.ID, buyer)
	})
	checkSale(t, ctx, show, out)
	if chosen < seats {
		t.Fatalf(`testHook("chose") ran %d times for %d seats sold`, chosen, seats)
	}
	if r, _ := ReportFor(ctx, db, show.ID); r.Counter != 0 {
		t.Fatalf("the show's counter is %d: BuyUnique uses no counter, only the seats and the constraint", r.Counter)
	}
	checkBystander(t, ctx, other)
}

// Step 4

// lockSeat locks one seat's row; whileLocked holds it while two calls line up behind it.
const lockSeat = `SELECT 1 FROM seats WHERE show_id = $1 AND seat_no = $2 FOR UPDATE`

func TestHoldOneBuyerAtATime(t *testing.T) {
	ctx := reset(t)
	other := bystander(t, ctx)
	show := newShow(t, ctx, 10)
	// Two buyers ask for seat 7, and both have read it before either can write.
	var pair [2]error
	whileLocked(t, ctx, 2, lockSeat, []any{show.ID, 7}, func() {
		var wg sync.WaitGroup
		for i := range 2 {
			wg.Add(1)
			go func() {
				defer wg.Done()
				_, pair[i] = HoldSeat(ctx, db, show.ID, 7, int64(100+i), t0, 10*time.Minute)
			}()
		}
		wg.Wait()
	})
	for _, err := range pair {
		if err != nil && !errors.Is(err, ErrSeatTaken) {
			t.Fatalf("a buyer asking for seat 7 got %v, want a hold or ErrSeatTaken", err)
		}
	}
	if (pair[0] == nil) == (pair[1] == nil) {
		t.Fatalf("two buyers asked for seat 7 at the same moment and got %v and %v, want one hold and one ErrSeatTaken: the UPDATE's WHERE must check the seat is free, so the second sees the first's hold", pair[0], pair[1])
	}
	// Then 50 buyers at once for seat 8.
	var holds []Hold
	var mu sync.Mutex
	out := rush(ctx, 50, func(ctx context.Context, buyer int64) (Ticket, error) {
		h, err := HoldSeat(ctx, db, show.ID, 8, buyer, t0, 10*time.Minute)
		if err == nil {
			mu.Lock()
			holds = append(holds, h)
			mu.Unlock()
		}
		return Ticket{}, err
	})
	for _, o := range out {
		if o.err != nil && !errors.Is(o.err, ErrSeatTaken) {
			t.Fatalf("buyer %d got %v, want a hold or ErrSeatTaken", o.buyer, o.err)
		}
	}
	if len(holds) != 1 {
		t.Fatalf("50 buyers asked for seat 8 at once, and %d got a hold, want 1", len(holds))
	}
	h := holds[0]
	if h.ID == 0 || h.ShowID != show.ID || h.SeatNo != 8 || !h.ExpiresAt.Equal(t0.Add(10*time.Minute)) {
		t.Fatalf("the hold is %+v, want an ID, show %d, seat 8, expiring at %v", h, show.ID, t0.Add(10*time.Minute))
	}
	if status, by := seat(t, ctx, show.ID, 8); status != "held" || by == nil || *by != h.BuyerID {
		t.Fatalf("seat 8 is %s, held by %v, want held by buyer %d", status, by, h.BuyerID)
	}
	// The buyer who holds seat 8 asks for it again, from a second tab.
	if again, err := HoldSeat(ctx, db, show.ID, 8, h.BuyerID, t0.Add(time.Minute), 10*time.Minute); !errors.Is(err, ErrSeatTaken) {
		t.Fatalf("buyer %d, who holds seat 8, asked for it again and got %+v, %v, want ErrSeatTaken: a held seat is taken, even for the buyer who holds it, or one seat could take two of the gate's tokens", h.BuyerID, again, err)
	}
	if status, _ := seat(t, ctx, show.ID, 6); status != "free" {
		t.Fatalf("seat 6 is %s: a hold on seats 7 and 8 shouldn't touch it", status)
	}
	checkBystander(t, ctx, other)
	if _, err := HoldSeat(canceled(ctx), db, show.ID, 1, 1, t0, time.Minute); !errors.Is(err, context.Canceled) {
		t.Fatalf("HoldSeat with a canceled context got %v, want context.Canceled, not ErrSeatTaken", err)
	}
}

func TestHoldExpires(t *testing.T) {
	ctx := reset(t)
	show := newShow(t, ctx, 3)
	ttl := 10 * time.Minute
	hold := func(seatNo int, buyer int64, at time.Duration) Hold {
		t.Helper()
		h, err := HoldSeat(ctx, db, show.ID, seatNo, buyer, t0.Add(at), ttl)
		if err != nil {
			t.Fatalf("buyer %d holding seat %d: %v", buyer, seatNo, err)
		}
		return h
	}
	first := hold(1, 1, 0)
	late := hold(2, 3, 0)
	old := hold(3, 4, 0)
	// A hold that has run out keeps its seat until the sweep: nobody else can hold it yet.
	for _, at := range []time.Duration{ttl - time.Millisecond, ttl, ttl + time.Hour} {
		if _, err := HoldSeat(ctx, db, show.ID, 1, 2, t0.Add(at), ttl); !errors.Is(err, ErrSeatTaken) {
			t.Fatalf("a hold on seat 1 at %v, before any sweep, got %v, want ErrSeatTaken: a seat whose hold ran out is freed only by Sweep", at, err)
		}
	}
	if _, err := Confirm(ctx, db, first, t0.Add(ttl+time.Second)); !errors.Is(err, ErrHoldExpired) {
		t.Fatalf("confirming the first hold after it ran out got %v, want ErrHoldExpired", err)
	}
	// A hold is good up to, but not at, the moment it ends.
	if _, err := Confirm(ctx, db, late, t0.Add(ttl)); !errors.Is(err, ErrHoldExpired) {
		t.Fatalf("confirming a hold at the moment it ends got %v, want ErrHoldExpired", err)
	}
	if status, _ := seat(t, ctx, show.ID, 2); status != "held" {
		t.Fatalf("a confirm that came too late changed seat 2 to %s: it should change nothing", status)
	}
	if _, err := Confirm(ctx, db, late, t0.Add(ttl-time.Millisecond)); err != nil {
		t.Fatalf("confirming a hold a millisecond before it ends got %v, want a ticket", err)
	}
	// The sweep frees seats 1 and 3, and they can be held again.
	if freed, err := Sweep(ctx, db, t0.Add(ttl+2*time.Minute)); err != nil || freed[show.ID] != 2 {
		t.Fatalf("the sweep freed %v, %v, want seats 1 and 3", freed, err)
	}
	second := hold(1, 2, ttl+3*time.Minute)
	renewed := hold(3, 4, ttl+3*time.Minute) // buyer 4 again: a second tab, say
	if renewed.ID == old.ID {
		t.Fatalf("buyer 4's second hold has the first hold's ID, %d: every hold needs its own", old.ID)
	}
	// Buyer 4's first hold, paid late while their second hold is live, must not confirm the second.
	if tk, err := Confirm(ctx, db, old, t0.Add(ttl+4*time.Minute)); !errors.Is(err, ErrHoldExpired) {
		t.Fatalf("confirming buyer 4's first hold, which ran out, got %+v, %v, want ErrHoldExpired: it must not confirm their second hold", tk, err)
	}
	// Each new hold is paid for; the old holds' late payments must still find nothing.
	for _, c := range []struct {
		name    string
		now, by Hold
	}{
		{"buyer 1's expired hold, after buyer 2 bought seat 1", second, first},
		{"buyer 4's first hold, after their second hold bought seat 3", renewed, old},
	} {
		tk, err := Confirm(ctx, db, c.now, t0.Add(ttl+4*time.Minute))
		if err != nil || tk.SeatNo != c.now.SeatNo || tk.BuyerID != c.now.BuyerID {
			t.Fatalf("confirming %+v got %+v, %v", c.now, tk, err)
		}
		if tk, err := Confirm(ctx, db, c.by, t0.Add(ttl+5*time.Minute)); !errors.Is(err, ErrHoldExpired) {
			t.Fatalf("confirming %s got %+v, %v, want ErrHoldExpired: look for an earlier ticket by the hold's id, not by seat or buyer", c.name, tk, err)
		}
	}
	if r, _ := ReportFor(ctx, db, show.ID); r.Tickets != 3 {
		t.Fatalf("%v, want 3 tickets", r)
	}
}

func TestConfirmTwiceAndRelease(t *testing.T) {
	ctx := reset(t)
	show := newShow(t, ctx, 6)
	ttl := 10 * time.Minute
	h, err := HoldSeat(ctx, db, show.ID, 3, 1, t0, ttl)
	if err != nil {
		t.Fatal(err)
	}
	// The payment provider reports success twice, at once: both confirms read before either writes.
	var tickets [2]Ticket
	var errs [2]error
	whileLocked(t, ctx, 2, lockSeat, []any{show.ID, 3}, func() {
		var wg sync.WaitGroup
		for i := range 2 {
			wg.Add(1)
			go func() {
				defer wg.Done()
				tickets[i], errs[i] = Confirm(ctx, db, h, t0.Add(time.Minute))
			}()
		}
		wg.Wait()
	})
	if errs[0] != nil || errs[1] != nil || tickets[0] != tickets[1] || tickets[0].ID == 0 {
		t.Fatalf("two confirms of one hold at once got %+v, %v and %+v, %v, want the same ticket twice", tickets[0], errs[0], tickets[1], errs[1])
	}
	again, err := Confirm(ctx, db, h, t0.Add(time.Hour))
	if err != nil || again != tickets[0] {
		t.Fatalf("confirming the hold again an hour later got %+v, %v, want the same ticket", again, err)
	}
	if r, _ := ReportFor(ctx, db, show.ID); r.Tickets != 1 {
		t.Fatalf("%v, want 1 ticket", r)
	}
	if _, err := HoldSeat(ctx, db, show.ID, 3, 2, t0.Add(24*time.Hour), ttl); !errors.Is(err, ErrSeatTaken) {
		t.Fatalf("a hold on a sold seat, a day later, got %v, want ErrSeatTaken", err)
	}
	if _, err := HoldSeat(ctx, db, show.ID, 3, 1, t0.Add(24*time.Hour), ttl); !errors.Is(err, ErrSeatTaken) {
		t.Fatalf("buyer 1's hold on seat 3, which they bought, a day later, got %v, want ErrSeatTaken: once the hold ran out, the sweep would free a sold seat", err)
	}
	// Releasing a hold that was confirmed changes nothing, even after a sweep.
	if err := Release(ctx, db, h); err != nil {
		t.Fatal(err)
	}
	if _, err := Sweep(ctx, db, t0.Add(48*time.Hour)); err != nil {
		t.Fatal(err)
	}
	if status, _ := seat(t, ctx, show.ID, 3); status != "sold" {
		t.Fatalf("releasing a confirmed hold, then a sweep, left seat 3 %s, want sold", status)
	}

	// Releasing ends a hold at once: it can't be confirmed, and the next sweep frees the seat.
	r1, err := HoldSeat(ctx, db, show.ID, 4, 1, t0, ttl)
	if err != nil {
		t.Fatal(err)
	}
	if err := Release(ctx, db, Hold{ID: r1.ID + 1000, ShowID: show.ID, SeatNo: 4, BuyerID: 1}); err != nil {
		t.Fatal(err)
	}
	if freed, _ := Sweep(ctx, db, t0.Add(time.Minute)); freed[show.ID] != 0 {
		t.Fatalf("releasing a hold that isn't the seat's let a sweep free seat 4")
	}
	if err := Release(ctx, db, r1); err != nil {
		t.Fatal(err)
	}
	if _, err := Confirm(ctx, db, r1, t0.Add(time.Minute)); !errors.Is(err, ErrHoldExpired) {
		t.Fatalf("confirming a released hold got %v, want ErrHoldExpired", err)
	}
	if freed, err := Sweep(ctx, db, t0.Add(time.Minute)); err != nil || freed[show.ID] != 1 {
		t.Fatalf("a sweep a minute after seat 4's hold was released freed %v, %v, want seat 4", freed, err)
	}
	if status, by := seat(t, ctx, show.ID, 4); status != "free" || by != nil {
		t.Fatalf("after the sweep, the released seat 4 is %s, held by %v, want free", status, by)
	}
	r2, err := HoldSeat(ctx, db, show.ID, 4, 2, t0.Add(time.Minute), ttl)
	if err != nil {
		t.Fatalf("holding a released seat after the sweep got %v", err)
	}
	if err := Release(ctx, db, r1); err != nil {
		t.Fatal(err)
	}
	if _, err := Confirm(ctx, db, Hold{ID: r2.ID, ShowID: show.ID, SeatNo: 5, BuyerID: 2}, t0.Add(2*time.Minute)); !errors.Is(err, ErrHoldExpired) {
		t.Fatalf("confirming a hold for a seat it doesn't hold got %v, want ErrHoldExpired", err)
	}
	if _, err := Confirm(ctx, db, r2, t0.Add(2*time.Minute)); err != nil {
		t.Fatalf("releasing buyer 1's old hold again ended buyer 2's hold on seat 4: confirming it got %v", err)
	}

	// A confirm whose ticket can't be written leaves the hold as it was.
	refuseBuyer(t, ctx)
	hr, err := HoldSeat(ctx, db, show.ID, 6, refused, t0, ttl)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := Confirm(ctx, db, hr, t0.Add(time.Minute)); !isRefusal(err) {
		t.Fatalf("a confirm whose ticket the database refuses got %v, want that error", err)
	}
	if status, _ := seat(t, ctx, show.ID, 6); status != "held" {
		t.Fatalf("a confirm whose ticket was refused left seat 6 %s, want held: mark it sold and write the ticket in one transaction", status)
	}
	if _, err := Confirm(canceled(ctx), db, hr, t0.Add(time.Minute)); !errors.Is(err, context.Canceled) {
		t.Fatalf("Confirm with a canceled context got %v, want context.Canceled, not ErrHoldExpired", err)
	}
}

func TestSweep(t *testing.T) {
	ctx := reset(t)
	a := newShow(t, ctx, 3)
	b := newShow(t, ctx, 2)
	hold := func(show Show, seatNo int, ttl time.Duration) Hold {
		h, err := HoldSeat(ctx, db, show.ID, seatNo, int64(seatNo), t0, ttl)
		if err != nil {
			t.Fatal(err)
		}
		return h
	}
	a1 := hold(a, 1, 5*time.Minute)
	hold(a, 2, 20*time.Minute)
	if _, err := Confirm(ctx, db, hold(a, 3, 5*time.Minute), t0.Add(time.Minute)); err != nil {
		t.Fatal(err)
	}
	hold(b, 1, 10*time.Minute)

	freed, err := Sweep(ctx, db, t0.Add(10*time.Minute))
	if err != nil {
		t.Fatal(err)
	}
	if len(freed) != 2 || freed[a.ID] != 1 || freed[b.ID] != 1 {
		t.Fatalf("Sweep at 10 minutes freed %v, want 1 seat of show %d and 1 of show %d (b's ends exactly then)", freed, a.ID, b.ID)
	}
	for _, want := range []struct {
		show   Show
		seatNo int
		status string
	}{{a, 1, "free"}, {a, 2, "held"}, {a, 3, "sold"}, {b, 1, "free"}, {b, 2, "free"}} {
		status, by := seat(t, ctx, want.show.ID, want.seatNo)
		if status != want.status || (status == "free" && by != nil) {
			t.Fatalf("after the sweep, seat %d of show %d is %s, held by %v, want %s", want.seatNo, want.show.ID, status, by, want.status)
		}
	}
	if _, err := Confirm(ctx, db, a1, t0.Add(10*time.Minute)); !errors.Is(err, ErrHoldExpired) {
		t.Fatalf("confirming a swept hold got %v, want ErrHoldExpired", err)
	}
	if freed, err := Sweep(ctx, db, t0.Add(10*time.Minute)); err != nil || len(freed) != 0 {
		t.Fatalf("a second sweep freed %v, %v, want nothing", freed, err)
	}
	if _, err := HoldSeat(ctx, db, a.ID, 1, 7, t0.Add(11*time.Minute), time.Minute); err != nil {
		t.Fatalf("holding a swept seat got %v", err)
	}
	// Two sweepers at once, both having read before either writes, free a seat once.
	var counts [2]map[int64]int
	whileLocked(t, ctx, 2, lockSeat, []any{a.ID, 2}, func() {
		var wg sync.WaitGroup
		for i := range 2 {
			wg.Add(1)
			go func() {
				defer wg.Done()
				counts[i], _ = Sweep(ctx, db, t0.Add(30*time.Minute))
			}()
		}
		wg.Wait()
	})
	if total := counts[0][a.ID] + counts[1][a.ID]; total != 2 {
		t.Fatalf("two sweeps at once freed %v and %v of show %d, want 2 seats in all (seat 2, and the hold on seat 1 from 11 minutes): free and count in one statement, so a seat is freed once", counts[0], counts[1], a.ID)
	}
}

// Step 5

func TestGateEnter(t *testing.T) {
	ctx := reset(t)
	rdb, gate := testRedis(t, ctx)
	if err := gate.Open(ctx, 1, 3); err != nil {
		t.Fatal(err)
	}
	in := 0
	for range 5 {
		ok, err := gate.Enter(ctx, 1)
		if err != nil {
			t.Fatal(err)
		}
		if ok {
			in++
		}
	}
	if left, _ := gate.Left(ctx, 1); in != 3 || left != 0 {
		t.Fatalf("5 buyers at a gate with 3 tokens: %d got in and %d tokens are left, want 3 and 0", in, left)
	}
	for range 100 {
		if ok, err := gate.Enter(ctx, 1); ok || err != nil {
			t.Fatalf("Enter at an empty gate got %v, %v, want false", ok, err)
		}
	}
	if err := gate.GiveBack(ctx, 1, 1); err != nil {
		t.Fatal(err)
	}
	if ok, err := gate.Enter(ctx, 1); !ok || err != nil {
		left, _ := gate.Left(ctx, 1)
		t.Fatalf("after 100 buyers were turned away, a token came back, and the next buyer got %v, %v (the gate says %d left): a refused Enter must not take a token", ok, err, left)
	}
	if ok, err := gate.Enter(ctx, 2); ok || err != nil {
		t.Fatalf("a buyer at a gate that was never opened got %v, %v, want false and no error: a missing key means no tokens", ok, err)
	}
	// The gate is empty again. A buyer is turned away just as a token comes back: the test gives it
	// back, and sends the next buyer, right after the first buyer's first Redis command.
	rdb2 := redis.NewClient(rdb.Options())
	defer rdb2.Close()
	if err := rdb2.Ping(ctx).Err(); err != nil {
		t.Fatal(err)
	}
	var next bool
	var nextErr error
	between := &betweenCommands{then: func() {
		if nextErr = gate.GiveBack(ctx, 1, 1); nextErr == nil {
			next, nextErr = gate.Enter(ctx, 1)
		}
	}}
	rdb2.AddHook(between)
	first, err := NewGate(rdb2, gate.prefix).Enter(ctx, 1)
	between.once.Do(between.then) // if Enter sent no command that succeeded
	if err != nil || first || nextErr != nil || !next {
		t.Fatalf("a buyer at an empty gate got %v, %v; a token came back during that Enter, and the next buyer got %v, %v, want the token: a refused Enter must change nothing, even for a moment. DECR, then INCR back, hides the token from a buyer who comes between them.", first, err, next, nextErr)
	}

	if err := gate.Open(ctx, 3, seats); err != nil {
		t.Fatal(err)
	}
	out := rush(ctx, 500, func(ctx context.Context, _ int64) (Ticket, error) {
		ok, err := gate.Enter(ctx, 3)
		if err == nil && !ok {
			err = ErrSoldOut
		}
		return Ticket{}, err
	})
	in = 0
	for _, o := range out {
		if o.err == nil {
			in++
		} else if !errors.Is(o.err, ErrSoldOut) {
			t.Fatal(o.err)
		}
	}
	if left, _ := gate.Left(ctx, 3); in != seats || left != 0 {
		t.Fatalf("500 buyers at once at a gate with %d tokens: %d got in, %d left", seats, in, left)
	}
}

func TestBuyThroughGate(t *testing.T) {
	ctx := reset(t)
	_, gate := testRedis(t, ctx)
	show := newShow(t, ctx, seats)
	if err := gate.Open(ctx, show.ID, seats); err != nil {
		t.Fatal(err)
	}
	before := statements.Load()
	n := 2000
	out := rush(ctx, n, func(ctx context.Context, buyer int64) (Ticket, error) {
		return BuyThroughGate(ctx, gate, show.ID, func(ctx context.Context) (Ticket, error) {
			return BuyConditional(ctx, db, show.ID, buyer)
		})
	})
	sent := statements.Load() - before
	checkSale(t, ctx, show, out)
	if sent != seats {
		t.Fatalf("%d buyers sent %d statements to Postgres, want %d: only the buyers with a token should reach it", n, sent, seats)
	}
}

func TestGateGivesBack(t *testing.T) {
	ctx := reset(t)
	_, gate := testRedis(t, ctx)
	if err := gate.Open(ctx, 1, 2); err != nil {
		t.Fatal(err)
	}
	broken := errors.New("connection reset")
	cases := []struct {
		name string
		err  error
		left int
	}{
		{"a buy that fails", broken, 2},
		{"a buy that succeeds", nil, 1},
		{"a buy that finds the show sold out", ErrSoldOut, 0},
	}
	for _, c := range cases {
		calls := 0
		_, err := BuyThroughGate(ctx, gate, 1, func(context.Context) (Ticket, error) {
			calls++
			return Ticket{ID: 1}, c.err
		})
		if calls != 1 || !errors.Is(err, c.err) {
			t.Fatalf("%s: buy ran %d times and BuyThroughGate returned %v, want once and %v", c.name, calls, err, c.err)
		}
		if left, _ := gate.Left(ctx, 1); left != c.left {
			t.Fatalf("after %s, the gate has %d tokens, want %d", c.name, left, c.left)
		}
	}
	calls := 0
	_, err := BuyThroughGate(ctx, gate, 1, func(context.Context) (Ticket, error) {
		calls++
		return Ticket{}, nil
	})
	if calls != 0 || !errors.Is(err, ErrSoldOut) {
		t.Fatalf("at an empty gate, buy ran %d times and BuyThroughGate returned %v, want none and ErrSoldOut", calls, err)
	}
	// With Redis down, the gate refuses everyone, rather than let them all through to Postgres.
	downRedis := redis.NewClient(&redis.Options{Addr: "127.0.0.1:1", MaxRetries: -1})
	defer downRedis.Close()
	down := NewGate(downRedis, "down:")
	calls = 0
	if _, err := BuyThroughGate(ctx, down, 1, func(context.Context) (Ticket, error) {
		calls++
		return Ticket{}, nil
	}); err == nil || errors.Is(err, ErrSoldOut) || calls != 0 {
		t.Fatalf("with Redis down, buy ran %d times and BuyThroughGate returned %v, want none and Redis's error", calls, err)
	}
	cancelled, cancel := context.WithCancel(ctx)
	if err := gate.Open(ctx, 2, 1); err != nil {
		t.Fatal(err)
	}
	BuyThroughGate(cancelled, gate, 2, func(context.Context) (Ticket, error) {
		cancel()
		return Ticket{}, context.Canceled
	})
	if left, _ := gate.Left(ctx, 2); left != 1 {
		t.Fatalf("a buyer whose request was canceled during the buy left the gate with %d tokens, want 1: give the token back even then", left)
	}
	// A token that can't be given back is an error too: the caller must hear about it.
	own, closedGate := ownGate(t, ctx)
	if err := closedGate.Open(ctx, 1, 1); err != nil {
		t.Fatal(err)
	}
	_, err = BuyThroughGate(ctx, closedGate, 1, func(context.Context) (Ticket, error) {
		own.Close()
		return Ticket{}, broken
	})
	if !errors.Is(err, broken) || !errors.Is(err, redis.ErrClosed) {
		t.Fatalf("a buy that failed, then a GiveBack that failed, returned %v, want both errors", err)
	}
}

// ownGate returns a gate on a Redis client of its own, which the test may close.
func ownGate(t *testing.T, ctx context.Context) (*redis.Client, *Gate) {
	t.Helper()
	rdb, gate := testRedis(t, ctx)
	own := redis.NewClient(rdb.Options())
	t.Cleanup(func() { own.Close() })
	return own, NewGate(own, gate.prefix)
}

func TestReturnExpired(t *testing.T) {
	ctx := reset(t)
	_, gate := testRedis(t, ctx)
	show := newShow(t, ctx, 4)
	other := newShow(t, ctx, 1)
	for _, s := range []Show{show, other} {
		if err := gate.Open(ctx, s.ID, s.Capacity); err != nil {
			t.Fatal(err)
		}
	}
	var holds []Hold
	for seatNo, ttl := range map[int]time.Duration{1: 10 * time.Minute, 2: 20 * time.Minute, 3: 20 * time.Minute, 4: 30 * time.Minute} {
		_, err := BuyThroughGate(ctx, gate, show.ID, func(ctx context.Context) (Ticket, error) {
			h, err := HoldSeat(ctx, db, show.ID, seatNo, int64(seatNo), t0, ttl)
			holds = append(holds, h)
			return Ticket{}, err
		})
		if err != nil {
			t.Fatal(err)
		}
	}
	if _, err := BuyThroughGate(ctx, gate, other.ID, func(ctx context.Context) (Ticket, error) {
		_, err := HoldSeat(ctx, db, other.ID, 1, 9, t0, 10*time.Minute)
		return Ticket{}, err
	}); err != nil {
		t.Fatal(err)
	}
	for _, h := range holds {
		if h.SeatNo == 1 {
			if _, err := Confirm(ctx, db, h, t0.Add(time.Minute)); err != nil {
				t.Fatal(err)
			}
		}
	}
	// At 25 minutes, the holds on seats 2 and 3 (20 minutes) have run out; seat 4's (30) hasn't;
	// seat 1's was confirmed; the other show's hold (10) has run out.
	n, err := ReturnExpired(ctx, db, gate, t0.Add(25*time.Minute))
	if err != nil {
		t.Fatal(err)
	}
	left, _ := gate.Left(ctx, show.ID)
	otherLeft, _ := gate.Left(ctx, other.ID)
	if n != 3 || left != 2 || otherLeft != 1 {
		t.Fatalf("ReturnExpired gave back %d tokens, leaving %d and %d, want 3: 2 for the first show and 1 for the other", n, left, otherLeft)
	}
	if n, err := ReturnExpired(ctx, db, gate, t0.Add(25*time.Minute)); n != 0 || err != nil {
		t.Fatalf("a second ReturnExpired gave back %d, %v, want 0", n, err)
	}
	// Two sweepers at once, both having read before either writes, give a token back once.
	var ns [2]int
	whileLocked(t, ctx, 2, lockSeat, []any{show.ID, 4}, func() {
		var wg sync.WaitGroup
		for i := range 2 {
			wg.Add(1)
			go func() {
				defer wg.Done()
				ns[i], _ = ReturnExpired(ctx, db, gate, t0.Add(40*time.Minute))
			}()
		}
		wg.Wait()
	})
	if left, _ := gate.Left(ctx, show.ID); ns[0]+ns[1] != 1 || left != 3 {
		t.Fatalf("two ReturnExpired at once gave back %d and %d, leaving %d tokens, want 1 in all and 3 left: give back what the sweep freed, after it freed it", ns[0], ns[1], left)
	}
	// With Redis gone, ReturnExpired must say so.
	own, closedGate := ownGate(t, ctx)
	if _, err := HoldSeat(ctx, db, other.ID, 1, 9, t0.Add(time.Hour), time.Minute); err != nil {
		t.Fatal(err)
	}
	own.Close()
	if n, err := ReturnExpired(ctx, db, closedGate, t0.Add(2*time.Hour)); err == nil {
		t.Fatalf("ReturnExpired with its Redis client closed gave back %d, nil, want the error", n)
	}
}

// Every token comes back, through one path: a hold that runs out, or is released, keeps its seat
// until the sweep, and the sweep gives the token back.
func TestGateKeepsEveryToken(t *testing.T) {
	ctx := reset(t)
	_, gate := testRedis(t, ctx)
	show := newShow(t, ctx, 2)
	if err := gate.Open(ctx, show.ID, 2); err != nil {
		t.Fatal(err)
	}
	var last Hold
	hold := func(seatNo int, buyer int64, at time.Duration) error {
		_, err := BuyThroughGate(ctx, gate, show.ID, func(ctx context.Context) (Ticket, error) {
			h, err := HoldSeat(ctx, db, show.ID, seatNo, buyer, t0.Add(at), 10*time.Minute)
			last = h
			return Ticket{}, err
		})
		return err
	}
	want := func(what string, tokens int) {
		t.Helper()
		if left, _ := gate.Left(ctx, show.ID); left != tokens {
			t.Fatalf("%s: the gate has %d tokens, want %d", what, left, tokens)
		}
	}
	if err := hold(1, 1, 0); err != nil {
		t.Fatal(err)
	}
	want("after buyer 1 held seat 1", 1)
	// Buyer 1's hold runs out at 10 minutes. Buyer 2 asks for seat 1 at 11, before any sweep.
	if err := hold(1, 2, 11*time.Minute); !errors.Is(err, ErrSeatTaken) {
		t.Fatalf("buyer 2 asking for seat 1 after its hold ran out, before the sweep, got %v, want ErrSeatTaken", err)
	}
	want("after buyer 2 was turned away and gave the token back", 1)
	if n, err := ReturnExpired(ctx, db, gate, t0.Add(12*time.Minute)); n != 1 || err != nil {
		t.Fatalf("the sweep at 12 minutes gave back %d, %v, want buyer 1's token", n, err)
	}
	want("after the sweep", 2)
	if err := hold(2, 3, 13*time.Minute); err != nil {
		t.Fatalf("buyer 3 asking for seat 2 got %v", err)
	}
	if err := hold(1, 2, 13*time.Minute); err != nil {
		t.Fatalf("buyer 2 asking for seat 1 again got %v", err)
	}
	want("after both seats were held", 0)
	// Buyer 2 closes the page: the hold ends now, and the next sweep gives its token back.
	if err := Release(ctx, db, last); err != nil {
		t.Fatal(err)
	}
	if n, err := ReturnExpired(ctx, db, gate, t0.Add(14*time.Minute)); n != 1 || err != nil {
		t.Fatalf("the sweep after buyer 2 released seat 1 gave back %d, %v, want 1", n, err)
	}
	want("after the released seat was swept", 1)
}
