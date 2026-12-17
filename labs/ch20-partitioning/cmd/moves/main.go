// Command moves compares ways to partition keys: how many keys move when a fifth node joins four, and
// how even the load is afterwards.
//
//	go run ./cmd/moves
//	go run ./cmd/moves -keys 1000000
package main

import (
	"flag"
	"fmt"
	"os"
	"text/tabwriter"

	"partitioning"
)

func main() {
	n := flag.Int("keys", 100000, "how many keys to place")
	flag.Parse()

	keys := make([]string, *n)
	for i := range keys {
		keys[i] = fmt.Sprintf("user-%d", i)
	}
	four := []string{"n0", "n1", "n2", "n3"}

	type row struct {
		name          string
		before, after partitioning.Partitioner
	}
	rows := []row{{"hash mod N", partitioning.ModN(four), partitioning.ModN(append(four, "n4"))}}
	for _, v := range []int{1, 10, 100, 256} {
		before := partitioning.NewRing(v)
		for _, node := range four {
			before.Add(node)
		}
		after := before.Clone()
		after.Add("n4")
		label := fmt.Sprintf("ring, %d virtual nodes each", v)
		if v == 1 {
			label = "ring, 1 virtual node each"
		}
		rows = append(rows, row{label, before, after})
	}
	slots := partitioning.NewSlots(1024, four...)
	after := slots.Clone()
	after.Add("n4")
	rows = append(rows, row{"1,024 slots", slots, after})

	fmt.Printf("%d keys; a fifth node joins four.\n\n", len(keys))
	w := tabwriter.NewWriter(os.Stdout, 0, 0, 3, ' ', 0)
	fmt.Fprintln(w, "Partitioner\tKeys moved\tBusiest node / average, before\tafter")
	for _, r := range rows {
		moved := partitioning.Moved(keys, r.before, r.after)
		fmt.Fprintf(w, "%s\t%.1f%%\t%.2f\t%.2f\n", r.name, 100*moved,
			partitioning.Skew(partitioning.Load(keys, r.before), 4),
			partitioning.Skew(partitioning.Load(keys, r.after), 5))
	}
	w.Flush()
}
