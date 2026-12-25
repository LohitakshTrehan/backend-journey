// Package consensus holds the code for Chapter 23: two Maelstrom nodes for Fly.io's Gossip Glomers
// (a grow-only counter, challenge 4, and a Kafka-style log, challenge 5), and a lock service built on
// Raft, with fencing tokens taken from Raft's log.
package consensus

import (
	"encoding/json"
	"sync"

	maelstrom "github.com/jepsen-io/maelstrom/demo/go"
)

// Counter is a grow-only counter for challenge 4.
//
// This starter keeps the count in the node's own memory. That works with one node. With three, each
// node counts only the adds sent to it, so each node's last read returns a different, smaller total.
//
// TODO: keep the total in Maelstrom's seq-kv service, which every node shares, under one key, and
// keep nothing in the node. Make kv a maelstrom.NewSeqKV(n), and give every call a context with a
// timeout (context.WithTimeout), so a slow or lost reply can't hang the handler.
//  1. add: read the key (an error whose maelstrom.ErrorCode is KeyDoesNotExist means 0), then
//     CompareAndSwap it from what you read to that plus delta, with createIfNotExists true. If
//     another node changed the total in between, the swap fails with PreconditionFailed: read again
//     and retry. Return any other error, such as a timeout: the swap may have counted, and a retry
//     could add twice.
//  2. read: return the key's value. seq-kv is only sequentially consistent, and the lesson shows what
//     that lets a read return. If the last reads still differ, see the Lab section's Hint 1.
type Counter struct {
	n  *maelstrom.Node
	kv *maelstrom.KV

	mu    sync.Mutex
	total int
}

// NewCounter registers the add and read handlers on n.
func NewCounter(n *maelstrom.Node) *Counter {
	c := &Counter{n: n}
	n.Handle("add", c.add)
	n.Handle("read", c.read)
	return c
}

func (c *Counter) add(msg maelstrom.Message) error {
	var body struct {
		Delta int `json:"delta"`
	}
	if err := json.Unmarshal(msg.Body, &body); err != nil {
		return err
	}
	c.mu.Lock()
	c.total += body.Delta
	c.mu.Unlock()
	return c.n.Reply(msg, map[string]any{"type": "add_ok"})
}

func (c *Counter) read(msg maelstrom.Message) error {
	c.mu.Lock()
	v := c.total
	c.mu.Unlock()
	return c.n.Reply(msg, map[string]any{"type": "read_ok", "value": v})
}
