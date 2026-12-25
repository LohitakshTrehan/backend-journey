package faults

import (
	"encoding/json"
	"fmt"
	"io"
	"log"
	"os"
	"strings"
	"sync"
	"testing"
	"time"

	maelstrom "github.com/jepsen-io/maelstrom/demo/go"
)

// faultyNet carries messages between nodes that run inside the test, in 5 ms each. It loses every
// fifth message between nodes, and delivers the others twice.
type faultyNet struct {
	t  *testing.T
	in map[string]chan []byte // what each node will read

	mu     sync.Mutex
	sent   int // messages between nodes so far
	nextID int
	calls  map[int]chan json.RawMessage // a client's requests that wait for a reply
}

type netWriter struct {
	net *faultyNet
	buf string
}

func (w *netWriter) Write(p []byte) (int, error) {
	w.buf += string(p)
	for {
		line, rest, ok := strings.Cut(w.buf, "\n")
		if !ok {
			return len(p), nil
		}
		w.buf = rest
		var m maelstrom.Message
		if err := json.Unmarshal([]byte(line), &m); err != nil {
			w.net.t.Errorf("a node wrote a line that isn't a message: %s", line)
			continue
		}
		w.net.route(m, line)
	}
}

func (net *faultyNet) route(m maelstrom.Message, line string) {
	net.mu.Lock()
	defer net.mu.Unlock()
	if m.Dest == "client" {
		var b maelstrom.MessageBody
		json.Unmarshal(m.Body, &b)
		if ch := net.calls[b.InReplyTo]; ch != nil {
			delete(net.calls, b.InReplyTo)
			ch <- m.Body
		}
		return
	}
	in, ok := net.in[m.Dest]
	if !ok {
		net.t.Errorf("%s sent a message to %q, which isn't a node", m.Src, m.Dest)
		return
	}
	if net.sent++; net.sent%5 == 0 {
		return
	}
	time.AfterFunc(5*time.Millisecond, func() {
		in <- []byte(line + "\n")
		in <- []byte(line + "\n")
	})
}

// request sends a client's request to a node, and returns a channel that gets the reply.
func (net *faultyNet) request(node string, body map[string]any) <-chan json.RawMessage {
	ch := make(chan json.RawMessage, 1)
	net.mu.Lock()
	net.nextID++
	body["msg_id"] = net.nextID
	net.calls[net.nextID] = ch
	net.mu.Unlock()
	b, _ := json.Marshal(body)
	line, _ := json.Marshal(maelstrom.Message{Src: "client", Dest: node, Body: b})
	net.in[node] <- append(line, '\n')
	return ch
}

// call sends a client's request to a node and returns the reply, which must be a "<type>_ok".
func (net *faultyNet) call(node string, body map[string]any) json.RawMessage {
	net.t.Helper()
	select {
	case r := <-net.request(node, body):
		if !strings.Contains(string(r), fmt.Sprintf(`"%s_ok"`, body["type"])) {
			net.t.Fatalf("%s answered a %s with %s", node, body["type"], r)
		}
		return r
	case <-time.After(5 * time.Second):
		net.t.Fatalf("%s didn't answer a %s within 5 s", node, body["type"])
		return nil
	}
}

// TestBroadcastInProcess runs five nodes inside the test, on a network that loses every fifth message
// between them and delivers the others twice. Every value must reach every node, once. Run it with
// -race: under Maelstrom your nodes are other processes, which the race detector can't see.
func TestBroadcastInProcess(t *testing.T) {
	watchdog(t, time.Minute)
	log.SetOutput(io.Discard)
	t.Cleanup(func() { log.SetOutput(os.Stderr) })
	net := &faultyNet{t: t, in: map[string]chan []byte{}, calls: map[int]chan json.RawMessage{}}
	ids := []string{"n0", "n1", "n2", "n3", "n4"}
	for _, id := range ids {
		net.in[id] = make(chan []byte, 100_000)
	}
	for _, id := range ids {
		n := maelstrom.NewNode()
		r, w := io.Pipe()
		n.Stdin, n.Stdout = r, &netWriter{net: net}
		NewBroadcast(n)
		go func() {
			for line := range net.in[id] {
				w.Write(line)
			}
		}()
		go n.Run()
	}
	topology := map[string][]string{"n0": {"n1", "n2"}, "n1": {"n0", "n3"}, "n2": {"n0", "n4"}, "n3": {"n1", "n4"}, "n4": {"n2", "n3"}}
	for _, id := range ids {
		net.call(id, map[string]any{"type": "init", "node_id": id, "node_ids": ids})
	}
	for _, id := range ids {
		net.call(id, map[string]any{"type": "topology", "topology": topology})
	}
	read := func(id string) map[int]bool {
		var got struct {
			Messages []int `json:"messages"`
		}
		json.Unmarshal(net.call(id, map[string]any{"type": "read"}), &got)
		seen := map[int]bool{}
		for _, v := range got.Messages {
			if seen[v] {
				t.Fatalf("a read of %s returned value %d twice. A value can arrive more than once: keep each once", id, v)
			}
			seen[v] = true
		}
		return seen
	}
	const values = 100
	for v := range values {
		// Reads arrive while values do, so -race sees a handler that touches them without the lock.
		for range 10 {
			net.request(ids[(v+1)%5], map[string]any{"type": "read"})
		}
		net.call(ids[v%5], map[string]any{"type": "broadcast", "message": v})
		time.Sleep(3 * time.Millisecond)
	}
	deadline := time.Now().Add(30 * time.Second)
	for _, id := range ids {
		for {
			seen := read(id)
			if len(seen) == values {
				break
			}
			if time.Now().After(deadline) {
				var lost []int
				for v := range values {
					if !seen[v] {
						lost = append(lost, v)
					}
				}
				t.Fatalf("30 s after the last broadcast, %s still misses %d of %d values, such as %d. A message can be lost: send a value again until the neighbor acknowledges that value", id, len(lost), values, lost[0])
			}
			time.Sleep(50 * time.Millisecond)
		}
	}
}
