// Package kv is a log-structured key-value store with a hash index, in the style of Bitcask
// (DDIA chapter 3, "Hash Indexes"). Every write appends a record to the newest segment file; an
// in-memory map says where each key's latest record is; compaction rewrites old segments without
// the records nothing points to.
package kv

import (
	"bytes"
	"errors"
	"fmt"
	"os"
	"path/filepath"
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

// load replays one segment into the index, and returns the segment's size: the offset just past its
// last good record.
//
// TODO: read the records one after another with readRecord(f, offset), from offset 0 until io.EOF.
// A record puts its key in the index at location{id, offset}; a tombstone deletes the key. Then:
//   - In the newest segment, a record that is cut short (io.ErrUnexpectedEOF) or fails its checksum
//     (ErrCorrupt) is what a crash during a write leaves behind. Cut the file back to the last good
//     record with os.Truncate(db.segmentPath(id), offset), and return that offset.
//   - In an older segment, which no crash can leave half-written, it's damage: return an error that
//     wraps ErrCorrupt and names the file and the offset, such as
//     fmt.Errorf("%s at offset %d: %w", segmentName(id), offset, ErrCorrupt).
func (db *DB) load(id int, f *os.File, newest bool) (int64, error) {
	if info, err := f.Stat(); err == nil && info.Size() == 0 {
		return 0, nil // an empty segment, as in a new store, has nothing to load
	}
	return 0, errors.New("load is not written yet, so Open can't read an existing segment")
}

// Get returns the value stored under key, or ErrNotFound.
//
// TODO: hold db.mu for reading (RLock) for all of it. Return ErrClosed once db.closed is set: check it
// under the lock, because Close closes the files under the same lock. Look the key up in db.index, and
// read its record with readRecord from db.readers[loc.segment]. readRecord checks the checksum: pass its
// error on, wrapped, so a damaged record is an ErrCorrupt, never a wrong value. io.EOF and
// io.ErrUnexpectedEOF count as ErrCorrupt here, and so does a record whose key isn't key.
func (db *DB) Get(key string) ([]byte, error) {
	return nil, errors.New("Get is not written yet")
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

// writeBatch appends a batch of records to the newest segment. The writer goroutine calls it.
//
// TODO:
//  1. Encode every record with encodeRecord, into one buffer, and remember where each one starts:
//     db.activeSize plus its position in the buffer.
//  2. Write the buffer with one db.active.Write. If it fails, return its error: the writer then stops
//     the store.
//  3. If db.opts.Sync is set, fsync once with syncFile(db.active), return its error if it fails, then
//     call testHook("synced").
//  4. Only then, holding db.mu for writing (Lock), point the index at the new records: a record puts
//     its key at location{db.activeID, its offset}, and a tombstone deletes the key. Updating the
//     index last means a reader never sees a write that could still be lost.
//  5. Add the buffer's length to db.activeSize. If that reaches db.opts.MaxSegmentBytes, return db.roll().
func (db *DB) writeBatch(batch []request) error {
	return errors.New("writeBatch is not written yet")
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

// compact rewrites every segment but the newest, keeping each key's latest record. It runs on the
// writer goroutine, so no write happens while it works.
//
// TODO: a crash at any step must leave a store that Open reads correctly. So must an error: return the
// first one at once, before the next step. Do it in this order:
//  1. If the newest segment holds anything, db.roll(), so it's empty and every record is in an older one.
//  2. The inputs are every segment older than db.activeID; newest is the newest of them. Read every
//     record of the inputs, oldest segment first, keeping the latest record of each key, tombstones
//     included.
//  3. Write those records to db.segmentPath(newest) + compactSuffix, fsync it with syncFile, close
//     it, and call testHook("compact-written").
//  4. os.Rename that file over db.segmentPath(newest), syncDir(db.dir), and call testHook("compact-renamed").
//  5. Holding db.mu for writing: open the renamed file as the reader for newest, drop the other
//     inputs' readers, and point the index at the new file. Close the old readers.
//  6. Delete the other inputs' files, syncDir(db.dir), and call testHook("compact-deleted").
//
// Why keep the tombstones? A crash between steps 4 and 6 leaves old segments behind, and Open replays
// them. Without the tombstones, a deleted key would come back from them.
func (db *DB) compact() error {
	return errors.New("compact is not written yet")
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
