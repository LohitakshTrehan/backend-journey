// Package partitioning splits keys across nodes four ways: hash mod N, a consistent-hash ring with
// virtual nodes, a fixed number of slots, and key ranges that split as they grow. Cluster uses a
// Partitioner to spread notes across Postgres databases, and finds notes by tag through a local or a
// global index.
package partitioning

import (
	"hash/fnv"
	"slices"
)

// A Partitioner decides which node owns a key. ModN, *Ring and *Slots are Partitioners.
type Partitioner interface {
	Owner(key string) string
}

// Hash turns a key into a 64-bit number. FNV-1a alone leaves similar keys, such as "a#1" and "a#2",
// with similar numbers, so mix scrambles its bits: every input bit then affects every output bit.
func Hash(key string) uint64 {
	h := fnv.New64a()
	h.Write([]byte(key))
	return mix(h.Sum64())
}

// mix is the 64-bit finalizer of MurmurHash3.
func mix(x uint64) uint64 {
	x ^= x >> 33
	x *= 0xff51afd7ed558ccd
	x ^= x >> 33
	x *= 0xc4ceb9fe1a85ec53
	x ^= x >> 33
	return x
}

// ModN owns keys by hash mod N: node i holds every key whose Hash(key) % N is i.
type ModN []string

// Owner returns the node that owns key, or "" if there are no nodes.
func (m ModN) Owner(key string) string {
	if len(m) == 0 {
		return ""
	}
	return m[Hash(key)%uint64(len(m))]
}

// Load counts how many of keys each node owns.
func Load(keys []string, p Partitioner) map[string]int {
	load := map[string]int{}
	for _, k := range keys {
		load[p.Owner(k)]++
	}
	return load
}

// Skew is the busiest node's share of the load divided by the average share, so 1.0 is perfectly even
// and 2.0 means one node does twice its share. nodes is how many nodes there are, so a node that owns
// nothing still counts.
func Skew(load map[string]int, nodes int) float64 {
	total, busiest := 0, 0
	for _, n := range load {
		total += n
		busiest = max(busiest, n)
	}
	if total == 0 || nodes == 0 {
		return 0
	}
	return float64(busiest) / (float64(total) / float64(nodes))
}

// sortedKeys returns a set's members, sorted.
func sortedKeys(set map[string]bool) []string {
	out := make([]string, 0, len(set))
	for k := range set {
		out = append(out, k)
	}
	slices.Sort(out)
	return out
}
