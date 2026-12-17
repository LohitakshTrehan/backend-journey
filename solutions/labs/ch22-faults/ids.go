// Package faults holds two Maelstrom nodes for Fly.io's Gossip Glomers: one that hands out unique IDs
// (challenge 2), and one that broadcasts values to every node, through network partitions, with few
// messages (challenges 3c, 3d and 3e). Maelstrom runs them over a simulated network that it delays and
// cuts.
package faults

import (
	"fmt"
	"sync/atomic"

	maelstrom "github.com/jepsen-io/maelstrom/demo/go"
)

// UniqueIDs makes n answer generate requests with an ID that no node, n or another, ever gives out
// again. It must answer even when n can't reach any other node, so it can't ask them.
//
// An ID is the node's own name, which Maelstrom makes unique, and a counter that only this node
// increments: "n2-41". No clock is involved, so no clock that jumps backwards can repeat an ID. The
// counter lives in memory, so a node that restarted would count from 0 again and repeat IDs. Maelstrom
// never restarts a node in this challenge; a real generator stores its counter, or adds how many times
// the node has started.
func UniqueIDs(n *maelstrom.Node) {
	var counter atomic.Int64
	n.Handle("generate", func(msg maelstrom.Message) error {
		id := fmt.Sprintf("%s-%d", n.ID(), counter.Add(1))
		return n.Reply(msg, map[string]any{"type": "generate_ok", "id": id})
	})
}
