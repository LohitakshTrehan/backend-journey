// A demo for Break it: does a write survive kill -9 without fsync?
//
//	go run ./cmd/demo write /tmp/kv-demo 100000   writes 100,000 keys without fsync, then waits
//	kill -9 <the pid it prints>                    in another terminal
//	go run ./cmd/demo count /tmp/kv-demo           counts the keys a fresh Open finds
package main

import (
	"fmt"
	"os"
	"strconv"
	"time"

	"kv"
)

func main() {
	if len(os.Args) < 3 || os.Args[1] == "write" && len(os.Args) < 4 {
		fmt.Fprintln(os.Stderr, "usage: demo write DIR N | demo count DIR")
		os.Exit(2)
	}
	dir := os.Args[2]
	// No Sync, so Put returns once the bytes are in the page cache. One large segment, because the store
	// fsyncs a full segment when it moves on to the next one: this way it never calls fsync at all.
	db, err := kv.Open(dir, kv.Options{MaxSegmentBytes: 1 << 30})
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
	switch os.Args[1] {
	case "write":
		n, _ := strconv.Atoi(os.Args[3])
		for i := range n {
			if err := db.Put(fmt.Sprintf("key-%06d", i), []byte("not fsynced")); err != nil {
				fmt.Fprintln(os.Stderr, err)
				os.Exit(1)
			}
		}
		fmt.Printf("wrote %d keys without fsync. Kill me now: kill -9 %d\n", n, os.Getpid())
		for { // wait, without closing the store. (A bare select {} would make Go report a deadlock.)
			time.Sleep(time.Hour)
		}
	case "count":
		fmt.Printf("a fresh Open found %d keys\n", db.Stats().Keys)
		db.Close()
	}
}
