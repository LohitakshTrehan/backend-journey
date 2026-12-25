package truetime

import "time"

// waitStep is how long a node sleeps between checks while it waits out the uncertainty.
const waitStep = 100 * time.Microsecond

// Node is one Spanner server: its own TrueTime, and the Store that every node shares.
type Node struct {
	Name  string
	TT    *TrueTime
	Store *Store
}

// waitUntilPast sleeps until TT.After(ts): until ts has certainly passed, by any clock.
func (n *Node) waitUntilPast(ts time.Time) {
	for !n.TT.After(ts) {
		n.TT.Clock.Sleep(waitStep)
	}
}

// Commit writes every key in writes as one transaction, and returns its commit timestamp. When Commit
// returns, the client has its acknowledgment, so any transaction it starts next must get a later
// timestamp, on any node.
func (n *Node) Commit(writes map[string]string) time.Time {
	// True time can't be past Latest yet, so the timestamp is at or after the true time of the commit.
	s := n.TT.Now().Latest
	// Commit wait: once s has certainly passed, every later transaction, whose timestamp is at or
	// after its own true time, gets a timestamp above s. The wait is about 2ε.
	n.waitUntilPast(s)
	for k, v := range writes {
		n.Store.Put(k, s, v)
	}
	return s
}

// Read is a read-only transaction of one key. It returns the key's value, whether it had one, and
// the timestamp it read at.
func (n *Node) Read(key string) (string, bool, time.Time) {
	s := n.TT.Now().Latest
	// Wait until s has certainly passed, so no commit that starts from now on can get a timestamp at or
	// below s, and reading again at s gives the same answer. That's enough only because the lab runs one
	// operation at a time: a commit in the middle of its own wait may hold a timestamp below s that it
	// hasn't written yet, which is why Spanner's reads also wait for prepared transactions.
	n.waitUntilPast(s)
	v, ok := n.Store.ReadAt(key, s)
	return v, ok, s
}
