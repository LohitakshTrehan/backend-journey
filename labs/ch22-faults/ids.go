// Package faults holds two Maelstrom nodes for Fly.io's Gossip Glomers: one that hands out unique IDs
// (challenge 2), and one that broadcasts values to every node, through network partitions, with few
// messages (challenges 3c, 3d and 3e). Maelstrom runs them over a simulated network that it delays and
// cuts.
package faults

import (
	maelstrom "github.com/jepsen-io/maelstrom/demo/go"
)

// UniqueIDs makes n answer generate requests with an ID that no node, n or another, ever gives out
// again. It must answer even when n can't reach any other node, so it can't ask them.
//
// TODO: reply {"type": "generate_ok", "id": <a string>} to each generate request. Maelstrom gives every
// node a unique name, n.ID(), such as "n2". Several handlers run at once, in goroutines, so whatever
// state you keep needs a mutex or an atomic. The lesson explains why a timestamp alone isn't enough.
// (A number is allowed too, but Maelstrom's Go library sends numbers as float64, JavaScript's number,
// so one above 2^53 loses its last digits.)
func UniqueIDs(n *maelstrom.Node) {
	n.Handle("generate", func(msg maelstrom.Message) error {
		return maelstrom.NewRPCError(maelstrom.NotSupported, "generate is not written yet")
	})
}
