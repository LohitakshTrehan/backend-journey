// Command wordcount runs a MapReduce job on the books in a folder, with your coordinator and workers:
//
//	go run ./cmd/wordcount -job wordcount -out out/go-wordcount
//	go run ./cmd/wordcount -job index -out out/go-index
//
// It reads Chapter 35's corpus by default; run labs/ch35-search/corpus/fetch.sh first.
package main

import (
	"context"
	"flag"
	"fmt"
	"log"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"time"

	"dataflow/mapreduce"
)

func main() {
	corpus := flag.String("corpus", "../ch35-search/corpus", "the folder of pg*.txt books")
	which := flag.String("job", "wordcount", "wordcount or index")
	out := flag.String("out", "out/go-wordcount", "where the output files go (emptied first)")
	workers := flag.Int("workers", 4, "worker goroutines")
	nReduce := flag.Int("reduce", 8, "reduce tasks")
	flag.Parse()
	if *which != "wordcount" && *which != "index" {
		log.Fatalf("-job %s: want wordcount or index", *which)
	}

	inputs, _ := filepath.Glob(filepath.Join(*corpus, "pg*.txt"))
	if len(inputs) == 0 {
		log.Fatalf("no books in %s: run labs/ch35-search/corpus/fetch.sh", *corpus)
	}
	sort.Strings(inputs)
	job := mapreduce.Job{Inputs: inputs, NReduce: *nReduce, Dir: *out, Map: mapreduce.WordCountMap, Reduce: mapreduce.WordCountReduce}
	if *which == "index" {
		job.Map, job.Reduce = mapreduce.IndexMap, mapreduce.IndexReduce
	}
	if err := os.RemoveAll(*out); err != nil {
		log.Fatal(err)
	}
	start := time.Now()
	if _, err := mapreduce.Run(context.Background(), job, *workers, 10*time.Second); err != nil {
		log.Fatal(err)
	}
	took := time.Since(start)
	result, err := mapreduce.ReadOutput(*out, *nReduce)
	if err != nil {
		log.Fatal(err)
	}
	fmt.Printf("%s: %d books, %d map tasks, %d reduce tasks, %d workers: %d keys in %v\n",
		*which, len(inputs), len(inputs), *nReduce, *workers, len(result), took.Round(time.Millisecond))
	if *which == "wordcount" {
		type wc struct {
			w string
			n int
		}
		var all []wc
		for w, v := range result {
			n, _ := strconv.Atoi(v)
			all = append(all, wc{w, n})
		}
		sort.Slice(all, func(i, j int) bool { return all[i].n > all[j].n || (all[i].n == all[j].n && all[i].w < all[j].w) })
		for _, x := range all[:min(10, len(all))] {
			fmt.Printf("  %-8s %d\n", x.w, x.n)
		}
	}
}
