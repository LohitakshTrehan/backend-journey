package faults

import (
	"encoding/json"
	"fmt"
	"io"
	"log"
	"os"
	"runtime"
	"strings"
	"sync"
	"testing"
	"testing/synctest"
	"time"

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

// TestUniqueIDsInProcess runs three nodes inside the test, without Maelstrom, and feeds each one 2,000
// generate requests from each of two clients, which its handlers answer concurrently. Like Maelstrom's,
// each client numbers its own messages, from 1. Time stands still (testing/synctest), as it seems to
// when two requests land in one tick of the clock: an ID that leans on the time repeats on every run.
// Run it with -race, and the race detector sees your handlers.
func TestUniqueIDsInProcess(t *testing.T) {
	watchdog(t, 30*time.Second)
	log.SetOutput(io.Discard) // the library logs every message
	defer log.SetOutput(os.Stderr)
	// Eight threads at once, even on fewer cores, so an ID made in two steps is caught in between.
	defer runtime.GOMAXPROCS(runtime.GOMAXPROCS(max(8, runtime.NumCPU())))
	const perClient = 2000
	synctest.Test(t, func(t *testing.T) {
		// The bubble's clock starts in 2000 and stands still while handlers run. Move it to a realistic date.
		time.Sleep(time.Until(time.Date(2027, 2, 1, 0, 0, 0, 0, time.UTC)))
		ids := []string{"n0", "n1", "n2"}
		owner := map[string]string{} // for each ID handed out, the node that did
		for _, me := range ids {
			var in strings.Builder
			for i := 1; i <= perClient; i++ {
				for _, c := range []string{"c1", "c2"} {
					fmt.Fprintf(&in, `{"src":%q,"dest":%q,"body":{"type":"generate","msg_id":%d}}`+"\n", c, me, i)
				}
			}
			n := maelstrom.NewNode()
			UniqueIDs(n)
			n.Init(me, ids) // after UniqueIDs, as under Maelstrom: n.ID() is empty until then
			n.Stdin = strings.NewReader(in.String())
			out := &lockedBuffer{}
			n.Stdout = out
			if err := n.Run(); err != nil {
				t.Fatal(err)
			}
			lines := strings.Split(strings.TrimSpace(out.b.String()), "\n")
			if len(lines) != 2*perClient {
				t.Fatalf("%d generate requests got %d replies", 2*perClient, len(lines))
			}
			answered := map[string]bool{}
			for _, line := range lines {
				var reply struct {
					Dest string `json:"dest"`
					Body struct {
						Type      string          `json:"type"`
						ID        json.RawMessage `json:"id"`
						InReplyTo int             `json:"in_reply_to"`
						Text      string          `json:"text"`
					} `json:"body"`
				}
				if err := json.Unmarshal([]byte(line), &reply); err != nil {
					t.Fatalf("a reply isn't JSON: %v: %s", err, line)
				}
				if reply.Body.Type != "generate_ok" || len(reply.Body.ID) == 0 {
					t.Fatalf("a generate request got %q (%s), want generate_ok with an id", reply.Body.Type, reply.Body.Text)
				}
				request := fmt.Sprintf("%s's request %d", reply.Dest, reply.Body.InReplyTo)
				if reply.Body.InReplyTo == 0 || answered[request] {
					t.Fatalf("%s got no reply of its own: answer with n.Reply, which adds in_reply_to: %s", request, line)
				}
				answered[request] = true
				id := string(reply.Body.ID)
				if by, ok := owner[id]; ok {
					hint := ""
					if len(id) > 15 && !strings.HasPrefix(id, `"`) {
						hint = ". Maelstrom's Go library sends numbers as float64, so one above 2^53 loses its last digits: send a string"
					}
					t.Fatalf("%s gave out ID %s, which %s had already given out, among %d requests to each at one moment%s", me, id, by, 2*perClient, hint)
				}
				owner[id] = me
			}
		}
	})
}
