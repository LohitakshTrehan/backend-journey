package search

import (
	"fmt"
	"math"
	"math/rand/v2"
	"reflect"
	"slices"
	"sync"
	"testing"
	"time"
)

var fox = []Doc{
	{ID: "a", Text: "The quick brown fox jumps over the lazy dog."},
	{ID: "b", Text: "A fox, a FOX: foxes don't sleep. The fox's den."},
	{ID: "c", Text: "Lazy dogs sleep all day"},
}

// --- Step 1: the inverted index -----------------------------------------------------------------

func TestAddAndPostings(t *testing.T) {
	ix := New()
	for _, d := range fox {
		ix.Add(d)
	}
	got := postingsOf(ix, "fox")
	want := map[string][]int{"a": {3}, "b": {1, 3}}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("Postings(\"fox\") = %v, want %v: each document that has the term, with every position, counting from 0 (\"foxes\" and \"fox's\" are other terms)", got, want)
	}
	if got := postingsOf(ix, "the"); !reflect.DeepEqual(got, map[string][]int{"a": {0, 6}, "b": {7}}) {
		t.Fatalf("Postings(\"the\") = %v: \"The\" must be lowercased, as Tokenize does", got)
	}
	if got := postingsOf(ix, "dont"); !reflect.DeepEqual(got, map[string][]int{"b": {5}}) {
		t.Fatalf("Postings(\"dont\") = %v: index the terms Tokenize returns", got)
	}
	if got := ix.Postings("cat"); got != nil {
		t.Fatalf("Postings(\"cat\") = %v, want nil", got)
	}
	// Tokenize keeps combining marks, so a word written with them is one term. "é" as one character
	// and as "e" plus an accent (U+0301) are two different terms.
	marks := New()
	marks.Add(Doc{ID: "nfc", Text: "my r\u00e9sum\u00e9"})
	marks.Add(Doc{ID: "nfd", Text: "my re\u0301sume\u0301"})
	marks.Add(Doc{ID: "hindi", Text: "हिन्दी में"})
	for term, want := range map[string]map[string][]int{
		"r\u00e9sum\u00e9":   {"nfc": {1}},
		"re\u0301sume\u0301": {"nfd": {1}},
		"हिन्दी":             {"hindi": {0}},
		"में":                {"hindi": {1}},
	} {
		if got := postingsOf(marks, term); !reflect.DeepEqual(got, want) {
			t.Fatalf("Postings(%q) = %v, want %v: index the terms Tokenize returns, unchanged", term, got, want)
		}
	}
	if st := ix.Stats(); st.Docs != 3 || st.Stored != 3 || st.Buffered != 3 || st.Segments != 0 {
		t.Fatalf("Stats() = %+v, want 3 live documents, all in the buffer, and no sealed segments yet", st)
	}
}

func TestFlushSealsSegments(t *testing.T) {
	ix := New(WithFlushEvery(3), WithMaxSegments(100))
	for i := range 10 {
		ix.Add(Doc{ID: fmt.Sprintf("d%d", i), Text: fmt.Sprintf("note number %d about search", i)})
	}
	st := ix.Stats()
	if st.Segments != 3 || st.Buffered != 1 || st.Docs != 10 {
		t.Fatalf("after 10 Adds with a flush every 3: Stats() = %+v, want 3 sealed segments and 1 document in the buffer", st)
	}
	ix.Flush()
	ix.Flush() // an empty buffer makes no segment
	if st := ix.Stats(); st.Segments != 4 || st.Buffered != 0 {
		t.Fatalf("after Flush twice: Stats() = %+v, want 4 sealed segments, and an empty buffer: an empty buffer isn't sealed", st)
	}
	got := postingsOf(ix, "search")
	if len(got) != 10 || !slices.Equal(got["d7"], []int{4}) {
		t.Fatalf("Postings(\"search\") = %v: every document, from every segment, at position 4", got)
	}
}

// --- Step 2: ranking with BM25 -------------------------------------------------------------------

func TestBM25Formula(t *testing.T) {
	p := BM25{K1: 1.2, B: 0.75}
	cases := []struct {
		name      string
		got, want float64
	}{
		{"IDF(1000, 1), a rare term", p.IDF(1000, 1), math.Log(1 + 999.5/1.5)},
		{"IDF(1000, 1000), a term in every document", p.IDF(1000, 1000), math.Log(1 + 0.5/1000.5)},
		{"TF(1, 10, 10), one use in an average document", p.TF(1, 10, 10), 1.0},
		{"TF(3, 10, 10)", p.TF(3, 10, 10), 3 * 2.2 / (3 + 1.2)},
		{"TF(1, 20, 10), a document twice the average", p.TF(1, 20, 10), 2.2 / (1 + 1.2*(0.25+0.75*2))},
		{"TF(1000, 10, 10), many repeats saturate below k1+1", p.TF(1000, 10, 10), 1000 * 2.2 / (1000 + 1.2)},
		{"BM25{K1: 2, B: 0}.TF(2, 50, 10), length ignored", BM25{K1: 2, B: 0}.TF(2, 50, 10), 2 * 3.0 / (2 + 2)},
	}
	for _, c := range cases {
		if math.Abs(c.got-c.want) > 1e-12 {
			t.Errorf("%s = %.12f, want %.12f", c.name, c.got, c.want)
		}
	}
	if p.IDF(10, 10) <= 0 {
		t.Errorf("IDF must never be zero or negative, even for a term in every document")
	}
}

func TestSearchRanksByBM25(t *testing.T) {
	ix := New()
	for _, d := range fox {
		ix.Add(d)
	}
	m := newModel(fox, 1.2, 0.75)
	for _, q := range []string{"fox", "lazy", "lazy fox", "the lazy dog", "Sleep! sleep sleep", "cat", ""} {
		checkHits(t, fmt.Sprintf("Search(%q, 10)", q), ix.Search(q, 10), m.scores(q), 10)
	}
	for _, k := range []int{0, -1} {
		if got := ix.Search("fox", k); len(got) != 0 {
			t.Fatalf("Search with k = %d returned %v", k, brief(got))
		}
	}
	checkHits(t, "Search(\"fox\", math.MaxInt): k can be larger than the number of matches", ix.Search("fox", math.MaxInt), m.scores("fox"), math.MaxInt)
	wordless := append(slices.Clone(fox), Doc{ID: "d", Text: "... !"})
	ix.Add(wordless[3])
	checkHits(t, "Search(\"fox\", 10) beside a document with no words, which counts in the statistics too", ix.Search("fox", 10), newModel(wordless, 1.2, 0.75).scores("fox"), 10)
	tied := New()
	for _, id := range []string{"z", "m", "a"} {
		tied.Add(Doc{ID: id, Text: "same words here"})
	}
	if got := tied.Search("words", 2); len(got) != 2 || got[0].ID != "a" || got[1].ID != "m" {
		t.Fatalf("three identical documents: Search(\"words\", 2) = %v, want a then m: equal scores are ordered by ID", brief(got))
	}
}

func TestSearchTopK(t *testing.T) {
	docs := corpus(1, 3000)
	ix := New(WithFlushEvery(5000))
	for _, d := range docs {
		ix.Add(d)
	}
	m := newModel(docs, 1.2, 0.75)
	for _, q := range []string{"heap", "unicode stemming", "the of search", "tombstone replica latency relevance", "bm25 bm25", "heap trie heap"} {
		for _, k := range []int{1, 10, 100} {
			checkHits(t, fmt.Sprintf("Search(%q, %d)", q, k), ix.Search(q, k), m.scores(q), k)
		}
	}
	custom := New(WithBM25(2.0, 0.3))
	for _, d := range docs[:500] {
		custom.Add(d)
	}
	checkHits(t, "with k1 = 2 and b = 0.3", custom.Search("segment merge", 20), newModel(docs[:500], 2.0, 0.3).scores("segment merge"), 20)
}

func TestSearchAcrossSegments(t *testing.T) {
	docs := corpus(2, 1000)
	ix := New(WithFlushEvery(37), WithMaxSegments(1000))
	for _, d := range docs {
		ix.Add(d)
	}
	if st := ix.Stats(); st.Segments < 20 || st.Buffered == 0 {
		t.Fatalf("Stats() = %+v: expected many sealed segments and a few buffered documents", st)
	}
	m := newModel(docs, 1.2, 0.75)
	for _, q := range []string{"posting phrase", "gin postgres lucene", "trie"} {
		checkHits(t, fmt.Sprintf("Search(%q, 15) over 27 segments and the buffer", q), ix.Search(q, 15), m.scores(q), 15)
	}
}

// --- Step 3: phrases ----------------------------------------------------------------------------

func TestPhrase(t *testing.T) {
	docs := []Doc{
		{ID: "p1", Text: "New York is big. I love New York, new york!"},
		{ID: "p2", Text: "York is new to me"},
		{ID: "p3", Text: "New Jersey and York"},
		{ID: "p4", Text: "la la la land"},
		{ID: "p5", Text: "a brand new york bagel"},
		{ID: "p6", Text: "new"},
	}
	ix := New(WithFlushEvery(2))
	for _, d := range docs {
		ix.Add(d)
	}
	m := newModel(docs, 1.2, 0.75)
	for _, q := range []string{"new york", "New York!", "york new", "la la", "la la la", "new", "new york bagel", "jersey york", "zebra"} {
		checkHits(t, fmt.Sprintf("Phrase(%q, 10)", q), ix.Phrase(q, 10), m.phraseScores(q), 10)
	}
	for _, k := range []int{0, -1} {
		if got := ix.Phrase("new york", k); len(got) != 0 {
			t.Fatalf("Phrase(\"new york\", %d) = %v, want no hits", k, got)
		}
	}
	for _, q := range []string{"", "!!!"} {
		if got := ix.Phrase(q, 10); len(got) != 0 {
			t.Fatalf("Phrase(%q, 10) = %v, want no hits: a phrase with no words matches nothing", q, got)
		}
	}
	long := []Doc{
		{ID: "q1", Text: "it was the best of times"},
		{ID: "q2", Text: "it was the very best of times, and the worst"},
		{ID: "q3", Text: "best of times it was, the worst"},
	}
	custom := New(WithBM25(2.0, 0.3))
	for _, d := range long {
		custom.Add(d)
	}
	for _, q := range []string{"it was the best", "it was the best of times", "best of times it was the"} {
		checkHits(t, fmt.Sprintf("Phrase(%q, 10) with k1 = 2 and b = 0.3", q), custom.Phrase(q, 10), newModel(long, 2.0, 0.3).phraseScores(q), 10)
	}
	big := corpus(3, 2000)
	bix := New(WithFlushEvery(150))
	for _, d := range big {
		bix.Add(d)
	}
	bm := newModel(big, 1.2, 0.75)
	for _, q := range []string{"the of", "search index", "of the of", "new york"} {
		checkHits(t, fmt.Sprintf("Phrase(%q, 25) over 2,000 documents", q), bix.Phrase(q, 25), bm.phraseScores(q), 25)
	}
}

// --- Step 4: deletes and merges ----------------------------------------------------------------

func TestAddReplacesSameID(t *testing.T) {
	ix := New()
	ix.Add(Doc{ID: "n1", Text: "draft about caching"})
	ix.Add(Doc{ID: "n2", Text: "caching notes"})
	ix.Add(Doc{ID: "n1", Text: "final text about search"})
	if got := postingsOf(ix, "caching"); !reflect.DeepEqual(got, map[string][]int{"n2": {0}}) {
		t.Fatalf("after n1 was added again, Postings(\"caching\") = %v, want only n2: adding an ID again replaces the old version", got)
	}
	if got := postingsOf(ix, "search"); !reflect.DeepEqual(got, map[string][]int{"n1": {3}}) {
		t.Fatalf("Postings(\"search\") = %v, want n1's new version", got)
	}
	if st := ix.Stats(); st.Docs != 2 {
		t.Fatalf("Stats().Docs = %d, want 2: adding an ID again replaces it", st.Docs)
	}
	ix.Add(Doc{ID: "n3", Text: "search"})
	ix.Delete("n3")
	m := newModel([]Doc{{ID: "n2", Text: "caching notes"}, {ID: "n1", Text: "final text about search"}}, 1.2, 0.75)
	checkHits(t, "Search after replacing and deleting documents still in the buffer", ix.Search("caching search", 10), m.scores("caching search"), 10)
	ix.Add(Doc{ID: "n2", Text: "!!!"})
	if got := ix.Search("caching", 10); len(got) != 0 {
		t.Fatalf("after n2 became a text with no words, Search(\"caching\", 10) = %v: a new version replaces the old one even when it has no words", brief(got))
	}
	if st := ix.Stats(); st.Docs != 2 || !ix.Delete("n2") {
		t.Fatalf("Stats().Docs = %d, want 2, and Delete must find n2: a document with no words is still a document", st.Docs)
	}

	same := New(WithFlushEvery(3))
	for range 7 {
		same.Add(Doc{ID: "n1", Text: "saved again"})
	}
	if st := same.Stats(); st.Segments != 2 || st.Buffered != 1 {
		t.Fatalf("after one document was added 7 times with a flush every 3: Stats() = %+v, want 2 sealed segments and 1 in the buffer: tombstones fill the buffer too, or saving one note over and over would grow it forever", st)
	}
}

func TestDeleteLeavesTombstones(t *testing.T) {
	docs := corpus(4, 400)
	ix := New(WithFlushEvery(50), WithMaxSegments(100))
	for _, d := range docs {
		ix.Add(d)
	}
	gone := []string{"d00003", "d00100", "d00399", "d00250"}
	for _, id := range gone {
		if !ix.Delete(id) {
			t.Fatalf("Delete(%q) returned false for a document that's there", id)
		}
	}
	if ix.Delete("d00003") || ix.Delete("nope") {
		t.Fatal("Delete returned true for a document that isn't there")
	}
	var kept []Doc
	for _, d := range docs {
		if !slices.Contains(gone, d.ID) {
			kept = append(kept, d)
		}
	}
	st := ix.Stats()
	if st.Docs != 396 || st.Stored != 400 {
		t.Fatalf("after 4 deletes: Stats() = %+v, want 396 live of 400 stored: a delete leaves a tombstone until a merge", st)
	}
	m := newModel(kept, 1.2, 0.75)
	for _, q := range []string{"tombstone", "the", "shard replica"} {
		checkHits(t, fmt.Sprintf("Search(%q, 500) after deletes", q), ix.Search(q, 500), m.scores(q), 500)
	}
	checkHits(t, "Phrase(\"of the\", 500) after deletes", ix.Phrase("of the", 500), m.phraseScores("of the"), 500)
	checkHits(t, "Phrase(\"the the\", 500) after deletes", ix.Phrase("the the", 500), m.phraseScores("the the"), 500) // three deleted documents say "the the"
	for _, p := range ix.Postings("the") {
		if slices.Contains(gone, p.ID) {
			t.Fatalf("Postings(\"the\") still lists deleted %s", p.ID)
		}
	}
}

func TestMergeDropsTombstones(t *testing.T) {
	docs := corpus(5, 600)
	ix := New(WithFlushEvery(40), WithMaxSegments(100))
	for _, d := range docs {
		ix.Add(d)
	}
	live := map[string]Doc{}
	for _, d := range docs {
		live[d.ID] = d
	}
	for i := 0; i < 600; i += 7 {
		id := fmt.Sprintf("d%05d", i)
		ix.Delete(id)
		delete(live, id)
	}
	for i := 1; i < 600; i += 50 { // updates: the old version becomes a tombstone
		d := Doc{ID: fmt.Sprintf("d%05d", i), Text: "rewritten with merge and heap and merge"}
		ix.Add(d)
		live[d.ID] = d
	}
	var kept []Doc
	for _, d := range live {
		kept = append(kept, d)
	}
	m := newModel(kept, 1.2, 0.75)
	before := ix.Search("merge heap", 1000)
	buffered := ix.Stats().Buffered
	ix.Merge()
	st := ix.Stats()
	if st.Segments != 1 || st.Docs != len(kept) || st.Stored != len(kept)+st.Buffered-countLive(ix.buffer) {
		t.Fatalf("after Merge: Stats() = %+v with %d live documents: want one sealed segment, holding no tombstones", st, len(kept))
	}
	if st.Buffered != buffered {
		t.Fatalf("after Merge: %d documents in the buffer, want the %d it had: Merge merges the sealed segments and leaves the buffer alone", st.Buffered, buffered)
	}
	after := ix.Search("merge heap", 1000)
	checkHits(t, "Search(\"merge heap\", 1000) after Merge", after, m.scores("merge heap"), 1000)
	for i := range min(len(before), len(after)) {
		if before[i] != after[i] {
			t.Fatalf("Merge changed hit %d from %s:%.12f to %s:%.12f: scores must count live documents only, so a merge changes no result", i, before[i].ID, before[i].Score, after[i].ID, after[i].Score)
		}
	}
	if len(before) != len(after) {
		t.Fatalf("Merge changed the number of hits from %d to %d", len(before), len(after))
	}
	// The merge forgets what it dropped: no entry for a deleted document, and no term that only
	// deleted documents had.
	if len(ix.where) != st.Docs {
		t.Fatalf("after Merge, where holds %d documents, want the %d live ones: an entry left behind keeps its whole old segment in memory", len(ix.where), st.Docs)
	}
	zebra := New()
	zebra.Add(Doc{ID: "z", Text: "zebra crossing"})
	zebra.Add(Doc{ID: "y", Text: "crossing"})
	zebra.Delete("z")
	zebra.Flush()
	zebra.Merge()
	if st := zebra.Stats(); st.Terms != 1 {
		t.Fatalf("after Merge dropped the only document that says zebra: Stats().Terms = %d, want 1: copy only the terms that a live document has", st.Terms)
	}
	checkHits(t, "Phrase(\"merge and heap\") after Merge", ix.Phrase("merge and heap", 100), m.phraseScores("merge and heap"), 100)
	// The merged segment must know where each document now is: delete and replace some.
	ix.Delete("d00002")
	ix.Add(Doc{ID: "d00004", Text: "after the merge"})
	delete(live, "d00002")
	live["d00004"] = Doc{ID: "d00004", Text: "after the merge"}
	kept = kept[:0]
	for _, d := range live {
		kept = append(kept, d)
	}
	checkHits(t, "Search(\"merge\") after a delete and an update that follow the merge", ix.Search("merge", 1000), newModel(kept, 1.2, 0.75).scores("merge"), 1000)
	if got := postingsOf(ix, "after"); len(got) != 1 || got["d00004"] == nil {
		t.Fatalf("Postings(\"after\") = %v, want only d00004", got)
	}

	// Oldest segment first, so the documents keep the order they were added in; and a merge with
	// nothing live leaves no segment at all.
	small := New(WithFlushEvery(2), WithMaxSegments(100))
	var want []string
	for i := range 6 {
		small.Add(Doc{ID: fmt.Sprintf("s%d", i), Text: "same words"})
		want = append(want, fmt.Sprintf("s%d", i))
	}
	small.Merge()
	var got []string
	for _, p := range small.Postings("same") {
		got = append(got, p.ID)
	}
	if !slices.Equal(got, want) {
		t.Fatalf("Postings(\"same\") after Merge = %v, want %v: merge the segments oldest first", got, want)
	}
	for _, id := range want {
		small.Delete(id)
	}
	small.Merge()
	if st := small.Stats(); st.Segments != 0 || st.Stored != 0 {
		t.Fatalf("after deleting every document and merging: Stats() = %+v, want no segment left", st)
	}
}

func countLive(s *segment) int { return s.live }

func TestFlushMergesWhenThereAreTooMany(t *testing.T) {
	ix := New(WithFlushEvery(10), WithMaxSegments(4))
	docs := corpus(6, 205)
	sealed := 0 // sealed segments after the last flush
	for i, d := range docs {
		ix.Add(d)
		if i%3 == 0 {
			ix.Delete(fmt.Sprintf("d%05d", i/2))
		}
		st := ix.Stats()
		if st.Segments > 4 {
			t.Fatalf("after %d Adds: %d sealed segments, but WithMaxSegments(4) allows at most 4: Flush should merge them", i+1, st.Segments)
		}
		if st.Buffered == 0 { // this Add filled the buffer, and Add sealed it
			if want := sealed%4 + 1; st.Segments != want {
				t.Fatalf("after %d Adds: %d sealed segments, want %d: each flush adds one, and when that makes more than 4, Flush merges them all into one", i+1, st.Segments, want)
			}
			sealed = st.Segments
		}
	}
	st := ix.Stats()
	if st.Segments == 0 || st.Stored-st.Buffered > st.Docs+40 {
		t.Fatalf("Stats() = %+v: merges should have dropped most tombstones", st)
	}

	byHand := New(WithMaxSegments(2))
	for i := range 3 {
		byHand.Add(Doc{ID: fmt.Sprint(i), Text: "flushed by hand"})
		byHand.Flush()
	}
	if st := byHand.Stats(); st.Segments != 1 {
		t.Fatalf("after 3 calls of Flush with WithMaxSegments(2): Stats() = %+v, want 1 sealed segment: Flush merges when there are too many, as the flush inside Add does", st)
	}
}

func TestConcurrentReadsAndWrites(t *testing.T) {
	ix := New(WithFlushEvery(25), WithMaxSegments(3))
	docs := corpus(7, 800)
	var wg sync.WaitGroup
	for w := range 4 {
		wg.Go(func() {
			for i := w; i < len(docs); i += 4 {
				ix.Add(docs[i])
				if i%5 == 0 {
					ix.Delete(docs[i].ID)
				}
			}
		})
	}
	for range 4 {
		wg.Go(func() {
			for range 200 {
				ix.Search("merge heap index", 10)
				ix.Phrase("of the", 5)
				ix.Postings("search")
				ix.Stats()
			}
		})
	}
	wg.Wait()
	ix.Merge()
	var kept []Doc
	for i, d := range docs {
		if i%5 != 0 {
			kept = append(kept, d)
		}
	}
	m := newModel(kept, 1.2, 0.75)
	checkHits(t, "Search after concurrent writes", ix.Search("merge heap index", 50), m.scores("merge heap index"), 50)

	// While the test holds the read lock, every reader gets in beside it, and every writer waits.
	// While it holds the write lock, every reader waits too.
	ix.Flush()
	ix.Add(Doc{ID: "extra", Text: "one more in the buffer"})
	reads := map[string]func(){
		"Search":   func() { ix.Search("merge heap", 5) },
		"Phrase":   func() { ix.Phrase("of the", 5) },
		"Postings": func() { ix.Postings("merge") },
		"Stats":    func() { ix.Stats() },
	}
	for name, call := range reads {
		ix.mu.RLock()
		done := finished(call)
		select {
		case <-done:
		case <-time.After(5 * time.Second):
			t.Errorf("%s waited for another reader: take ix.mu.RLock, not ix.mu.Lock, so searches run side by side", name)
		}
		ix.mu.RUnlock()
		<-done

		ix.mu.Lock()
		done = finished(call)
		select {
		case <-done:
			t.Errorf("%s read the index while it was being changed: take ix.mu.RLock first", name)
		case <-time.After(50 * time.Millisecond):
		}
		ix.mu.Unlock()
		<-done
	}
	writes := map[string]func(){
		"Add":    func() { ix.Add(Doc{ID: "new", Text: "new words"}) },
		"Delete": func() { ix.Delete("d00001") },
		"Flush":  func() { ix.Flush() },
		"Merge":  func() { ix.Merge() },
	}
	for _, name := range []string{"Add", "Delete", "Flush", "Merge"} {
		ix.mu.RLock()
		done := finished(writes[name])
		select {
		case <-done:
			t.Errorf("%s changed the index while a search was reading it: take ix.mu.Lock first", name)
		case <-time.After(50 * time.Millisecond):
		}
		ix.mu.RUnlock()
		<-done
	}
}

// finished runs call in a goroutine, and closes the channel it returns once call returns.
func finished(call func()) <-chan struct{} {
	done := make(chan struct{})
	go func() {
		defer close(done)
		call()
	}()
	return done
}

// --- Step 5: autocomplete -----------------------------------------------------------------------

func TestSuggest(t *testing.T) {
	tr := NewTrie(3)
	for _, s := range []Suggestion{{"search", 50}, {"seattle", 80}, {"sea", 50}, {"season", 10}, {"see", 70}, {"café", 5}, {"cafe", 7}, {"zoo", 1}, {"NATO", 2}} {
		tr.Add(s.Term, s.Weight)
	}
	cases := []struct {
		prefix string
		n      int
		want   []Suggestion
	}{
		{"se", 3, []Suggestion{{"seattle", 80}, {"see", 70}, {"sea", 50}}},
		{"sea", 3, []Suggestion{{"seattle", 80}, {"sea", 50}, {"search", 50}}},
		{"sea", 2, []Suggestion{{"seattle", 80}, {"sea", 50}}},
		{"seas", 3, []Suggestion{{"season", 10}}},
		{"sea", 10, []Suggestion{{"seattle", 80}, {"sea", 50}, {"search", 50}}},
		{"caf", 3, []Suggestion{{"cafe", 7}, {"café", 5}}},
		{"café", 3, []Suggestion{{"café", 5}}},
		{"", 3, []Suggestion{{"seattle", 80}, {"see", 70}, {"sea", 50}}},
		{"NA", 3, []Suggestion{{"NATO", 2}}},
		{"na", 3, nil},
		{"Sea", 3, nil},
		{"x", 3, nil},
		{"seattles", 3, nil},
	}
	for _, c := range cases {
		got := tr.Suggest(c.prefix, c.n)
		if len(got) == 0 && len(c.want) == 0 {
			continue
		}
		if !reflect.DeepEqual(got, c.want) {
			t.Errorf("Suggest(%q, %d) = %v, want %v", c.prefix, c.n, got, c.want)
		}
	}
	for _, n := range []int{0, -1} {
		if got := tr.Suggest("se", n); len(got) != 0 {
			t.Errorf("Suggest with n = %d returned %v", n, got)
		}
	}
	got := tr.Suggest("se", 3)
	if len(got) != 3 {
		t.Fatalf("Suggest(\"se\", 3) returned %d suggestions, want 3", len(got))
	}
	got[0].Term = "changed"
	if again := tr.Suggest("se", 3); again[0].Term != "seattle" {
		t.Errorf("changing a returned slice changed the trie: return a copy")
	}
}

func TestSuggestAsWeightsGrow(t *testing.T) {
	r := rand.New(rand.NewPCG(35, 8))
	tr := NewTrie(5)
	weights := map[string]int{}
	words := []string{}
	for range 400 {
		n := 1 + r.IntN(6)
		b := make([]rune, n)
		for i := range b {
			b[i] = rune('a' + r.IntN(4))
		}
		words = append(words, string(b))
	}
	for step := range 5000 {
		w := words[r.IntN(len(words))]
		add := 1 + r.IntN(3)
		tr.Add(w, add)
		weights[w] += add
		if step%50 != 0 {
			continue
		}
		for _, prefix := range []string{"", "a", "ab", "dd", "cab", "abca"} {
			var all []Suggestion
			for term, weight := range weights {
				if len(term) >= len(prefix) && term[:len(prefix)] == prefix {
					all = append(all, Suggestion{term, weight})
				}
			}
			slices.SortFunc(all, func(a, b Suggestion) int {
				if a.Weight != b.Weight {
					return b.Weight - a.Weight
				}
				if a.Term < b.Term {
					return -1
				}
				return 1
			})
			want := all[:min(5, len(all))]
			if got := tr.Suggest(prefix, 5); !(len(got) == 0 && len(want) == 0) && !reflect.DeepEqual(got, want) {
				t.Fatalf("after %d Adds, Suggest(%q, 5) = %v, want %v: a term that gets heavier must move up, and may push another off its nodes' lists", step+1, prefix, got, want)
			}
		}
	}
}

func TestSuggestIsFast(t *testing.T) {
	tr := NewTrie(10)
	r := rand.New(rand.NewPCG(1, 2))
	for i := range 100_000 {
		tr.Add(fmt.Sprintf("term%06d", i), 1+r.IntN(1000))
	}
	if got := tr.Suggest("term0", 10); len(got) != 10 || got[0].Weight < got[9].Weight {
		t.Fatalf("Suggest(\"term0\", 10) = %v, want the 10 heaviest of 100,000 terms, heaviest first", got)
	}
	start := time.Now()
	for i := range 2000 {
		tr.Suggest("", 10)
		tr.Suggest("term0", 10)
		if time.Since(start) > time.Second {
			t.Fatalf("%d Suggest calls on a trie of 100,000 terms took over a second: keep each node's top list, so a suggestion walks only the prefix, never the terms below it", 2*(i+1))
		}
	}
}
