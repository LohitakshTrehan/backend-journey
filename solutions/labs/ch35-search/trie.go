package search

import "slices"

// A Suggestion is one completion of a prefix, and its weight: how often it was searched for, or how
// many documents have it.
type Suggestion struct {
	Term   string
	Weight int
}

// Trie suggests completions for a prefix, heaviest first. Each node keeps the k heaviest terms
// below it, so a suggestion costs one walk down the prefix, however many terms share it. Weights
// only grow: Add adds to a term's weight. A Trie isn't safe for concurrent use.
type Trie struct {
	k    int
	root *trieNode
}

type trieNode struct {
	children map[rune]*trieNode
	weight   int          // the weight of the term that ends here, 0 if none does
	top      []Suggestion // the k heaviest terms at or below this node, heaviest first, ties by term
}

// NewTrie returns an empty trie that keeps the k heaviest completions at each node.
func NewTrie(k int) *Trie {
	return &Trie{k: k, root: &trieNode{children: map[rune]*trieNode{}}}
}

// heavier orders suggestions: the higher weight first, then the term in byte order.
func heavier(a, b Suggestion) bool {
	if a.Weight != b.Weight {
		return a.Weight > b.Weight
	}
	return a.Term < b.Term
}

// Add adds weight (more than 0) to term's weight, adding term if it's new, and updates the top
// list of every node on its path: the root, then one node per rune.
func (t *Trie) Add(term string, weight int) {
	if term == "" || weight <= 0 {
		return
	}
	path := []*trieNode{t.root}
	n := t.root
	for _, r := range term {
		child := n.children[r]
		if child == nil {
			child = &trieNode{children: map[rune]*trieNode{}}
			n.children[r] = child
		}
		n = child
		path = append(path, n)
	}
	n.weight += weight
	s := Suggestion{Term: term, Weight: n.weight}
	for _, node := range path {
		node.top = place(node.top, s, t.k)
	}
}

// place puts s into a top list, replacing an older entry for the same term, and keeps the list
// sorted and at most k long. A term only gets heavier, so one that fell off a list can only
// return by an Add on its own path, which calls place again.
func place(top []Suggestion, s Suggestion, k int) []Suggestion {
	top = slices.DeleteFunc(top, func(x Suggestion) bool { return x.Term == s.Term })
	i, _ := slices.BinarySearchFunc(top, s, func(x, target Suggestion) int {
		if heavier(x, target) {
			return -1
		}
		return 1
	})
	top = slices.Insert(top, i, s)
	if len(top) > k {
		top = top[:k]
	}
	return top
}

// Suggest returns up to n of the heaviest terms that start with prefix, heaviest first: never more
// than the k the trie was made with, and none if n is 0 or less. The prefix is matched exactly, runes
// as they are, so "Sea" finds nothing under "sea".
func (t *Trie) Suggest(prefix string, n int) []Suggestion {
	n = min(n, t.k)
	if n <= 0 {
		return nil
	}
	node := t.root
	for _, r := range prefix {
		if node = node.children[r]; node == nil {
			return nil
		}
	}
	return slices.Clone(node.top[:min(n, len(node.top))])
}
