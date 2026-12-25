package consensus

import (
	"errors"
	"fmt"
	"os"
	"sync"
	"sync/atomic"
	"time"

	"github.com/hashicorp/go-hclog"
	"github.com/hashicorp/raft"
)

// Node is one member of a Cluster: a Raft instance, the lock service's FSM and the Service on top.
type Node struct {
	ID      string
	Addr    raft.ServerAddress
	Raft    *raft.Raft
	FSM     *FSM
	Service *Service

	trans *raft.InmemTransport
}

// Cluster runs Raft nodes in one process, joined by an in-memory network that a test can cut. Its
// timeouts are short, 50 ms, so an election takes a fraction of a second.
type Cluster struct {
	Nodes []*Node

	clock Clock
	mu    sync.Mutex
	down  map[*Node]bool // stopped or isolated: no route to or from it

	hideCommits atomic.Bool // see HideCommits
	holdEntries atomic.Bool // see HoldEntries
}

// network is one node's side of the in-memory network, with two faults a test can switch on.
type network struct {
	*raft.InmemTransport
	c *Cluster
}

// AppendEntries carries a leader's log entries, or a heartbeat, to a follower.
func (t network) AppendEntries(id raft.ServerID, target raft.ServerAddress, args *raft.AppendEntriesRequest, resp *raft.AppendEntriesResponse) error {
	if len(args.Entries) > 0 && t.c.holdEntries.Load() {
		return errors.New("the test is holding log entries back")
	}
	if t.c.hideCommits.Load() {
		hidden := *args
		hidden.LeaderCommitIndex = 0
		args = &hidden
	}
	return t.InmemTransport.AppendEntries(id, target, args, resp)
}

// AppendEntriesPipeline refuses, so every entry goes through AppendEntries.
func (t network) AppendEntriesPipeline(raft.ServerID, raft.ServerAddress) (raft.AppendPipeline, error) {
	return nil, raft.ErrPipelineReplicationNotSupported
}

// HideCommits stops followers from learning which entries are committed, or lets them again. They
// still store every entry, so a majority still commits it on the leader.
func (c *Cluster) HideCommits(on bool) { c.hideCommits.Store(on) }

// HoldEntries stops leaders from sending log entries, or lets them again. Heartbeats and votes still
// pass, so a leader keeps its leadership, but nothing it appends can commit.
func (c *Cluster) HoldEntries(on bool) { c.holdEntries.Store(on) }

// RaftConfig returns the Raft settings a Cluster node starts with. Set RAFT_LOG=debug (or info) to
// see what Raft does.
func RaftConfig(id string) *raft.Config {
	c := raft.DefaultConfig()
	c.LocalID = raft.ServerID(id)
	c.HeartbeatTimeout = 50 * time.Millisecond
	c.ElectionTimeout = 50 * time.Millisecond
	c.LeaderLeaseTimeout = 50 * time.Millisecond
	c.CommitTimeout = 5 * time.Millisecond
	level := hclog.Off
	if l := os.Getenv("RAFT_LOG"); l != "" {
		level = hclog.LevelFromString(l)
	}
	c.Logger = hclog.New(&hclog.LoggerOptions{Name: id, Level: level, Output: os.Stderr})
	return c
}

// NewCluster starts n nodes, n1 to nN, as one cluster, and waits for a leader. tweak, if not nil,
// changes node i's Raft settings before it starts.
func NewCluster(n int, clock Clock, tweak func(i int, c *raft.Config)) (*Cluster, error) {
	c := &Cluster{clock: clock, down: map[*Node]bool{}}
	var servers []raft.Server
	for i := range n {
		node, err := c.start(i, tweak)
		if err != nil {
			c.Shutdown()
			return nil, err
		}
		servers = append(servers, raft.Server{ID: raft.ServerID(node.ID), Address: node.Addr})
	}
	for _, node := range c.Nodes {
		if err := node.Raft.BootstrapCluster(raft.Configuration{Servers: servers}).Error(); err != nil {
			c.Shutdown()
			return nil, err
		}
	}
	if _, err := c.Leader(5 * time.Second); err != nil {
		c.Shutdown()
		return nil, err
	}
	return c, nil
}

// start creates node i with empty storage and connects it to every running node.
func (c *Cluster) start(i int, tweak func(i int, c *raft.Config)) (*Node, error) {
	id := fmt.Sprintf("n%d", i+1)
	addr, trans := raft.NewInmemTransport(raft.ServerAddress(id))
	conf := RaftConfig(id)
	if tweak != nil {
		tweak(i, conf)
	}
	fsm := NewFSM()
	store := raft.NewInmemStore()
	r, err := raft.NewRaft(conf, fsm, store, store, raft.NewInmemSnapshotStore(), network{trans, c})
	if err != nil {
		return nil, err
	}
	node := &Node{ID: id, Addr: addr, Raft: r, FSM: fsm, Service: NewService(r, fsm, c.clock), trans: trans}
	c.mu.Lock()
	defer c.mu.Unlock()
	c.Nodes = append(c.Nodes, node)
	c.connectLocked()
	return node, nil
}

// AddNode starts a node that isn't a member yet, connected to the others. The leader adds it with
// Raft.AddVoter, and then brings it up to date.
func (c *Cluster) AddNode(tweak func(i int, c *raft.Config)) (*Node, error) {
	return c.start(len(c.Nodes), tweak)
}

// connectLocked joins every pair of nodes that are up.
func (c *Cluster) connectLocked() {
	for _, a := range c.Nodes {
		for _, b := range c.Nodes {
			if a != b && !c.down[a] && !c.down[b] {
				a.trans.Connect(b.Addr, b.trans)
			}
		}
	}
}

// Isolate cuts every route to and from n, as a network partition would. n keeps running.
func (c *Cluster) Isolate(n *Node) {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.down[n] = true
	n.trans.DisconnectAll()
	for _, o := range c.Nodes {
		o.trans.Disconnect(n.Addr)
	}
}

// Heal reconnects every isolated node that is still running.
func (c *Cluster) Heal() {
	c.mu.Lock()
	defer c.mu.Unlock()
	for n := range c.down {
		if n.Raft.State() != raft.Shutdown {
			delete(c.down, n)
		}
	}
	c.connectLocked()
}

// Stop shuts n down, as a crash would, and cuts its routes.
func (c *Cluster) Stop(n *Node) {
	c.Isolate(n)
	n.Raft.Shutdown().Error()
}

// Shutdown stops every node.
func (c *Cluster) Shutdown() {
	for _, n := range c.Nodes {
		c.Stop(n)
	}
}

// Leader waits until one of the connected, running nodes is the leader and a majority confirms it.
func (c *Cluster) Leader(timeout time.Duration) (*Node, error) {
	deadline := time.Now().Add(timeout)
	for time.Now().Before(deadline) {
		c.mu.Lock()
		var up []*Node
		for _, n := range c.Nodes {
			if !c.down[n] && n.Raft.State() == raft.Leader {
				up = append(up, n)
			}
		}
		c.mu.Unlock()
		if len(up) == 1 && up[0].Raft.VerifyLeader().Error() == nil {
			return up[0], nil
		}
		time.Sleep(10 * time.Millisecond)
	}
	return nil, errors.New("no leader within the timeout")
}

// Followers returns the connected, running nodes other than leader.
func (c *Cluster) Followers(leader *Node) []*Node {
	c.mu.Lock()
	defer c.mu.Unlock()
	var out []*Node
	for _, n := range c.Nodes {
		if n != leader && !c.down[n] {
			out = append(out, n)
		}
	}
	return out
}
