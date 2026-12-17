package consensus

import (
	"encoding/json"
	"sync"

	maelstrom "github.com/jepsen-io/maelstrom/demo/go"
)

// pollLimit is the most messages a poll returns for one log. A client polls again for more.
const pollLimit = 20

// Kafka is a Kafka-style log for challenge 5.
//
// This starter solves challenge 5a, on one node: it keeps each log in memory. With two nodes, each
// keeps its own logs, so both hand out the same offsets, and a client that sends to one node and polls
// the other misses messages.
//
// TODO, for 5b: keep the logs in Maelstrom's lin-kv service, which both nodes share and which is
// linearizable, and keep nothing in the node. Make kv a maelstrom.NewLinKV(n). For each log <key>,
// use three kinds of key: next/<key> holds the next offset to hand out, msg/<key>/<offset> holds one
// message, and commit/<key> holds the committed offset.
//  1. send: take the next offset with a compare-and-set loop on next/<key>, as in the counter. Then
//     write the message under its offset, and reply with the offset.
//  2. poll: for each log, read messages from the requested offset on, at most pollLimit of them. Stop
//     at the first offset with no message: a send may hold that offset and not have written it yet,
//     and skipping it would show the client a later message before an earlier one.
//  3. commit_offsets: move each commit/<key> forward with a compare-and-set loop, never back, since
//     an older commit can arrive late. list_committed_offsets reads them, and leaves out logs with
//     none.
type Kafka struct {
	n  *maelstrom.Node
	kv *maelstrom.KV

	mu        sync.Mutex
	logs      map[string][]int // a log's messages, by offset
	committed map[string]int
}

// NewKafka registers the send, poll, commit_offsets and list_committed_offsets handlers on n.
func NewKafka(n *maelstrom.Node) *Kafka {
	k := &Kafka{n: n, logs: map[string][]int{}, committed: map[string]int{}}
	n.Handle("send", k.send)
	n.Handle("poll", k.poll)
	n.Handle("commit_offsets", k.commitOffsets)
	n.Handle("list_committed_offsets", k.listCommittedOffsets)
	return k
}

func (k *Kafka) send(msg maelstrom.Message) error {
	var body struct {
		Key string `json:"key"`
		Msg int    `json:"msg"`
	}
	if err := json.Unmarshal(msg.Body, &body); err != nil {
		return err
	}
	k.mu.Lock()
	offset := len(k.logs[body.Key])
	k.logs[body.Key] = append(k.logs[body.Key], body.Msg)
	k.mu.Unlock()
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
	k.mu.Lock()
	for key, from := range body.Offsets {
		msgs := [][2]int{}
		log := k.logs[key]
		for o := max(from, 0); o < len(log) && len(msgs) < pollLimit; o++ {
			msgs = append(msgs, [2]int{o, log[o]})
		}
		out[key] = msgs
	}
	k.mu.Unlock()
	return k.n.Reply(msg, map[string]any{"type": "poll_ok", "msgs": out})
}

func (k *Kafka) commitOffsets(msg maelstrom.Message) error {
	var body struct {
		Offsets map[string]int `json:"offsets"`
	}
	if err := json.Unmarshal(msg.Body, &body); err != nil {
		return err
	}
	k.mu.Lock()
	for key, offset := range body.Offsets {
		k.committed[key] = max(k.committed[key], offset)
	}
	k.mu.Unlock()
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
	k.mu.Lock()
	for _, key := range body.Keys {
		if v, ok := k.committed[key]; ok {
			out[key] = v
		}
	}
	k.mu.Unlock()
	return k.n.Reply(msg, map[string]any{"type": "list_committed_offsets_ok", "offsets": out})
}
