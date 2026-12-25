package mapreduce

import (
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"unicode"
)

// words splits text into lowercase runs of letters.
func words(text string) []string {
	return strings.FieldsFunc(strings.ToLower(text), func(r rune) bool { return !unicode.IsLetter(r) })
}

// WordCountMap emits (word, "1") for every word.
func WordCountMap(name, contents string) []KeyValue {
	ws := words(contents)
	kvs := make([]KeyValue, len(ws))
	for i, w := range ws {
		kvs[i] = KeyValue{Key: w, Value: "1"}
	}
	return kvs
}

// WordCountReduce counts a word's values.
func WordCountReduce(key string, values []string) string { return strconv.Itoa(len(values)) }

// IndexMap emits (word, file's base name) once for each word in a file. Two inputs with the same base
// name, in different folders, count as one file.
func IndexMap(name, contents string) []KeyValue {
	seen := map[string]bool{}
	var kvs []KeyValue
	for _, w := range words(contents) {
		if !seen[w] {
			seen[w] = true
			kvs = append(kvs, KeyValue{Key: w, Value: filepath.Base(name)})
		}
	}
	return kvs
}

// IndexReduce lists the files that hold a word: their count, then their names, sorted.
func IndexReduce(key string, values []string) string {
	files := slices.Clone(values)
	slices.Sort(files)
	files = slices.Compact(files)
	return strconv.Itoa(len(files)) + " " + strings.Join(files, ",")
}
