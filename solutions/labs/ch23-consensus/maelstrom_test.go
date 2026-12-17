package consensus

import (
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

// TestCounter runs Gossip Glomers challenge 4: three nodes add to one counter, a hundred operations a
// second, while Maelstrom cuts the network between them. Once the network heals, each node's last read
// must return the total of every add.
func TestCounter(t *testing.T) {
	r := runMaelstrom(t, t.Name(), "counter", 20*time.Second,
		"-w", "g-counter", "--node-count", "3", "--rate", "100", "--nemesis", "partition")
	if !r.valid() {
		t.Fatalf("Maelstrom found the run invalid: the nodes' last reads were %s, and the total of the adds was %s. %s",
			brief(r.get(":workload", ":final-reads")), brief(r.get(":workload", ":acceptable")), r.where())
	}
	// The library logs every message a node sends. The point of this step is to work with seq-kv.
	logs, _ := filepath.Glob(filepath.Join(r.dir, "store", "latest", "node-logs", "*.log"))
	usedSeq := false
	for _, f := range logs {
		b, err := os.ReadFile(f)
		if err != nil {
			t.Fatal(err)
		}
		if strings.Contains(string(b), `"dest":"lin-kv"`) {
			t.Fatalf("%s sent messages to lin-kv. This step is about seq-kv, which is only sequentially consistent: keep the total there", filepath.Base(f))
		}
		usedSeq = usedSeq || strings.Contains(string(b), `"dest":"seq-kv"`)
	}
	if !usedSeq {
		t.Fatalf("no node sent a message to seq-kv. Keep the total in seq-kv, which every node shares. %s", r.where())
	}
}

// TestKafka runs challenge 5b: two nodes serve one Kafka-style log, with four clients sending,
// polling and committing a thousand operations a second. Offsets must be unique and grow in each log,
// and no client may see a message without the ones before it.
func TestKafka(t *testing.T) {
	r := runMaelstrom(t, t.Name(), "kafka", 20*time.Second,
		"-w", "kafka", "--node-count", "2", "--concurrency", "2n", "--rate", "1000")
	if !r.valid() {
		// :bad-error-types lists the anomalies the checker found, such as :lost-write or
		// :inconsistent-offsets (two messages at one offset); each has a count and examples.
		var bad []string
		types, _ := r.get(":workload", ":bad-error-types").([]any)
		for _, typ := range types {
			k := fmt.Sprint(typ)
			if n := r.num(":workload", k, ":count"); n >= 0 {
				k = fmt.Sprintf("%s (%v of them)", k, n)
			}
			bad = append(bad, k)
		}
		t.Fatalf("Maelstrom found the run invalid, with these anomalies: %s. Each has examples under :workload in results.edn. %s", strings.Join(bad, ", "), r.where())
	}
}
