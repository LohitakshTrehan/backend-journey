package search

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
//
// TODO (Step 2).
func (p BM25) IDF(n, df int) float64 {
	return 0
}

// TF is how much tf repeats of a term count in a document of docLen tokens, when the average
// document has avgLen: tf * (k1 + 1) / (tf + k1 * (1 - b + b * docLen / avgLen)). It grows with
// tf but never reaches k1 + 1, and a longer document gets less for the same tf.
//
// TODO (Step 2).
func (p BM25) TF(tf float64, docLen int, avgLen float64) float64 {
	return 0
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
//
// TODO (Step 2): under a read lock, get the live statistics with liveStats, then for each distinct
// query term, its IDF from df, and add IDF times TF to the score of every live document in its
// postings, in every segment and the buffer. Return topK of the scores.
func (ix *Index) Search(query string, k int) []Hit {
	return nil
}

// Phrase returns the k live documents with the highest score for the phrase: its terms next to
// each other, in order. A document's score is the phrase's IDF (the sum of its terms' IDFs) times
// TF of the number of times the phrase appears in it, as Lucene scores a phrase query. A phrase with
// no words matches nothing, and k works as in Search.
//
// TODO (Step 3): in each segment, find the live documents that have every term of the phrase, count
// the positions p where the first term is at p, the second at p+1, and so on, and score each
// document that has the phrase at least once.
func (ix *Index) Phrase(phrase string, k int) []Hit {
	return nil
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
//
// TODO (Step 2).
func topK(scores map[docRef]float64, k int) []Hit {
	return nil
}

// better orders hits: a higher score first, then the smaller ID.
func better(a, b Hit) bool {
	if a.Score != b.Score {
		return a.Score > b.Score
	}
	return a.ID < b.ID
}

// hitHeap is a min-heap by better, for container/heap: its root is the worst hit it holds.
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
