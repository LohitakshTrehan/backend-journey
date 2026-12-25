package faults

import (
	"fmt"
	"strings"
	"sync"
	"testing"
	"time"
)

// TestUniqueIDs runs Gossip Glomers challenge 2: three nodes hand out IDs, a thousand requests a
// second, while Maelstrom cuts the network between them, and every request must succeed.
func TestUniqueIDs(t *testing.T) {
	r := runMaelstrom(t, t.Name(), "unique-ids", 30*time.Second,
		"-w", "unique-ids", "--rate", "1000", "--node-count", "3", "--availability", "total", "--nemesis", "partition")
	if dup := r.num(":workload", ":duplicated-count"); dup != 0 {
		t.Errorf("%v IDs were handed out more than once, such as %s", dup, brief(r.get(":workload", ":duplicated")))
	}
	if ok := r.num(":availability", ":ok-fraction"); ok != 1 {
		t.Errorf("only %v of the generate requests succeeded; every one must, even while the network is cut", ok)
	}
	if !r.valid() {
		t.Fatalf("Maelstrom found the run invalid. %s", r.where())
	}
}

// TestBroadcastPartitions runs challenge 3c: five nodes, ten operations a second, while Maelstrom cuts
// the network between them. Every broadcast value must reach every node once the network heals.
func TestBroadcastPartitions(t *testing.T) {
	r := runMaelstrom(t, t.Name(), "broadcast", 20*time.Second,
		"-w", "broadcast", "--node-count", "5", "--rate", "10", "--nemesis", "partition")
	if lost := r.num(":workload", ":lost-count"); lost != 0 {
		t.Errorf("%v values never reached every node, such as %s", lost, brief(r.get(":workload", ":lost")))
	}
	if !r.valid() {
		t.Fatalf("Maelstrom found the run invalid. %s", r.where())
	}
	checkReads(t, r)
}

// The efficiency challenges, 3d and 3e, check the same run: 25 nodes, 100 operations a second, and
// 100 ms for every message to cross the network. Both tests share it, so it runs once.
var (
	efficientOnce sync.Once
	efficient     results
)

func efficientRun(t *testing.T) results {
	t.Helper()
	efficientOnce.Do(func() {
		efficient = runMaelstrom(t, "efficient", "broadcast", 20*time.Second,
			"-w", "broadcast", "--node-count", "25", "--rate", "100", "--latency", "100")
	})
	if efficient.tree == nil {
		t.Fatal("the shared 25-node run failed in an earlier test")
	}
	return efficient
}

// checkEfficiency fails the test unless the run is valid and within a message and latency budget.
func checkEfficiency(t *testing.T, r results, msgsPerOp float64, median, worst time.Duration) {
	t.Helper()
	if !r.valid() {
		t.Fatalf("Maelstrom found the 25-node run invalid (lost values: %s). %s", brief(r.get(":workload", ":lost")), r.where())
	}
	checkReads(t, r)
	got := r.num(":net", ":servers", ":msgs-per-op")
	p50 := time.Duration(r.num(":workload", ":stable-latencies", "0.5")) * time.Millisecond
	p100 := time.Duration(r.num(":workload", ":stable-latencies", "1")) * time.Millisecond
	t.Logf("messages between nodes per operation: %.1f; stable latency: median %v, max %v", got, p50, p100)
	if p50 < 0 || p100 < 0 {
		t.Fatalf("results.edn has no stable latencies: did any broadcast succeed? %s", r.where())
	}
	var problems []string
	if got < 0 || got >= msgsPerOp {
		problems = append(problems, fmt.Sprintf("%.1f messages between nodes per operation, want under %v", got, msgsPerOp))
	}
	if p50 >= median {
		problems = append(problems, fmt.Sprintf("median latency %v, want under %v", p50, median))
	}
	if p100 >= worst {
		problems = append(problems, fmt.Sprintf("maximum latency %v, want under %v", p100, worst))
	}
	if len(problems) > 0 {
		t.Fatalf("%s. %s", strings.Join(problems, "; "), r.where())
	}
}

// TestBroadcastEfficient is challenge 3d: under 30 messages per operation, a median latency under
// 400 ms and a maximum under 600 ms.
func TestBroadcastEfficient(t *testing.T) {
	checkEfficiency(t, efficientRun(t), 30, 400*time.Millisecond, 600*time.Millisecond)
}

// TestBroadcastFewerMessages is challenge 3e: under 20 messages per operation, trading latency for
// it: a median under 1 s and a maximum under 2 s.
func TestBroadcastFewerMessages(t *testing.T) {
	checkEfficiency(t, efficientRun(t), 20, time.Second, 2*time.Second)
}
