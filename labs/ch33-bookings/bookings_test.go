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
	show := newShow(t, ctx, seats)
	out := rush(ctx, buyers, func(ctx context.Context, buyer int64) (Ticket, error) {
		return BuyLocked(ctx, db, show.ID, buyer)
	})
	checkSale(t, ctx, show, out)
	if r, _ := ReportFor(ctx, db, show.ID); r.Counter != seats {
		t.Fatalf("the show's counter is %d after a sellout, want %d", r.Counter, seats)
	}
}

// Step 2

func TestConditionalOneStatement(t *testing.T) {
	ctx := reset(t)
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
		if err != nil || tk.SeatNo != i || tk.BuyerID != int64(i) || tk.ShowID != show.ID || tk.ID == 0 {
			t.Fatalf("buyer %d got %+v, %v, want seat %d", i, tk, err, i)
		}
	}
	if r, _ := ReportFor(ctx, db, show.ID); r.Tickets != 3 || r.Counter != 3 {
		t.Fatalf("after 3 seats sold and one buyer turned away: %v, want 3 tickets and the counter at 3", r)
	}
}

func TestConditionalThousandBuyers(t *testing.T) {
	ctx := reset(t)
	show := newShow(t, ctx, seats)
	out := rush(ctx, buyers, func(ctx context.Context, buyer int64) (Ticket, error) {
		return BuyConditional(ctx, db, show.ID, buyer)
	})
	checkSale(t, ctx, show, out)
	if r, _ := ReportFor(ctx, db, show.ID); r.Counter != seats {
		t.Fatalf("the show's counter is %d after a sellout, want %d", r.Counter, seats)
	}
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
}

func TestUniqueThousandBuyers(t *testing.T) {
	ctx := reset(t)
	if err := AddSeatConstraint(ctx, db); err != nil {
		t.Fatal(err)
	}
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
}

// Step 4

func TestHoldOneBuyerAtATime(t *testing.T) {
	ctx := reset(t)
	show := newShow(t, ctx, 10)
	var holds []Hold
	var mu sync.Mutex
	out := rush(ctx, 50, func(ctx context.Context, buyer int64) (Ticket, error) {
		h, err := HoldSeat(ctx, db, show.ID, 7, buyer, t0, 10*time.Minute)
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
		t.Fatalf("50 buyers asked for seat 7 at once, and %d got a hold, want 1", len(holds))
	}
	h := holds[0]
	if h.ID == 0 || h.ShowID != show.ID || h.SeatNo != 7 || !h.ExpiresAt.Equal(t0.Add(10*time.Minute)) {
		t.Fatalf("the hold is %+v, want an ID, show %d, seat 7, expiring at %v", h, show.ID, t0.Add(10*time.Minute))
	}
	if status, by := seat(t, ctx, show.ID, 7); status != "held" || by == nil || *by != h.BuyerID {
		t.Fatalf("seat 7 is %s, held by %v, want held by buyer %d", status, by, h.BuyerID)
	}
	if status, _ := seat(t, ctx, show.ID, 6); status != "free" {
		t.Fatalf("seat 6 is %s: a hold on seat 7 shouldn't touch it", status)
	}
}

func TestHoldExpires(t *testing.T) {
	ctx := reset(t)
	show := newShow(t, ctx, 3)
	ttl := 10 * time.Minute
	first, err := HoldSeat(ctx, db, show.ID, 1, 1, t0, ttl)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := HoldSeat(ctx, db, show.ID, 1, 2, t0.Add(ttl-time.Millisecond), ttl); !errors.Is(err, ErrSeatTaken) {
		t.Fatalf("a hold on seat 1 a millisecond before the first hold ends got %v, want ErrSeatTaken", err)
	}
	second, err := HoldSeat(ctx, db, show.ID, 1, 2, t0.Add(ttl), ttl)
	if err != nil {
		t.Fatalf("a hold on seat 1 when the first hold ends got %v, want a hold", err)
	}
	if _, err := Confirm(ctx, db, first, t0.Add(ttl+time.Second)); !errors.Is(err, ErrHoldExpired) {
		t.Fatalf("confirming the first hold after it ran out (and buyer 2 took the seat) got %v, want ErrHoldExpired", err)
	}
	tk, err := Confirm(ctx, db, second, t0.Add(ttl+2*time.Minute))
	if err != nil || tk.SeatNo != 1 || tk.BuyerID != 2 || tk.ID == 0 {
		t.Fatalf("confirming the second hold in time got %+v, %v, want seat 1 for buyer 2", tk, err)
	}
	// The second seat: a hold is good up to, but not at, the moment it ends.
	late, err := HoldSeat(ctx, db, show.ID, 2, 3, t0, ttl)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := Confirm(ctx, db, late, t0.Add(ttl)); !errors.Is(err, ErrHoldExpired) {
		t.Fatalf("confirming a hold at the moment it ends got %v, want ErrHoldExpired", err)
	}
	if status, _ := seat(t, ctx, show.ID, 2); status != "held" {
		t.Fatalf("a confirm that came too late changed seat 2 to %s: it should change nothing", status)
	}
	if _, err := Confirm(ctx, db, late, t0.Add(ttl-time.Millisecond)); err != nil {
		t.Fatalf("confirming a hold a millisecond before it ends got %v, want a ticket", err)
	}
	// The third seat: a buyer's hold runs out, and they hold the seat again (a second tab, say).
	// The first hold's payment must not confirm the second hold.
	old, err := HoldSeat(ctx, db, show.ID, 3, 4, t0, ttl)
	if err != nil {
		t.Fatal(err)
	}
	renewed, err := HoldSeat(ctx, db, show.ID, 3, 4, t0.Add(ttl+time.Minute), ttl)
	if err != nil {
		t.Fatalf("buyer 4 holding seat 3 again after their hold ran out got %v", err)
	}
	if renewed.ID == old.ID {
		t.Fatalf("the second hold has the first hold's ID, %d: every hold needs its own", old.ID)
	}
	if tk, err := Confirm(ctx, db, old, t0.Add(ttl+2*time.Minute)); !errors.Is(err, ErrHoldExpired) {
		t.Fatalf("confirming buyer 4's first hold, which ran out, got %+v, %v, want ErrHoldExpired: it must not confirm their second hold", tk, err)
	}
	tk, err = Confirm(ctx, db, renewed, t0.Add(ttl+3*time.Minute))
	if err != nil || tk.SeatNo != 3 || tk.BuyerID != 4 {
		t.Fatalf("confirming buyer 4's second hold got %+v, %v, want seat 3", tk, err)
	}
	if r, _ := ReportFor(ctx, db, show.ID); r.Tickets != 3 {
		t.Fatalf("%v, want 3 tickets", r)
	}
}

func TestConfirmTwiceAndRelease(t *testing.T) {
	ctx := reset(t)
	show := newShow(t, ctx, 5)
	ttl := 10 * time.Minute
	h, err := HoldSeat(ctx, db, show.ID, 3, 1, t0, ttl)
	if err != nil {
		t.Fatal(err)
	}
	// The payment provider reports success twice, at once.
	var tickets [2]Ticket
	var errs [2]error
	var wg sync.WaitGroup
	for i := range 2 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			tickets[i], errs[i] = Confirm(ctx, db, h, t0.Add(time.Minute))
		}()
	}
	wg.Wait()
	if errs[0] != nil || errs[1] != nil || tickets[0] != tickets[1] || tickets[0].ID == 0 {
		t.Fatalf("two confirms of one hold got %+v, %v and %+v, %v, want the same ticket twice", tickets[0], errs[0], tickets[1], errs[1])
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

	// Releasing gives the seat back, and the released hold can't be confirmed.
	r1, err := HoldSeat(ctx, db, show.ID, 4, 1, t0, ttl)
	if err != nil {
		t.Fatal(err)
	}
	if err := Release(ctx, db, Hold{ID: r1.ID + 1000, ShowID: show.ID, SeatNo: 4, BuyerID: 1}); err != nil {
		t.Fatal(err)
	}
	if status, _ := seat(t, ctx, show.ID, 4); status != "held" {
		t.Fatalf("releasing a hold that isn't the seat's changed seat 4 to %s", status)
	}
	if err := Release(ctx, db, r1); err != nil {
		t.Fatal(err)
	}
	if status, by := seat(t, ctx, show.ID, 4); status != "free" || by != nil {
		t.Fatalf("after its hold was released, seat 4 is %s, held by %v, want free", status, by)
	}
	if _, err := Confirm(ctx, db, r1, t0.Add(time.Minute)); !errors.Is(err, ErrHoldExpired) {
		t.Fatalf("confirming a released hold got %v, want ErrHoldExpired", err)
	}
	r2, err := HoldSeat(ctx, db, show.ID, 4, 2, t0.Add(time.Minute), ttl)
	if err != nil {
		t.Fatalf("holding a released seat got %v", err)
	}
	if err := Release(ctx, db, r1); err != nil {
		t.Fatal(err)
	}
	if status, by := seat(t, ctx, show.ID, 4); status != "held" || by == nil || *by != 2 {
		t.Fatalf("releasing buyer 1's old hold again changed seat 4 to %s, held by %v: it's buyer 2's now", status, by)
	}
	if _, err := Confirm(ctx, db, Hold{ID: r2.ID, ShowID: show.ID, SeatNo: 5, BuyerID: 2}, t0.Add(2*time.Minute)); !errors.Is(err, ErrHoldExpired) {
		t.Fatalf("confirming a hold for a seat it doesn't hold got %v, want ErrHoldExpired", err)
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
}

// Step 5

func TestGateEnter(t *testing.T) {
	ctx := reset(t)
	_, gate := testRedis(t, ctx)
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
	if ok, _ := gate.Enter(ctx, 2); ok {
		t.Fatal("a gate that was never opened let a buyer in")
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
		t.Fatalf("a buyer whose request was cancelled during the buy left the gate with %d tokens, want 1: give the token back even then", left)
	}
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
}
