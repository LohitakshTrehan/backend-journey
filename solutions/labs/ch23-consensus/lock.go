package consensus

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"maps"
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
func (f *FSM) Apply(l *raft.Log) any {
	var c Command
	if err := json.Unmarshal(l.Data, &c); err != nil {
		return Result{Err: err}
	}
	f.mu.Lock()
	defer f.mu.Unlock()
	cur, held := f.leases[c.Name]
	live := held && c.Now.Before(cur.Expires)
	switch c.Op {
	case "acquire":
		if live && cur.Owner != c.Owner {
			return Result{Lease: cur, Err: ErrHeld}
		}
		if live {
			// The holder asked again: renew the lease and keep its token, so a retry is harmless.
			cur.Expires = c.Now.Add(c.TTL)
			f.leases[c.Name] = cur
			return Result{Lease: cur}
		}
		// A new grant. The entry's log index is unique and grows with every entry, on every replica
		// and across leaders, so it serves as the fencing token.
		lease := Lease{Owner: c.Owner, Token: l.Index, Expires: c.Now.Add(c.TTL)}
		f.leases[c.Name] = lease
		return Result{Lease: lease}
	case "release":
		if !held || cur.Owner != c.Owner || cur.Token != c.Token {
			return Result{Err: ErrNotHolder}
		}
		delete(f.leases, c.Name)
		return Result{Lease: cur}
	}
	return Result{Err: fmt.Errorf("unknown op %q", c.Op)}
}

// Lease returns this replica's copy of a lock's lease, which may be out of date on a follower.
func (f *FSM) Lease(name string) (Lease, bool) {
	f.mu.Lock()
	defer f.mu.Unlock()
	l, ok := f.leases[name]
	return l, ok
}

// Snapshot captures the leases, so Raft can drop the log entries before it.
func (f *FSM) Snapshot() (raft.FSMSnapshot, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	return leaseSnapshot(maps.Clone(f.leases)), nil
}

// Restore replaces the leases with a snapshot's.
func (f *FSM) Restore(rc io.ReadCloser) error {
	defer rc.Close()
	leases := map[string]Lease{}
	if err := json.NewDecoder(rc).Decode(&leases); err != nil {
		return err
	}
	f.mu.Lock()
	defer f.mu.Unlock()
	f.leases = leases
	return nil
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

// propose puts a command through the Raft log and returns its Result once a majority has it.
func (s *Service) propose(c Command) (Lease, error) {
	if s.raft.State() != raft.Leader {
		return Lease{}, s.notLeader()
	}
	c.Now = s.clock.Now()
	data, err := json.Marshal(c)
	if err != nil {
		return Lease{}, err
	}
	f := s.raft.Apply(data, s.timeout)
	if err := f.Error(); err != nil {
		if errors.Is(err, raft.ErrNotLeader) {
			return Lease{}, s.notLeader()
		}
		// Such as raft.ErrLeadershipLost: the command may or may not commit later.
		return Lease{}, err
	}
	res := f.Response().(Result)
	return res.Lease, res.Err
}

// Acquire takes the lock for owner, with a lease that lasts ttl. If owner already holds it, Acquire
// renews the lease and returns the same token.
func (s *Service) Acquire(name, owner string, ttl time.Duration) (Lease, error) {
	return s.propose(Command{Op: "acquire", Name: name, Owner: owner, TTL: ttl})
}

// Release gives the lock up, if owner holds it with this token.
func (s *Service) Release(name, owner string, token uint64) error {
	_, err := s.propose(Command{Op: "release", Name: name, Owner: owner, Token: token})
	return err
}

// Holder returns the lock's live lease, or ErrNotHeld. The answer is linearizable: a node that has
// lost its leadership, even one that doesn't know it yet, returns an error instead of an old lease.
func (s *Service) Holder(name string) (Lease, error) {
	if s.raft.State() != raft.Leader {
		return Lease{}, s.notLeader()
	}
	// A barrier is an entry in the log: once it commits, this node was the leader when a majority
	// accepted it, and its FSM has applied every entry before it.
	if err := s.raft.Barrier(s.timeout).Error(); err != nil {
		if errors.Is(err, raft.ErrNotLeader) {
			return Lease{}, s.notLeader()
		}
		return Lease{}, err
	}
	l, ok := s.fsm.Lease(name)
	if !ok || !s.clock.Now().Before(l.Expires) {
		return Lease{}, ErrNotHeld
	}
	return l, nil
}
