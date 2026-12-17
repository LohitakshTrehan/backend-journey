// Command broadcast is a Maelstrom node for Gossip Glomers challenge 3: every value broadcast to any
// node must reach every node.
package main

import (
	"log"

	"faults"

	maelstrom "github.com/jepsen-io/maelstrom/demo/go"
)

func main() {
	n := maelstrom.NewNode()
	faults.NewBroadcast(n)
	if err := n.Run(); err != nil {
		log.Fatal(err)
	}
}
