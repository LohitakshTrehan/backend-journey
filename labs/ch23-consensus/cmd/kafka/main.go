// Command kafka is a Maelstrom node for Gossip Glomers challenge 5: a Kafka-style log.
package main

import (
	"log"

	"consensus"

	maelstrom "github.com/jepsen-io/maelstrom/demo/go"
)

func main() {
	n := maelstrom.NewNode()
	consensus.NewKafka(n)
	if err := n.Run(); err != nil {
		log.Fatal(err)
	}
}
