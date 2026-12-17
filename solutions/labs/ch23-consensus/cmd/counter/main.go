// Command counter is a Maelstrom node for Gossip Glomers challenge 4: a grow-only counter.
package main

import (
	"log"

	"consensus"

	maelstrom "github.com/jepsen-io/maelstrom/demo/go"
)

func main() {
	n := maelstrom.NewNode()
	consensus.NewCounter(n)
	if err := n.Run(); err != nil {
		log.Fatal(err)
	}
}
