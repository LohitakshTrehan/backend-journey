package partitioning

import (
	"cmp"
	"slices"
	"strconv"
	"strings"
)

// Ring is a consistent-hash ring. Each node sits at vnodes points on a circle of 2^64 positions, and
// a key belongs to the first point at or after Hash(key), going round to the first point if no point
// is after it. Many goroutines may call Owner at once, as long as none calls Add or Remove meanwhile.
type Ring struct {
	vnodes int
	hash   func(string) uint64
	points []point // sorted by hash, then by node
	nodes  map[string]bool
}

// point is one virtual node: a position on the ring and the node that sits there.
type point struct {
	hash uint64
	node string
}

// NewRing returns an empty ring that places each node at vnodes points.
func NewRing(vnodes int) *Ring {
	return newRing(vnodes, Hash)
}

// newRing lets the tests place points with a hash function of their own.
func newRing(vnodes int, hash func(string) uint64) *Ring {
	return &Ring{vnodes: vnodes, hash: hash, nodes: map[string]bool{}}
}

// vnodeLabel names node's i-th virtual node. The ring places it at r.hash(vnodeLabel(node, i)).
func vnodeLabel(node string, i int) string {
	return node + "#" + strconv.Itoa(i)
}

// Nodes returns the ring's nodes, sorted.
func (r *Ring) Nodes() []string {
	return sortedKeys(r.nodes)
}

// Clone returns a copy of the ring, which changes independently of r.
func (r *Ring) Clone() *Ring {
	c := newRing(r.vnodes, r.hash)
	c.points = slices.Clone(r.points)
	for n := range r.nodes {
		c.nodes[n] = true
	}
	return c
}

// Add places node at r.vnodes points: the i-th at r.hash(vnodeLabel(node, i)), for i from 0 to
// r.vnodes-1. Adding a node that's already on the ring changes nothing.
func (r *Ring) Add(node string) {
	if r.nodes[node] {
		return
	}
	r.nodes[node] = true
	for i := range r.vnodes {
		r.points = append(r.points, point{r.hash(vnodeLabel(node, i)), node})
	}
	slices.SortFunc(r.points, func(a, b point) int {
		if c := cmp.Compare(a.hash, b.hash); c != 0 {
			return c
		}
		return strings.Compare(a.node, b.node)
	})
}

// Remove takes node and all its points off the ring. Removing a node that isn't there changes nothing.
func (r *Ring) Remove(node string) {
	if !r.nodes[node] {
		return
	}
	delete(r.nodes, node)
	r.points = slices.DeleteFunc(r.points, func(p point) bool { return p.node == node })
}

// Owner returns the node of the first point at or after r.hash(key), going round to the first point
// when key hashes past the last one. An empty ring returns "".
func (r *Ring) Owner(key string) string {
	if len(r.points) == 0 {
		return ""
	}
	h := r.hash(key)
	i, _ := slices.BinarySearchFunc(r.points, h, func(p point, h uint64) int { return cmp.Compare(p.hash, h) })
	if i == len(r.points) {
		i = 0
	}
	return r.points[i].node
}
