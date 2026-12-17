package consensus

import (
	"context"
	"encoding/json"
	"fmt"
	"time"

	maelstrom "github.com/jepsen-io/maelstrom/demo/go"
)

// pollLimit is the most messages a poll returns for one log. A client polls again for more.
const pollLimit = 20

// Kafka is a Kafka-style log for challenge 5b. Every node shares Maelstrom's lin-kv service, which is
// linearizable, so the nodes keep no state of their own and agree through it:
//
//	next/<key>         the next offset to hand out in the log <key>
//	msg/<key>/<offset> the message at that offset
//	commit/<key>       the highest offset a client committed in that log
type Kafka struct {
	n  *maelstrom.Node
	kv *maelstrom.KV
}

// NewKafka registers the send, poll, commit_offsets and list_committed_offsets handlers on n.
func NewKafka(n *maelstrom.Node) *Kafka {
	k := &Kafka{n: n, kv: maelstrom.NewLinKV(n)}
	n.Handle("send", k.send)
	n.Handle("poll", k.poll)
	n.Handle("commit_offsets", k.commitOffsets)
	n.Handle("list_committed_offsets", k.listCommittedOffsets)
	return k
}

func timeout() (context.Context, context.CancelFunc) {
	return context.WithTimeout(context.Background(), time.Second)
}

// readInt reads an int from lin-kv, with ok false if the key doesn't exist.
func (k *Kafka) readInt(key string) (v int, ok bool, err error) {
	ctx, cancel := timeout()
	defer cancel()
	v, err = k.kv.ReadInt(ctx, key)
	if maelstrom.ErrorCode(err) == maelstrom.KeyDoesNotExist {
		return 0, false, nil
	}
	return v, err == nil, err
}

// casLoop sets key to next(current), where current is 0 for a missing key, retrying until no other
// node changed the key in between. It returns the value it replaced.
func (k *Kafka) casLoop(key string, next func(current int) int) (int, error) {
	for {
		cur, _, err := k.readInt(key)
		if err != nil {
			return 0, err
		}
		ctx, cancel := timeout()
		err = k.kv.CompareAndSwap(ctx, key, cur, next(cur), true)
		cancel()
		if err == nil {
			return cur, nil
		}
		if maelstrom.ErrorCode(err) != maelstrom.PreconditionFailed {
			return 0, err
		}
	}
}

func (k *Kafka) send(msg maelstrom.Message) error {
	var body struct {
		Key string `json:"key"`
		Msg int    `json:"msg"`
	}
	if err := json.Unmarshal(msg.Body, &body); err != nil {
		return err
	}
	// The compare-and-set on next/<key> succeeds for one node at a time, so no two sends get the same
	// offset, and a send that starts after another finished gets a higher one.
	offset, err := k.casLoop("next/"+body.Key, func(cur int) int { return cur + 1 })
	if err != nil {
		return err
	}
	ctx, cancel := timeout()
	defer cancel()
	if err := k.kv.Write(ctx, fmt.Sprintf("msg/%s/%d", body.Key, offset), body.Msg); err != nil {
		return err
	}
	return k.n.Reply(msg, map[string]any{"type": "send_ok", "offset": offset})
}

func (k *Kafka) poll(msg maelstrom.Message) error {
	var body struct {
		Offsets map[string]int `json:"offsets"`
	}
	if err := json.Unmarshal(msg.Body, &body); err != nil {
		return err
	}
	out := map[string][][2]int{}
	for key, from := range body.Offsets {
		msgs := [][2]int{}
		// Stop at the first missing offset: a send may hold it and not have written its message yet,
		// and skipping it would show a client a later message before an earlier one.
		for o := from; len(msgs) < pollLimit; o++ {
			v, ok, err := k.readInt(fmt.Sprintf("msg/%s/%d", key, o))
			if err != nil {
				return err
			}
			if !ok {
				break
			}
			msgs = append(msgs, [2]int{o, v})
		}
		out[key] = msgs
	}
	return k.n.Reply(msg, map[string]any{"type": "poll_ok", "msgs": out})
}

func (k *Kafka) commitOffsets(msg maelstrom.Message) error {
	var body struct {
		Offsets map[string]int `json:"offsets"`
	}
	if err := json.Unmarshal(msg.Body, &body); err != nil {
		return err
	}
	for key, offset := range body.Offsets {
		// A committed offset only moves forward, even if an older commit arrives late.
		if _, err := k.casLoop("commit/"+key, func(cur int) int { return max(cur, offset) }); err != nil {
			return err
		}
	}
	return k.n.Reply(msg, map[string]any{"type": "commit_offsets_ok"})
}

func (k *Kafka) listCommittedOffsets(msg maelstrom.Message) error {
	var body struct {
		Keys []string `json:"keys"`
	}
	if err := json.Unmarshal(msg.Body, &body); err != nil {
		return err
	}
	out := map[string]int{}
	for _, key := range body.Keys {
		v, ok, err := k.readInt("commit/" + key)
		if err != nil {
			return err
		}
		if ok {
			out[key] = v
		}
	}
	return k.n.Reply(msg, map[string]any{"type": "list_committed_offsets_ok", "offsets": out})
}
