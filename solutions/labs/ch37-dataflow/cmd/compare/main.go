// Command compare checks that two engines gave the same answer. Each side is a file or a folder of
// part files (Spark's and Flink's output), whose lines are "key value" or "a,b,value": everything up
// to the last space or comma is the key.
//
//	go run ./cmd/compare out/go-wordcount out/spark-wordcount
//	go run ./cmd/compare out/go-clicks.csv out/flink-clicks
package main

import (
	"bufio"
	"fmt"
	"log"
	"os"
	"path/filepath"
	"sort"
	"strings"
)

func main() {
	if len(os.Args) != 3 {
		log.Fatal("usage: compare A B")
	}
	a, b := read(os.Args[1]), read(os.Args[2])
	var onlyA, onlyB, differ []string
	for k, v := range a {
		w, ok := b[k]
		switch {
		case !ok:
			onlyA = append(onlyA, k)
		case v != w:
			differ = append(differ, fmt.Sprintf("%s: %s against %s", k, v, w))
		}
	}
	for k := range b {
		if _, ok := a[k]; !ok {
			onlyB = append(onlyB, k)
		}
	}
	fmt.Printf("%s: %d keys; %s: %d keys\n", os.Args[1], len(a), os.Args[2], len(b))
	report := func(what string, list []string) {
		sort.Strings(list)
		fmt.Printf("%d %s", len(list), what)
		for i, s := range list {
			if i == 5 {
				fmt.Printf(", ...")
				break
			}
			fmt.Printf("%s %s", map[bool]string{true: ":", false: ","}[i == 0], s)
		}
		fmt.Println()
	}
	report("only in the first", onlyA)
	report("only in the second", onlyB)
	report("with different values", differ)
	if len(onlyA)+len(onlyB)+len(differ) == 0 {
		fmt.Println("same answer")
	}
}

// read loads "key value" lines from a file, or from a folder: a Go job's mr-out-* files, or every
// part file of Spark's or Flink's (skipping hidden files and Spark's _SUCCESS marker).
func read(path string) map[string]string {
	files := []string{path}
	if st, err := os.Stat(path); err != nil {
		log.Fatal(err)
	} else if st.IsDir() {
		files, _ = filepath.Glob(filepath.Join(path, "mr-out-*"))
		if len(files) == 0 {
			filepath.WalkDir(path, func(p string, d os.DirEntry, err error) error {
				if err == nil && !d.IsDir() && !strings.HasPrefix(d.Name(), ".") && !strings.HasPrefix(d.Name(), "_") {
					files = append(files, p)
				}
				return nil
			})
		}
	}
	out := map[string]string{}
	for _, f := range files {
		file, err := os.Open(f)
		if err != nil {
			log.Fatal(err)
		}
		sc := bufio.NewScanner(file)
		sc.Buffer(make([]byte, 1<<20), 1<<24)
		for sc.Scan() {
			line := strings.ReplaceAll(sc.Text(), `"`, "") // Flink's CSV quotes its timestamps
			// An inverted index line, "word 3 book1,book2": the word is the key.
			if f := strings.Fields(line); len(f) == 3 && !strings.Contains(f[0], ",") && strings.Trim(f[1], "0123456789") == "" {
				out[f[0]] = f[1] + " " + f[2]
				continue
			}
			// Otherwise the value is the last field: "word 57", or "start,key,count".
			i := strings.LastIndexAny(line, " ,")
			if i < 0 {
				continue
			}
			out[line[:i]] = line[i+1:]
		}
		file.Close()
	}
	return out
}
