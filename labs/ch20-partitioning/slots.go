package partitioning

import "slices"

// Slots splits the key space into a fixed number of slots, and gives each node whole slots: key k
// lives in slot Hash(k) % len(slots), on that slot's node. Redis Cluster works this way, with 16,384
// slots. The number of slots never changes, so a new node takes whole slots from the others and no
// key ever changes slot. Many goroutines may call Owner at once, as long as none calls Add or Remove
// meanwhile.
type Slots struct {
	owner []string // owner[i] is the node that holds slot i
}

// NewSlots makes n slots and deals them out to nodes in turn: slot i goes to nodes[i % len(nodes)].
func NewSlots(n int, nodes ...string) *Slots {
	s := &Slots{owner: make([]string, n)}
	for i := range s.owner {
		s.owner[i] = nodes[i%len(nodes)]
	}
	return s
}

// Slot returns the number of the slot that holds key.
func (s *Slots) Slot(key string) int {
	return int(Hash(key) % uint64(len(s.owner)))
}

// Owner returns the node that holds key's slot.
func (s *Slots) Owner(key string) string {
	return s.owner[s.Slot(key)]
}

// SlotOwner returns the node that holds slot i.
func (s *Slots) SlotOwner(i int) string {
	return s.owner[i]
}

// Counts returns how many slots each node holds.
func (s *Slots) Counts() map[string]int {
	counts := map[string]int{}
	for _, n := range s.owner {
		counts[n]++
	}
	return counts
}

// Clone returns a copy, which changes independently of s.
func (s *Slots) Clone() *Slots {
	return &Slots{owner: slices.Clone(s.owner)}
}

// Add gives a new node its share of the slots, len(slots) / (nodes + 1) rounded down, and moves no
// other slot. It takes them one at a time, each the lowest-numbered slot of whichever node holds the
// most slots at that moment. Adding a node that already holds slots changes nothing.
//
// TODO: if node already holds slots, return. Otherwise its share is len(s.owner) / (number of nodes + 1),
// rounded down. Repeat that many times: find the node that holds the most slots now (s.Counts(); if
// several tie, the alphabetically first), and give its lowest-numbered slot to node.
func (s *Slots) Add(node string) {
}

// Remove hands each of node's slots to whichever other node holds the fewest slots at that moment, and
// moves no other slot. Removing a node that holds no slots, or the only node, changes nothing.
//
// TODO: go through s.owner, and give each slot node holds to the other node that holds the fewest
// slots at that moment. Hint 2.
func (s *Slots) Remove(node string) {
}
