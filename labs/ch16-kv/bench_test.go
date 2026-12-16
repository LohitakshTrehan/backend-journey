package kv

import (
	"fmt"
	"sync/atomic"
	"testing"
)

// Run them with: go test -run '^$' -bench Put
// They write into a temporary folder on your disk, so the Sync numbers measure your disk's fsync.

func benchmarkPut(b *testing.B, opts Options, parallel bool) {
	db, err := Open(b.TempDir(), opts)
	if err != nil {
		b.Fatal(err)
	}
	defer db.Close()
	value := []byte("a value of about thirty bytes.")
	var n atomic.Int64
	b.ResetTimer()
	if !parallel {
		for i := 0; b.Loop(); i++ {
			if err := db.Put(fmt.Sprintf("key-%d", i), value); err != nil {
				b.Fatal(err)
			}
		}
		return
	}
	b.SetParallelism(16) // 16 goroutines per CPU, all writing at once
	b.RunParallel(func(pb *testing.PB) {
		for pb.Next() {
			if err := db.Put(fmt.Sprintf("key-%d", n.Add(1)), value); err != nil {
				b.Error(err) // b.Fatal may only be called from the benchmark's own goroutine
				return
			}
		}
	})
}

// No fsync: each Put is a write() into the operating system's page cache.
func BenchmarkPutNoSync(b *testing.B) { benchmarkPut(b, Options{}, false) }

// fsync before every Put returns, one Put at a time: every write waits for the disk.
func BenchmarkPutSync(b *testing.B) { benchmarkPut(b, Options{Sync: true}, false) }

// fsync before every Put returns, from many goroutines: writes that wait together share an fsync.
func BenchmarkPutSyncParallel(b *testing.B) { benchmarkPut(b, Options{Sync: true}, true) }
