package search

// Add indexes a document. A document with the same ID is replaced: the old one is deleted first.
// A document with no words is stored too: it counts in the statistics, and it can be deleted.
// Once the buffer holds flushEvery documents, tombstones included, Add seals it, as Flush does. Add
// already holds ix.mu, so it can't call Flush, which takes the lock again and would wait for itself
// forever: put the sealing in an unexported method that both call.
//
// TODO (Step 1): under ix.mu, tokenize the text, give the document the buffer's next number, add
// one posting per distinct term (with all its positions), and record its ID, length and deleted
// flag, the buffer's live count and liveLen, and where the document is. Seal the buffer when it's
// full.
//
// TODO (Step 4): delete a document with the same ID first.
func (ix *Index) Add(doc Doc) {
}

// Delete removes a document, and reports whether it was there. The document stays in its segment
// as a tombstone until a merge drops it, but searches skip it at once.
//
// TODO (Step 4).
func (ix *Index) Delete(id string) bool {
	return false
}

// Flush seals the buffer into a segment, if it holds any documents, and starts a new buffer. When
// that makes more than maxSegments sealed segments, it merges them all into one.
//
// TODO (Step 1): seal the buffer. TODO (Step 4): merge when there are too many segments.
func (ix *Index) Flush() {
}

// Merge copies every live document of the sealed segments, oldest segment first, into one new
// segment, numbered afresh, and drops the old segments with their tombstones; with no live
// document, no segment is left. The buffer isn't touched.
//
// TODO (Step 4).
func (ix *Index) Merge() {
}
