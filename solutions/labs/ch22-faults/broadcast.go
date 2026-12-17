package faults

import (
	"encoding/json"
	"slices"
	"sync"
	"time"

	maelstrom "github.com/jepsen-io/maelstrom/demo/go"
)

// gossipEvery is how often a node sends its neighbors the values they haven't acknowledged.
const gossipEvery = 100 * time.Millisecond

// resendAfter is how long a node waits for a neighbor's acknowledgment before it sends a value again.
// A reply takes two trips of the network, 200 ms with Maelstrom's --latency 100, so resending sooner
// would only add messages.
const resendAfter = time.Second

// Broadcast is a node that gossips every value it learns to its neighbors until they acknowledge it.
//
// Its neighbors form a star, not Maelstrom's suggested grid: the first node is the hub, connected to
// every other node, and every other node connects only to the hub. Any value then needs at most two
// hops, leaf to hub to leaf. A node doesn't send each value as it arrives: every gossipEvery it sends
// each neighbor one message with every value that neighbor hasn't acknowledged, which costs a little
// latency and saves many messages.
type Broadcast struct {
	n *maelstrom.Node

	mu        sync.Mutex
	seen      map[int]bool
	values    []int
	neighbors []string
	// pending holds, for each neighbor, the values it hasn't acknowledged, each with when it was last
	// sent to that neighbor (the zero time if never).
	pending map[string]map[int]time.Time
}

// NewBroadcast registers the handlers on n, and starts gossiping once Maelstrom has initialized n.
func NewBroadcast(n *maelstrom.Node) *Broadcast {
	b := &Broadcast{n: n, seen: map[int]bool{}, pending: map[string]map[int]time.Time{}}
	n.Handle("init", func(maelstrom.Message) error {
		b.mu.Lock()
		b.neighbors = star(n.ID(), n.NodeIDs())
		for _, nb := range b.neighbors {
			b.pending[nb] = map[int]time.Time{}
		}
		b.mu.Unlock()
		go b.gossipLoop()
		return nil
	})
	n.Handle("topology", func(msg maelstrom.Message) error {
		// Maelstrom suggests a grid; this node keeps its star.
		return n.Reply(msg, map[string]any{"type": "topology_ok"})
	})
	n.Handle("broadcast", func(msg maelstrom.Message) error {
		var body struct {
			Message int `json:"message"`
		}
		if err := json.Unmarshal(msg.Body, &body); err != nil {
			return err
		}
		b.learn([]int{body.Message}, "")
		return n.Reply(msg, map[string]any{"type": "broadcast_ok"})
	})
	n.Handle("read", func(msg maelstrom.Message) error {
		b.mu.Lock()
		values := slices.Clone(b.values)
		b.mu.Unlock()
		return n.Reply(msg, map[string]any{"type": "read_ok", "messages": values})
	})
	n.Handle("gossip", func(msg maelstrom.Message) error {
		var body struct {
			Messages []int `json:"messages"`
		}
		if err := json.Unmarshal(msg.Body, &body); err != nil {
			return err
		}
		b.learn(body.Messages, msg.Src)
		return n.Reply(msg, map[string]any{"type": "gossip_ok", "messages": body.Messages})
	})
	return b
}

// star returns a node's neighbors in a star whose hub is the first node.
func star(me string, all []string) []string {
	hub := all[0]
	if me == hub {
		return slices.DeleteFunc(slices.Clone(all), func(id string) bool { return id == me })
	}
	return []string{hub}
}

// learn records values, and queues each new one for every neighbor except from, which sent it.
func (b *Broadcast) learn(values []int, from string) {
	b.mu.Lock()
	defer b.mu.Unlock()
	for _, v := range values {
		if b.seen[v] {
			continue
		}
		b.seen[v] = true
		b.values = append(b.values, v)
		for _, nb := range b.neighbors {
			if nb != from {
				b.pending[nb][v] = time.Time{}
			}
		}
	}
}

// gossipLoop sends each neighbor, every gossipEvery, the values it hasn't acknowledged and that weren't
// sent to it in the last resendAfter. When the neighbor replies, those values stop being pending.
func (b *Broadcast) gossipLoop() {
	for range time.Tick(gossipEvery) {
		now := time.Now()
		b.mu.Lock()
		for _, nb := range b.neighbors {
			var batch []int
			for v, sent := range b.pending[nb] {
				if now.Sub(sent) >= resendAfter {
					batch = append(batch, v)
					b.pending[nb][v] = now
				}
			}
			if len(batch) == 0 {
				continue
			}
			b.n.RPC(nb, map[string]any{"type": "gossip", "messages": batch}, func(reply maelstrom.Message) error {
				var body struct {
					Messages []int `json:"messages"`
				}
				if err := json.Unmarshal(reply.Body, &body); err != nil {
					return err
				}
				b.mu.Lock()
				defer b.mu.Unlock()
				for _, v := range body.Messages {
					delete(b.pending[nb], v)
				}
				return nil
			})
		}
		b.mu.Unlock()
	}
}
