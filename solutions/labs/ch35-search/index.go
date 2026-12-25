package search

// Add indexes a document. A document with the same ID is replaced: the old one is deleted first.
// A document with no words is stored too: it counts in the statistics, and it can be deleted.
// Once the buffer holds flushEvery documents, tombstones included, Add seals it, as Flush does. Add
// already holds ix.mu, so it can't call Flush, which takes the lock again and would wait for itself
// forever: put the sealing in an unexported method that both call.
func (ix *Index) Add(doc Doc) {
	ix.mu.Lock()
	defer ix.mu.Unlock()
	ix.deleteLocked(doc.ID)
	b := ix.buffer
	n := int32(len(b.ids))
	tokens := Tokenize(doc.Text)
	positions := map[string][]int32{}
	var order []string // terms in the order they first appear, so postings are built the same way every time
	for _, t := range tokens {
		if _, seen := positions[t.Term]; !seen {
			order = append(order, t.Term)
		}
		positions[t.Term] = append(positions[t.Term], int32(t.Pos))
	}
	for _, term := range order {
		b.postings[term] = append(b.postings[term], posting{doc: n, positions: positions[term]})
	}
	b.ids = append(b.ids, doc.ID)
	b.lengths = append(b.lengths, int32(len(tokens)))
	b.deleted = append(b.deleted, false)
	b.live++
	b.liveLen += int64(len(tokens))
	ix.where[doc.ID] = docRef{seg: b, doc: n}
	if len(b.ids) >= ix.flushEvery {
		ix.flushLocked()
	}
}

// Delete removes a document, and reports whether it was there. The document stays in its segment
// as a tombstone until a merge drops it, but searches skip it at once.
func (ix *Index) Delete(id string) bool {
	ix.mu.Lock()
	defer ix.mu.Unlock()
	return ix.deleteLocked(id)
}

func (ix *Index) deleteLocked(id string) bool {
	ref, ok := ix.where[id]
	if !ok {
		return false
	}
	ref.seg.deleted[ref.doc] = true
	ref.seg.live--
	ref.seg.liveLen -= int64(ref.seg.lengths[ref.doc])
	delete(ix.where, id)
	return true
}

// Flush seals the buffer into a segment, if it holds any documents, and starts a new buffer. When
// that makes more than maxSegments sealed segments, it merges them all into one.
func (ix *Index) Flush() {
	ix.mu.Lock()
	defer ix.mu.Unlock()
	ix.flushLocked()
}

func (ix *Index) flushLocked() {
	if len(ix.buffer.ids) == 0 {
		return
	}
	ix.segments = append(ix.segments, ix.buffer)
	ix.buffer = newSegment()
	if len(ix.segments) > ix.maxSegments {
		ix.mergeLocked()
	}
}

// Merge copies every live document of the sealed segments, oldest segment first, into one new
// segment, numbered afresh, and drops the old segments with their tombstones; with no live
// document, no segment is left. The buffer isn't touched.
func (ix *Index) Merge() {
	ix.mu.Lock()
	defer ix.mu.Unlock()
	ix.mergeLocked()
}

func (ix *Index) mergeLocked() {
	if len(ix.segments) == 0 {
		return
	}
	merged := newSegment()
	for _, s := range ix.segments {
		// renumber maps each live document of s to its number in the merged segment.
		renumber := make([]int32, len(s.ids))
		for n, id := range s.ids {
			if s.deleted[n] {
				renumber[n] = -1
				continue
			}
			renumber[n] = int32(len(merged.ids))
			merged.ids = append(merged.ids, id)
			merged.lengths = append(merged.lengths, s.lengths[n])
			merged.deleted = append(merged.deleted, false)
			merged.live++
			merged.liveLen += int64(s.lengths[n])
			ix.where[id] = docRef{seg: merged, doc: renumber[n]}
		}
		// Segments are merged oldest first, and each one's numbers come after the last one's, so
		// appending keeps every term's postings in document order.
		for term, list := range s.postings {
			for _, p := range list {
				if renumber[p.doc] >= 0 {
					merged.postings[term] = append(merged.postings[term], posting{doc: renumber[p.doc], positions: p.positions})
				}
			}
		}
	}
	ix.segments = nil
	if len(merged.ids) > 0 {
		ix.segments = []*segment{merged}
	}
}
