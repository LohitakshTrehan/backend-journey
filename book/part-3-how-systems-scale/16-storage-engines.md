# 16 · Storage engines

You'll build the simplest storage engine real systems use, an append-only log with a hash index that writes fast, reads with one seek, survives a crash mid-write and reclaims space by compaction (Ref: DDIA: chapter 3 page 72-75). Then you'll see how LSM-trees and B-trees, the engines behind most databases, answer the same questions, including how Postgres reclaims the space its updates leave behind.

## You already use append-only logs

Git never changes a commit. Each new object is written once, and `git gc` later packs the loose ones together and drops what nothing has pointed to for two weeks. Redux works in the same spirit in memory: a reducer never changes the old state, each action makes a new one, and Redux DevTools can replay the actions in order to rebuild any state. A log-structured storage engine works the same way on disk:

| In git or Redux | In a log-structured store |
| --- | --- |
| A commit is never edited; a fix is a new commit | A record is never overwritten; an update is a new record |
| A branch name points to its latest commit | The index maps each key to its latest record's position |
| `git gc` packs objects, and drops unreachable ones once they are two weeks old | Compaction rewrites segments without the records nothing points to |
| A revert is a new commit | A delete is a new record, called a tombstone |

## A log and a hash index

Every `Put` appends a record to the end of the newest file, called a segment. An in-memory hash map, the index, maps each key to the segment and offset of its latest record. A `Get` is one map lookup and one read from disk. Writes only ever append, which is the fastest thing most disks do, and a record that is written is never changed again.

![Writes append, the index finds, compaction reclaims](../images/ch16-log-store.png)

Five problems stand between this simple idea and an engine you can trust, and each has its place in this chapter's lab (Ref: DDIA: chapter 3 page 74-75):

| Problem | The answer | In the lab |
| --- | --- | --- |
| File format | Binary records: a length, then the bytes, so nothing needs escaping | `record.go`, complete |
| Deleting records | Append a tombstone; compaction keeps the delete | `Delete`, and the crash test |
| Crash recovery | Rebuild the index by reading every segment at startup | `load`, in `Open` |
| Partially written records | A checksum on every record finds a torn write at the end of the newest segment, which is cut off | The torn-write tests |
| Concurrency control | One writer goroutine; readers share a read lock | The race test, under `-race` |

The catch is memory. The index holds every key, so the keys must fit in RAM. Bitcask, the default storage engine of the Riak database and the model for this lab, accepts that in return for one seek per read (Ref: DDIA: chapter 3 page 72-73).

## Durability: write, the page cache and fsync

A successful `write()` doesn't mean the data is on disk. The operating system copies it into the page cache, its memory copy of the file, and returns. The disk gets it later: on Linux, data older than 30 seconds is flushed by a background thread that wakes every 5 seconds, by default. Until then, a power cut or a kernel crash loses it.

A process crash doesn't. The page cache belongs to the kernel, not to your program, so it survives `kill -9`. In this book's sandbox, a program wrote 100,000 keys and never fsynced the file that held them, and was killed with `kill -9`; a fresh `Open` found all 100,000, three runs out of three. That's Break it 4.

The picture has five records, and two of them aren't on the disk yet. Its `fsync` button makes the kernel write them out now, as the next paragraph explains. Write more with **Put**, sync some with **fsync**, then compare **kill -9** with **Power cut**.

![kill -9 loses nothing; a power cut loses what isn't on the disk yet](../images/ch16-power-cut.png)

*[Click here to play with this interaction](../assets/ch16-power-cut/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#0bb0aa6c-51d7).*

`fsync` makes the kernel write a file's data to the device, and waits until the device says it's stored. It, or a variant such as `fdatasync`, is the usual way to make a write survive a power cut, and it's slow. Measured with this lab's benchmarks, on the sandbox's virtual disk, whose fsync skips the drive's own cache, so expect slower fsyncs on a laptop:

| How `Put` writes | Time per Put, approximate |
| --- | --- |
| No fsync | 2.6 to 2.7 µs |
| fsync after every Put, one Put at a time | 84 to 95 µs |
| fsync after every Put, 16 goroutines per CPU at once, 64 here | 6.2 to 7.4 µs |

A laptop's disk will give different numbers, so run the benchmarks yourself. On a Mac, Go's `File.Sync` uses `fcntl` with `F_FULLFSYNC`, because a plain `fsync` there doesn't flush the drive's own cache, and that's usually slower still.

The last row is **group commit**. One goroutine does all the writing. While it waits for one fsync, other `Put`s queue up, and the next batch writes all of them at once and pays for one fsync. Every caller still waits until its own data is synced, so nothing is promised early. Postgres does the same when it flushes its write-ahead log, and its docs call it group commit too.

Two more rules hide in the details. A new, renamed or deleted file is safe only once its directory is synced too, which is what `syncDir` does. And on ext4 and XFS, which journal their metadata, and on APFS, which writes its metadata copy-on-write, a rename survives a crash whole, as long as the new file was fsynced first: the name points to the old file or the new one, never a mix. POSIX itself promises that only while the system is running.

## Compaction, and a crash in the middle

Every overwrite leaves a dead record behind, so the segments grow forever. Compaction rewrites the old segments into one, keeping only each key's latest record. The order of the steps is what makes it safe:

1. Write the latest records to a temporary file, and fsync it.
2. Rename it over the newest segment it replaces, and fsync the directory.
3. Delete the older segments.

A crash before step 2 leaves the old segments whole, and `Open` deletes the temporary file. A crash after step 2 leaves the compacted file plus some old segments, and the compacted file wins, because it's newer. That's also why compaction must keep tombstones. If it dropped them, a crash between steps 2 and 3 would leave an old segment that still holds a deleted key's value, and `Open` would bring the key back.

The picture shows the files each crash leaves, for a deleted key named `gone`. Choose when the **Crash** comes, then switch **Tombstones** from **dropped** to **kept**.

![Drop the tombstones, and one crash brings a deleted key back](../images/ch16-compaction-crash.png)

*[Click here to play with this interaction](../assets/ch16-compaction-crash/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#0bb0aa6c-51d7).*

The lab's crash test kills a copy of itself at each step to check exactly this. A killed process can't lose what the page cache holds, so the crash test can't check the fsyncs. Other tests record every fsync instead, and check that each one happens, in the right order. The lab's compaction also keeps every live value in memory while it works, and every tombstone. Bitcask's merge streams records instead, and real engines drop a tombstone once no older segment can still hold its key.

## LSM-trees: segments kept in order

Chapter 4 promised a return to SSTables. An SSTable, a sorted string table, is a segment whose records are sorted by key. Sorting buys three things a hash index can't give:

- **Range queries.** Reading every key from `a` to `c` is one pass through sorted files.
- **A small index**, called a sparse index. It needs one key every few kilobytes, not every key, because the rest are found by scanning a little way from the nearest entry.
- **Cheap merging.** Merging sorted segments works like the merge step of mergesort, reading each file once.

Writes can't arrive sorted, so they first go into a memtable, a sorted structure in memory, often a skip list (a sorted linked list with extra express links that skip ahead), and also to a log on disk, for crash recovery. When the memtable is full, it's written out as a new SSTable, and its log is thrown away. A read checks the memtable, then the newest SSTable, then older ones. A Bloom filter per SSTable, a small structure that can say "this key is definitely not here", saves reading files for keys they don't hold. The filter is an array of bits. Adding a key sets the bits at a few positions given by hashes of the key; a lookup checks those bits, and if any is 0, the key was never added. If all are 1, the key is probably there: about 10 bits per key gives roughly 1% false positives (Ref: DDIA: chapter 3 page 76-79).

In the picture, a letter is a key, and its number says which value it is. Follow **Get f** past the table that doesn't have it. Then press **Put the next key** until the memtable is full, and **Compact**.

![A read stops at the first place that has the key](../images/ch16-lsm-read.png)

*[Click here to play with this interaction](../assets/ch16-lsm-read/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#0bb0aa6c-51d7).*

This design is the log-structured merge-tree, or LSM-tree. LevelDB and RocksDB use it, and so do Cassandra, HBase, and Google's Bigtable, whose paper introduced the terms SSTable and memtable. Engines differ mostly in how they compact. LevelDB uses leveled compaction, the only kind it has, and RocksDB uses it by default; Cassandra and HBase default to size-tiered. RocksDB, Cassandra and HBase offer other strategies too. Size-tiered compaction merges several SSTables of similar size into one bigger one, so files grow in tiers: cheap on writes, but the biggest merge needs as much free disk again. Leveled compaction splits the keys into small SSTables in levels, each level about 10 times bigger than the one above, and moves data down a level at a time, so it compacts in small steps and uses less disk (Ref: DDIA: chapter 3 page 79).

## B-trees: pages updated in place

Postgres, MySQL and SQLite store their indexes as B-trees, and Chapter 4's indexes were B-trees. A B-tree splits the data into fixed-size pages, traditionally 4 KB; Postgres uses 8 KB, and InnoDB in MySQL uses 16 KB. Each inner page holds sorted keys and pointers to the pages below, and the leaf pages at the bottom hold the keys with their values or row pointers. Finding a key walks from the root down through a few pages, and changing it overwrites a page in place. A crash in the middle of overwriting a page could corrupt it, so every change is first written to a write-ahead log, Postgres's WAL, and replayed after a crash (Ref: DDIA: chapter 3 page 79-83).

Postgres's tables, as opposed to its indexes, add a twist that looks like this chapter's lab. An `UPDATE` doesn't change a row in place: it writes a new version of the row and marks the old one dead, so that other transactions can still read the old version. Dead rows pile up, and VACUUM reclaims them. Measured in the sandbox, on a one-row table with autovacuum off, with this psql script:

```sql
CREATE TABLE t (id int PRIMARY KEY, n int) WITH (autovacuum_enabled = off);
INSERT INTO t VALUES (1, 0);
-- \gexec runs each row of the result as a statement: 10,000 separate updates
SELECT 'UPDATE t SET n = n + 1 WHERE id = 1' FROM generate_series(1, 10000) \gexec
SELECT pg_relation_size('t');
CREATE INDEX ON t (n);
SELECT 'UPDATE t SET n = n + 1 WHERE id = 1' FROM generate_series(1, 10000) \gexec
SELECT pg_relation_size('t');
VACUUM t;
SELECT pg_relation_size('t');
VACUUM FULL t;
SELECT pg_relation_size('t');
```

| What happened | Table size |
| --- | --- |
| 10,000 separate updates of a column with no index | 8 KB, one page, in most runs; at most 40 KB |
| 10,000 more, after indexing that column | 280 to 296 KB, 35 to 37 pages; more on a busy machine |
| Then `VACUUM` | The same |
| Then `VACUUM FULL` | 8 KB |

The first 10,000 were heap-only tuple updates: with no index on the changed column, Postgres keeps the new version on the same page, and prunes old versions as it goes. Indexing the column stopped that. Each new version then needs its own index entry. Pruning can still free the data of an old version, but must keep its 4-byte slot, a dead line pointer, until VACUUM removes the index entries that point to it. A page holds at most 291 line pointers, used or dead, so about 9,900 dead ones filled 35 to 37 pages, though they take only about 40 KB. Plain VACUUM marks that space free for later rows, but gives it back to the file system only from empty pages at the very end of the table, and the one live row sat in the last page. `VACUUM FULL` rewrites the table, which is compaction, and locks it while it runs.

The picture redoes that table by counting slots. Drag **Updates** with **n is indexed**, then with **n has no index**. Go back to the index, and try **VACUUM** and **VACUUM FULL**.

![A page can run out of slots long before it runs out of space](../images/ch16-dead-slots.png)

*[Click here to play with this interaction](../assets/ch16-dead-slots/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#0bb0aa6c-51d7).*

|  | Log and hash index | LSM-tree | B-tree |
| --- | --- | --- | --- |
| Writes | Append | Append to the memtable's log; flush and merge in the background | Overwrite pages, after logging them |
| Reads | One seek | Memtable, then SSTables newest first; Bloom filters skip most | A few pages, root to leaf |
| Range queries | No | Yes | Yes |
| Keys must fit in memory | Yes | No | No |
| Used in | Bitcask | LevelDB, RocksDB, Cassandra, HBase, Bigtable | Postgres, MySQL's InnoDB, SQLite |

Both engines write data more than once. A B-tree writes each change to the WAL and again to its page, rewriting a whole page for a few bytes; an LSM-tree rewrites records each time compaction merges them. One write from the app becoming several on disk is called write amplification, which Hard problem 4 measures. LSM-trees usually sustain more writes, because they write sorted files sequentially and often amplify less. B-trees usually read faster and more predictably, because each key lives in one place, while an LSM read may check several files and wait behind a compaction (Ref: DDIA: chapter 3 page 83-85). Only a test with your own workload settles it.

## Read alongside

**Core, this week:**

- **DDIA** chapter 3, section "Data Structures That Power Your Database", page 70-85: subsections "Hash Indexes", page 72-75, "SSTables and LSM-Trees", page 76-79, "B-Trees", page 79-83, and "Comparing B-Trees and LSM-Trees", page 83-85.
- **Jordan has no life** (YouTube): [How do Hash Indexes work?](https://www.youtube.com/watch?v=I1wQsY-Nh_k), [LSM Tree + SSTable Database Indexes](https://www.youtube.com/watch?v=ciGAVER_erw), [How do B-Tree Indexes work?](https://www.youtube.com/watch?v=Z2OaqmxiH20) and [Indexes Concluded](https://www.youtube.com/watch?v=QO7KTO-8RWM).
- **AlgoMaster** System Design: [LSM Trees](https://algomaster.io/learn/system-design/lsm-trees), [B-Trees and B+ Trees](https://algomaster.io/learn/system-design/b-trees) and [Bloom Filters](https://algomaster.io/learn/system-design/bloom-filters). Operating Systems: [The Page Cache and Write-Back](https://algomaster.io/learn/operating-systems/the-page-cache) and [Durability and fsync](https://algomaster.io/learn/operating-systems/durability-and-fsync).
- **Free:** [Bitcask: A Log-Structured Hash Table for Fast Key/Value Data](https://riak.com/assets/bitcask-intro.pdf), the six-page paper behind this lab.

**Go deeper:**

- **DDIA** chapter 3, subsection "Other Indexing Structures", page 85-90, and sections "Transaction Processing or Analytics?", page 90-95, which sets up the fact tables that column stores serve, and "Column-Oriented Storage", page 95-103.
- **Jordan has no life**: [Column Oriented Storage (with Parquet!)](https://www.youtube.com/watch?v=Zt7rqtJ3uWA), and [Bloom Filters](https://www.youtube.com/watch?v=a5pesP6ezRM) from the channel's older series.
- **AlgoMaster** Operating Systems: [Crash Consistency](https://algomaster.io/learn/operating-systems/crash-consistency). SQL: [MVCC: Multi-Version Concurrency Control](https://algomaster.io/learn/sql-interview/mvcc). System Design: [Indexing](https://algomaster.io/learn/system-design/indexing). Newsletter: [How Databases Guarantee Durability](https://blog.algomaster.io/p/how-databases-guarantee-durability), [What are Bloom Filters and Where are they Used?](https://blog.algomaster.io/p/bloom-filters) and [A detailed guide on Database Indexes](https://blog.algomaster.io/p/a-detailed-guide-on-database-indexes).
- **Free:** LevelDB's [implementation notes](https://github.com/google/leveldb/blob/main/doc/impl.md). Postgres on [Routine Vacuuming](https://www.postgresql.org/docs/16/routine-vacuuming.html), [Heap-Only Tuples](https://www.postgresql.org/docs/16/storage-hot.html) and [Write-Ahead Logging](https://www.postgresql.org/docs/16/wal-intro.html). SQLite's [Atomic Commit In SQLite](https://www.sqlite.org/atomiccommit.html). Dan Luu's [Files are hard](https://danluu.com/file-consistency/), and the paper it draws on, [All File Systems Are Not Created Equal](https://www.usenix.org/conference/osdi14/technical-sessions/presentation/pillai). The original [Log-Structured Merge-Tree paper](https://www.cs.umb.edu/~poneil/lsmtree.pdf), Google's [Bigtable paper](https://research.google/pubs/bigtable-a-distributed-storage-system-for-structured-data/), and [WiscKey](https://www.usenix.org/conference/fast16/technical-sessions/presentation/lu), which keeps values out of the LSM-tree.

## Lab

This lab stands alone, in Go. From the repo root:

```bash
cd labs/ch16-kv
go test ./...
```

The folder is a Go module, `kv`, with no dependencies:

- `record.go` and `segments.go`, which are complete: the record format, with its checksum, segment file names, and `syncFile` and `syncDir`, through which the store fsyncs
- `kv.go`, the starter: everything but four functions
- `kv_test.go`, the 12 tests, and `bench_test.go`, three benchmarks
- `cmd/demo`, a program for Break it 4

All 12 tests fail. This is the format of every record, from `record.go`:

```go
// A record on disk, integers big-endian:
//
//	crc       4 bytes   CRC-32C of every byte after it
//	keyLen    4 bytes
//	valueLen  4 bytes
//	flags     1 byte    1 means a tombstone: the key was deleted
//	key       keyLen bytes
//	value     valueLen bytes
const headerSize = 13
```

### Step 1: write, then read

Write `writeBatch` and `Get` in `kv.go`. `writeBatch` gets a batch of records from the writer goroutine, appends them with one `Write`, fsyncs once with `syncFile` if `Sync` is set, and only then updates the index. `Get` reads under the read lock. A new store needs nothing else, so five of the tests pass once these work. Your editor adds the imports you use; if it doesn't, add them by hand.

### Step 2: recovery

Write `load`, which `Open` calls for each segment, oldest first. It replays records into the index, and handles the two ways a file can be bad. In the newest segment, the first bad record is taken to be what a crash left behind, and everything from it on is cut off. In an older segment, a bad record is damage, which it reports. The default recovery mode of RocksDB makes the same trade, and pays the same price: a bit flip in the newest segment silently drops every record after it, even fsynced ones. Now nine tests pass, including the reopen, rollover, torn-write and corruption tests.

### Step 3: compaction

The starter's `compact` lists the steps, in the order that keeps a crash harmless:

```go
// compact rewrites every segment but the newest, keeping each key's latest record. It runs on the
// writer goroutine, so no write happens while it works.
//
// TODO: a crash at any step must leave a store that Open reads correctly. Do it in this order:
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
```

The crash test runs the test binary again as a separate process, starts a compaction there, and makes it exit at the step under test, as a `kill -9` would. Then it opens the store and checks every key.

### Step 4: group commit

You don't write this part: read it. The writer goroutine is complete:

```go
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
		if first.compact {
			first.done <- db.compact()
			continue
		}
		batch := []request{first}
		var compact *request
	collect:
		for len(batch) < 1000 {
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
		for _, r := range batch {
			r.done <- err
		}
		if compact != nil {
			compact.done <- db.compact()
		}
	}
}
```

`db.requests` is unbuffered, so each `Put` blocks until the writer takes its request. While the writer is busy with one batch, more `Put`s pile up on the channel, and the `default` case collects every one that's already waiting into the next batch. Run the fsync test, then the benchmarks, and compare the three numbers:

```bash
go test -run Fsync -v ./...
go test -run '^$' -bench Put ./...
```

### Step 5: everything, with the race detector

```bash
go vet ./...
go test -race ./...
```

All 12 tests pass.

<details><summary>Hint 1: where a record starts</summary>

Before the write, `db.activeSize` is the newest segment's size, so the first record of the batch starts there. Add each encoded record's length as you go, and you have every record's offset before anything is written.

</details>

<details><summary>Hint 2: what load returns</summary>

`load` returns the offset just past the last good record. In the newest segment that's where `Open` will append next, so after cutting off a torn tail, return the offset you cut at. `readRecord` tells you which case you're in: `io.EOF` at a clean end, `io.ErrUnexpectedEOF` for a record cut short, and `ErrCorrupt` for a bad checksum.

</details>

<details><summary>Hint 3: why the index can be replaced whole after compaction</summary>

Compaction runs on the writer goroutine, after rolling to an empty segment, so no write can happen during it. Every live key is then in the compacted file, and the new index you built while writing it is complete. Swap it in under the write lock, together with the readers.

</details>

## Break it

1. **Skip the checksum.** In `record.go`, delete the four lines that compute and compare the checksum. Three tests fail. The corruption test fails with `Get of a damaged record: got "\x89alue-of-k05-...`, and then `want an error matching ErrCorrupt`: the test flipped every bit of the `v` in `value`, and `Get` returned the damaged bytes as if they were fine.
2. **Drop tombstones in compaction.** Skip tombstones when writing the compacted file: nothing older seems left to delete. The crash test fails at one step only: `after a crash at compact-renamed, "gone-0" came back as "v1", though it was deleted`. The old segment that still held `gone-0`'s value outlived the crash.
3. **One write per fsync.** In `writer`, change the batch limit from `1000` to `1`. Everything still works, but the fsync test fails with `1,280 Puts from 64 goroutines made 1280 fsyncs: writes that are waiting at the same time should share one write and one fsync`. Run the benchmarks to see what that costs.
4. **Crash without fsync.** Run `go run ./cmd/demo write /tmp/kv-demo 100000`, which writes 100,000 keys with `Sync` off, into one segment that is never fsynced, prints its process id, and waits. In another terminal, `kill -9` that id, then run `go run ./cmd/demo count /tmp/kv-demo`. It prints `a fresh Open found 100000 keys`: the page cache kept everything, because only the process died. To lose those writes, the machine itself must stop before the kernel flushes them, which a laptop can do in a power cut or a kernel panic. That's the case fsync exists for.

## Check

**1. Why append a new record instead of overwriting the old one in place?**

<details><summary>Answer</summary>

Appending is sequential, which is the fastest way to write to any disk. A crash can only damage the end of the newest file, which a checksum finds and recovery cuts off. And records never change once written, so readers share a read lock, which the writer takes only for moments: to update the index, or to swap files after a compaction. The price is dead records, which compaction removes.

</details>

**2. `kill -9` lost nothing without fsync. When exactly would those writes be lost?**

<details><summary>Answer</summary>

When the machine stops before the kernel writes its page cache to disk: a power cut, a kernel panic, or a virtual machine that is destroyed. On Linux, dirty pages are written after about 30 seconds by default, so the window is that long. A process crash doesn't open the window, because the page cache belongs to the kernel.

</details>

**3. Why must compaction keep tombstones, at least until the old segments are deleted?**

<details><summary>Answer</summary>

Old segments can outlive a crash that happens between the rename and the deletes. `Open` replays them, oldest first, and then the compacted file. A tombstone in the compacted file overrides the deleted key's value in the old segments. Without it, the value from the old segment would be the latest record of that key, and the deleted key would come back.

</details>

**4. The hash index must hold every key in memory. How does an LSM-tree avoid that?**

<details><summary>Answer</summary>

Its segments are sorted by key, so its index only needs one key for every few kilobytes of each file. To find a key, it jumps to the nearest indexed key before it and scans forward a little. A Bloom filter per file skips most files that don't hold the key at all.

</details>

**5. After VACUUM, the Postgres table still took about 290 KB. Why didn't it shrink, and when does that matter?**

<details><summary>Answer</summary>

Plain VACUUM marks dead rows' space as free inside the table's pages, so later inserts and updates reuse it. But it gives space back to the file system only from empty pages at the very end of the table, and the live row was in the last page. That only matters when a table shrank for good, such as after deleting most of its rows. `VACUUM FULL` rewrites the table into a new file, which is compaction, but it locks the table while it runs, so production systems avoid it.

</details>

## Hard problems

**1. Hint files.** Bitcask makes restarts fast by writing a hint file next to each compacted segment: each key and its offset, without the values. Write one during compaction, and make `Open` read it instead of the whole segment. Done when `Open` of a store holding 1 GB of 4 KB values, with its files already in the page cache, is at least 10 times faster, and a crash while the hint file is written leaves a store that still opens correctly.

**2. An LSM-tree.** Turn the store into an LSM-tree: a sorted memtable in memory, with a log on disk; SSTables flushed in key order, each with a sparse index; and a compaction that merges sorted files. Add `Scan(start, end)`, which returns keys in order. Done when the lab's tests pass against it, with the tests that read segment files adapted, and a test shows `Scan` returning keys in order across the memtable and several SSTables.

**3. A Bloom filter.** This store's hash index already answers a missing key without reading a file, so build this on Hard problem 2's LSM-tree, whose sparse indexes can't. Give each SSTable a Bloom filter of its keys, kept in memory. Done when 10,000 `Get`s of keys that don't exist read no SSTable at all in at least 99% of cases, counted with a hook, and your write-up gives the filter's size per key. A missing key checks every SSTable's filter, so with N SSTables each one needs a false-positive rate of about 1%/N, which takes more bits per key than the lesson's 10.

**4. Write amplification.** Count every byte the store writes to disk, compaction included, and divide by the bytes of keys and values that `Put` was given. Done when your write-up shows the ratio for a workload that overwrites each key 1, 10 and 100 times, with compaction after every 10,000 writes.

**5. A lock held too briefly.** `Get` holds the read lock while it reads from the file, not only while it looks the key up. Suppose it released the lock right after the lookup. What could go wrong, and what would the error look like? Done when you've made it happen, with a copy of `Get` that unlocks early and a compaction running at the same time, and your write-up quotes the error.

<details><summary>Answer</summary>

Between the lookup and the read, a compaction could swap the index and close the old segment's file. The read would then use a closed file, and fail with Go's `file already closed` error. An open file keeps reading its old bytes even after the file is deleted, so a wrong record needs worse code. A `Get` that also looked up the reader outside the lock could find none, crash with `concurrent map read and map write`, or find the compacted file under the same number and read the wrong record, which the key check reports as `ErrCorrupt`. A correct store returns none of these. Holding the read lock until the read is done keeps compaction from swapping files under it. The lab's concurrency test pauses one `Get` at exactly that moment, through `testHook("read")`, and runs a compaction, so it catches this every time.

</details>

**Interview practice:** AlgoMaster System Design Interviews: [Design a Distributed Key-Value Store](https://algomaster.io/learn/system-design-interviews/design-key-value-store).

## Write-up

In `notes/ch16.md`, draw your store: the index, the segments and the writer goroutine. Then walk through a crash at each step of compaction, and say what `Open` finds each time. Include your benchmark numbers, and explain what group commit traded for them.

## At work

For a datastore your team uses:

1. Find its storage engine: a B-tree, an LSM-tree, or something else, and where its docs say so.
2. Find what makes a write durable: an fsync, a write to several machines, or both, and what a client waits for before it hears "done".
3. Find how it reclaims space: compaction, vacuuming or garbage collection, and whether that ever shows up in latency.
4. Ask its owners whether compaction or vacuuming has ever caused an incident, and what they changed.

Log what you found, without system names.
