package kv

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"sync/atomic"
	"syscall"
	"testing"
	"time"
)

// TestMain doubles as the crash helper: when the crash test runs this test binary again with
// KV_CRASH_DIR set, it opens that store, starts a compaction, and exits at the step named by
// KV_CRASH_STEP. os.Exit runs no deferred code and closes nothing, like a kill -9.
func TestMain(m *testing.M) {
	if dir := os.Getenv("KV_CRASH_DIR"); dir != "" {
		step := os.Getenv("KV_CRASH_STEP")
		db, err := Open(dir, Options{MaxSegmentBytes: 512})
		if err != nil {
			fmt.Fprintln(os.Stderr, "crash helper:", err)
			os.Exit(2)
		}
		testHook = func(s string) {
			if s == step {
				os.Exit(3)
			}
		}
		if err := db.Compact(); err != nil {
			fmt.Fprintln(os.Stderr, "crash helper: Compact:", err)
			os.Exit(2)
		}
		os.Exit(4) // the step never came: testHook wasn't called with it
	}
	os.Exit(m.Run())
}

// watchdog ends the run, with a message, when a test is still going after 30 seconds.
func watchdog(t *testing.T) {
	timer := time.AfterFunc(30*time.Second, func() {
		panic(t.Name() + " is still running after 30 seconds: a call into your code never returned. Look for a loop that never moves its offset forward, or a lock that is never released")
	})
	t.Cleanup(func() { timer.Stop() })
}

func open(t *testing.T, dir string, opts Options) *DB {
	t.Helper()
	watchdog(t)
	db, err := Open(dir, opts)
	if err != nil {
		t.Fatalf("Open: %v", err)
	}
	return db
}

func put(t *testing.T, db *DB, key, value string) {
	t.Helper()
	if err := db.Put(key, []byte(value)); err != nil {
		t.Fatalf("Put(%q): %v", key, err)
	}
}

// want fails unless key holds value; value "" means key must be missing.
func want(t *testing.T, db *DB, key, value string) {
	t.Helper()
	got, err := db.Get(key)
	if value == "" {
		if !errors.Is(err, ErrNotFound) {
			t.Fatalf("Get(%q): got %q, %v; want ErrNotFound", key, got, err)
		}
		return
	}
	if err != nil || string(got) != value {
		t.Fatalf("Get(%q): got %q, %v; want %q", key, got, err, value)
	}
}

// setHook replaces testHook for one test.
func setHook(t *testing.T, hook func(string)) {
	old := testHook
	testHook = hook
	t.Cleanup(func() { testHook = old })
}

// syncLog records every fsync, and the steps testHook reports, in order.
type syncLog struct {
	mu     sync.Mutex
	events []string
	size   int64                   // the size of the last file fsynced, at that moment
	files  []*os.File              // every file fsynced
	folder []string                // what the folder held the last time it was fsynced
	fail   func(name string) error // called before each fsync, with a file's name or "folder"; its error is the fsync's
}

// failWith sets fail.
func (l *syncLog) failWith(fail func(name string) error) {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.fail = fail
}

// before runs before each fsync: it logs it, and fails it if the test says so.
func (l *syncLog) before(name string, f *os.File) error {
	l.mu.Lock()
	l.events = append(l.events, "fsync "+name)
	if f != nil {
		info, err := f.Stat()
		if err == nil {
			l.size = info.Size()
		}
		l.files = append(l.files, f)
	}
	fail := l.fail
	l.mu.Unlock()
	if fail == nil {
		return nil
	}
	return fail(name)
}

func (l *syncLog) lastSize() int64 {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.size
}

func (l *syncLog) add(event string) {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.events = append(l.events, event)
}

// take returns the events so far, and starts a new list.
func (l *syncLog) take() []string {
	l.mu.Lock()
	defer l.mu.Unlock()
	events := l.events
	l.events = nil
	return events
}

// recordSyncs makes syncFile and syncDir log "fsync <file name>" and "fsync folder" for one test,
// before they fsync for real.
func recordSyncs(t *testing.T, log *syncLog) {
	file, folder := syncFile, syncDir
	syncFile = func(f *os.File) error {
		if err := log.before(filepath.Base(f.Name()), f); err != nil {
			return err
		}
		return file(f)
	}
	syncDir = func(dir string) error {
		if err := log.before("folder", nil); err != nil {
			return err
		}
		all, _ := filepath.Glob(filepath.Join(dir, "*"))
		log.mu.Lock()
		log.folder = all
		log.mu.Unlock()
		return folder(dir)
	}
	t.Cleanup(func() { syncFile, syncDir = file, folder })
}

// count returns how many of events end in suffix.
func count(events []string, suffix string) int {
	n := 0
	for _, e := range events {
		if strings.HasSuffix(e, suffix) {
			n++
		}
	}
	return n
}

var errDisk = errors.New("input/output error")

// fullDisk makes every write past the first n bytes of a file fail, as on a full disk: the bytes that fit
// are written, and the rest are not. The function it returns gives the space back.
func fullDisk(t *testing.T, n uint64) func() {
	t.Helper()
	var old syscall.Rlimit
	if err := syscall.Getrlimit(syscall.RLIMIT_FSIZE, &old); err != nil {
		t.Fatal(err)
	}
	set := func(cur uint64) {
		if err := syscall.Setrlimit(syscall.RLIMIT_FSIZE, &syscall.Rlimit{Cur: cur, Max: old.Max}); err != nil {
			t.Fatal(err)
		}
	}
	set(n)
	t.Cleanup(func() { set(old.Cur) })
	return func() { set(old.Cur) }
}

func segmentFiles(t *testing.T, dir string) []string {
	t.Helper()
	files, err := filepath.Glob(filepath.Join(dir, "*.seg"))
	if err != nil {
		t.Fatal(err)
	}
	return files
}

func TestPutGetAndOverwrite(t *testing.T) {
	db := open(t, t.TempDir(), Options{})
	defer db.Close()
	want(t, db, "missing", "")
	put(t, db, "a", "1")
	put(t, db, "b", "2")
	put(t, db, "a", "3")
	want(t, db, "a", "3")
	want(t, db, "b", "2")
	if got := db.Stats().Keys; got != 2 {
		t.Fatalf("Stats().Keys = %d, want 2", got)
	}
	for name, err := range map[string]error{
		"an empty key":                   db.Put("", []byte("x")),
		"a key over 65,536 bytes":        db.Put(strings.Repeat("k", maxKeySize+1), nil),
		"a value over 16 MiB":            db.Put("big", make([]byte, maxValueSize+1)),
		"Delete's key over 65,536 bytes": db.Delete(strings.Repeat("k", maxKeySize+1)),
	} {
		if !errors.Is(err, ErrBadKey) {
			t.Fatalf("%s: %v, want ErrBadKey", name, err)
		}
	}
	put(t, db, "empty", "")
	if got, err := db.Get("empty"); err != nil || len(got) != 0 {
		t.Fatalf("Get of an empty value: %q, %v; want an empty value and no error. An empty value isn't a delete", got, err)
	}

	// Two Gets read at the same time: each waits, inside its read, until the other is there too.
	var reading atomic.Int32
	var alone atomic.Bool
	both := make(chan struct{})
	setHook(t, func(step string) {
		if step != "read" {
			return
		}
		if reading.Add(1) == 2 {
			close(both)
		}
		select {
		case <-both:
		case <-time.After(time.Second):
			alone.Store(true)
		}
	})
	var wg sync.WaitGroup
	for range 2 {
		wg.Add(1)
		go func() { defer wg.Done(); db.Get("a") }()
	}
	wg.Wait()
	if alone.Load() {
		t.Fatalf("one Get waited for another to finish: take db.mu with RLock, which readers share")
	}
}

func TestDelete(t *testing.T) {
	db := open(t, t.TempDir(), Options{})
	defer db.Close()
	put(t, db, "a", "1")
	if err := db.Delete("a"); err != nil {
		t.Fatal(err)
	}
	want(t, db, "a", "")
	if err := db.Delete("never-there"); err != nil {
		t.Fatalf("deleting a missing key: %v, want no error", err)
	}
	put(t, db, "a", "again")
	want(t, db, "a", "again")

	// One batch can hold several writes of a key: the last one wins, as it will when Open replays them.
	batch := func(recs ...record) {
		t.Helper()
		var reqs []request
		for _, rec := range recs {
			reqs = append(reqs, request{rec: rec})
		}
		if err := db.writeBatch(reqs); err != nil { // the writer goroutine is idle, so the test may call it
			t.Fatalf("writeBatch: %v", err)
		}
	}
	batch(record{key: "x", value: []byte("1")}, record{key: "x", tombstone: true})
	want(t, db, "x", "")
	batch(record{key: "x", tombstone: true}, record{key: "x", value: []byte("2")}, record{key: "x", value: []byte("3")})
	want(t, db, "x", "3")
	batch(record{key: "new", value: []byte("1")}, record{key: "new", tombstone: true})
	db.Close()
	data, _ := os.ReadFile(segmentFiles(t, db.dir)[0])
	if !bytes.HasSuffix(data, encodeRecord(record{key: "new", tombstone: true})) {
		t.Fatalf("a Put and a Delete of the same new key, in one batch: the tombstone wasn't written, so the key would come back when the store is opened again")
	}
}

func TestReopenRebuildsTheIndex(t *testing.T) {
	dir := t.TempDir()
	db := open(t, dir, Options{})
	put(t, db, "a", "1")
	put(t, db, "b", "2")
	put(t, db, "a", "3")
	db.Delete("b")
	put(t, db, "c", "4")
	db.Close()
	db = open(t, dir, Options{})
	defer db.Close()
	want(t, db, "a", "3")
	want(t, db, "b", "") // its tombstone must outlive the restart
	want(t, db, "c", "4")

	// A process killed between a write and its fsync leaves a record that only the page cache holds. A
	// store with Sync must fsync it before a Get can return it.
	put(t, db, "empty", "")
	db.Close()
	f, _ := os.OpenFile(segmentFiles(t, dir)[0], os.O_WRONLY|os.O_APPEND, 0)
	f.Write(encodeRecord(record{key: "d", value: []byte("5")}))
	f.Close()
	var log syncLog
	recordSyncs(t, &log)
	db = open(t, dir, Options{Sync: true})
	defer db.Close()
	want(t, db, "d", "5")
	if events := log.take(); count(events, ".seg") == 0 || count(events, "folder") == 0 {
		t.Fatalf("Open fsynced only %v before a Get returned a record that may not be on the disk: it should fsync the newest segment and the folder", events)
	}
	if got, err := db.Get("empty"); err != nil || len(got) != 0 {
		t.Fatalf("Get of an empty value after a restart: %q, %v; want an empty value and no error", got, err)
	}
}

func TestSegmentsRollOver(t *testing.T) {
	var log syncLog
	recordSyncs(t, &log)
	dir := t.TempDir()
	db := open(t, dir, Options{MaxSegmentBytes: 1024})
	log.take()
	for i := range 200 {
		put(t, db, fmt.Sprintf("key-%03d", i), fmt.Sprintf("value-%03d-%s", i, strings.Repeat("x", 20)))
	}
	if n := len(segmentFiles(t, dir)); n < 5 {
		t.Fatalf("200 records of about 50 bytes with MaxSegmentBytes 1024 made %d segment files, want at least 5", n)
	}
	if s := db.Stats(); s.Segments != len(segmentFiles(t, dir)) {
		t.Fatalf("Stats().Segments = %d, but there are %d segment files", s.Segments, len(segmentFiles(t, dir)))
	}
	events, full := log.take(), len(segmentFiles(t, dir))-1
	if n := count(events, ".seg"); n != full || count(events, "folder") != full {
		t.Fatalf("with Sync off, %d segments filled up: %d fsyncs of a segment and %d of the folder, want one of each per full segment. writeBatch fsyncs only if db.opts.Sync is set", full, n, count(events, "folder"))
	}
	for _, f := range log.files {
		if _, err := f.Stat(); f != db.active && !errors.Is(err, os.ErrClosed) {
			t.Fatalf("%s is full, but the file it was written through is still open", filepath.Base(f.Name()))
		}
	}
	db.Close()
	db = open(t, dir, Options{MaxSegmentBytes: 1024})
	defer db.Close()
	for i := range 200 {
		want(t, db, fmt.Sprintf("key-%03d", i), fmt.Sprintf("value-%03d-%s", i, strings.Repeat("x", 20)))
	}

	exact := open(t, t.TempDir(), Options{MaxSegmentBytes: int64(len(encodeRecord(record{key: "a", value: []byte("1")})))})
	defer exact.Close()
	put(t, exact, "a", "1") // reaches the limit exactly
	if n := exact.Stats().Segments; n != 2 {
		t.Fatalf("a segment that has reached MaxSegmentBytes is full, but there are %d segments, want 2: roll at the end of writeBatch, once activeSize reaches the limit", n)
	}

	log.failWith(func(string) error { return errDisk })
	var err error
	for i := 0; i < 50 && err == nil; i++ { // enough to fill a segment
		err = db.Put(fmt.Sprintf("more-%d", i), []byte(strings.Repeat("x", 40)))
	}
	if err == nil {
		t.Fatalf("a full segment's fsync failed, and no Put returned an error: return what db.roll returns")
	}
}

func TestATornWriteIsCutOff(t *testing.T) {
	for _, tail := range []struct {
		name  string
		bytes []byte
	}{
		{"half a record", encodeRecord(record{key: "d", value: []byte("never finished")})[:20]},
		{"a record with a bad checksum", append([]byte{0, 0, 0, 0}, encodeRecord(record{key: "d", value: []byte("garbled")})[4:]...)},
	} {
		t.Run(tail.name, func(t *testing.T) {
			dir := t.TempDir()
			db := open(t, dir, Options{})
			put(t, db, "a", "1")
			put(t, db, "b", "2")
			db.Close()
			files := segmentFiles(t, dir)
			last := files[len(files)-1]
			before, _ := os.Stat(last)
			f, _ := os.OpenFile(last, os.O_WRONLY|os.O_APPEND, 0)
			f.Write(tail.bytes) // what a crash in the middle of a write leaves
			f.Close()

			db, err := Open(dir, Options{})
			if err != nil {
				t.Fatalf("Open after a torn write at the end of the newest segment: %v. That's a crash's leftover, not damage: cut it off", err)
			}
			want(t, db, "a", "1")
			want(t, db, "b", "2")
			want(t, db, "d", "")
			if after, _ := os.Stat(last); after.Size() != before.Size() {
				t.Fatalf("the newest segment is %d bytes after Open, want %d: cut the file back to its last good record", after.Size(), before.Size())
			}
			put(t, db, "e", "5")
			want(t, db, "e", "5") // before a restart too: Open must have set where the next write goes
			db.Close()
			db = open(t, dir, Options{})
			defer db.Close()
			want(t, db, "e", "5") // written after the cut, so it must not sit behind garbage
			want(t, db, "a", "1")

			// A disk that can't be read says nothing about the data: load must not cut anything off.
			before, _ = os.Stat(last)
			unreadable, _ := os.Open(last)
			unreadable.Close()
			_, err = db.load(1, unreadable, true)
			if after, _ := os.Stat(last); err == nil || errors.Is(err, ErrCorrupt) || after.Size() != before.Size() {
				t.Fatalf("load of a file it can't read: %v, and the segment went from %d to %d bytes; want the read's own error and the file left alone. Only io.ErrUnexpectedEOF and ErrCorrupt mean a torn write", err, before.Size(), after.Size())
			}
			db.Close()
			f, _ = os.OpenFile(last, os.O_WRONLY|os.O_APPEND, 0)
			f.Write(tail.bytes)
			f.Close()
			torn, _ := os.Open(last)
			defer torn.Close()
			os.Rename(last, last+".away") // so the file can't be cut
			if _, err := db.load(1, torn, true); err == nil {
				t.Fatalf("load returned no error, though it couldn't cut off the torn write: the next record would go behind it. Return os.Truncate's error")
			}
			os.Rename(last+".away", last)
		})
	}
	t.Run("a full disk", func(t *testing.T) {
		dir := t.TempDir()
		db := open(t, dir, Options{Sync: true})
		put(t, db, "a", "1")
		free := fullDisk(t, 100)
		err := db.Put("b", []byte(strings.Repeat("v", 200)))
		free()
		if err == nil {
			t.Fatalf("Put returned nil, though the disk had room for half its record: return the error of db.active.Write")
		}
		want(t, db, "a", "1")
		want(t, db, "b", "")
		later := db.Put("c", []byte("3")) // there's room again, but the file ends in half a record
		db.Close()
		db = open(t, dir, Options{Sync: true})
		defer func() { db.Close() }()
		want(t, db, "a", "1")
		want(t, db, "b", "")
		if later == nil {
			want(t, db, "c", "3") // it was reported done
		}
		put(t, db, "d", "4")
		db.Close()
		db = open(t, dir, Options{Sync: true})
		want(t, db, "d", "4")
	})
}

// damage flips one byte of value in the segment file that holds it.
func damage(t *testing.T, dir, value string) {
	t.Helper()
	for _, path := range segmentFiles(t, dir) {
		data, _ := os.ReadFile(path)
		if i := bytes.Index(data, []byte(value)); i >= 0 {
			f, _ := os.OpenFile(path, os.O_WRONLY, 0)
			f.WriteAt([]byte{data[i] ^ 0xff}, int64(i))
			f.Close()
			return
		}
	}
	t.Fatalf("no segment holds %q", value)
}

func TestGetDetectsACorruptRecord(t *testing.T) {
	dir := t.TempDir()
	db := open(t, dir, Options{MaxSegmentBytes: 256})
	defer db.Close()
	for i := range 20 {
		put(t, db, fmt.Sprintf("k%02d", i), fmt.Sprintf("value-of-k%02d-%s", i, strings.Repeat("y", 30)))
	}
	damage(t, dir, "value-of-k05") // a bit flips on disk while the store is open
	got, err := db.Get("k05")
	if !errors.Is(err, ErrCorrupt) {
		t.Fatalf("Get of a damaged record: got %q, %v; want an error matching ErrCorrupt. Check the checksum on every read", got, err)
	}
	want(t, db, "k06", fmt.Sprintf("value-of-k06-%s", strings.Repeat("y", 30)))

	// A disk can also put good bytes in the wrong place: here k07's record lands on k08's.
	rec := func(key string) []byte {
		return encodeRecord(record{key: key, value: []byte("value-of-" + key + "-" + strings.Repeat("y", 30))})
	}
	for _, path := range segmentFiles(t, dir) {
		data, _ := os.ReadFile(path)
		if i := bytes.Index(data, rec("k08")); i >= 0 {
			f, _ := os.OpenFile(path, os.O_WRONLY, 0)
			f.WriteAt(rec("k07"), int64(i))
			f.Close()
		}
	}
	if got, err := db.Get("k08"); !errors.Is(err, ErrCorrupt) || got != nil {
		t.Fatalf("Get(\"k08\") found k07's record there: got %q, %v; want no value and an error matching ErrCorrupt. The checksum is right, so compare the key too", got, err)
	}

	dir = t.TempDir() // a record whose end is missing is damaged too
	short := open(t, dir, Options{})
	defer short.Close()
	put(t, short, "a", strings.Repeat("v", 100))
	files := segmentFiles(t, dir)
	info, _ := os.Stat(files[0])
	os.Truncate(files[0], info.Size()-10)
	if got, err := short.Get("a"); !errors.Is(err, ErrCorrupt) {
		t.Fatalf("Get of a record cut short: got %q, %v; want an error matching ErrCorrupt. io.ErrUnexpectedEOF counts as ErrCorrupt", got, err)
	}
	os.Truncate(files[0], 0)
	if got, err := short.Get("a"); !errors.Is(err, ErrCorrupt) {
		t.Fatalf("Get of a record that is gone from its file: got %q, %v; want an error matching ErrCorrupt. The index says a record is there, so io.EOF counts as ErrCorrupt too", got, err)
	}
	short.readers[1].Close() // a read that fails says nothing about the data
	if got, err := short.Get("a"); !errors.Is(err, os.ErrClosed) || errors.Is(err, ErrCorrupt) {
		t.Fatalf("Get from a file it can't read: got %q, %v; want the read's own error, wrapped", got, err)
	}
}

func TestOpenRefusesADamagedOldSegment(t *testing.T) {
	for _, harm := range []struct {
		name string
		do   func(t *testing.T, dir string)
	}{
		{"a flipped byte", func(t *testing.T, dir string) { damage(t, dir, "value-of-k00") }},
		{"a record cut short", func(t *testing.T, dir string) {
			oldest := segmentFiles(t, dir)[0]
			info, _ := os.Stat(oldest)
			os.Truncate(oldest, info.Size()-5)
		}},
	} {
		t.Run(harm.name, func(t *testing.T) {
			dir := t.TempDir()
			db := open(t, dir, Options{MaxSegmentBytes: 256})
			for i := range 20 {
				put(t, db, fmt.Sprintf("k%02d", i), fmt.Sprintf("value-of-k%02d-%s", i, strings.Repeat("y", 30)))
			}
			db.Close()
			harm.do(t, dir) // in the oldest segment, which no crash can leave half-written
			db, err := Open(dir, Options{MaxSegmentBytes: 256})
			if err == nil {
				db.Close()
				t.Fatalf("Open succeeded with %s in an old segment: only the newest segment can end in a torn write", harm.name)
			}
			if !errors.Is(err, ErrCorrupt) {
				t.Fatalf("Open: %v; want an error matching ErrCorrupt", err)
			}
			if !strings.Contains(err.Error(), "000001.seg at offset ") {
				t.Fatalf("Open: %v; want the file and the offset of the damage in the message", err)
			}
		})
	}
}

func TestCompactionReclaimsSpace(t *testing.T) {
	var log syncLog
	recordSyncs(t, &log)
	var db *DB
	var old []*os.File // the segments being compacted, as Get reads them
	var newFile int64  // the new file's size when it was fsynced
	var waited, early string
	setHook(t, func(step string) {
		if !strings.HasPrefix(step, "compact-") {
			return
		}
		log.add(step)
		log.mu.Lock()
		temporary, segments := count(log.folder, compactSuffix), count(log.folder, ".seg") // at the last folder fsync
		log.mu.Unlock()
		switch step {
		case "compact-written":
			newFile = log.lastSize()
		case "compact-renamed":
			if temporary > 0 {
				early = "fsynced the folder before it renamed the file: a power cut can still undo the rename"
			}
		case "compact-deleted":
			if segments != 2 {
				early = "fsynced the folder before it deleted the old segments: a power cut can bring them back"
			}
		}
		read := make(chan struct{})
		go func() {
			defer close(read)
			db.Get("k19")
			if step == "compact-written" {
				db.mu.RLock()
				defer db.mu.RUnlock()
				for id, f := range db.readers {
					if id < db.activeID {
						old = append(old, f)
					}
				}
			}
		}()
		select {
		case <-read:
		case <-time.After(time.Second):
			waited = step
		}
	})
	dir := t.TempDir()
	db = open(t, dir, Options{MaxSegmentBytes: 4096})
	big := strings.Repeat("z", 100)
	for round := range 50 {
		for i := range 20 {
			put(t, db, fmt.Sprintf("k%02d", i), fmt.Sprintf("%s-%02d", big, round))
		}
	}
	for i := range 5 {
		db.Delete(fmt.Sprintf("k%02d", i))
	}
	put(t, db, "empty", "")
	before := db.Stats()
	log.take()
	if err := db.Compact(); err != nil {
		t.Fatalf("Compact: %v", err)
	}
	checkCompactionSyncs(t, log.take())
	if early != "" {
		t.Fatalf("the compaction %s", early)
	}
	if waited != "" {
		t.Fatalf("at %s, a Get waited for the compaction: hold db.mu only to look at db.readers and to swap the files in", waited)
	}
	after := db.Stats()
	if newFile != after.DiskBytes {
		t.Fatalf("the compacted file was %d bytes at its fsync, and is %d now: flush everything into it before you fsync it", newFile, after.DiskBytes)
	}
	for _, f := range append(old, log.files...) {
		if _, err := f.Stat(); f != db.active && !errors.Is(err, os.ErrClosed) {
			t.Fatalf("%s is still open after the compaction: close the temporary file, and the readers of the segments it replaced", filepath.Base(f.Name()))
		}
	}
	if files := len(segmentFiles(t, dir)); after.Segments != 2 || files != 2 {
		t.Fatalf("after the compaction, Stats().Segments = %d and the folder holds %d segment files, want 2: the compacted one and the empty newest one", after.Segments, files)
	}
	if name := filepath.Base(segmentFiles(t, dir)[0]); name != segmentName(db.activeID-1) {
		t.Fatalf("the compacted file is %s, want %s, the newest it replaced: the deletes may reach the disk in any order, and an old segment with a higher number would win over it", name, segmentName(db.activeID-1))
	}
	if after.DiskBytes*10 > before.DiskBytes {
		t.Fatalf("compaction left %d of %d bytes: it should keep only each key's latest record", after.DiskBytes, before.DiskBytes)
	}
	if after.Keys != 16 {
		t.Fatalf("Stats().Keys = %d after compaction, want 16", after.Keys)
	}
	check := func(db *DB) {
		for i := range 20 {
			if i < 5 {
				want(t, db, fmt.Sprintf("k%02d", i), "")
			} else {
				want(t, db, fmt.Sprintf("k%02d", i), big+"-49")
			}
		}
	}
	check(db)
	if got, err := db.Get("empty"); err != nil || len(got) != 0 {
		t.Fatalf("Get of an empty value after a compaction: %q, %v; want an empty value and no error", got, err)
	}
	if err := db.Compact(); err != nil {
		t.Fatalf("a second Compact: %v", err)
	}
	if s := db.Stats(); s.Keys != after.Keys || s.Segments != after.Segments || s.DiskBytes > after.DiskBytes {
		t.Fatalf("a second Compact, with nothing new to do, went from %+v to %+v", after, s)
	}
	put(t, db, "k10", "after the compaction") // the newest write must still win after a restart
	db.Close()
	db = open(t, dir, Options{MaxSegmentBytes: 4096})
	defer db.Close()
	want(t, db, "k10", "after the compaction")
	want(t, db, "k00", "")
	want(t, db, "k19", big+"-49")

	one := open(t, t.TempDir(), Options{}) // everything in one segment
	defer one.Close()
	for i := range 50 {
		put(t, one, "a", fmt.Sprintf("%02d", i))
	}
	size := one.Stats().DiskBytes
	if err := one.Compact(); err != nil {
		t.Fatalf("Compact: %v", err)
	}
	if got := one.Stats().DiskBytes; got != size/50 {
		t.Fatalf("one segment holds 50 records of one key, %d bytes; after a compaction, %d bytes, want %d", size, got, size/50)
	}

	// A Compact that arrives behind a Put, while the writer is busy, runs after that Put's batch.
	busy := open(t, t.TempDir(), Options{Sync: true})
	defer busy.Close()
	holding, release := make(chan struct{}), make(chan struct{})
	var held atomic.Bool
	log.failWith(func(string) error {
		if held.CompareAndSwap(false, true) {
			close(holding)
			<-release
		}
		return nil
	})
	compacted := make(chan error, 1)
	go busy.Put("a", []byte("1"))
	<-holding
	go busy.Put("a", []byte("2"))
	time.Sleep(50 * time.Millisecond)
	go func() { compacted <- busy.Compact() }()
	time.Sleep(50 * time.Millisecond)
	close(release)
	if err := <-compacted; err != nil || busy.Stats().Segments != 2 {
		t.Fatalf("Compact behind a waiting Put: %v, and %d segments, want no error and 2", err, busy.Stats().Segments)
	}
	want(t, busy, "a", "2")
}

// checkCompactionSyncs fails unless a compaction's fsyncs came in the order that survives a power cut:
// the new file before the rename, and the folder after the rename and after the deletes. A killed
// process can't show these: the page cache keeps what it was given, so only a power cut would.
func checkCompactionSyncs(t *testing.T, events []string) {
	t.Helper()
	at := func(want string) int {
		for i, e := range events {
			if e == want {
				return i
			}
		}
		t.Fatalf("Compact didn't call testHook(%q). It called, and fsynced, in this order: %v", want, events)
		return -1
	}
	written, renamed, deleted := at("compact-written"), at("compact-renamed"), at("compact-deleted")
	has := func(events []string, match func(string) bool) bool {
		for _, e := range events {
			if match(e) {
				return true
			}
		}
		return false
	}
	if !has(events[:written], func(e string) bool { return strings.HasSuffix(e, compactSuffix) }) {
		t.Fatalf("the compacted file wasn't fsynced before compact-written: fsync it with syncFile, or after a power cut the rename can point at a file that is missing its data. Order: %v", events)
	}
	folder := func(e string) bool { return e == "fsync folder" }
	if !has(events[written:renamed], folder) {
		t.Fatalf("the folder wasn't fsynced between the rename and compact-renamed: call syncDir(db.dir), or a power cut can undo the rename. Order: %v", events)
	}
	if !has(events[renamed:deleted], folder) {
		t.Fatalf("the folder wasn't fsynced between the deletes and compact-deleted: call syncDir(db.dir) after deleting the old segments. Order: %v", events)
	}
}

func TestCompactionSurvivesACrashAtEveryStep(t *testing.T) {
	for _, step := range []string{"compact-written", "compact-renamed", "compact-deleted"} {
		t.Run(step, func(t *testing.T) {
			dir := t.TempDir()
			db := open(t, dir, Options{MaxSegmentBytes: 512})
			put(t, db, "first", "written once") // its only record is in the oldest segment
			for i := range 10 {
				put(t, db, fmt.Sprintf("gone-%d", i), "v1")
			}
			for round := range 3 {
				for i := range 30 {
					put(t, db, fmt.Sprintf("keep-%02d", i), fmt.Sprintf("round-%d", round))
				}
			}
			for i := range 10 {
				db.Delete(fmt.Sprintf("gone-%d", i))
			}
			db.Close()
			oldest := segmentFiles(t, dir)[0] // compaction may delete it only after the rename

			ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
			defer cancel()
			cmd := exec.CommandContext(ctx, os.Args[0], "-test.run=^$") // killed if Compact never ends
			cmd.WaitDelay = 5 * time.Second
			cmd.Env = append(os.Environ(), "KV_CRASH_DIR="+dir, "KV_CRASH_STEP="+step)
			out, err := cmd.CombinedOutput()
			if ctx.Err() != nil {
				t.Fatalf("the crash helper's Compact ran for 30 s without reaching %s: is a loop stuck?\n%s", step, out)
			}
			var exit *exec.ExitError
			if !errors.As(err, &exit) || exit.ExitCode() != 3 {
				if errors.As(err, &exit) && exit.ExitCode() == 4 {
					t.Fatalf("Compact finished without calling testHook(%q): call it right after that step", step)
				}
				t.Fatalf("the crash helper didn't crash at %s: %v\n%s", step, err, out)
			}
			if _, err := os.Stat(oldest); step != "compact-deleted" && err != nil {
				t.Fatalf("at %s, the oldest segment was already gone: delete the old segments only after the rename, so a crash between them loses nothing", step)
			}

			db, err = Open(dir, Options{MaxSegmentBytes: 512})
			if err != nil {
				t.Fatalf("Open after a crash at %s: %v", step, err)
			}
			defer db.Close()
			want(t, db, "first", "written once")
			for i := range 30 {
				want(t, db, fmt.Sprintf("keep-%02d", i), "round-2")
			}
			for i := range 10 {
				key := fmt.Sprintf("gone-%d", i)
				if got, err := db.Get(key); err == nil {
					t.Fatalf("after a crash at %s, %q came back as %q, though it was deleted", step, key, got)
				}
			}
			all, _ := filepath.Glob(filepath.Join(dir, "*"))
			for _, f := range all {
				if !strings.HasSuffix(f, ".seg") {
					t.Fatalf("after recovering, %s is left in the folder: name the temporary file segmentPath(newest) + compactSuffix, so Open finds it and removes it", filepath.Base(f))
				}
			}
			if err := db.Compact(); err != nil {
				t.Fatalf("a compaction after recovering: %v", err)
			}
			want(t, db, "keep-29", "round-2")
		})
	}

	// An error at a step must lose nothing either: Compact returns it, the store goes on from the old
	// segments, and a later Compact finishes the work.
	for _, fault := range []struct {
		name  string
		cause func(t *testing.T, log *syncLog, oldest string) (undo func())
	}{
		{"the new file's fsync fails", func(t *testing.T, log *syncLog, _ string) func() {
			log.failWith(func(name string) error {
				if strings.HasSuffix(name, compactSuffix) {
					return errDisk
				}
				return nil
			})
			return func() { log.failWith(nil) }
		}},
		{"the folder's fsync fails after the rename", func(t *testing.T, log *syncLog, _ string) func() {
			var written atomic.Bool
			setHook(t, func(step string) { written.CompareAndSwap(false, step == "compact-written") })
			log.failWith(func(name string) error {
				if name == "folder" && written.Load() {
					return errDisk
				}
				return nil
			})
			return func() { log.failWith(nil) }
		}},
		{"the disk is full", func(t *testing.T, _ *syncLog, _ string) func() { return fullDisk(t, 200) }},
		{"an old segment is damaged", func(t *testing.T, _ *syncLog, oldest string) func() {
			good, _ := os.ReadFile(oldest)
			damage(t, filepath.Dir(oldest), "written once")
			return func() { os.WriteFile(oldest, good, 0o644) }
		}},
		{"an old segment is cut short", func(t *testing.T, _ *syncLog, oldest string) func() {
			good, _ := os.ReadFile(oldest)
			os.Truncate(oldest, int64(len(good))-5)
			return func() { os.WriteFile(oldest, good, 0o644) }
		}},
		{"the newest segment's fsync fails", func(t *testing.T, log *syncLog, _ string) func() {
			log.failWith(func(name string) error {
				if strings.HasSuffix(name, ".seg") {
					return errDisk
				}
				return nil
			})
			return func() { log.failWith(nil) }
		}},
		{"the rename fails", func(t *testing.T, _ *syncLog, oldest string) func() {
			var undo func()
			setHook(t, func(step string) {
				files, _ := filepath.Glob(filepath.Join(filepath.Dir(oldest), "*"+compactSuffix))
				if step != "compact-written" || len(files) == 0 || undo != nil {
					return
				}
				target := strings.TrimSuffix(files[0], compactSuffix)
				good, _ := os.ReadFile(target)
				os.Remove(target) // the store still has it open; a folder that isn't empty takes its name
				os.MkdirAll(filepath.Join(target, "in the way"), 0o755)
				undo = func() { os.RemoveAll(target); os.WriteFile(target, good, 0o644) }
			})
			return func() {
				if undo != nil {
					undo()
				}
			}
		}},
		{"an old segment can't be deleted", func(t *testing.T, _ *syncLog, oldest string) func() {
			os.Remove(oldest) // the store still has it open; a folder that isn't empty takes its name
			os.MkdirAll(filepath.Join(oldest, "in the way"), 0o755)
			return func() { os.RemoveAll(oldest) }
		}},
	} {
		t.Run(fault.name, func(t *testing.T) {
			var log syncLog
			recordSyncs(t, &log)
			dir := t.TempDir()
			db := open(t, dir, Options{MaxSegmentBytes: 512})
			defer func() { db.Close() }()
			put(t, db, "first", "written once")
			long := "a value that is longer than the next one"
			for i := range 61 { // the last one leaves the newest segment with something in it
				put(t, db, fmt.Sprintf("keep-%02d", i%30), long)
			}
			oldest := segmentFiles(t, dir)[0]
			undo := fault.cause(t, &log, oldest)
			err := db.Compact()
			_, gone := os.Stat(oldest)
			undo()
			if err == nil {
				t.Fatalf("Compact returned nil, though %s: check every error", fault.name)
			}
			if gone != nil {
				t.Fatalf("%s, and Compact had deleted the oldest segment by then: delete nothing until every step before it has worked", fault.name)
			}
			check := func(value string) {
				t.Helper()
				want(t, db, "first", "written once")
				for i := range 30 {
					want(t, db, fmt.Sprintf("keep-%02d", i), value)
				}
			}
			check(long)
			if err := db.Compact(); err != nil {
				t.Fatalf("the next Compact, with nothing wrong any more: %v", err)
			}
			check(long)
			for i := range 30 {
				put(t, db, fmt.Sprintf("keep-%02d", i), "short")
			}
			check("short")
			if err := db.Compact(); err != nil {
				t.Fatalf("a third Compact: %v", err)
			}
			db.Close()
			db = open(t, dir, Options{MaxSegmentBytes: 512})
			check("short")
		})
	}
}

func TestWritesThatArriveTogetherShareAnFsync(t *testing.T) {
	var log syncLog
	recordSyncs(t, &log)
	var syncs atomic.Int32
	var db *DB
	dir := t.TempDir()
	var order string // what the first fsync found, checked once the first Put returns
	setHook(t, func(step string) {
		if step != "synced" {
			return
		}
		if syncs.Add(1) == 1 {
			files, _ := filepath.Glob(filepath.Join(dir, "*.seg"))
			info, _ := os.Stat(files[len(files)-1])
			if info.Size() == 0 || log.lastSize() != info.Size() {
				order = fmt.Sprintf("the segment was %d bytes at the first fsync, and %d after it: write the batch, then fsync it", log.lastSize(), info.Size())
			}
			found := make(chan error, 1)
			go func() { _, err := db.Get("seq-0"); found <- err }()
			select {
			case err := <-found:
				if !errors.Is(err, ErrNotFound) {
					order = fmt.Sprintf("Get(\"seq-0\") during its fsync: %v; want ErrNotFound. Update the index only after the fsync, so no reader sees a write that might not survive a crash", err)
				}
			case <-time.After(time.Second):
				order = "Get blocked during an fsync: don't hold db.mu while you fsync"
			}
		}
		time.Sleep(time.Millisecond) // a real disk takes time to sync; meanwhile more writes queue up
	})
	db = open(t, dir, Options{Sync: true})
	defer db.Close()

	for i := range 20 { // one at a time, each Put must wait for its own fsync
		put(t, db, fmt.Sprintf("seq-%d", i), "x")
		if order != "" {
			t.Fatal(order)
		}
	}
	if n := syncs.Load(); n != 20 {
		t.Fatalf("20 Puts, one after another, with Sync: %d fsyncs reported, want 20. Call testHook(\"synced\") after each fsync, and fsync before Put returns", n)
	}
	if fsyncs := count(log.take(), ".seg"); fsyncs != 20 {
		t.Fatalf("20 Puts, one after another, with Sync: testHook(\"synced\") ran 20 times, but the segment was fsynced %d times. Fsync it with syncFile(db.active)", fsyncs)
	}

	syncs.Store(0)
	var wg sync.WaitGroup
	for g := range 64 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for i := range 20 {
				db.Put(fmt.Sprintf("g%02d-%02d", g, i), []byte("x"))
			}
		}()
	}
	wg.Wait()
	if n := syncs.Load(); n == 0 || n > 1280/4 {
		t.Fatalf("1,280 Puts from 64 goroutines made %d fsyncs: writes that are waiting at the same time should share one write and one fsync", n)
	}
	if n := count(log.take(), ".seg"); n != int(syncs.Load()) {
		t.Fatalf("testHook(\"synced\") ran %d times, but the segment was fsynced %d times: fsync once for the whole batch", syncs.Load(), n)
	}
	want(t, db, "g63-19", "x")

	// Eight Puts arrive during one fsync, and the next fsync, which they share, fails. Each must hear of
	// it. The store must also refuse every later write: after a failed fsync the kernel may drop the data
	// and still report the next fsync as a success.
	var calls atomic.Int32
	holding, release := make(chan struct{}), make(chan struct{})
	log.failWith(func(string) error {
		switch calls.Add(1) {
		case 1:
			close(holding)
			<-release
		case 2:
			return errDisk
		}
		return nil
	})
	go db.Put("holds", []byte("x"))
	<-holding
	shared := make(chan error, 8)
	for i := range 8 {
		go func() { shared <- db.Put(fmt.Sprintf("lost-%d", i), []byte("x")) }()
	}
	time.Sleep(50 * time.Millisecond) // until all eight wait for the writer
	close(release)
	for range 8 {
		if err := <-shared; err == nil {
			t.Fatalf("a Put returned nil, though the fsync it shared failed: return syncFile's error")
		}
	}
	want(t, db, "lost-0", "") // not in the index: it could still be lost
	if err := db.Put("later", []byte("x")); err == nil {
		t.Fatalf("a Put after a failed fsync returned nil: the store can't promise anything until it's reopened")
	}
	want(t, db, "seq-0", "x") // reads go on
}

func TestConcurrentReadsWritesAndCompaction(t *testing.T) {
	// First, one read that pauses between finding its file and reading it, while a compaction runs.
	// If Get still holds the read lock, the compaction waits for it; if not, it closes the file.
	paused := open(t, t.TempDir(), Options{MaxSegmentBytes: 256})
	long := strings.Repeat("y", 30)
	for i := range 20 {
		put(t, paused, fmt.Sprintf("k%02d", i), fmt.Sprintf("value-%02d-%s", i, long))
	}
	var armed atomic.Bool
	compacted, queued := make(chan error, 1), make(chan error, 1)
	setHook(t, func(step string) {
		if step != "read" || !armed.CompareAndSwap(true, false) {
			return
		}
		go func() { compacted <- paused.Compact() }()
		select { // a compaction that never has to wait for the lock finishes well within a second
		case err := <-compacted:
			compacted <- err
		case <-time.After(time.Second):
		}
		// This Get queues behind the compaction's lock, so it runs as soon as that lock is released. It must
		// find the new index and the new files, not one of each.
		go func() {
			got, err := paused.Get("k01")
			if err == nil && string(got) != "value-01-"+long {
				err = fmt.Errorf("got %q", got)
			}
			queued <- err
		}()
		time.Sleep(50 * time.Millisecond)
	})
	armed.Store(true)
	got, err := paused.Get("k00") // in the oldest segment, which the compaction closes and deletes
	if err != nil || string(got) != "value-00-"+long {
		t.Fatalf("Get during a compaction: got %q, %v. Hold the read lock until the read is done, or a compaction can close the file under it", got, err)
	}
	if err := <-queued; err != nil {
		t.Fatalf("a Get that waited for the compaction's swap: %v. Change db.index and db.readers under one Lock, not two", err)
	}
	if err := <-compacted; err != nil {
		t.Fatalf("Compact: %v", err)
	}
	paused.Close()

	dir := t.TempDir()
	db := open(t, dir, Options{MaxSegmentBytes: 2048})
	var wg sync.WaitGroup
	stop := make(chan struct{})
	var bad atomic.Value
	for w := range 8 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for round := range 5 {
				for i := range 100 {
					if err := db.Put(fmt.Sprintf("w%d-%02d", w, i), []byte(fmt.Sprintf("r%d", round))); err != nil {
						bad.Store(err.Error())
					}
				}
			}
		}()
	}
	var readers sync.WaitGroup
	for r := range 8 {
		readers.Add(1)
		go func() {
			defer readers.Done()
			for i := 0; ; i++ {
				select {
				case <-stop:
					return
				default:
				}
				v, err := db.Get(fmt.Sprintf("w%d-%02d", (r+i)%8, i%100))
				if err != nil && !errors.Is(err, ErrNotFound) {
					bad.Store(fmt.Sprintf("Get during writes and compaction: %v", err))
				}
				if err == nil && !strings.HasPrefix(string(v), "r") {
					bad.Store(fmt.Sprintf("Get returned %q", v))
				}
				runtime.Gosched() // on a machine with one or two CPUs, let the writers have their turn
			}
		}()
	}
	for range 3 {
		time.Sleep(5 * time.Millisecond)
		if err := db.Compact(); err != nil {
			bad.Store(fmt.Sprintf("Compact: %v", err))
		}
	}
	wg.Wait()
	close(stop)
	readers.Wait()
	if msg := bad.Load(); msg != nil {
		t.Fatal(msg)
	}
	check := func(db *DB) {
		for w := range 8 {
			for i := range 100 {
				want(t, db, fmt.Sprintf("w%d-%02d", w, i), "r4")
			}
		}
	}
	check(db)
	db.Close()
	db = open(t, dir, Options{MaxSegmentBytes: 2048})
	defer db.Close()
	check(db)
}

func TestAClosedStoreRefusesCalls(t *testing.T) {
	var log syncLog
	recordSyncs(t, &log)
	db := open(t, t.TempDir(), Options{})
	put(t, db, "a", "1")
	readers := []*os.File{db.readers[1], db.active}
	log.take()
	if err := db.Close(); err != nil {
		t.Fatalf("Close: %v", err)
	}
	if events := log.take(); count(events, ".seg") != 1 {
		t.Fatalf("Close fsynced %v, want the newest segment", events)
	}
	if err := db.Put("b", []byte("2")); !errors.Is(err, ErrClosed) {
		t.Fatalf("Put after Close: %v, want ErrClosed", err)
	}
	if _, err := db.Get("a"); !errors.Is(err, ErrClosed) {
		t.Fatalf("Get after Close: %v, want ErrClosed", err)
	}
	if err := db.Close(); err != nil {
		t.Fatalf("a second Close: %v, want nil", err)
	}
	for _, f := range readers {
		if _, err := f.Stat(); !errors.Is(err, os.ErrClosed) {
			t.Fatalf("%s is still open after Close", filepath.Base(f.Name()))
		}
	}
	db.closed.Store(false) // a Put that checked it just before Close, and reaches the writer after
	late := make(chan error, 1)
	go func() { late <- db.Put("c", []byte("3")) }()
	select {
	case err := <-late:
		if !errors.Is(err, ErrClosed) {
			t.Fatalf("a Put that raced Close: %v, want ErrClosed", err)
		}
	case <-time.After(time.Second):
		t.Fatalf("a Put that raced Close never returned: the writer is gone, so nobody takes its request")
	}

	// Close waits for the write that is under way.
	writing := open(t, t.TempDir(), Options{Sync: true})
	holding, release, closed := make(chan struct{}), make(chan struct{}), make(chan error, 1)
	var held atomic.Bool
	log.failWith(func(string) error {
		if held.CompareAndSwap(false, true) {
			close(holding)
			<-release
		}
		return nil
	})
	written := make(chan error, 1)
	go func() { written <- writing.Put("a", []byte("1")) }()
	<-holding
	go func() { closed <- writing.Close() }()
	select {
	case <-closed:
		t.Fatalf("Close returned while a Put was still being fsynced")
	case <-time.After(50 * time.Millisecond):
	}
	close(release)
	if err := errors.Join(<-written, <-closed); err != nil {
		t.Fatalf("a Put under way when the store closed: %v, want no error", err)
	}

	// A Get that began before Close, and gets the lock only after Close has closed the files.
	racing := open(t, t.TempDir(), Options{})
	defer racing.Close()
	put(t, racing, "a", "1")
	racing.mu.Lock()
	got := make(chan error, 1)
	go func() { _, err := racing.Get("a"); got <- err }()
	time.Sleep(50 * time.Millisecond) // until it waits for the lock
	racing.closed.Store(true)
	for id, f := range racing.readers { // what Close does under the lock
		f.Close()
		delete(racing.readers, id)
	}
	racing.mu.Unlock()
	if err := <-got; !errors.Is(err, ErrClosed) {
		t.Fatalf("a Get that waited for the lock while the store closed: %v, want ErrClosed. Check db.closed after you take the lock", err)
	}
}
