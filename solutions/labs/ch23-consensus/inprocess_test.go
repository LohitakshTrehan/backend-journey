package consensus

import (
	"encoding/json"
	"fmt"
	"io"
	"log"
	"maps"
	"os"
	"reflect"
	"strings"
	"sync"
	"testing"
	"time"

	maelstrom "github.com/jepsen-io/maelstrom/demo/go"
)

// These tests run your nodes inside the test program, without Maelstrom, against a store the test
// plays. So -race sees your handlers, and the store can do its worst on every run, instead of sometimes.

// kvStore plays Maelstrom's seq-kv or lin-kv, as maelstrom/service.clj does, with one difference: where
// seq-kv picks one of the states a node may still see at random, kvStore always picks the oldest.
type kvStore struct {
	name string // "seq-kv" or "lin-kv"

	mu     sync.Mutex
	states []map[string]any // every state so far, oldest first
	seen   map[string]int   // for each node, the state it last saw

	// holdWrite, if not nil, is called with each write before it runs, and may block.
	holdWrite func(key string, value any)
	// loseReply, if not nil, is called with each change the store made, and says whether to lose its reply.
	loseReply func(src string) bool
}

type kvRequest struct {
	Type   string `json:"type"`
	MsgID  int    `json:"msg_id"`
	Key    string `json:"key"`
	Value  any    `json:"value"`
	From   any    `json:"from"`
	To     any    `json:"to"`
	Create bool   `json:"create_if_not_exists"`
}

// run applies q to one state, and returns the state after it (the same map if nothing changed) and the reply.
func (q kvRequest) run(state map[string]any) (map[string]any, map[string]any) {
	set := func(v any) map[string]any {
		next := maps.Clone(state)
		next[q.Key] = v
		return next
	}
	cur, ok := state[q.Key]
	missing := map[string]any{"type": "error", "code": maelstrom.KeyDoesNotExist, "text": "key does not exist"}
	switch q.Type {
	case "read":
		if !ok {
			return state, missing
		}
		return state, map[string]any{"type": "read_ok", "value": cur}
	case "write":
		return set(q.Value), map[string]any{"type": "write_ok"}
	case "cas":
		if !ok && !q.Create {
			return state, missing
		}
		if ok && !reflect.DeepEqual(cur, q.From) {
			return state, map[string]any{"type": "error", "code": maelstrom.PreconditionFailed, "text": fmt.Sprintf("current value %v is not %v", cur, q.From)}
		}
		return set(q.To), map[string]any{"type": "cas_ok"}
	}
	return state, map[string]any{"type": "error", "code": maelstrom.NotSupported, "text": q.Type}
}

func (s *kvStore) handle(src string, q kvRequest) map[string]any {
	if q.Type == "write" && s.holdWrite != nil {
		s.holdWrite(q.Key, q.Value)
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	newest := len(s.states) - 1
	at := newest
	if s.name == maelstrom.SeqKV { // the oldest of the last 32 states that src hasn't moved past
		at = max(s.seen[src], newest-31)
	}
	after, reply := q.run(s.states[at])
	if reflect.DeepEqual(after, s.states[at]) {
		s.seen[src] = at
		return reply
	}
	after, reply = q.run(s.states[newest]) // a change runs on the newest state, and moves src there
	s.states = append(s.states, after)
	s.seen[src] = newest + 1
	if s.loseReply != nil && reply["type"] == "cas_ok" && s.loseReply(src) {
		return nil
	}
	return reply
}

// testNet joins nodes that run inside the test to a kvStore, and lets the test call them as a client.
type testNet struct {
	t     *testing.T
	store *kvStore
	in    map[string]chan []byte

	mu      sync.Mutex
	nextID  int
	waiting map[int]chan json.RawMessage
}

type netWriter struct {
	net *testNet
	buf []byte
}

// Write gets one node's output, whole lines or parts of them; the library never calls it twice at once.
func (w *netWriter) Write(p []byte) (int, error) {
	w.buf = append(w.buf, p...)
	for {
		line, rest, ok := strings.Cut(string(w.buf), "\n")
		if !ok {
			return len(p), nil
		}
		w.buf = []byte(rest)
		var m maelstrom.Message
		if err := json.Unmarshal([]byte(line), &m); err != nil {
			w.net.t.Errorf("a node wrote a line that isn't a message: %s", line)
			continue
		}
		go w.net.route(m)
	}
}

func (net *testNet) route(m maelstrom.Message) {
	switch {
	case m.Dest == net.store.name:
		var q kvRequest
		if err := json.Unmarshal(m.Body, &q); err != nil {
			net.t.Errorf("a request to %s isn't JSON: %s", m.Dest, m.Body)
			return
		}
		reply := net.store.handle(m.Src, q)
		if reply == nil {
			return // lost
		}
		reply["in_reply_to"] = q.MsgID
		net.deliver(m.Dest, m.Src, reply)
	case m.Dest == "client":
		var b maelstrom.MessageBody
		json.Unmarshal(m.Body, &b)
		net.mu.Lock()
		ch := net.waiting[b.InReplyTo]
		delete(net.waiting, b.InReplyTo)
		net.mu.Unlock()
		if ch != nil {
			ch <- m.Body
		}
	case net.in[m.Dest] != nil:
		net.in[m.Dest] <- append(mustJSON(m), '\n')
	default:
		net.t.Errorf("%s sent a message to %q. This step's nodes share one store, %s", m.Src, m.Dest, net.store.name)
	}
}

func mustJSON(v any) []byte {
	b, err := json.Marshal(v)
	if err != nil {
		panic(err)
	}
	return b
}

func (net *testNet) deliver(src, dest string, body map[string]any) {
	net.in[dest] <- append(mustJSON(maelstrom.Message{Src: src, Dest: dest, Body: mustJSON(body)}), '\n')
}

// newTestNet starts nodes n0 to n<count-1>, each set up by register, sharing one store.
func newTestNet(t *testing.T, store string, count int, register func(*maelstrom.Node)) *testNet {
	log.SetOutput(io.Discard) // the library logs every message
	net := &testNet{t: t, in: map[string]chan []byte{}, waiting: map[int]chan json.RawMessage{},
		store: &kvStore{name: store, states: []map[string]any{{}}, seen: map[string]int{}}}
	var ids []string
	for i := range count {
		ids = append(ids, fmt.Sprintf("n%d", i))
		net.in[ids[i]] = make(chan []byte, 10_000)
	}
	for _, id := range ids {
		n := maelstrom.NewNode()
		r, w := io.Pipe()
		n.Stdin, n.Stdout = r, &netWriter{net: net}
		register(n)
		done := make(chan struct{})
		go func() {
			for {
				select {
				case line := <-net.in[id]:
					w.Write(line)
				case <-done:
					w.Close()
					return
				}
			}
		}()
		go n.Run()
		t.Cleanup(func() { close(done) })
	}
	t.Cleanup(func() { log.SetOutput(os.Stderr) })
	for _, id := range ids {
		net.call(id, map[string]any{"type": "init", "node_id": id, "node_ids": ids})
	}
	return net
}

// send sends a client's request to a node, and returns a channel that gets the reply.
func (net *testNet) send(node string, body map[string]any) <-chan json.RawMessage {
	ch := make(chan json.RawMessage, 1)
	net.mu.Lock()
	net.nextID++
	body["msg_id"] = net.nextID
	net.waiting[net.nextID] = ch
	net.mu.Unlock()
	net.deliver("client", node, body)
	return ch
}

// call sends a client's request to a node and returns the reply, which must be a "<type>_ok".
func (net *testNet) call(node string, body map[string]any) json.RawMessage {
	net.t.Helper()
	select {
	case r := <-net.send(node, body):
		var b maelstrom.MessageBody
		if err := json.Unmarshal(r, &b); err != nil || b.Type != fmt.Sprint(body["type"])+"_ok" {
			net.t.Fatalf("%s answered %v with %s, want a %s_ok", node, body, r, body["type"])
		}
		return r
	case <-time.After(5 * time.Second):
		net.t.Fatalf("%s didn't answer %v within 5 s", node, body)
		return nil
	}
}

// TestCounterInProcess runs three counter nodes on a seq-kv that always answers from the oldest state
// the node may still see. A read must return every add that finished before it.
func TestCounterInProcess(t *testing.T) {
	watchdog(t, time.Minute)
	net := newTestNet(t, maelstrom.SeqKV, 3, func(n *maelstrom.Node) { NewCounter(n) })
	// n1 reads first after n0's add, having seen n0's first read: a value it writes to catch up must be
	// one the key never held, whichever node wrote it.
	net.total("n0")
	net.call("n1", map[string]any{"type": "add", "delta": 1})
	net.call("n0", map[string]any{"type": "add", "delta": 1})
	total := 2
	got := net.total("n1")
	net.store.mu.Lock()
	asked := len(net.store.seen) > 0
	net.store.mu.Unlock()
	if !asked {
		t.Fatalf("n1 read %d after adds of %d had finished, and no node ever asked seq-kv. Keep the total there: every node shares it", got, total)
	}
	if got != total {
		t.Fatalf("n1 read %d after adds of %d had finished. seq-kv may answer a read from an old state: see the Lab section's Hint 1", got, total)
	}
	for round := 1; round <= 20; round++ {
		var replies []<-chan json.RawMessage
		for i := range 3 {
			replies = append(replies, net.send(fmt.Sprintf("n%d", i), map[string]any{"type": "add", "delta": round}))
			total += round
		}
		for i, ch := range replies {
			select {
			case r := <-ch:
				if !strings.Contains(string(r), `"add_ok"`) {
					t.Fatalf("n%d answered an add with %s, want an add_ok. If another node changed the total first, read it again and retry", i, r)
				}
			case <-time.After(5 * time.Second):
				t.Fatalf("n%d didn't answer an add within 5 s", i)
			}
		}
		// Each node reads just after another node's add, one to three times, so they fall out of step.
		for i := range 3 {
			net.call(fmt.Sprintf("n%d", (i+1)%3), map[string]any{"type": "add", "delta": 1})
			total++
			for range 1 + (round+i)%3 {
				if got := net.total(fmt.Sprintf("n%d", i)); got != total {
					t.Fatalf("round %d: n%d read %d after adds of %d had finished. seq-kv may answer a read from an old state: see the Lab section's Hint 1", round, i, got, total)
				}
			}
		}
	}

	// n0's next change reaches seq-kv, but the reply is lost, so n0 can't know whether it counted.
	lost := false
	net.store.mu.Lock()
	net.store.loseReply = func(src string) bool {
		if src != "n0" || lost {
			return false
		}
		lost = true
		return true
	}
	net.store.mu.Unlock()
	select {
	case r := <-net.send("n0", map[string]any{"type": "add", "delta": 1000}):
		if strings.Contains(string(r), `"add_ok"`) {
			t.Errorf("n0 answered %s to an add whose compare-and-set got no reply. It may or may not have counted, so return the error: a retry can add twice", r)
		}
	case <-time.After(10 * time.Second):
		t.Fatal("n0 never answered an add whose compare-and-set got no reply. Give every call to seq-kv a context with a timeout")
	}
	if got := net.total("n1"); got != total+1000 {
		t.Fatalf("n1 read %d after an add of 1000 to %d whose reply was lost, want %d: count it once", got, total, total+1000)
	}
}

// total asks one node for the counter's value.
func (net *testNet) total(node string) int {
	net.t.Helper()
	var got struct {
		Value int `json:"value"`
	}
	json.Unmarshal(net.call(node, map[string]any{"type": "read"}), &got)
	return got.Value
}

// poll returns the offsets and messages node has for log key from an offset on.
func (net *testNet) poll(node, key string, from int) [][2]int {
	net.t.Helper()
	var got struct {
		Msgs map[string][][2]int `json:"msgs"`
	}
	r := net.call(node, map[string]any{"type": "poll", "offsets": map[string]int{key: from}})
	if err := json.Unmarshal(r, &got); err != nil {
		net.t.Fatalf("%s's poll_ok: %v: %s", node, err, r)
	}
	return got.Msgs[key]
}

// TestKafkaInProcess runs two log nodes on a lin-kv that can hold one message's write back, to check
// the rules Maelstrom's checker rarely or never sees broken.
func TestKafkaInProcess(t *testing.T) {
	watchdog(t, time.Minute)
	net := newTestNet(t, maelstrom.LinKV, 2, func(n *maelstrom.Node) { NewKafka(n) })
	held, release := make(chan struct{}), make(chan struct{})
	var once sync.Once
	net.store.holdWrite = func(key string, value any) {
		if value == float64(100) { // the first message
			once.Do(func() { close(held) })
			<-release
		}
	}
	first := net.send("n0", map[string]any{"type": "send", "key": "k", "msg": 100})
	select {
	case <-held:
	case <-time.After(3 * time.Second):
		t.Fatal("n0 got a send, and never wrote its message to lin-kv with a write")
	}
	// n0 took an offset for 100, and lin-kv hasn't stored it yet. n1's message gets the next offset.
	net.call("n1", map[string]any{"type": "send", "key": "k", "msg": 101})
	for _, node := range []string{"n0", "n1"} {
		if got := net.poll(node, "k", 0); len(got) > 0 {
			t.Fatalf("%s's poll returned %v while offset 0 had no message yet. Stop at the first missing offset: a client that sees offset 1 never goes back for 0", node, got)
		}
	}
	select {
	case r := <-first:
		t.Fatalf("n0 answered a send with %s before lin-kv had stored the message: a crash then would lose a message the client thinks is safe", r)
	default:
	}
	close(release)
	select {
	case <-first:
	case <-time.After(3 * time.Second):
		t.Fatal("n0 didn't answer a send within 3 s")
	}
	for i := 102; i < 130; i++ {
		net.call(fmt.Sprintf("n%d", i%2), map[string]any{"type": "send", "key": "k", "msg": i})
	}
	// Both nodes get ten sends at once, to a log whose name begins like the other's.
	var sends []<-chan json.RawMessage
	for i := range 20 {
		sends = append(sends, net.send(fmt.Sprintf("n%d", i%2), map[string]any{"type": "send", "key": "k1", "msg": i}))
	}
	offsets := map[int]int{} // by offset, the message
	for i, ch := range sends {
		select {
		case r := <-ch:
			var got struct {
				Type   string `json:"type"`
				Offset int    `json:"offset"`
			}
			json.Unmarshal(r, &got)
			if other, taken := offsets[got.Offset]; got.Type != "send_ok" || taken {
				t.Fatalf("n%d answered a send, one of 20 at once, with %s (offset %d already held message %d: %v). If another send took the offset first, read next/k1 again and retry", i%2, r, got.Offset, other, taken)
			}
			offsets[got.Offset] = i
		case <-time.After(5 * time.Second):
			t.Fatalf("n%d didn't answer a send within 5 s", i%2)
		}
	}
	for _, m := range net.poll("n0", "k1", 0) {
		if offsets[m[0]] != m[1] {
			t.Fatalf("offset %d of k1 holds message %d, and its send_ok was for message %d", m[0], m[1], offsets[m[0]])
		}
	}
	for _, node := range []string{"n0", "n1"} {
		next := 0
		for next < 30 {
			got := net.poll(node, "k", next)
			if len(got) == 0 {
				t.Fatalf("%s's poll from offset %d returned nothing; the log has offsets 0 to 29", node, next)
			}
			for _, m := range got {
				if m != [2]int{next, 100 + next} {
					t.Fatalf("%s's poll returned %v where offset %d, with message %d, comes next", node, m, next, 100+next)
				}
				next++
			}
		}
	}

	net.call("n0", map[string]any{"type": "commit_offsets", "offsets": map[string]int{"k": 7, "k1": 2}})
	net.call("n1", map[string]any{"type": "commit_offsets", "offsets": map[string]int{"k": 4}}) // an older commit, late
	for _, node := range []string{"n0", "n1"} {
		var got struct {
			Offsets map[string]int `json:"offsets"`
		}
		json.Unmarshal(net.call(node, map[string]any{"type": "list_committed_offsets", "keys": []string{"k", "k1", "empty"}}), &got)
		if want := map[string]int{"k": 7, "k1": 2}; !maps.Equal(got.Offsets, want) {
			t.Fatalf("%s lists committed offsets %v, want %v: 7 was committed in k, then 4, late, 2 in k1, and nothing in \"empty\"", node, got.Offsets, want)
		}
	}
}
