// Package mapreduce runs MapReduce jobs on one machine: a coordinator hands out map and reduce
// tasks, and workers, goroutines here, run them and write their results to files.
package mapreduce

import (
	"bufio"
	"encoding/json"
	"fmt"
	"hash/fnv"
	"os"
	"path/filepath"
	"sort"
	"strings"
)

// A KeyValue is one pair a map function emits.
type KeyValue struct {
	Key   string `json:"k"`
	Value string `json:"v"`
}

// MapFunc turns one input file, its name and contents, into key-value pairs.
type MapFunc func(name, contents string) []KeyValue

// ReduceFunc turns one key and every value emitted for it into one output value.
type ReduceFunc func(key string, values []string) string

// A Job is one MapReduce run: one map task per input file, and NReduce reduce tasks, each writing one
// output file, mr-out-<r>, in Dir. Intermediate files, mr-<m>-<r>, go in Dir too.
type Job struct {
	Inputs  []string
	NReduce int
	Map     MapFunc
	Reduce  ReduceFunc
	Dir     string
}

// Partition picks the reduce task for a key: every pair with the same key goes to the same one.
func Partition(key string, nReduce int) int {
	h := fnv.New32a()
	h.Write([]byte(key))
	return int(h.Sum32()&0x7fffffff) % nReduce
}

// IntermediateName is the file map task m writes for reduce task r.
func IntermediateName(m, r int) string { return fmt.Sprintf("mr-%d-%d", m, r) }

// OutputName is the file reduce task r writes.
func OutputName(r int) string { return fmt.Sprintf("mr-out-%d", r) }

// writeAtomically writes a file so that a reader sees all of it or none of it: the bytes go to a
// temporary file in the same folder, which is then renamed over the final name. A worker that dies
// halfway leaves only a temporary file behind.
func writeAtomically(path string, write func(*bufio.Writer) error) error {
	tmp, err := os.CreateTemp(filepath.Dir(path), filepath.Base(path)+".tmp-*")
	if err != nil {
		return err
	}
	w := bufio.NewWriter(tmp)
	if err := write(w); err != nil {
		tmp.Close()
		os.Remove(tmp.Name())
		return err
	}
	if err := w.Flush(); err != nil {
		tmp.Close()
		os.Remove(tmp.Name())
		return err
	}
	// Sync the bytes before the rename, and the folder after it (Chapter 16): a rename alone is
	// atomic if the process crashes, but after a power cut the new name could point at nothing.
	if err := tmp.Sync(); err != nil {
		tmp.Close()
		os.Remove(tmp.Name())
		return err
	}
	if err := tmp.Close(); err != nil {
		os.Remove(tmp.Name())
		return err
	}
	if err := os.Rename(tmp.Name(), path); err != nil {
		return err
	}
	dir, err := os.Open(filepath.Dir(path))
	if err != nil {
		return err
	}
	defer dir.Close()
	return dir.Sync()
}

// ReadOutput reads every output file of a finished job into a map from key to value. Each line is a
// key, a space, then the value.
func ReadOutput(dir string, nReduce int) (map[string]string, error) {
	out := map[string]string{}
	for r := range nReduce {
		data, err := os.ReadFile(filepath.Join(dir, OutputName(r)))
		if err != nil {
			return nil, err
		}
		for _, line := range strings.Split(strings.TrimSuffix(string(data), "\n"), "\n") {
			if line == "" {
				continue
			}
			k, v, _ := strings.Cut(line, " ")
			out[k] = v
		}
	}
	return out, nil
}

// Sequential runs a job's map and reduce functions in one loop, with no files and no workers: the
// answer the distributed run must match.
func Sequential(job Job) (map[string]string, error) {
	groups := map[string][]string{}
	for _, name := range job.Inputs {
		data, err := os.ReadFile(name)
		if err != nil {
			return nil, err
		}
		for _, kv := range job.Map(name, string(data)) {
			groups[kv.Key] = append(groups[kv.Key], kv.Value)
		}
	}
	out := map[string]string{}
	keys := make([]string, 0, len(groups))
	for k := range groups {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	for _, k := range keys {
		out[k] = job.Reduce(k, groups[k])
	}
	return out, nil
}

// readIntermediate reads one intermediate file: one JSON pair per line.
func readIntermediate(path string) ([]KeyValue, error) {
	f, err := os.Open(path)
	if err != nil {
		return nil, err
	}
	defer f.Close()
	var kvs []KeyValue
	dec := json.NewDecoder(f)
	for dec.More() {
		var kv KeyValue
		if err := dec.Decode(&kv); err != nil {
			return nil, fmt.Errorf("%s: %w", path, err)
		}
		kvs = append(kvs, kv)
	}
	return kvs, nil
}
