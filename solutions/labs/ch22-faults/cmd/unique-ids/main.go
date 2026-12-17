// Command unique-ids is a Maelstrom node for Gossip Glomers challenge 2: it answers generate requests
// with IDs no other node gives out.
package main

import (
	"log"

	"faults"

	maelstrom "github.com/jepsen-io/maelstrom/demo/go"
)

func main() {
	n := maelstrom.NewNode()
	faults.UniqueIDs(n)
	if err := n.Run(); err != nil {
		log.Fatal(err)
	}
}
