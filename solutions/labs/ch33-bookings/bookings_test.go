package bookings

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"sync"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/redis/go-redis/v9"
)

const (
	buyers = 1000
	seats  = 100
)

// t0 is when the tests' holds start. Its seconds and milliseconds show up a hold that rounds them off.
var t0 = time.Date(2027, 9, 5, 10, 0, 7, 123_000_000, time.UTC)

// Step 1

func TestLockedTwoBuyersForTheLastSeat(t *testing.T) {
	ctx := reset(t)
	other := newShow(t, ctx, 1)
	show := newShow(t, ctx, 1)
	held := false
	var otherErr error
	hook, calls := pairUp("chose", 500*time.Millisecond, func() {
		soon, cancel := context.WithTimeout(ctx, time.Second)
		defer cancel()
		if _, otherErr = db.Exec(soon, `UPDATE shows SET sold = sold WHERE id = $1`, other.ID); otherErr == nil {
			held = lockedElsewhere(t, ctx, `SELECT 1 FROM shows WHERE id = $1 FOR UPDATE NOWAIT`, show.ID)
		}
	})
	testHook = hook
	out := rush(ctx, 2, func(ctx context.Context, buyer int64) (Ticket, error) {
		return BuyLocked(ctx, db, show.ID, buyer)
	})
	if calls() == 0 {
		t.Fatal(`BuyLocked never called testHook("chose"): call it after choosing the seat, before writing it`)
	}
	if otherErr != nil {
		t.Fatalf("while a buyer of one show chose a seat, another show's row couldn't be changed: %v. Lock this show's row only, or one busy show stops every other sale.", otherErr)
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
	checkEveryoneGetsASeat(t, ctx, "BuyLocked", BuyLocked)
	checkFailures(t, ctx, "BuyLocked", BuyLocked)
}

// checkFailures checks that a buy whose ticket the database refuses changes nothing, that a failure
// isn't reported as ErrSoldOut, which BuyThroughGate would trust, and that a counter past the show's
// capacity still means sold out.
func checkFailures(t *testing.T, ctx context.Context, name string, buy func(ctx context.Context, db *pgxpool.Pool, showID, buyer int64) (Ticket, error)) {
	t.Helper()
	show := newShow(t, ctx, 2)
	refuseBuyer(t, ctx)
	if _, err := buy(ctx, db, show.ID, refused); !isRefusal(err) {
		t.Fatalf("%s for a buyer whose ticket the database refuses got %v, want that error", name, err)
	}
	if r, _ := ReportFor(ctx, db, show.ID); r.Counter != 0 || r.Tickets != 0 {
		t.Fatalf("%s whose ticket was refused left %v, want nothing changed: the counter and the ticket go in one transaction", name, r)
	}
	if _, err := buy(canceled(ctx), db, show.ID, 1); !errors.Is(err, context.Canceled) {
		t.Fatalf("%s with a canceled context got %v, want context.Canceled: report a failure as it is, not as sold out", name, err)
	}
	if _, err := buy(ctx, databaseDown(t, ctx), show.ID, 1); !realError(err) {
		t.Fatalf("%s with Postgres down got %v, want Postgres's error: report a failure as it is, not as sold out", name, err)
	}
	mustExec(t, ctx, `UPDATE shows SET sold = 3 WHERE id = $1`, show.ID)
	if tk, err := buy(ctx, db, show.ID, 1); !errors.Is(err, ErrSoldOut) {
		t.Fatalf("%s for a show of 2 seats whose counter says 3, as after an oversell, got %+v, %v, want ErrSoldOut: a counter past the capacity is sold out too", name, tk, err)
	}
	mustExec(t, ctx, `ALTER TABLE shows RENAME COLUMN capacity TO seats_in_all`)
	if _, err := buy(ctx, db, show.ID, 1); !realError(err) {
		t.Fatalf("%s that couldn't read the show got %v, want Postgres's error: report a failure as it is, not as sold out", name, err)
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
	checkEveryoneGetsASeat(t, ctx, "BuyConditional", BuyConditional)
	checkFailures(t, ctx, "BuyConditional", BuyConditional)
}

// Step 3

func TestSeatConstraint(t *testing.T) {
	ctx := reset(t)
	show := newShow(t, ctx, 2)
	// Two copies of the app start at once. The test holds the table until both wait for a lock.
	var starts [2]error
	whileLocked(t, ctx, 2, `LOCK TABLE tickets IN ROW EXCLUSIVE MODE`, nil, func() {
		var wg sync.WaitGroup
		for i := range 2 {
			wg.Add(1)
			go func() {
				defer wg.Done()
				starts[i] = AddSeatConstraint(ctx, db)
			}()
		}
		wg.Wait()
	})
	if starts[0] != nil || starts[1] != nil {
		t.Fatalf("two AddSeatConstraint at once got %v and %v, want neither to fail: take an advisory lock first, as Migrate does, so the second looks for the index once the first has made it", starts[0], starts[1])
	}
	first := indexes(t, ctx)
	if err := AddSeatConstraint(ctx, db); err != nil {
		t.Fatalf("AddSeatConstraint again: %v (it should be safe to run at every start)", err)
	}
	if again := indexes(t, ctx); !slices.Equal(first, again) {
		t.Fatalf("AddSeatConstraint again changed the tickets table's indexes from %v to %v, want none added or built again: leave a valid index alone", first, again)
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
	// A CONCURRENTLY build that fails later, in its last look at the table, leaves an index that
	// refuses new duplicates but is still invalid. The test marks one so, which only a superuser may.
	if _, err := db.Exec(ctx, `UPDATE pg_index SET indisvalid = false WHERE indexrelid = to_regclass('tickets_one_per_seat')`); err == nil {
		if err := AddSeatConstraint(ctx, db); err != nil {
			t.Fatal(err)
		}
		var valid bool
		if err := db.QueryRow(ctx, `
			SELECT EXISTS (SELECT 1 FROM pg_index WHERE indrelid = 'tickets'::regclass AND indisunique AND indisvalid AND indnatts = 2)`).
			Scan(&valid); err != nil || !valid {
			t.Fatalf("AddSeatConstraint left an index with indisvalid = false in place (%v): look at indisvalid", err)
		}
	}
}

// indexes lists the ids of the tickets table's indexes: an index that's built again gets a new one.
func indexes(t *testing.T, ctx context.Context) (ids []int64) {
	t.Helper()
	err := db.QueryRow(ctx, `
		SELECT array_agg(indexrelid::bigint ORDER BY indexrelid) FROM pg_index WHERE indrelid = 'tickets'::regclass`).Scan(&ids)
	if err != nil {
		t.Fatal(err)
	}
	return ids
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
	if _, err := BuyUnique(ctx, databaseDown(t, ctx), more.ID, 1); !realError(err) {
		t.Fatalf("BuyUnique with Postgres down got %v, want Postgres's error: report a failure as it is, not as sold out", err)
	}

	// Seat 3 is sold, and seats 1, 2 and 4 are free: the lowest free seat comes first.
	gap := newShow(t, ctx, 4)
	mustExec(t, ctx, `INSERT INTO tickets (show_id, seat_no, buyer_id) VALUES ($1, 3, 0)`, gap.ID)
	for _, want := range []int{1, 2, 4} {
		if tk, err := BuyUnique(ctx, db, gap.ID, 1); err != nil || tk.SeatNo != want {
			t.Fatalf("with seat 3 sold, a buyer got %+v, %v, want seat %d, the lowest free seat: look for a seat with no ticket", tk, err, want)
		}
	}

	// A buyer loses 200 seats in a row: each time they choose one, the test sells it first.
	long := newShow(t, ctx, 201)
	lost := 0
	testHook = func(string) {
		if lost < 200 {
			lost++
			if _, err := db.Exec(ctx, `
				INSERT INTO tickets (show_id, seat_no, buyer_id)
				SELECT $1::bigint, min(seat_no), 0 FROM seats s
				WHERE show_id = $1 AND NOT EXISTS (SELECT 1 FROM tickets t WHERE t.show_id = $1 AND t.seat_no = s.seat_no)`, long.ID); err != nil {
				t.Error(err)
			}
		}
	}
	if tk, err := BuyUnique(ctx, db, long.ID, 1); err != nil || tk.SeatNo != 201 {
		t.Fatalf("a buyer who lost the first 200 seats got %+v, %v, want seat 201, still free: choose again as often as it takes", tk, err)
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
	if r, _ := ReportFor(ctx, db, show.ID); r.Counter != 0 || r.Tickets != 0 {
		t.Fatalf("two holds left %v, want no tickets and the counter at 0: a hold isn't a sale", r)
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
	if _, err := HoldSeat(ctx, databaseDown(t, ctx), show.ID, 1, 1, t0, time.Minute); !realError(err) {
		t.Fatalf("HoldSeat with Postgres down got %v, want Postgres's error, not ErrSeatTaken", err)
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
	// An hour later the payment's report comes again, from a caller who names another buyer.
	again, err := Confirm(ctx, db, Hold{ID: h.ID, ShowID: show.ID, SeatNo: 3, BuyerID: 99}, t0.Add(time.Hour))
	if err != nil || again != tickets[0] {
		t.Fatalf("confirming buyer 1's hold again an hour later, in the name of buyer 99, got %+v, %v, want the ticket as it was sold, %+v: read it from tickets", again, err, tickets[0])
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
	tk, err := Confirm(ctx, db, Hold{ID: r2.ID, ShowID: show.ID, SeatNo: 4, BuyerID: 99}, t0.Add(2*time.Minute))
	if err != nil {
		t.Fatalf("buyer 1's old hold on seat 4 was released again, and then confirming buyer 2's, in the name of buyer 99, got %v, want a ticket: an old release mustn't end a newer hold, and the hold's id is enough to confirm it", err)
	}
	if tk.BuyerID != 2 || tk.SeatNo != 4 {
		t.Fatalf("confirming buyer 2's hold on seat 4, in the name of buyer 99, sold %+v, want buyer 2's ticket: the seat's held_by says whose hold it is", tk)
	}
	// Buyer 1 releases a hold that lasts an hour, and a server whose clock is a minute slow confirms it.
	now := time.Now()
	r3, err := HoldSeat(ctx, db, show.ID, 5, 1, now, time.Hour)
	if err != nil {
		t.Fatal(err)
	}
	if err := Release(ctx, db, r3); err != nil {
		t.Fatal(err)
	}
	if _, err := Confirm(ctx, db, r3, now.Add(-time.Minute)); !errors.Is(err, ErrHoldExpired) {
		t.Fatalf("a released hold, confirmed by a server whose clock is a minute slow, got %v, want ErrHoldExpired: end the hold at -infinity, not at the present time", err)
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
	down := databaseDown(t, ctx)
	if _, err := Confirm(ctx, down, hr, t0.Add(time.Minute)); !realError(err) {
		t.Fatalf("Confirm with Postgres down got %v, want Postgres's error, not ErrHoldExpired", err)
	}
	if err := Release(ctx, down, hr); err == nil {
		t.Fatal("Release with Postgres down returned nil, want Postgres's error: the seat is still held")
	}

	// Confirm needs one connection, however many statements it sends.
	more := newShow(t, ctx, 4)
	hold := func(seatNo int) Hold {
		h, err := HoldSeat(ctx, db, more.ID, seatNo, 1, t0, ttl)
		if err != nil {
			t.Fatal(err)
		}
		return h
	}
	soon, cancel := context.WithTimeout(ctx, 3*time.Second)
	defer cancel()
	one, first, late := smallPool(t, ctx), hold(1), hold(2)
	for _, c := range []struct {
		what string
		h    Hold
		at   time.Duration
		want error
	}{{"a confirm", first, time.Minute, nil}, {"the same confirm again", first, time.Hour, nil}, {"a late confirm", late, time.Hour, ErrHoldExpired}} {
		if _, err := Confirm(soon, one, c.h, t0.Add(c.at)); !errors.Is(err, c.want) {
			t.Fatalf("%s, on a pool of one connection, got %v, want %v: send every statement through the transaction, not the pool", c.what, err, c.want)
		}
	}

	// A failure is reported as it is, wherever it comes: ErrHoldExpired would refund a buyer who paid.
	mustExec(t, ctx, `ALTER TABLE tickets RENAME COLUMN hold_id TO held_as`)
	if _, err := Confirm(ctx, db, late, t0.Add(time.Hour)); !realError(err) {
		t.Fatalf("a confirm that couldn't look for its ticket got %v, want Postgres's error, not ErrHoldExpired", err)
	}
	mustExec(t, ctx, `ALTER TABLE tickets RENAME COLUMN held_as TO hold_id`)
	paid := hold(3)
	refuseSeats(t, ctx, true)
	if tk, err := Confirm(ctx, db, paid, t0.Add(time.Minute)); !isRefusal(err) {
		t.Fatalf("a confirm whose COMMIT Postgres refused got %+v, %v, want that error and no ticket", tk, err)
	}
	if r, _ := ReportFor(ctx, db, more.ID); r.Tickets != 1 {
		t.Fatalf("a confirm whose COMMIT Postgres refused left %v, want the 1 ticket sold before it: insert the ticket through the transaction", r)
	}
	mustExec(t, ctx, `DROP TRIGGER refuse_seats ON seats`)
	refuseSeats(t, ctx, false)
	if _, err := Confirm(ctx, db, paid, t0.Add(time.Minute)); !isRefusal(err) {
		t.Fatalf("a confirm whose seat Postgres wouldn't change got %v, want that error", err)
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
	// Two sweepers at once, both having read before either writes, free a seat once. A sweep may leave
	// the locked seat for the next one (SKIP LOCKED), so one more sweep follows.
	var counts [3]map[int64]int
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
	counts[2], _ = Sweep(ctx, db, t0.Add(30*time.Minute))
	if total := counts[0][a.ID] + counts[1][a.ID] + counts[2][a.ID]; total != 2 {
		t.Fatalf("two sweeps at once, then one more, freed %v, %v and %v of show %d, want 2 seats in all (seat 2, and the hold on seat 1 from 11 minutes): free and count in one statement, so a seat is freed once", counts[0], counts[1], counts[2], a.ID)
	}

	// One sweep frees every hold that has ended, however many.
	big := newShow(t, ctx, 2500)
	mustExec(t, ctx, `
		UPDATE seats SET status = 'held', hold_id = nextval('hold_ids'), held_by = 1, held_until = $2 WHERE show_id = $1`, big.ID, t0)
	if freed, err := Sweep(ctx, db, t0); err != nil || freed[big.ID] != big.Capacity {
		t.Fatalf("a sweep of %d holds that had ended freed %v, %v, want them all", big.Capacity, freed, err)
	}
	// A sweep that fails must say so, or nobody learns that seats stay held.
	if _, err := Sweep(ctx, databaseDown(t, ctx), t0); err == nil {
		t.Fatal("a sweep with Postgres down returned nil, want Postgres's error")
	}
	hold(b, 2, time.Minute)
	refuseSeats(t, ctx, false)
	if _, err := Sweep(ctx, db, t0.Add(time.Hour)); !isRefusal(err) {
		t.Fatalf("a sweep Postgres refused partway got %v, want that error: ForEachRow and CollectRows return it, and rows.Err does", err)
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
	rdb2, gate2 := ownGate(t, ctx, gate)
	var next bool
	var nextErr error
	between := &betweenCommands{then: func() {
		if nextErr = gate.GiveBack(ctx, 1, 1); nextErr == nil {
			next, nextErr = gate.Enter(ctx, 1)
		}
	}}
	rdb2.AddHook(between)
	first, err := gate2.Enter(ctx, 1)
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
	// The gate mustn't forget a show, and a count below zero lets nobody in.
	if ttl := rdb.TTL(ctx, gate.key(3)).Val(); ttl != -1 {
		t.Fatalf("after buyers entered, the gate's key expires in %v, want never: a gate that forgets its show tells everyone it's sold out", ttl)
	}
	if err := gate.Open(ctx, 4, -2); err != nil {
		t.Fatal(err)
	}
	if ok, err := gate.Enter(ctx, 4); ok || err != nil {
		t.Fatalf("a buyer at a gate whose count is -2 got %v, %v, want false: let a buyer in only when the count is above zero", ok, err)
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
		{"a buy that finds the show sold out", fmt.Errorf("show 1: %w", ErrSoldOut), 0},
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
			t.Fatalf("after %s (%v), the gate has %d tokens, want %d: give the token back after any error but ErrSoldOut, which errors.Is also finds inside another error", c.name, c.err, left, c.left)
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
	// The connection to Redis breaks while a buyer enters. The buyer can't know whether the token was
	// taken, so it takes no other, and gives none back.
	for _, c := range []struct {
		lose        string
		least, most int
	}{{"answer", 4, 5}, {"command", 5, 5}} {
		if err := gate.Open(ctx, 3, 5); err != nil {
			t.Fatal(err)
		}
		rdb, broken := ownGate(t, ctx, gate)
		if _, err := broken.Enter(ctx, 4); err != nil { // Redis has the script now
			t.Fatal(err)
		}
		rdb.AddHook(&beforeCommand{lose: c.lose})
		_, err := BuyThroughGate(ctx, broken, 3, func(context.Context) (Ticket, error) { return Ticket{}, nil })
		if err == nil || errors.Is(err, ErrSoldOut) {
			t.Fatalf("a buyer whose Enter lost its %s got %v, want Redis's error", c.lose, err)
		}
		if left, _ := gate.Left(ctx, 3); left < c.least || left > c.most {
			t.Fatalf("a buyer whose Enter lost its %s left %d of 5 tokens, want %d to %d: don't ask again, which could take another token, and don't give back a token you may not have", c.lose, left, c.least, c.most)
		}
	}
	// A token that can't be given back is an error too: the caller must hear about it.
	own, closedGate := ownGate(t, ctx, gate)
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

func TestReturnExpired(t *testing.T) {
	ctx := reset(t)
	rdb, gate := testRedis(t, ctx)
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
	// Two sweepers at once, both having read before either writes, give a token back once, or leave it
	// to the next (a sweep with SKIP LOCKED does), so one more follows.
	var ns [3]int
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
	ns[2], _ = ReturnExpired(ctx, db, gate, t0.Add(40*time.Minute))
	if left, _ := gate.Left(ctx, show.ID); ns[0]+ns[1]+ns[2] != 1 || left != 3 {
		t.Fatalf("two ReturnExpired at once, then one more, gave back %d, %d and %d, leaving %d tokens, want 1 in all and 3 left: give back what the sweep freed, after it freed it", ns[0], ns[1], ns[2], left)
	}

	// Another buyer enters just after the first Redis command that gives the token back.
	hold := func(s Show, seatNo int) {
		t.Helper()
		if _, err := HoldSeat(ctx, db, s.ID, seatNo, 9, t0.Add(time.Hour), time.Minute); err != nil {
			t.Fatal(err)
		}
	}
	hold(show, 2)
	busyRedis, busy := ownGate(t, ctx, gate)
	busyRedis.AddHook(&betweenCommands{then: func() { gate.Enter(ctx, show.ID) }})
	if n, err := ReturnExpired(ctx, db, busy, t0.Add(2*time.Hour)); n != 1 || err != nil {
		t.Fatalf("ReturnExpired gave back %d, %v, want 1", n, err)
	}
	if left, _ := gate.Left(ctx, show.ID); left != 3 {
		t.Fatalf("a token came back to a gate with 3 while another buyer entered, and it has %d, want 3: add tokens with GiveBack, don't read the count and set it", left)
	}

	// The sweep has freed the seat, so its token must come back, even if the sweeper is told to stop.
	hold(show, 2)
	stopping, stop := context.WithCancel(ctx)
	ownRedis, own := ownGate(t, ctx, gate)
	ownRedis.AddHook(&beforeCommand{first: stop})
	n, err = ReturnExpired(stopping, db, own, t0.Add(2*time.Hour))
	if left, _ := gate.Left(ctx, show.ID); left != 4 {
		t.Fatalf("a sweeper told to stop just after its sweep gave back %d, %v, and the gate has %d tokens, want 4: no later sweep will find that seat, so give its token back even once ctx is done", n, err, left)
	}

	// One show's GiveBack fails: the others' tokens come back, and the caller hears about it.
	var shows []Show
	for range 8 {
		s := newShow(t, ctx, 1)
		hold(s, 1)
		shows = append(shows, s)
	}
	if err := rdb.Set(ctx, gate.key(shows[3].ID), "not a number", 0).Err(); err != nil {
		t.Fatal(err)
	}
	n, err = ReturnExpired(ctx, db, gate, t0.Add(2*time.Hour))
	if n != 7 || err == nil {
		t.Fatalf("ReturnExpired for 8 shows, one of whose keys Redis won't add to, gave back %d tokens and returned %v, want 7 and Redis's error: go on to the next show after a GiveBack that fails, or its tokens are lost", n, err)
	}
	for i, s := range shows {
		if left, _ := gate.Left(ctx, s.ID); i != 3 && left != 1 {
			t.Fatalf("after ReturnExpired, show %d has %d tokens, want 1", s.ID, left)
		}
	}

	// With Redis gone, or Postgres, ReturnExpired must say so.
	hold(other, 1)
	closedRedis, closedGate := ownGate(t, ctx, gate)
	closedRedis.Close()
	if n, err := ReturnExpired(ctx, db, closedGate, t0.Add(2*time.Hour)); err == nil {
		t.Fatalf("ReturnExpired with its Redis client closed gave back %d, nil, want the error", n)
	}
	if n, err := ReturnExpired(ctx, databaseDown(t, ctx), gate, t0.Add(2*time.Hour)); err == nil {
		t.Fatalf("ReturnExpired with Postgres down gave back %d, nil, want the error: a sweeper that fails must not look like one with nothing to do", n)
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
