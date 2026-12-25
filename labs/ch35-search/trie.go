package search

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
//
// TODO (Step 5): walk the term's runes from the root, making nodes as needed, add weight to the last
// node's weight, then put the term, with its new total, into the top list of every node on the
// path: replace its old entry if it has one, keep the list sorted by heavier, and cut it to k.
func (t *Trie) Add(term string, weight int) {
}

// Suggest returns up to n of the heaviest terms that start with prefix, heaviest first: never more
// than the k the trie was made with, and none if n is 0 or less. The prefix is matched exactly, runes
// as they are, so "Sea" finds nothing under "sea".
//
// TODO (Step 5): walk down the prefix and return a copy of the first n entries of that node's list.
func (t *Trie) Suggest(prefix string, n int) []Suggestion {
	return nil
}
