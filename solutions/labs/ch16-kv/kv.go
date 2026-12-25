// Package kv is a log-structured key-value store with a hash index, in the style of Bitcask
// (DDIA chapter 3, "Hash Indexes"). Every write appends a record to the newest segment file; an
// in-memory map says where each key's latest record is; compaction rewrites old segments without
// the records nothing points to.
package kv

import (
	"bufio"
	"bytes"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"sort"
	"sync"
	"sync/atomic"
)

var (
	ErrNotFound = errors.New("kv: not found")
	ErrClosed   = errors.New("kv: closed")
	ErrBadKey   = errors.New("kv: a key must be 1 to 65,536 bytes, and a value at most 16 MiB")
)

// Options tune a store.
type Options struct {
	MaxSegmentBytes int64 // start a new segment once the newest one is this big; 0 means 1 MiB
	Sync            bool  // fsync before Put and Delete return, so a power cut loses nothing they reported done
}

// Stats describe a store at one moment.
type Stats struct {
	Keys      int   // live keys
	Segments  int   // segment files
	DiskBytes int64 // the segment files' total size
}

// location is where a key's latest record is.
type location struct {
	segment int
	offset  int64
}

// testHook lets the tests watch the store, and crash it at a chosen step. The store calls it with
// "synced" after each fsync of a batch of writes, with "compact-written", "compact-renamed" and
// "compact-deleted" after each step of a compaction, and with "read" before each record it reads.
var testHook = func(step string) {}

// DB is an open store. Its methods are safe to call from many goroutines at once.
type DB struct {
	dir  string
	opts Options

	mu      sync.RWMutex        // guards index and readers: Get takes it to read, the writer to change
	index   map[string]location // every live key's latest record
	readers map[int]*os.File    // every segment, open for reading

	// Only the writer goroutine touches these, so they need no lock.
	active     *os.File // the newest segment, open for appending
	activeID   int
	activeSize int64
	failed     error // set by the first write that fails: from then on, the store only reads

	requests chan request  // to the writer goroutine
	quit     chan struct{} // closed by Close
	stopped  chan struct{} // closed when the writer goroutine has returned
	closed   atomic.Bool
	once     sync.Once
}

// request asks the writer goroutine to write one record, or to compact.
type request struct {
	rec     record
	compact bool
	done    chan error
}

// Open opens the store in dir, creating dir if needed, and rebuilds the index by reading every
// segment, oldest first. Only one process may have a store open at a time. A real engine makes sure of
// that with a lock file; here it's up to you. If Open has to create dir, nothing fsyncs dir's parent.
func Open(dir string, opts Options) (*DB, error) {
	if opts.MaxSegmentBytes <= 0 {
		opts.MaxSegmentBytes = 1 << 20
	}
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return nil, err
	}
	// A compaction that crashed before its rename leaves its temporary file behind. The segments it
	// was replacing are still whole, so the file is just thrown away.
	leftovers, _ := filepath.Glob(filepath.Join(dir, "*"+compactSuffix))
	for _, f := range leftovers {
		if err := os.Remove(f); err != nil {
			return nil, err
		}
	}
	ids, err := listSegments(dir)
	if err != nil {
		return nil, err
	}
	db := &DB{
		dir:      dir,
		opts:     opts,
		index:    map[string]location{},
		readers:  map[int]*os.File{},
		requests: make(chan request),
		quit:     make(chan struct{}),
		stopped:  make(chan struct{}),
	}
	if len(ids) == 0 {
		ids = []int{1}
		f, err := os.OpenFile(db.segmentPath(1), os.O_CREATE|os.O_WRONLY, 0o644)
		if err != nil {
			return nil, err
		}
		f.Close()
	}
	// A new file is safe only once its directory is synced. Do it at every Open: a process killed just
	// after it made a segment never got to.
	if err := syncDir(dir); err != nil {
		return nil, err
	}
	for i, id := range ids {
		f, err := os.Open(db.segmentPath(id))
		if err != nil {
			db.closeReaders()
			return nil, err
		}
		db.readers[id] = f
		size, err := db.load(id, f, i == len(ids)-1)
		if err != nil {
			db.closeReaders()
			return nil, err
		}
		db.activeID, db.activeSize = id, size
	}
	db.active, err = os.OpenFile(db.segmentPath(db.activeID), os.O_WRONLY|os.O_APPEND, 0o644)
	if err != nil {
		db.closeReaders()
		return nil, err
	}
	// A process killed between a write and its fsync leaves records that only the page cache holds. Get is
	// about to return them, so make them durable first.
	if opts.Sync && db.activeSize > 0 {
		if err := syncFile(db.active); err != nil {
			db.active.Close()
			db.closeReaders()
			return nil, err
		}
	}
	go db.writer()
	return db, nil
}

// load replays one segment into the index, and returns the segment's size. In the newest segment, a
// record that is cut short, or fails its checksum, is what a crash during a write leaves behind: the
// file is cut back to the last good record. In an older segment it's damage, and Open fails.
func (db *DB) load(id int, f *os.File, newest bool) (int64, error) {
	var offset int64
	for {
		rec, size, err := readRecord(f, offset)
		if err == io.EOF {
			return offset, nil
		}
		if err != nil {
			bad := errors.Is(err, io.ErrUnexpectedEOF) || errors.Is(err, ErrCorrupt)
			if newest && bad {
				if err := os.Truncate(db.segmentPath(id), offset); err != nil {
					return 0, err
				}
				return offset, nil
			}
			if bad {
				err = ErrCorrupt
			}
			return 0, fmt.Errorf("%s at offset %d: %w", segmentName(id), offset, err)
		}
		if rec.tombstone {
			delete(db.index, rec.key)
		} else {
			db.index[rec.key] = location{id, offset}
		}
		offset += size
	}
}

// Get returns the value stored under key, or ErrNotFound. It checks the record's checksum, so damage
// on disk is an ErrCorrupt, never a wrong value.
func (db *DB) Get(key string) ([]byte, error) {
	db.mu.RLock()
	defer db.mu.RUnlock()
	if db.closed.Load() { // checked under the lock, which Close takes to close the files
		return nil, ErrClosed
	}
	loc, ok := db.index[key]
	if !ok {
		return nil, ErrNotFound
	}
	rec, _, err := readRecord(db.readers[loc.segment], loc.offset)
	if err == nil && rec.key != key {
		err = ErrCorrupt
	}
	if err != nil {
		if errors.Is(err, io.ErrUnexpectedEOF) || errors.Is(err, io.EOF) {
			err = ErrCorrupt // the index points at a record, so a file that ends here is damaged
		}
		return nil, fmt.Errorf("%s at offset %d: %w", segmentName(loc.segment), loc.offset, err)
	}
	return rec.value, nil
}

// Put stores value under key. After an error, the write may or may not have happened: its bytes may be in
// the file already.
func (db *DB) Put(key string, value []byte) error {
	if len(key) == 0 || len(key) > maxKeySize || len(value) > maxValueSize {
		return ErrBadKey
	}
	return db.submit(request{rec: record{key: key, value: bytes.Clone(value)}})
}

// Delete removes key, by writing a tombstone. Deleting a key that isn't there is not an error.
func (db *DB) Delete(key string) error {
	if len(key) == 0 || len(key) > maxKeySize {
		return ErrBadKey
	}
	return db.submit(request{rec: record{key: key, tombstone: true}})
}

// Compact rewrites every segment but the newest one, keeping only each key's latest record, so the
// files stop growing with every overwrite. Writes wait while it runs; reads don't.
func (db *DB) Compact() error {
	return db.submit(request{compact: true})
}

// submit hands a request to the writer goroutine and waits for its answer.
func (db *DB) submit(req request) error {
	if db.closed.Load() {
		return ErrClosed
	}
	req.done = make(chan error, 1)
	select {
	case db.requests <- req:
		return <-req.done
	case <-db.stopped:
		return ErrClosed
	}
}

// writer is the only goroutine that writes to the files. One writer means records never interleave,
// and it lets writes that arrive together share one write and one fsync: a group commit.
func (db *DB) writer() {
	defer close(db.stopped)
	for {
		var first request
		select {
		case first = <-db.requests:
		case <-db.quit:
			return
		}
		if db.failed != nil {
			first.done <- db.failed
			continue
		}
		if first.compact {
			first.done <- db.compact()
			continue
		}
		batch := []request{first}
		var compact *request
	collect:
		for len(batch) < 1000 { // a real engine limits the bytes too: these could be 1,000 large values
			select {
			case r := <-db.requests: // a write that was already waiting joins this batch
				if r.compact {
					compact = &r
					break collect
				}
				batch = append(batch, r)
			default:
				break collect // nothing else is waiting: write what we have
			}
		}
		err := db.writeBatch(batch)
		if err != nil {
			// The file may end in half a record now, and after a failed fsync the next one can succeed
			// although the data was lost. So accept no more writes: a new Open cuts the file back.
			db.failed = fmt.Errorf("kv: reopen the store, it stopped writing after an error: %w", err)
		}
		for _, r := range batch {
			r.done <- err
		}
		if compact != nil {
			if err == nil {
				err = db.compact()
			}
			compact.done <- err
		}
	}
}

// writeBatch appends the batch's records in one write, fsyncs once if opts.Sync is set, and only then
// points the index at them, so a reader never sees a write that could still be lost.
func (db *DB) writeBatch(batch []request) error {
	var buf []byte
	offsets := make([]int64, len(batch))
	for i, r := range batch {
		offsets[i] = db.activeSize + int64(len(buf))
		buf = append(buf, encodeRecord(r.rec)...)
	}
	if _, err := db.active.Write(buf); err != nil {
		return err
	}
	if db.opts.Sync {
		if err := syncFile(db.active); err != nil {
			return err
		}
		testHook("synced")
	}
	db.mu.Lock()
	for i, r := range batch {
		if r.rec.tombstone {
			delete(db.index, r.rec.key)
		} else {
			db.index[r.rec.key] = location{db.activeID, offsets[i]}
		}
	}
	db.mu.Unlock()
	db.activeSize += int64(len(buf))
	if db.activeSize >= db.opts.MaxSegmentBytes {
		return db.roll()
	}
	return nil
}

// roll closes the newest segment for writing and starts the next one.
func (db *DB) roll() error {
	if err := syncFile(db.active); err != nil { // a finished segment is never written again: make it durable
		return err
	}
	if err := db.active.Close(); err != nil {
		return err
	}
	id := db.activeID + 1
	w, err := os.OpenFile(db.segmentPath(id), os.O_CREATE|os.O_EXCL|os.O_WRONLY|os.O_APPEND, 0o644)
	if err != nil {
		return err
	}
	r, err := os.Open(db.segmentPath(id))
	if err != nil {
		w.Close()
		return err
	}
	if err := syncDir(db.dir); err != nil {
		return err
	}
	db.mu.Lock()
	db.readers[id] = r
	db.mu.Unlock()
	db.active, db.activeID, db.activeSize = w, id, 0
	return nil
}

// compact runs on the writer goroutine, so no write happens while it works.
//
// It writes the latest record of every key, tombstones included, to a temporary file; renames that
// file over the newest of the segments it replaces; and only then deletes the older ones. A crash at
// any step leaves a store that Open reads correctly:
//   - before the rename, the old segments are whole, and Open throws the temporary file away;
//   - after the rename, the compacted file holds every key's latest record and is newer than every
//     old segment left, so it wins. Its tombstones are why a deleted key can't come back from them.
func (db *DB) compact() error {
	if db.activeSize > 0 {
		if err := db.roll(); err != nil {
			return err
		}
	}
	db.mu.RLock()
	var inputs []int
	for id := range db.readers {
		if id < db.activeID {
			inputs = append(inputs, id)
		}
	}
	db.mu.RUnlock()
	if len(inputs) == 0 {
		return nil
	}
	sort.Ints(inputs)
	newest := inputs[len(inputs)-1]

	latest := map[string]record{} // a later record of a key replaces an earlier one
	for _, id := range inputs {
		db.mu.RLock()
		f := db.readers[id]
		db.mu.RUnlock()
		for offset := int64(0); ; {
			rec, size, err := readRecord(f, offset)
			if err == io.EOF {
				break
			}
			if err != nil {
				return fmt.Errorf("compacting %s at offset %d: %w", segmentName(id), offset, err)
			}
			latest[rec.key] = rec
			offset += size
		}
	}
	keys := make([]string, 0, len(latest))
	for k := range latest {
		keys = append(keys, k)
	}
	sort.Strings(keys)

	tmpPath := db.segmentPath(newest) + compactSuffix
	tmp, err := os.OpenFile(tmpPath, os.O_CREATE|os.O_TRUNC|os.O_WRONLY, 0o644)
	if err != nil {
		return err
	}
	defer os.Remove(tmpPath) // after an error: the disk may be full. Once renamed, it has another name.
	index := map[string]location{}
	out := bufio.NewWriter(tmp)
	var offset int64
	for _, k := range keys {
		rec := latest[k]
		buf := encodeRecord(rec)
		if _, err := out.Write(buf); err != nil {
			tmp.Close()
			return err
		}
		if !rec.tombstone {
			index[k] = location{newest, offset}
		}
		offset += int64(len(buf))
	}
	if err := out.Flush(); err != nil {
		tmp.Close()
		return err
	}
	if err := syncFile(tmp); err != nil {
		tmp.Close()
		return err
	}
	if err := tmp.Close(); err != nil {
		return err
	}
	testHook("compact-written")

	if err := os.Rename(tmpPath, db.segmentPath(newest)); err != nil {
		return err
	}
	if err := syncDir(db.dir); err != nil {
		return err
	}
	testHook("compact-renamed")

	r, err := os.Open(db.segmentPath(newest))
	if err != nil {
		return err
	}
	db.mu.Lock()
	old := make([]*os.File, 0, len(inputs))
	for _, id := range inputs {
		old = append(old, db.readers[id])
		delete(db.readers, id)
	}
	db.readers[newest] = r
	db.index = index // the newest segment is empty, so every live key is in the compacted file
	db.mu.Unlock()
	for _, f := range old {
		f.Close()
	}
	for _, id := range inputs[:len(inputs)-1] {
		if err := os.Remove(db.segmentPath(id)); err != nil {
			return err
		}
	}
	if err := syncDir(db.dir); err != nil {
		return err
	}
	testHook("compact-deleted")
	return nil
}

// Stats returns the number of live keys and the segments' count and size.
func (db *DB) Stats() Stats {
	db.mu.RLock()
	defer db.mu.RUnlock()
	s := Stats{Keys: len(db.index), Segments: len(db.readers)}
	for id := range db.readers {
		if info, err := os.Stat(db.segmentPath(id)); err == nil {
			s.DiskBytes += info.Size()
		}
	}
	return s
}

// Close waits for the writer to finish, then closes every file. Calls after Close get ErrClosed.
func (db *DB) Close() error {
	var err error
	db.once.Do(func() {
		db.closed.Store(true)
		close(db.quit)
		<-db.stopped
		err = errors.Join(syncFile(db.active), db.active.Close())
		db.closeReaders()
	})
	return err
}

func (db *DB) closeReaders() {
	db.mu.Lock()
	defer db.mu.Unlock()
	for id, f := range db.readers {
		f.Close()
		delete(db.readers, id)
	}
}
