package partitioning

import (
	"fmt"
	"math"
	"math/rand/v2"
	"slices"
	"testing"
	"time"
)

// ownerFunc turns a function into a Partitioner.
type ownerFunc func(string) string

func (f ownerFunc) Owner(key string) string { return f(key) }

func TestMoved(t *testing.T) {
	ks := []string{"a", "b", "c", "d"}
	before := ownerFunc(func(string) string { return "x" })
	after := ownerFunc(func(k string) string {
		if k == "b" {
			return "y"
		}
		return "x"
	})
	if got := Moved(ks, before, after); got != 0.25 {
		t.Fatalf("one key of four changed owner, but Moved = %v, want 0.25", got)
	}
	if got := Moved(ks, before, before); got != 0 {
		t.Fatalf("no key changed owner, but Moved = %v, want 0", got)
	}
	if got := Moved(nil, before, after); got != 0 {
		t.Fatalf("Moved of no keys = %v, want 0", got)
	}
	got := Moved(keys(20000), ModN{"n0", "n1", "n2", "n3"}, ModN{"n0", "n1", "n2", "n3", "n4"})
	if got < 0.75 || got > 0.85 {
		t.Fatalf("going from hash mod 4 to hash mod 5 moved %.3f of the keys; it should move about 0.8", got)
	}
}

func TestRingOwner(t *testing.T) {
	// Every process must place a key alike, today and after the next deploy: these numbers never change.
	for _, k := range []struct {
		key  string
		want uint64
	}{{"user-1", 0x41a2fca5c68401c5}, {"note-007", 0x21fcaa1adceed444}, {"", 0xefd01f60ba992926}} {
		if got := Hash(k.key); got != k.want {
			t.Fatalf("Hash(%q) = %#x, want %#x: Hash changed", k.key, got, k.want)
		}
	}
	if got := Skew(map[string]int{"a": 4}, 4); got != 4 {
		t.Fatalf("one node of four holds every key, but Skew = %v, want 4", got)
	}
	r := NewRing(10)
	if got := r.Owner("user-1"); got != "" {
		t.Fatalf("an empty ring's Owner = %q, want \"\"", got)
	}
	for _, n := range []string{"a", "b", "c"} {
		r.Add(n)
	}
	other := NewRing(10)
	for _, n := range []string{"c", "a", "b"} {
		other.Add(n)
	}
	other.Add("a") // already there: changes nothing
	if got := other.Nodes(); !slices.Equal(got, []string{"a", "b", "c"}) {
		t.Fatalf("Nodes() = %v, want [a b c]", got)
	}
	if got := len(other.points); got != 30 {
		t.Fatalf("three nodes at 10 points each, one of them added twice, made %d points, want 30", got)
	}
	// Two nodes whose points fall on one position: the order of joining must not decide who owns it.
	same := func(s string) uint64 {
		if s == "k" {
			return 3
		}
		return 7
	}
	ab, ba := newRing(1, same), newRing(1, same)
	ab.Add("a")
	ab.Add("b")
	ba.Add("b")
	ba.Add("a")
	if x, y := ab.Owner("k"), ba.Owner("k"); x != "a" || y != "a" {
		t.Fatalf("a and b have their points at one position. Owner = %q when a joined first and %q when b did; want \"a\", the first by name, both times", x, y)
	}
	owned := map[string]int{}
	for _, k := range keys(3000) {
		o := r.Owner(k)
		if o != "a" && o != "b" && o != "c" {
			t.Fatalf("Owner(%q) = %q, which isn't a node on the ring", k, o)
		}
		if o2 := r.Owner(k); o2 != o {
			t.Fatalf("Owner(%q) gave %q, then %q", k, o, o2)
		}
		if o2 := other.Owner(k); o2 != o {
			t.Fatalf("Owner(%q) is %q on one ring and %q on a ring with the same nodes, added in another order (and one added twice)", k, o, o2)
		}
		owned[o]++
	}
	if len(owned) != 3 {
		t.Fatalf("3,000 keys went to %v: every node should own some", owned)
	}
}

func TestRingWrapAround(t *testing.T) {
	positions := map[string]uint64{
		"a#0": 100, "b#0": 200, "a#1": 300, "b#1": 400, // the four virtual nodes
		"k50": 50, "k100": 100, "k150": 150, "k250": 250, "k350": 350, "k400": 400, "k450": 450, "kmax": math.MaxUint64,
	}
	hash := func(s string) uint64 {
		h, ok := positions[s]
		if !ok {
			panic(fmt.Sprintf("the ring hashed %q: name node a's virtual nodes a#0 and a#1, with vnodeLabel", s))
		}
		return h
	}
	r := newRing(2, hash)
	r.Add("a")
	r.Add("b")
	want := map[string]string{
		"k50":  "a", // the first point at or after 50 is a#0, at 100
		"k100": "a", // a key exactly at a point belongs to that point
		"k150": "b",
		"k250": "a",
		"k350": "b",
		"k400": "b",
		"k450": "a", // past the last point: round to the first, a#0
		"kmax": "a",
	}
	for k, w := range want {
		if got := r.Owner(k); got != w {
			t.Errorf("Owner(%q), at position %d, = %q, want %q (points: a at 100 and 300, b at 200 and 400)", k, positions[k], got, w)
		}
	}
}

func TestRingAdd(t *testing.T) {
	before := NewRing(100)
	for _, n := range []string{"n0", "n1", "n2", "n3"} {
		before.Add(n)
	}
	after := before.Clone()
	after.Add("n4")
	ks := keys(20000)
	moved := 0
	for _, k := range ks {
		b, a := before.Owner(k), after.Owner(k)
		if b == a {
			continue
		}
		moved++
		if a != "n4" {
			t.Fatalf("adding n4 moved %q from %s to %s: a new node should take keys only for itself", k, b, a)
		}
	}
	frac := float64(moved) / float64(len(ks))
	t.Logf("adding a fifth node moved %.3f of the keys", frac)
	if frac < 0.15 || frac > 0.25 {
		t.Fatalf("adding a fifth node to four moved %.3f of the keys; with 100 virtual nodes each, it should move about 0.2", frac)
	}
}

func TestRingRemove(t *testing.T) {
	before := NewRing(100)
	for _, n := range []string{"n0", "n1", "n2", "n3", "n4"} {
		before.Add(n)
	}
	after := before.Clone()
	after.Remove("n2")
	after.Remove("n9") // not on the ring: changes nothing
	if got := after.Nodes(); !slices.Equal(got, []string{"n0", "n1", "n3", "n4"}) {
		t.Fatalf("after removing n2, Nodes() = %v, want [n0 n1 n3 n4]", got)
	}
	for _, k := range keys(20000) {
		b, a := before.Owner(k), after.Owner(k)
		if a == "n2" {
			t.Fatalf("Owner(%q) is still n2 after n2 was removed", k)
		}
		if b != "n2" && a != b {
			t.Fatalf("removing n2 moved %q from %s to %s: only n2's keys should move", k, b, a)
		}
	}
	for _, n := range []string{"n0", "n1", "n3", "n4"} {
		after.Remove(n)
	}
	if got := after.Owner("user-1"); got != "" {
		t.Fatalf("with every node removed, Owner = %q, want \"\"", got)
	}
}

func TestRingBalance(t *testing.T) {
	// Every request asks Owner, so it must not walk the ring: on a million points, ten thousand binary
	// searches take milliseconds, and ten thousand walks several seconds.
	big := NewRing(1)
	big.nodes["a"] = true
	for i := range 1 << 20 {
		big.points = append(big.points, point{uint64(i) << 44, "a"})
	}
	start := time.Now()
	for _, k := range keys(10000) {
		big.Owner(k)
	}
	if took := time.Since(start); took > time.Second {
		t.Fatalf("10,000 Owners on a ring of a million points took %v: find the point with a binary search", took)
	}
	ks := keys(50000)
	nodes := []string{"n0", "n1", "n2", "n3", "n4"}
	skew := func(vnodes int) float64 {
		r := NewRing(vnodes)
		for _, n := range nodes {
			r.Add(n)
		}
		return Skew(Load(ks, r), len(nodes))
	}
	one, many := skew(1), skew(100)
	t.Logf("busiest node's load / average: %.2f with 1 virtual node each, %.2f with 100", one, many)
	if many > 1.15 {
		t.Fatalf("with 100 virtual nodes each, the busiest of 5 nodes has %.2f times the average load; it should be under 1.15", many)
	}
	if one < 1.5 {
		t.Fatalf("with 1 virtual node each, the busiest node has only %.2f times the average load; expected well over 1.5. Does Add place r.vnodes points?", one)
	}
}

// checkSlotBalance fails the test unless every node holds within one slot of every other.
func checkSlotBalance(t *testing.T, counts map[string]int) {
	t.Helper()
	lo, hi := math.MaxInt, 0
	for _, c := range counts {
		lo, hi = min(lo, c), max(hi, c)
	}
	if hi-lo > 1 {
		t.Fatalf("slots per node: %v; every node should hold within one slot of the others", counts)
	}
}

func TestSlotsAdd(t *testing.T) {
	s := NewSlots(1024, "n0", "n1", "n2", "n3")
	before := s.Clone()
	s.Add("n4")
	counts := s.Counts()
	if counts["n4"] != 204 {
		t.Fatalf("after adding n4 to 4 nodes, it holds %d of 1,024 slots, want 1024/5 = 204", counts["n4"])
	}
	checkSlotBalance(t, counts)
	moved := 0
	for i := range 1024 {
		if b, a := before.SlotOwner(i), s.SlotOwner(i); b != a {
			moved++
			if a != "n4" {
				t.Fatalf("adding n4 moved slot %d from %s to %s: only the new node should take slots", i, b, a)
			}
		}
	}
	if moved != 204 {
		t.Fatalf("adding n4 moved %d slots, want 204", moved)
	}
	frac := Moved(keys(20000), before, s)
	if frac < 0.15 || frac > 0.25 {
		t.Fatalf("adding n4 moved %.3f of the keys, want about 0.2", frac)
	}
	// Every process that adds this node must end with the same table, so the slots it takes are fixed.
	for size := 10; size <= 40; size++ {
		small := NewSlots(size, "a", "b", "c")
		want := slices.Clone(small.owner)
		for range size / 4 {
			held := map[string]int{}
			for _, n := range want {
				held[n]++
			}
			from := "a"
			for _, n := range []string{"b", "c"} {
				if held[n] > held[from] {
					from = n
				}
			}
			want[slices.Index(want, from)] = "d"
		}
		small.Add("d")
		if !slices.Equal(small.owner, want) {
			t.Fatalf("adding d to %d slots dealt to a, b and c gave %v, want %v: take the lowest-numbered slot of the busiest node, "+
				"the alphabetically first if several tie", size, small.owner, want)
		}
	}
	again := s.Clone()
	again.Add("n4")
	if Moved(keys(2000), s, again) != 0 {
		t.Fatal("adding n4 a second time moved slots; it should change nothing")
	}
}

func TestSlotsRemove(t *testing.T) {
	s := NewSlots(1024, "n0", "n1", "n2", "n3", "n4")
	before := s.Clone()
	s.Remove("n2")
	s.Remove("n9") // holds no slots: changes nothing
	counts := s.Counts()
	if counts["n2"] != 0 || len(counts) != 4 {
		t.Fatalf("after removing n2, slots per node: %v; want n0, n1, n3 and n4 only", counts)
	}
	checkSlotBalance(t, counts)
	for i := range 1024 {
		if b, a := before.SlotOwner(i), s.SlotOwner(i); b != "n2" && a != b {
			t.Fatalf("removing n2 moved slot %d from %s to %s: only n2's slots should move", i, b, a)
		}
	}
	uneven := &Slots{owner: []string{"a", "a", "a", "a", "b", "x", "x", "x"}}
	uneven.Remove("x")
	if counts := uneven.Counts(); counts["a"] != 4 || counts["b"] != 4 {
		t.Fatalf("a had 4 slots, b 1 and x 3; after removing x they hold %v, want 4 each: give each slot to the node with the fewest", counts)
	}
	single := NewSlots(8, "a")
	single.Remove("a")
	if single.Owner("user-1") != "a" {
		t.Fatal("removing the only node should change nothing: its slots have nowhere to go")
	}
}

// filledRanges returns Ranges of at most 100 keys each, holding note-0000 to note-0999, put in a
// shuffled order, some twice.
func filledRanges() (*Ranges, []string) {
	ks := make([]string, 1000)
	for i := range ks {
		ks[i] = fmt.Sprintf("note-%04d", i)
	}
	r := NewRanges(100)
	rng := rand.New(rand.NewPCG(20, 27))
	for _, i := range rng.Perm(len(ks)) {
		r.Put(ks[i])
	}
	for _, k := range ks[:100] {
		r.Put(k)
	}
	return r, ks
}

func TestRangesSplit(t *testing.T) {
	five := NewRanges(5)
	for i, k := range []string{"a", "b", "c", "d", "e"} {
		five.Put(k)
		if five.Len() != 1 {
			t.Fatalf("%d keys, at most 5 to a partition, made %d partitions; split only past the limit", i+1, five.Len())
		}
	}
	five.Put("f")
	five.Put("g") // now [a b c] and [d e f g]
	if five.Len() != 2 || five.Start(1) != "d" || !slices.Equal(five.Keys(0), []string{"a", "b", "c"}) {
		t.Fatalf("a sixth key should split [a b c d e f] at keys[3], \"d\"; got %d partitions, the first %v", five.Len(), five.Keys(0))
	}
	four := NewRanges(4)
	for _, k := range []string{"a", "b", "c", "d", "e"} {
		four.Put(k)
	}
	if four.Len() != 2 || four.Start(1) != "c" {
		t.Fatalf("a fifth key should split [a b c d e] at keys[2], \"c\"; got %d partitions, the second from %q", four.Len(), four.Start(four.Len()-1))
	}
	r, ks := filledRanges()
	if r.Len() < 10 {
		t.Fatalf("1,000 keys at most 100 to a partition need at least 10 partitions, but there are %d", r.Len())
	}
	if r.Start(0) != "" {
		t.Fatalf("the first partition starts at %q; it should start at \"\", below every key", r.Start(0))
	}
	total := 0
	for i := range r.Len() {
		part := r.Keys(i)
		if len(part) > 100 || len(part) < 50 {
			t.Fatalf("partition %d holds %d keys; a split leaves each half with 50 to 100", i, len(part))
		}
		if !slices.IsSorted(part) {
			t.Fatalf("partition %d's keys aren't sorted: %v", i, part[:5])
		}
		if i > 0 && r.Start(i) <= r.Start(i-1) {
			t.Fatalf("partition %d starts at %q, not after partition %d's start, %q", i, r.Start(i), i-1, r.Start(i-1))
		}
		for _, k := range part {
			if k < r.Start(i) || (i+1 < r.Len() && k >= r.Start(i+1)) {
				t.Fatalf("partition %d holds %q, outside its range [%q, %q)", i, k, r.Start(i), r.Start(i+1))
			}
			if p := r.Partition(k); p != i {
				t.Fatalf("Partition(%q) = %d, but the key is in partition %d", k, p, i)
			}
		}
		total += len(part)
	}
	if total != len(ks) {
		t.Fatalf("the partitions hold %d keys, want %d, each once", total, len(ks))
	}
	if p := r.Partition("a"); p != 0 {
		t.Fatalf("Partition(\"a\"), below every key, = %d, want 0", p)
	}
	if p := r.Partition("zzz"); p != r.Len()-1 {
		t.Fatalf("Partition(\"zzz\"), above every key, = %d, want the last, %d", p, r.Len()-1)
	}
}

func TestRangesScan(t *testing.T) {
	r, _ := filledRanges()
	overlap := func(lo, hi string) []int {
		var out []int
		for i := range r.Len() {
			if r.Start(i) < hi && lo < hi && (i+1 == r.Len() || r.Start(i+1) > lo) {
				out = append(out, i)
			}
		}
		return out
	}
	cases := [][2]string{
		{r.Start(3), r.Start(5)}, // hi is a partition's start: that partition holds nothing below hi
		{"note-0200", "note-0300"},
		{"note-0250", "note-0251"},
		{"", "note-0001"},
		{"note-0999", "zzz"},
		{"", "zzz"},
		{"note-0500", "note-0500"}, // empty: lo == hi
		{"note-0700", "note-0100"}, // empty: lo > hi
	}
	for _, c := range cases {
		lo, hi := c[0], c[1]
		got, want := r.Scan(lo, hi), overlap(lo, hi)
		if !slices.Equal(got, want) {
			t.Fatalf("Scan(%q, %q) = %v, want %v", lo, hi, got, want)
		}
	}
	if n := len(r.Scan("note-0200", "note-0300")); n > 4 {
		t.Fatalf("a scan over a tenth of the keys asked %d partitions; key ranges should keep it to a few", n)
	}
}
