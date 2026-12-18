package search

import (
	"slices"
	"sync"
)

// A Doc is what you index: an ID of your choosing, and its text.
type Doc struct {
	ID   string
	Text string
}

// A posting records one document that contains a term, and where in it the term appears.
type posting struct {
	doc       int32   // the document's number in its segment: 0, 1, 2, ...
	positions []int32 // the term's positions in the document, in increasing order
}

// A segment is a small inverted index over some documents. The buffer is a segment that is still
// growing; Flush seals it, and a sealed segment never changes again, except that a document in it
// can be marked deleted (a tombstone). Merge copies the live documents of several sealed segments
// into one new segment, and drops the old ones with their tombstones.
type segment struct {
	ids      []string             // document number -> the document's ID
	lengths  []int32              // document number -> the document's length, in tokens
	postings map[string][]posting // term -> one posting per document that has it, by document number
	deleted  []bool               // document number -> whether it has been deleted
	live     int                  // how many documents are not deleted
	liveLen  int64                // the total length of those documents
}

func newSegment() *segment {
	return &segment{postings: map[string][]posting{}}
}

// docRef says where a live document is: its segment (or the buffer), and its number there.
type docRef struct {
	seg *segment
	doc int32
}

// Index is an inverted index with BM25 ranking, held in memory. It is safe for concurrent use:
// searches share a read lock, and every change takes the write lock.
type Index struct {
	mu          sync.RWMutex
	params      BM25
	flushEvery  int // Add seals the buffer once it holds this many documents
	maxSegments int // Flush merges the sealed segments when there are more than this many
	buffer      *segment
	segments    []*segment        // sealed segments, oldest first
	where       map[string]docRef // every live document's ID -> where it is
}

// An Option changes one of New's defaults.
type Option func(*Index)

// WithBM25 sets BM25's two parameters. The defaults are k1 = 1.2 and b = 0.75.
func WithBM25(k1, b float64) Option { return func(ix *Index) { ix.params = BM25{K1: k1, B: b} } }

// WithFlushEvery seals the buffer every n documents. The default is 1,000.
func WithFlushEvery(n int) Option { return func(ix *Index) { ix.flushEvery = n } }

// WithMaxSegments merges the sealed segments when there are more than n of them. The default is 8.
func WithMaxSegments(n int) Option { return func(ix *Index) { ix.maxSegments = n } }

// New returns an empty index.
func New(options ...Option) *Index {
	ix := &Index{
		params:      DefaultBM25,
		flushEvery:  1000,
		maxSegments: 8,
		buffer:      newSegment(),
		where:       map[string]docRef{},
	}
	for _, o := range options {
		o(ix)
	}
	return ix
}

// all returns the sealed segments and then the buffer: every segment a search reads.
func (ix *Index) all() []*segment {
	return append(slices.Clip(ix.segments), ix.buffer)
}

// A PostingInfo is one live document's entry in a term's postings, for tests and for curious eyes.
type PostingInfo struct {
	ID        string
	Positions []int
}

// Postings returns the live documents that contain term, with the term's positions in each, in the
// order the index keeps them: segment by segment, oldest first, then the buffer.
func (ix *Index) Postings(term string) []PostingInfo {
	ix.mu.RLock()
	defer ix.mu.RUnlock()
	var out []PostingInfo
	for _, s := range ix.all() {
		for _, p := range s.postings[term] {
			if s.deleted[p.doc] {
				continue
			}
			positions := make([]int, len(p.positions))
			for i, pos := range p.positions {
				positions[i] = int(pos)
			}
			out = append(out, PostingInfo{ID: s.ids[p.doc], Positions: positions})
		}
	}
	return out
}

// Stats describes the index's shape.
type Stats struct {
	Docs     int // live documents
	Stored   int // documents stored, tombstones included
	Segments int // sealed segments
	Buffered int // documents in the buffer, tombstones included
	Terms    int // distinct terms with at least one posting, tombstones included
}

// Stats counts what the index holds.
func (ix *Index) Stats() Stats {
	ix.mu.RLock()
	defer ix.mu.RUnlock()
	st := Stats{Segments: len(ix.segments), Buffered: len(ix.buffer.ids)}
	terms := map[string]bool{}
	for _, s := range ix.all() {
		st.Docs += s.live
		st.Stored += len(s.ids)
		for t := range s.postings {
			terms[t] = true
		}
	}
	st.Terms = len(terms)
	return st
}
