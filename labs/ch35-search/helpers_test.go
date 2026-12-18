package search

import (
	"fmt"
	"math"
	"math/rand/v2"
	"slices"
	"strings"
	"testing"
)

// The tests check scores against this model: BM25 computed from scratch over a plain list of
// documents, with nothing shared with the code under test except Tokenize.

const tolerance = 1e-9

type model struct {
	docs   map[string][]string // ID -> terms
	k1, b  float64
	n      int
	avgLen float64
}

func newModel(docs []Doc, k1, b float64) *model {
	m := &model{docs: map[string][]string{}, k1: k1, b: b}
	for _, d := range docs {
		m.docs[d.ID] = Terms(d.Text) // a later doc with the same ID replaces an earlier one
	}
	total := 0
	for _, terms := range m.docs {
		total += len(terms)
	}
	m.n = len(m.docs)
	if m.n > 0 {
		m.avgLen = float64(total) / float64(m.n)
	}
	return m
}

func (m *model) idf(term string) float64 {
	df := 0
	for _, terms := range m.docs {
		if slices.Contains(terms, term) {
			df++
		}
	}
	return math.Log(1 + (float64(m.n)-float64(df)+0.5)/(float64(df)+0.5))
}

func (m *model) tf(freq int, length int) float64 {
	f := float64(freq)
	return f * (m.k1 + 1) / (f + m.k1*(1-m.b+m.b*float64(length)/m.avgLen))
}

// scores gives every matching document's BM25 score for a query of any of its terms.
func (m *model) scores(query string) map[string]float64 {
	out := map[string]float64{}
	seen := map[string]bool{}
	for _, term := range Terms(query) {
		if seen[term] {
			continue
		}
		seen[term] = true
		idf := m.idf(term)
		for id, terms := range m.docs {
			freq := 0
			for _, t := range terms {
				if t == term {
					freq++
				}
			}
			if freq > 0 {
				out[id] += idf * m.tf(freq, len(terms))
			}
		}
	}
	return out
}

// phraseScores gives every document containing the phrase its score: the sum of the terms' IDFs
// times TF of how many times the phrase appears.
func (m *model) phraseScores(phrase string) map[string]float64 {
	want := Terms(phrase)
	out := map[string]float64{}
	if len(want) == 0 {
		return out
	}
	idf := 0.0
	for _, t := range want {
		idf += m.idf(t)
	}
	for id, terms := range m.docs {
		freq := 0
		for i := 0; i+len(want) <= len(terms); i++ {
			if slices.Equal(terms[i:i+len(want)], want) {
				freq++
			}
		}
		if freq > 0 {
			out[id] = idf * m.tf(freq, len(terms))
		}
	}
	return out
}

// checkHits checks a result list against the model's scores: the right length, each score right,
// best first with exact ties ordered by ID, and nothing better left out.
func checkHits(t *testing.T, what string, got []Hit, want map[string]float64, k int) {
	t.Helper()
	if wantLen := min(k, len(want)); len(got) != wantLen {
		t.Fatalf("%s: got %d hits, want %d (k is %d, and %d documents match). Got: %v", what, len(got), wantLen, k, len(want), brief(got))
	}
	seen := map[string]bool{}
	for i, h := range got {
		w, ok := want[h.ID]
		if !ok {
			t.Fatalf("%s: hit %d is %q, which shouldn't match at all", what, i, h.ID)
		}
		if seen[h.ID] {
			t.Fatalf("%s: %q appears twice", what, h.ID)
		}
		seen[h.ID] = true
		if math.Abs(h.Score-w) > tolerance*max(1, math.Abs(w)) {
			t.Fatalf("%s: %q scored %.12f, want %.12f", what, h.ID, h.Score, w)
		}
		if i > 0 {
			prev := got[i-1]
			pw := want[prev.ID]
			if pw < w-tolerance {
				t.Fatalf("%s: %q (%.6f) comes before %q (%.6f): best first, please", what, prev.ID, pw, h.ID, w)
			}
			if pw == w && prev.ID > h.ID {
				t.Fatalf("%s: %q and %q tie at %.6f, and should be ordered by ID", what, prev.ID, h.ID, w)
			}
		}
	}
	if len(got) == 0 {
		return
	}
	last := got[len(got)-1]
	lw := want[last.ID]
	for id, w := range want {
		if seen[id] {
			continue
		}
		if w > lw+tolerance || (w == lw && id < last.ID) {
			t.Fatalf("%s: %q (%.6f) was left out, but it beats %q (%.6f), the last hit", what, id, w, last.ID, lw)
		}
	}
}

func brief(hits []Hit) string {
	parts := make([]string, len(hits))
	for i, h := range hits {
		parts[i] = fmt.Sprintf("%s:%.4f", h.ID, h.Score)
	}
	return "[" + strings.Join(parts, " ") + "]"
}

// corpus makes n documents from a small vocabulary whose words are used with very different
// frequencies, so terms have very different IDFs, and documents of different lengths.
func corpus(seed uint64, n int) []Doc {
	r := rand.New(rand.NewPCG(seed, 35))
	vocab := []string{"the", "of", "search", "index", "segment", "merge", "token", "query", "rank", "heap",
		"posting", "phrase", "new", "york", "trie", "prefix", "score", "bm25", "lucene", "postgres", "gin",
		"tombstone", "shard", "replica", "cache", "latency", "ranking", "relevance", "stemming", "unicode"}
	docs := make([]Doc, n)
	for i := range docs {
		length := 3 + r.IntN(40)
		words := make([]string, length)
		for j := range words {
			// A rough Zipf: the first words are far more common than the last.
			words[j] = vocab[int(float64(len(vocab))*math.Pow(r.Float64(), 2.5))]
		}
		docs[i] = Doc{ID: fmt.Sprintf("d%05d", i), Text: strings.Join(words, " ")}
	}
	return docs
}

// postingsOf returns a term's postings as a map, for comparing without caring about order.
func postingsOf(ix *Index, term string) map[string][]int {
	out := map[string][]int{}
	for _, p := range ix.Postings(term) {
		out[p.ID] = p.Positions
	}
	return out
}
