package consensus

import (
	"errors"
	"sync"
)

// ErrStaleToken means a write carried a fencing token lower than one the store has already seen.
var ErrStaleToken = errors.New("stale fencing token")

// Store is the storage a lock protects, as in Chapter 22's Hard problem 1: it remembers the highest
// fencing token it has seen, and rejects a write that carries a lower one.
type Store struct {
	mu      sync.Mutex
	highest uint64
	data    map[string]string
}

// NewStore returns an empty Store.
func NewStore() *Store {
	return &Store{data: map[string]string{}}
}

// Write stores value under key, unless token is lower than the highest token seen so far.
func (s *Store) Write(token uint64, key, value string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if token < s.highest {
		return ErrStaleToken
	}
	s.highest = token
	s.data[key] = value
	return nil
}

// Read returns the value stored under key.
func (s *Store) Read(key string) string {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.data[key]
}
