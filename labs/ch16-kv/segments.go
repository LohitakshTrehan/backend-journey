package kv

import (
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
)

// Segment files are named 000001.seg, 000002.seg and so on. A bigger number is newer, and the
// newest segment is the one new writes go to.
func segmentName(id int) string { return fmt.Sprintf("%06d.seg", id) }

// compactSuffix marks the temporary file a compaction writes before it renames it into place.
const compactSuffix = ".compact"

// listSegments returns the ids of the segment files in dir, oldest first.
func listSegments(dir string) ([]int, error) {
	entries, err := os.ReadDir(dir)
	if err != nil {
		return nil, err
	}
	var ids []int
	for _, e := range entries {
		name, ok := strings.CutSuffix(e.Name(), ".seg")
		if !ok {
			continue
		}
		if id, err := strconv.Atoi(name); err == nil {
			ids = append(ids, id)
		}
	}
	sort.Ints(ids)
	return ids, nil
}

// syncDir fsyncs a directory. A new, renamed or deleted file survives a crash only once its
// directory's entry is on disk too.
// syncFile and syncDir are how the store fsyncs a file and a folder. They are variables so that the
// tests can record every fsync: a test can't cut the power, but it can check that each fsync happens,
// and in the right order.
var syncFile = func(f *os.File) error { return f.Sync() }

var syncDir = func(dir string) error {
	d, err := os.Open(dir)
	if err != nil {
		return err
	}
	defer d.Close()
	return d.Sync()
}

func (db *DB) segmentPath(id int) string { return filepath.Join(db.dir, segmentName(id)) }
