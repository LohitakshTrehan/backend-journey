package kv

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"
	"sync/atomic"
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

func open(t *testing.T, dir string, opts Options) *DB {
	t.Helper()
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
	syncFile = func(f *os.File) error { log.add("fsync " + filepath.Base(f.Name())); return file(f) }
	syncDir = func(dir string) error { log.add("fsync folder"); return folder(dir) }
	t.Cleanup(func() { syncFile, syncDir = file, folder })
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
	if err := db.Put("", []byte("x")); err == nil {
		t.Fatalf("Put with an empty key should fail")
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
}

func TestSegmentsRollOver(t *testing.T) {
	dir := t.TempDir()
	db := open(t, dir, Options{MaxSegmentBytes: 1024})
	for i := range 200 {
		put(t, db, fmt.Sprintf("key-%03d", i), fmt.Sprintf("value-%03d-%s", i, strings.Repeat("x", 20)))
	}
	if n := len(segmentFiles(t, dir)); n < 5 {
		t.Fatalf("200 records of about 50 bytes with MaxSegmentBytes 1024 made %d segment files, want at least 5", n)
	}
	if s := db.Stats(); s.Segments != len(segmentFiles(t, dir)) {
		t.Fatalf("Stats().Segments = %d, but there are %d segment files", s.Segments, len(segmentFiles(t, dir)))
	}
	db.Close()
	db = open(t, dir, Options{MaxSegmentBytes: 1024})
	defer db.Close()
	for i := range 200 {
		want(t, db, fmt.Sprintf("key-%03d", i), fmt.Sprintf("value-%03d-%s", i, strings.Repeat("x", 20)))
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
		})
	}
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
		})
	}
}

func TestCompactionReclaimsSpace(t *testing.T) {
	var log syncLog
	recordSyncs(t, &log)
	setHook(t, func(step string) {
		if strings.HasPrefix(step, "compact-") {
			log.add(step)
		}
	})
	dir := t.TempDir()
	db := open(t, dir, Options{MaxSegmentBytes: 4096})
	big := strings.Repeat("z", 100)
	for round := range 50 {
		for i := range 20 {
			put(t, db, fmt.Sprintf("k%02d", i), fmt.Sprintf("%s-%02d", big, round))
		}
	}
	for i := range 5 {
		db.Delete(fmt.Sprintf("k%02d", i))
	}
	before := db.Stats()
	log.take()
	if err := db.Compact(); err != nil {
		t.Fatalf("Compact: %v", err)
	}
	checkCompactionSyncs(t, log.take())
	after := db.Stats()
	if after.DiskBytes*10 > before.DiskBytes {
		t.Fatalf("compaction left %d of %d bytes: it should keep only each key's latest record", after.DiskBytes, before.DiskBytes)
	}
	if after.Keys != 15 {
		t.Fatalf("Stats().Keys = %d after compaction, want 15", after.Keys)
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
	put(t, db, "k10", "after the compaction") // the newest write must still win after a restart
	db.Close()
	db = open(t, dir, Options{MaxSegmentBytes: 4096})
	defer db.Close()
	want(t, db, "k10", "after the compaction")
	want(t, db, "k00", "")
	want(t, db, "k19", big+"-49")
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
			if info.Size() == 0 {
				order = "the segment was still empty at the first fsync: write the batch, then fsync it"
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
	fsyncs := 0
	for _, e := range log.take() {
		if strings.HasSuffix(e, ".seg") {
			fsyncs++
		}
	}
	if fsyncs != 20 {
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
	want(t, db, "g63-19", "x")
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
	compacted := make(chan error, 1)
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
	})
	armed.Store(true)
	got, err := paused.Get("k00") // in the oldest segment, which the compaction closes and deletes
	if err != nil || string(got) != "value-00-"+long {
		t.Fatalf("Get during a compaction: got %q, %v. Hold the read lock until the read is done, or a compaction can close the file under it", got, err)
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
	db := open(t, t.TempDir(), Options{})
	put(t, db, "a", "1")
	if err := db.Close(); err != nil {
		t.Fatalf("Close: %v", err)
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
}
