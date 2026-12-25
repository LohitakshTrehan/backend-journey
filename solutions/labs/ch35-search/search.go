package search

import (
	"container/heap"
	"math"
	"slices"
)

// BM25 holds Okapi BM25's two parameters. K1 says how quickly more repeats of a term stop
// counting: the higher it is, the more a tenth repeat still adds. B says how much a long document
// is marked down: 0 ignores length, 1 divides fully by it.
type BM25 struct {
	K1, B float64
}

// DefaultBM25 is Lucene's and Elasticsearch's default.
var DefaultBM25 = BM25{K1: 1.2, B: 0.75}

// IDF is how much a term is worth: n is the number of live documents, and df how many of them
// contain the term. Rare terms are worth more. This is Lucene's form, which is never negative:
// ln(1 + (n - df + 0.5) / (df + 0.5)).
func (p BM25) IDF(n, df int) float64 {
	return math.Log(1 + (float64(n)-float64(df)+0.5)/(float64(df)+0.5))
}

// TF is how much tf repeats of a term count in a document of docLen tokens, when the average
// document has avgLen: tf * (k1 + 1) / (tf + k1 * (1 - b + b * docLen / avgLen)). It grows with
// tf but never reaches k1 + 1, and a longer document gets less for the same tf.
func (p BM25) TF(tf float64, docLen int, avgLen float64) float64 {
	return tf * (p.K1 + 1) / (tf + p.K1*(1-p.B+p.B*float64(docLen)/avgLen))
}

// A Hit is one search result.
type Hit struct {
	ID    string
	Score float64
}

// Search returns the k live documents with the highest BM25 score for the query's terms, highest
// first; equal scores are ordered by ID. A document matches if it has any of the terms. A term
// repeated in the query counts once. The statistics (how many documents, their average length,
// how many have each term) count live documents only, across every segment and the buffer. k can
// be larger than the number of matches, however large; with k of 0 or less, Search returns none.
func (ix *Index) Search(query string, k int) []Hit {
	ix.mu.RLock()
	defer ix.mu.RUnlock()
	if k <= 0 {
		return nil
	}
	n, avgLen := ix.liveStats()
	if n == 0 {
		return nil
	}
	scores := map[docRef]float64{}
	seen := map[string]bool{}
	for _, term := range Terms(query) {
		if seen[term] {
			continue
		}
		seen[term] = true
		idf := ix.params.IDF(n, ix.df(term))
		for _, s := range ix.all() {
			for _, p := range s.postings[term] {
				if s.deleted[p.doc] {
					continue
				}
				scores[docRef{s, p.doc}] += idf * ix.params.TF(float64(len(p.positions)), int(s.lengths[p.doc]), avgLen)
			}
		}
	}
	return topK(scores, k)
}

// Phrase returns the k live documents with the highest score for the phrase: its terms next to
// each other, in order. A document's score is the phrase's IDF (the sum of its terms' IDFs) times
// TF of the number of times the phrase appears in it, as Lucene scores a phrase query. A phrase with
// no words matches nothing, and k works as in Search.
func (ix *Index) Phrase(phrase string, k int) []Hit {
	ix.mu.RLock()
	defer ix.mu.RUnlock()
	terms := Terms(phrase)
	if k <= 0 || len(terms) == 0 {
		return nil
	}
	n, avgLen := ix.liveStats()
	if n == 0 {
		return nil
	}
	idf := 0.0
	for _, t := range terms {
		idf += ix.params.IDF(n, ix.df(t))
	}
	scores := map[docRef]float64{}
	for _, s := range ix.all() {
		// The documents that have every term, with each term's positions, found by walking the
		// first term's postings and looking each document up in the others' lists.
		lists := make([][]posting, len(terms))
		for i, t := range terms {
			lists[i] = s.postings[t]
		}
		cursor := make([]int, len(terms))
	docs:
		for _, first := range lists[0] {
			if s.deleted[first.doc] {
				continue
			}
			found := make([][]int32, len(terms))
			found[0] = first.positions
			for i := 1; i < len(terms); i++ {
				for cursor[i] < len(lists[i]) && lists[i][cursor[i]].doc < first.doc {
					cursor[i]++
				}
				if cursor[i] == len(lists[i]) {
					break docs
				}
				if lists[i][cursor[i]].doc != first.doc {
					continue docs
				}
				found[i] = lists[i][cursor[i]].positions
			}
			if freq := phraseCount(found); freq > 0 {
				scores[docRef{s, first.doc}] = idf * ix.params.TF(float64(freq), int(s.lengths[first.doc]), avgLen)
			}
		}
	}
	return topK(scores, k)
}

// phraseCount counts the positions p where term i is at p+i for every i.
func phraseCount(positions [][]int32) int {
	count := 0
	for _, p := range positions[0] {
		all := true
		for i := 1; i < len(positions) && all; i++ {
			_, all = slices.BinarySearch(positions[i], p+int32(i))
		}
		if all {
			count++
		}
	}
	return count
}

// liveStats returns the number of live documents and their average length.
func (ix *Index) liveStats() (int, float64) {
	n, total := 0, int64(0)
	for _, s := range ix.all() {
		n += s.live
		total += s.liveLen
	}
	if n == 0 {
		return 0, 0
	}
	return n, float64(total) / float64(n)
}

// df counts the live documents that contain term.
func (ix *Index) df(term string) int {
	df := 0
	for _, s := range ix.all() {
		for _, p := range s.postings[term] {
			if !s.deleted[p.doc] {
				df++
			}
		}
	}
	return df
}

// topK keeps the k best hits in a min-heap whose root is the worst of them, so each candidate
// costs O(log k) instead of sorting them all, then empties the heap into a slice, best first.
func topK(scores map[docRef]float64, k int) []Hit {
	h := &hitHeap{}
	for ref, score := range scores {
		hit := Hit{ID: ref.seg.ids[ref.doc], Score: score}
		if h.Len() < k {
			heap.Push(h, hit)
		} else if better(hit, (*h)[0]) {
			(*h)[0] = hit
			heap.Fix(h, 0)
		}
	}
	out := make([]Hit, h.Len())
	for i := len(out) - 1; i >= 0; i-- {
		out[i] = heap.Pop(h).(Hit)
	}
	return out
}

// better orders hits: a higher score first, then the smaller ID.
func better(a, b Hit) bool {
	if a.Score != b.Score {
		return a.Score > b.Score
	}
	return a.ID < b.ID
}

// hitHeap is a min-heap by better: its root is the worst hit it holds.
type hitHeap []Hit

func (h hitHeap) Len() int           { return len(h) }
func (h hitHeap) Less(i, j int) bool { return better(h[j], h[i]) }
func (h hitHeap) Swap(i, j int)      { h[i], h[j] = h[j], h[i] }
func (h *hitHeap) Push(x any)        { *h = append(*h, x.(Hit)) }
func (h *hitHeap) Pop() any {
	old := *h
	x := old[len(old)-1]
	*h = old[:len(old)-1]
	return x
}
