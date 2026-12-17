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

	maelstrom "github.com/jepsen-io/maelstrom/demo/go"
)

// lockedBuffer collects a node's output; its handlers write from many goroutines at once.
type lockedBuffer struct {
	mu sync.Mutex
	b  strings.Builder
}

func (l *lockedBuffer) Write(p []byte) (int, error) {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.b.Write(p)
}

// TestUniqueIDsInProcess runs one node inside the test, without Maelstrom: it feeds 2,000 generate
// requests to its stdin, which its handlers answer concurrently, and checks every reply. Run it with
// -race, and the race detector sees your handlers: under Maelstrom they run in other processes.
func TestUniqueIDsInProcess(t *testing.T) {
	log.SetOutput(io.Discard) // the library logs every message
	defer log.SetOutput(os.Stderr)
	var in strings.Builder
	for i := 1; i <= 2000; i++ {
		fmt.Fprintf(&in, `{"src":"c1","dest":"n0","body":{"type":"generate","msg_id":%d}}`+"\n", i)
	}
	n := maelstrom.NewNode()
	n.Init("n0", []string{"n0", "n1", "n2"})
	n.Stdin = strings.NewReader(in.String())
	out := &lockedBuffer{}
	n.Stdout = out
	UniqueIDs(n)
	if err := n.Run(); err != nil {
		t.Fatal(err)
	}
	lines := strings.Split(strings.TrimSpace(out.b.String()), "\n")
	if len(lines) != 2000 {
		t.Fatalf("2,000 generate requests got %d replies", len(lines))
	}
	seen := map[string]bool{}
	for _, line := range lines {
		var reply struct {
			Body struct {
				Type string `json:"type"`
				ID   any    `json:"id"`
				Text string `json:"text"`
			} `json:"body"`
		}
		if err := json.Unmarshal([]byte(line), &reply); err != nil {
			t.Fatalf("a reply isn't JSON: %v: %s", err, line)
		}
		if reply.Body.Type != "generate_ok" || reply.Body.ID == nil {
			t.Fatalf("a generate request got %q (%s), want generate_ok with an id", reply.Body.Type, reply.Body.Text)
		}
		id := fmt.Sprint(reply.Body.ID)
		if seen[id] {
			t.Fatalf("one node gave out ID %s twice, among 2,000 concurrent requests", id)
		}
		seen[id] = true
	}
}
