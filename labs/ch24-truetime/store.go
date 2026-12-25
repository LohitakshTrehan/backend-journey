package truetime

import (
	"slices"
	"time"
)

// Version is one value of a key, written by the transaction that committed at TS.
type Version struct {
	TS    time.Time
	Value string
}

// Store is a multi-version store: it keeps every version of every key, so a read can ask for the
// state as of any timestamp. Every node in a test shares one Store.
type Store struct {
	versions map[string][]Version // each key's versions, oldest first
}

// NewStore returns an empty Store.
func NewStore() *Store {
	return &Store{versions: map[string][]Version{}}
}

// Put adds a version of key at ts, keeping the key's versions in timestamp order.
func (s *Store) Put(key string, ts time.Time, value string) {
	vs := s.versions[key]
	i := len(vs)
	for i > 0 && vs[i-1].TS.After(ts) {
		i--
	}
	s.versions[key] = slices.Insert(vs, i, Version{TS: ts, Value: value})
}

// ReadAt returns the value of key as of ts: the version with the latest TS at or before ts. It
// returns false if the key had no version yet at ts. If two versions share that TS, it returns the one
// put last.
//
// TODO: s.versions[key] is sorted, oldest first. Go through it from the newest, and return the first
// version whose TS isn't after ts. (A binary search, slices.BinarySearchFunc, is faster for keys with
// many versions, but it finds the first of several equal timestamps.)
func (s *Store) ReadAt(key string, ts time.Time) (string, bool) {
	return "", false
}
