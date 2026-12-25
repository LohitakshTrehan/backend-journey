package consensus

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"sync"
	"time"

	"github.com/hashicorp/raft"
)

var (
	// ErrHeld means another owner holds the lock and its lease hasn't expired.
	ErrHeld = errors.New("lock is held by another owner")
	// ErrNotHolder means a release named an owner or token that doesn't hold the lock.
	ErrNotHolder = errors.New("not the lock's holder")
	// ErrNotHeld means nobody holds the lock: it was never taken, was released, or its lease expired.
	ErrNotHeld = errors.New("lock is not held")

	errNotWritten = errors.New("not written yet: see the TODO")
)

// NotLeaderError means a node that isn't the leader got a request. Leader is the leader's address,
// if this node knows it, so the client can try there.
type NotLeaderError struct {
	Leader string
}

func (e *NotLeaderError) Error() string {
	return fmt.Sprintf("not the leader; try %q", e.Leader)
}

// Lease is one lock's state: who holds it, with which fencing token, until when.
type Lease struct {
	Owner   string    `json:"owner"`
	Token   uint64    `json:"token"`
	Expires time.Time `json:"expires"`
}

// Command is one entry in the Raft log. Every replica applies the same commands in the same order.
type Command struct {
	Op    string        `json:"op"` // "acquire" or "release"
	Name  string        `json:"name"`
	Owner string        `json:"owner"`
	TTL   time.Duration `json:"ttl,omitempty"`   // acquire: how long the lease lasts
	Token uint64        `json:"token,omitempty"` // release: the token the owner holds
	// Now is the leader's clock when it proposed the command. Replicas decide whether a lease has
	// expired from Now, never from their own clocks, so they all decide the same way.
	Now time.Time `json:"now"`
}

// Result is what FSM.Apply returns for a command. On the leader, the ApplyFuture's Response hands it
// back to the caller.
type Result struct {
	Lease Lease
	Err   error
}

// FSM is the lock service's state machine: the leases, as every replica's log builds them.
type FSM struct {
	mu     sync.Mutex
	leases map[string]Lease
}

// NewFSM returns an FSM with no leases.
func NewFSM() *FSM {
	return &FSM{leases: map[string]Lease{}}
}

// Apply applies one committed log entry and returns a Result.
//
// TODO: decode l.Data into a Command (json.Unmarshal; return Result{Err: err} if it fails), then, under
// f.mu, look up the lock's current lease. It is live if it exists and c.Now is before its Expires.
// Decide with c.Now, never time.Now(): every replica applies this entry, each at its own moment, and
// they must all decide the same way.
//   - acquire: if another owner's lease is live, return Result{Lease: that lease, Err: ErrHeld}. If
//     c.Owner's own lease is live, renew it: same token, Expires c.Now plus c.TTL. Otherwise grant a
//     new lease whose token is l.Index, the entry's place in the log.
//   - release: if the lease doesn't exist, or its owner or token differ from the command's, return
//     ErrNotHolder. Otherwise delete it, and return it, even if it has expired.
//   - any other Op: return an error. Apply must never panic, or the entry would crash every replica.
func (f *FSM) Apply(l *raft.Log) any {
	return Result{Err: errNotWritten}
}

// Lease returns this replica's copy of a lock's lease, which may be out of date on a follower.
func (f *FSM) Lease(name string) (Lease, bool) {
	f.mu.Lock()
	defer f.mu.Unlock()
	l, ok := f.leases[name]
	return l, ok
}

// Snapshot captures the leases, so Raft can drop the log entries before it.
//
// TODO: return a leaseSnapshot holding a copy of f.leases (maps.Clone), taken under f.mu. Raft writes
// it out later, while Apply keeps changing f.leases, so it must not share the map.
func (f *FSM) Snapshot() (raft.FSMSnapshot, error) {
	return nil, errNotWritten
}

// Restore replaces the leases with a snapshot's.
//
// TODO: decode the JSON that leaseSnapshot.Persist wrote into a map[string]Lease, close rc, and swap
// the map in under f.mu.
func (f *FSM) Restore(rc io.ReadCloser) error {
	return errNotWritten
}

// leaseSnapshot is a copy of the leases, taken while Apply waits.
type leaseSnapshot map[string]Lease

// Persist writes the copy to the sink.
func (s leaseSnapshot) Persist(sink raft.SnapshotSink) error {
	if err := json.NewEncoder(sink).Encode(map[string]Lease(s)); err != nil {
		sink.Cancel()
		return err
	}
	return sink.Close()
}

// Release does nothing: the copy needs no cleanup.
func (s leaseSnapshot) Release() {}

// Service is the lock service on one node. Only the leader grants, releases and answers reads.
type Service struct {
	raft    *raft.Raft
	fsm     *FSM
	clock   Clock
	timeout time.Duration
}

// NewService returns the lock service for one node: its Raft instance, its FSM and its clock.
func NewService(r *raft.Raft, fsm *FSM, clock Clock) *Service {
	return &Service{raft: r, fsm: fsm, clock: clock, timeout: 2 * time.Second}
}

// notLeader returns a NotLeaderError naming the leader this node knows of.
func (s *Service) notLeader() error {
	addr, _ := s.raft.LeaderWithID()
	return &NotLeaderError{Leader: string(addr)}
}

// Acquire takes the lock for owner, with a lease that lasts ttl. If owner already holds it, Acquire
// renews the lease and returns the same token.
//
// TODO (a helper that Release can share will help):
//  1. If s.raft.State() isn't raft.Leader, return s.notLeader().
//  2. Build the Command, with Now set to s.clock.Now(), and encode it with json.Marshal.
//  3. f := s.raft.Apply(data, s.timeout) appends it to the log and sends it to the followers. Wait on
//     f.Error(): it returns nil once a majority has the entry and this node's FSM has applied it.
//     Return its error otherwise, turning raft.ErrNotLeader (errors.Is) into s.notLeader().
//  4. f.Response() is what your Apply returned: a Result. Return its Lease and Err.
func (s *Service) Acquire(name, owner string, ttl time.Duration) (Lease, error) {
	return Lease{}, errNotWritten
}

// Release gives the lock up, if owner holds it with this token.
//
// TODO: the same steps as Acquire, with a release command.
func (s *Service) Release(name, owner string, token uint64) error {
	return errNotWritten
}

// Holder returns the lock's live lease, or ErrNotHeld. The answer is linearizable: a node that has
// lost its leadership, even one that doesn't know it yet, returns an error instead of an old lease.
//
// TODO: on a follower, return s.notLeader(). On the leader, its FSM may be out of date, as the lesson
// explains: before reading it, confirm the leadership through the log with s.raft.Barrier(s.timeout),
// whose Error() is nil once a majority accepted the barrier and the FSM applied every entry before it.
// Then read s.fsm.Lease(name); if there's none, or s.clock.Now() isn't before its Expires, return
// ErrNotHeld.
func (s *Service) Holder(name string) (Lease, error) {
	return Lease{}, errNotWritten
}
