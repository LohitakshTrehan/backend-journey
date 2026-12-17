package partitioning

import (
	"slices"
	"strings"
)

// Ranges partitions keys by range, the way Bigtable and HBase do: each partition holds every key from
// its start up to the next partition's start. It starts as one partition and splits a partition in
// two when it grows past maxKeys. Ranges isn't safe for concurrent use.
type Ranges struct {
	maxKeys int
	parts   []part // sorted by start; parts[0].start is "", which is below every key
}

// part is one partition: the lowest key it may hold, and the keys it holds, sorted.
type part struct {
	start string
	keys  []string
}

// NewRanges returns one partition that covers every key, and splits partitions past maxKeys.
func NewRanges(maxKeys int) *Ranges {
	return &Ranges{maxKeys: maxKeys, parts: []part{{start: ""}}}
}

// Len returns how many partitions there are.
func (r *Ranges) Len() int {
	return len(r.parts)
}

// Start returns the lowest key that partition i may hold.
func (r *Ranges) Start(i int) string {
	return r.parts[i].start
}

// Keys returns the keys partition i holds, sorted.
func (r *Ranges) Keys(i int) []string {
	return slices.Clone(r.parts[i].keys)
}

// Partition returns the index of the partition whose range holds key: the last partition whose start
// is at or before key.
func (r *Ranges) Partition(key string) int {
	i, found := slices.BinarySearchFunc(r.parts, key, func(p part, k string) int { return strings.Compare(p.start, k) })
	if found {
		return i
	}
	return i - 1
}

// Put adds key to its partition, keeping the partition's keys sorted. A key that's already there
// changes nothing. If the partition then holds more than maxKeys keys, Put splits it at its middle
// key, keys[len(keys)/2]: that key becomes the start of a new partition, right after this one, which
// takes it and every key after it.
func (r *Ranges) Put(key string) {
	i := r.Partition(key)
	keys := r.parts[i].keys
	j, found := slices.BinarySearch(keys, key)
	if found {
		return
	}
	keys = slices.Insert(keys, j, key)
	if len(keys) <= r.maxKeys {
		r.parts[i].keys = keys
		return
	}
	mid := len(keys) / 2
	upper := part{start: keys[mid], keys: slices.Clone(keys[mid:])}
	r.parts[i].keys = slices.Clone(keys[:mid])
	r.parts = slices.Insert(r.parts, i+1, upper)
}

// Scan returns, in order, the indexes of the partitions that can hold a key k with lo <= k < hi: the
// only partitions a range query from lo to hi has to ask. An empty range, lo >= hi, asks none.
func (r *Ranges) Scan(lo, hi string) []int {
	if lo >= hi {
		return nil
	}
	var out []int
	for i := r.Partition(lo); i < len(r.parts) && r.parts[i].start < hi; i++ {
		out = append(out, i)
	}
	return out
}
