// Package consensus holds the code for Chapter 23: two Maelstrom nodes for Fly.io's Gossip Glomers
// (a grow-only counter, challenge 4, and a Kafka-style log, challenge 5), and a lock service built on
// Raft, with fencing tokens taken from Raft's log.
package consensus

import (
	"context"
	"encoding/json"
	"fmt"
	"sync/atomic"
	"time"

	maelstrom "github.com/jepsen-io/maelstrom/demo/go"
)

// counterKey is the one key in seq-kv that holds the counter's total.
const counterKey = "counter"

// Counter is a grow-only counter for challenge 4. Its total lives in Maelstrom's seq-kv service,
// which every node shares, so a node keeps no state of its own and any node can answer a read.
type Counter struct {
	n     *maelstrom.Node
	kv    *maelstrom.KV
	start int64        // when this node started, to tell its sync values from an earlier run's
	sync  atomic.Int64 // how many sync values this node has written
}

// NewCounter registers the add and read handlers on n.
func NewCounter(n *maelstrom.Node) *Counter {
	c := &Counter{n: n, kv: maelstrom.NewSeqKV(n), start: time.Now().UnixNano()}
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
	// The compare-and-set succeeds only if nobody changed the total since this node read it.
	for {
		ctx, cancel := context.WithTimeout(context.Background(), time.Second)
		v, err := c.kv.ReadInt(ctx, counterKey)
		if err != nil && maelstrom.ErrorCode(err) != maelstrom.KeyDoesNotExist {
			cancel()
			return err
		}
		err = c.kv.CompareAndSwap(ctx, counterKey, v, v+body.Delta, true)
		cancel()
		if err == nil {
			return c.n.Reply(msg, map[string]any{"type": "add_ok"})
		}
		if maelstrom.ErrorCode(err) != maelstrom.PreconditionFailed {
			return err
		}
	}
}

func (c *Counter) read(msg maelstrom.Message) error {
	ctx, cancel := context.WithTimeout(context.Background(), time.Second)
	defer cancel()
	// seq-kv may answer a read from a past state. A write that changes the store runs on its newest
	// state, and moves this node there, so the read after it sees every add finished before it. The
	// value must differ from the key's last one. It's a string: Maelstrom's Go library sends numbers as
	// float64, so integers above 2^53, such as time.Now().UnixNano(), lose their last digits.
	if err := c.kv.Write(ctx, "sync/"+c.n.ID(), fmt.Sprintf("%d-%d", c.start, c.sync.Add(1))); err != nil {
		return err
	}
	v, err := c.kv.ReadInt(ctx, counterKey)
	if err != nil && maelstrom.ErrorCode(err) != maelstrom.KeyDoesNotExist {
		return err
	}
	return c.n.Reply(msg, map[string]any{"type": "read_ok", "value": v})
}
