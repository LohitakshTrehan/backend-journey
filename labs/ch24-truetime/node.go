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

// Commit writes every key in writes as one transaction, and returns its commit timestamp. When Commit
// returns, the client has its acknowledgment, so any transaction it starts next must get a later
// timestamp, on any node.
//
// This starter uses the node's own clock as the timestamp, and doesn't wait.
//
// TODO:
//  1. Take the timestamp s from n.TT.Now().Latest: true time can't be past it yet, so s is at or after
//     the true time of the commit.
//  2. Commit wait: sleep (n.TT.Clock.Sleep(waitStep)) until n.TT.After(s), so s has certainly passed
//     before the client hears of the commit. A helper for this wait will serve Read too.
//  3. Only then put each write at s, so nobody can read it during the wait, and return s.
func (n *Node) Commit(writes map[string]string) time.Time {
	s, _ := n.TT.Clock.Read()
	for k, v := range writes {
		n.Store.Put(k, s, v)
	}
	return s
}

// Read is a read-only transaction of one key. It returns the key's value, whether it had one, and
// the timestamp it read at.
//
// This starter reads as of the node's own clock.
//
// TODO: read at s = n.TT.Now().Latest, so the read sees every commit acknowledged before it started.
// But a commit that starts after the read could still get a timestamp at or below s, and change the
// state as of s after you read it. So before reading, wait until n.TT.After(s), as a commit does.
// (That's enough here because the lab runs one operation at a time: no commit is ever in the middle
// of its own wait while a read runs.)
func (n *Node) Read(key string) (string, bool, time.Time) {
	s, _ := n.TT.Clock.Read()
	v, ok := n.Store.ReadAt(key, s)
	return v, ok, s
}
