package faults

import (
	"encoding/json"
	"slices"
	"sync"

	maelstrom "github.com/jepsen-io/maelstrom/demo/go"
)

// Broadcast is a node that passes every value it learns to its neighbors.
//
// This starter solves challenges 3a and 3b, Chapter 19's Hard problem 3: it sends each new value once
// to each neighbor in the topology Maelstrom suggests, a grid, except the one it came from.
//
// TODO, for 3c: a message lost in a network partition is lost for good. Keep, for each neighbor, the
// values it hasn't acknowledged, and send them again until it does (n.RPC calls a function when the
// reply arrives). A goroutine started from an "init" handler, with a time.Ticker, can do the resending.
//
// TODO, for 3d and 3e: count the messages a broadcast costs, and the hops it needs. Choose your own
// topology instead of the grid, and send several values in one message. Hint 2.
type Broadcast struct {
	n *maelstrom.Node

	mu        sync.Mutex
	seen      map[int]bool
	values    []int
	neighbors []string
}

// NewBroadcast registers the handlers on n.
func NewBroadcast(n *maelstrom.Node) *Broadcast {
	b := &Broadcast{n: n, seen: map[int]bool{}}
	n.Handle("topology", func(msg maelstrom.Message) error {
		var body struct {
			Topology map[string][]string `json:"topology"`
		}
		if err := json.Unmarshal(msg.Body, &body); err != nil {
			return err
		}
		b.mu.Lock()
		b.neighbors = body.Topology[n.ID()]
		b.mu.Unlock()
		return n.Reply(msg, map[string]any{"type": "topology_ok"})
	})
	n.Handle("broadcast", func(msg maelstrom.Message) error {
		var body struct {
			Message int `json:"message"`
		}
		if err := json.Unmarshal(msg.Body, &body); err != nil {
			return err
		}
		b.learn(body.Message, msg.Src)
		return n.Reply(msg, map[string]any{"type": "broadcast_ok"})
	})
	n.Handle("read", func(msg maelstrom.Message) error {
		b.mu.Lock()
		values := slices.Clone(b.values)
		b.mu.Unlock()
		return n.Reply(msg, map[string]any{"type": "read_ok", "messages": values})
	})
	// Nodes pass values to each other as "gossip" messages, which need no reply: a reply would be a
	// message type with no handler, which stops the node.
	n.Handle("gossip", func(msg maelstrom.Message) error {
		var body struct {
			Message int `json:"message"`
		}
		if err := json.Unmarshal(msg.Body, &body); err != nil {
			return err
		}
		b.learn(body.Message, msg.Src)
		return nil
	})
	return b
}

// learn records a value and, if it's new, sends it to every neighbor except from, once.
func (b *Broadcast) learn(v int, from string) {
	b.mu.Lock()
	if b.seen[v] {
		b.mu.Unlock()
		return
	}
	b.seen[v] = true
	b.values = append(b.values, v)
	neighbors := slices.Clone(b.neighbors)
	b.mu.Unlock()
	for _, nb := range neighbors {
		if nb != from {
			b.n.Send(nb, map[string]any{"type": "gossip", "message": v})
		}
	}
}
