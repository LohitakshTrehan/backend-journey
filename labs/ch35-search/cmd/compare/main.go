// Command compare indexes the corpus twice, in your Go engine and in Postgres, and runs the same
// queries against both. Run corpus/fetch.sh first. It needs a database it may fill:
//
//	DATABASE_URL=postgres://localhost/search_compare go run ./cmd/compare
//
// It creates the database if it's missing, and replaces its paragraphs table.
package main

import (
	"bufio"
	"context"
	"flag"
	"fmt"
	"log"
	"net/url"
	"os"
	"path/filepath"
	"runtime"
	"sort"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"search"
)

func main() {
	dir := flag.String("corpus", "corpus", "the folder of books fetch.sh downloaded")
	top := flag.Int("top", 3, "results to print per query")
	flag.Parse()
	ctx := context.Background()

	docs, books := loadCorpus(*dir)
	fmt.Printf("corpus: %d paragraphs from %d books\n\n", len(docs), books)

	// The Go engine.
	var before runtime.MemStats
	runtime.GC()
	runtime.ReadMemStats(&before)
	start := time.Now()
	ix := search.New(search.WithFlushEvery(5000))
	for _, d := range docs {
		ix.Add(d)
	}
	ix.Flush()
	ix.Merge()
	built := time.Since(start)
	var after runtime.MemStats
	runtime.GC()
	runtime.ReadMemStats(&after)
	st := ix.Stats()
	fmt.Printf("Go engine: indexed in %v, %d terms, about %d MB of heap\n", built.Round(time.Millisecond), st.Terms, (after.HeapAlloc-before.HeapAlloc)/1e6)

	weights := termsByDocs(docs)
	start = time.Now()
	trie := search.NewTrie(5)
	for _, w := range weights {
		trie.Add(w.Term, w.Weight)
	}
	fmt.Printf("Go trie: %d terms in %v, each weighted by how many paragraphs have it\n", len(weights), time.Since(start).Round(time.Millisecond))

	// Postgres.
	pool := connect(ctx)
	defer pool.Close()
	load(ctx, pool, docs)

	fmt.Println("\n== Ranked search: Go's BM25 against Postgres's ts_rank (english: stemmed, stop words dropped)")
	for _, q := range []string{"white whale", "whales", "the", "elizabeth darcy pride", "monster creature", "detective sherlock deduction"} {
		t0 := time.Now()
		hits := ix.Search(q, *top)
		goTime := time.Since(t0)
		pg, pgTime, pgCount := pgRanked(ctx, pool, q, *top)
		fmt.Printf("\n%q\n  Go %-9v %s\n  PG %-9v %d matches: %s\n", q, goTime.Round(time.Microsecond), ids(hits), pgTime.Round(time.Microsecond), pgCount, strings.Join(pg, " "))
	}

	fmt.Println("\n== Phrases: Go's positions against phraseto_tsquery")
	for _, q := range []string{"white whale", "my dear", "it was the best of times"} {
		t0 := time.Now()
		hits := ix.Phrase(q, *top)
		goTime := time.Since(t0)
		pg, pgTime, pgCount := pgQuery(ctx, pool, `SELECT id FROM paragraphs WHERE tsv @@ phraseto_tsquery('english', $1) ORDER BY ts_rank(tsv, phraseto_tsquery('english', $1)) DESC, id LIMIT $2`,
			`SELECT count(*) FROM paragraphs WHERE tsv @@ phraseto_tsquery('english', $1)`, q, *top)
		fmt.Printf("\n%q\n  Go %-9v %s\n  PG %-9v %d matches: %s\n", q, goTime.Round(time.Microsecond), ids(hits), pgTime.Round(time.Microsecond), pgCount, strings.Join(pg, " "))
	}

	fmt.Println("\n== Typos: Go finds exact terms only; pg_trgm finds words that share trigrams")
	for _, q := range []string{"sherlok", "quixotte", "frankenstien"} {
		hits := ix.Search(q, *top)
		pg, pgTime, _ := pgQuery(ctx, pool, `SELECT word || ' (' || round(similarity(word, $1)::numeric, 2) || ')' FROM words WHERE word % $1 ORDER BY similarity(word, $1) DESC, word LIMIT $2`,
			"", q, *top)
		fmt.Printf("\n%q\n  Go           %s\n  pg_trgm %-9v %s\n", q, ids(hits), pgTime.Round(time.Microsecond), strings.Join(pg, " "))
	}

	fmt.Println("\n== Autocomplete: the Go trie against a prefix query on the same words")
	for _, p := range []string{"wh", "sher", "dar", "q"} {
		t0 := time.Now()
		sugg := trie.Suggest(p, 5)
		goTime := time.Since(t0)
		pg, pgTime, _ := pgQuery(ctx, pool, `SELECT word FROM words WHERE word LIKE $1 || '%' ORDER BY docs DESC, word LIMIT $2`, "", p, 5)
		var got []string
		for _, s := range sugg {
			got = append(got, fmt.Sprintf("%s (%d)", s.Term, s.Weight))
		}
		fmt.Printf("\n%q\n  Go trie %-9v %s\n  PG LIKE %-9v %s\n", p, goTime.Round(time.Microsecond), strings.Join(got, " "), pgTime.Round(time.Microsecond), strings.Join(pg, " "))
	}
}

// loadCorpus reads every book in dir and splits it into paragraphs, the documents. It keeps only
// the book itself, between Project Gutenberg's START and END lines. A paragraph's ID is the
// book's number and the paragraph's, such as pg1342:00017.
func loadCorpus(dir string) ([]search.Doc, int) {
	files, err := filepath.Glob(filepath.Join(dir, "pg*.txt"))
	if err != nil || len(files) == 0 {
		log.Fatalf("no books in %s: run corpus/fetch.sh first", dir)
	}
	sort.Strings(files)
	var docs []search.Doc
	for _, f := range files {
		book := strings.TrimSuffix(filepath.Base(f), ".txt")
		file, err := os.Open(f)
		if err != nil {
			log.Fatal(err)
		}
		sc := bufio.NewScanner(file)
		inside := false
		var para []string
		n := 0
		emit := func() {
			if len(para) > 0 {
				n++
				docs = append(docs, search.Doc{ID: fmt.Sprintf("%s:%05d", book, n), Text: strings.Join(para, " ")})
				para = para[:0]
			}
		}
		for sc.Scan() {
			line := strings.TrimSpace(sc.Text())
			switch {
			case strings.HasPrefix(line, "*** START OF"):
				inside = true
			case strings.HasPrefix(line, "*** END OF"):
				inside = false
				emit()
			case !inside:
			case line == "":
				emit()
			default:
				para = append(para, line)
			}
		}
		file.Close()
	}
	return docs, len(files)
}

// termsByDocs weighs every term by how many paragraphs have it, for the trie.
func termsByDocs(docs []search.Doc) []search.Suggestion {
	counts := map[string]int{}
	for _, d := range docs {
		seen := map[string]bool{}
		for _, t := range search.Terms(d.Text) {
			if !seen[t] {
				seen[t] = true
				counts[t]++
			}
		}
	}
	out := make([]search.Suggestion, 0, len(counts))
	for t, c := range counts {
		out = append(out, search.Suggestion{Term: t, Weight: c})
	}
	return out
}

func ids(hits []search.Hit) string {
	var parts []string
	for _, h := range hits {
		parts = append(parts, fmt.Sprintf("%s (%.2f)", h.ID, h.Score))
	}
	if len(parts) == 0 {
		return "(nothing)"
	}
	return strings.Join(parts, " ")
}

func connect(ctx context.Context) *pgxpool.Pool {
	raw := os.Getenv("DATABASE_URL")
	if raw == "" {
		raw = "postgres://localhost/search_compare"
	}
	u, err := url.Parse(raw)
	if err != nil {
		log.Fatal(err)
	}
	name := strings.TrimPrefix(u.Path, "/")
	admin := *u
	admin.Path = "/postgres"
	conn, err := pgx.Connect(ctx, admin.String())
	if err != nil {
		log.Fatalf("connecting to Postgres: %v", err)
	}
	var exists bool
	if err := conn.QueryRow(ctx, "SELECT EXISTS (SELECT 1 FROM pg_database WHERE datname = $1)", name).Scan(&exists); err != nil {
		log.Fatal(err)
	}
	if !exists {
		if _, err := conn.Exec(ctx, "CREATE DATABASE "+pgx.Identifier{name}.Sanitize()); err != nil {
			log.Fatal(err)
		}
	}
	conn.Close(ctx)
	pool, err := pgxpool.New(ctx, raw)
	if err != nil {
		log.Fatal(err)
	}
	return pool
}

// load copies the paragraphs into Postgres, builds a GIN index on their tsvectors, and a table of
// distinct words with a trigram index for the typo and prefix queries.
func load(ctx context.Context, pool *pgxpool.Pool, docs []search.Doc) {
	steps := []string{
		"CREATE EXTENSION IF NOT EXISTS pg_trgm",
		"DROP TABLE IF EXISTS paragraphs, words",
		`CREATE TABLE paragraphs (
		   id   text PRIMARY KEY,
		   body text NOT NULL,
		   tsv  tsvector GENERATED ALWAYS AS (to_tsvector('english', body)) STORED)`,
	}
	for _, s := range steps {
		if _, err := pool.Exec(ctx, s); err != nil {
			log.Fatal(err)
		}
	}
	start := time.Now()
	rows := make([][]any, len(docs))
	for i, d := range docs {
		rows[i] = []any{d.ID, d.Text}
	}
	if _, err := pool.CopyFrom(ctx, pgx.Identifier{"paragraphs"}, []string{"id", "body"}, pgx.CopyFromRows(rows)); err != nil {
		log.Fatal(err)
	}
	copied := time.Since(start)
	start = time.Now()
	if _, err := pool.Exec(ctx, "CREATE INDEX paragraphs_tsv ON paragraphs USING gin (tsv)"); err != nil {
		log.Fatal(err)
	}
	indexed := time.Since(start)
	// Distinct lowercase words, with how many paragraphs have each, and a trigram index on them.
	for _, s := range []string{
		`CREATE TABLE words AS
		   SELECT word, count(DISTINCT id) AS docs
		   FROM paragraphs, regexp_split_to_table(lower(body), '[^[:alnum:]]+') AS word
		   WHERE word <> '' GROUP BY word`,
		"CREATE INDEX words_trgm ON words USING gin (word gin_trgm_ops)",
		"CREATE INDEX words_prefix ON words (word text_pattern_ops)",
		"ANALYZE paragraphs, words",
	} {
		if _, err := pool.Exec(ctx, s); err != nil {
			log.Fatal(err)
		}
	}
	var table, index string
	if err := pool.QueryRow(ctx, `SELECT pg_size_pretty(pg_table_size('paragraphs')), pg_size_pretty(pg_relation_size('paragraphs_tsv'))`).Scan(&table, &index); err != nil {
		log.Fatal(err)
	}
	fmt.Printf("Postgres: copied in %v (each row's tsvector computed on the way in), GIN index built in %v; table %s, GIN index %s\n",
		copied.Round(time.Millisecond), indexed.Round(time.Millisecond), table, index)
}

func pgRanked(ctx context.Context, pool *pgxpool.Pool, q string, top int) ([]string, time.Duration, int) {
	return pgQuery(ctx, pool, `SELECT id || ' (' || round(ts_rank(tsv, query)::numeric, 2) || ')'
		FROM paragraphs, websearch_to_tsquery('english', $1) AS query
		WHERE tsv @@ query ORDER BY ts_rank(tsv, query) DESC, id LIMIT $2`,
		`SELECT count(*) FROM paragraphs WHERE tsv @@ websearch_to_tsquery('english', $1)`, q, top)
}

// pgQuery runs a query that returns one text column, timing it, and a count query if there is one.
func pgQuery(ctx context.Context, pool *pgxpool.Pool, sql, countSQL string, q string, limit int) ([]string, time.Duration, int) {
	start := time.Now()
	rows, err := pool.Query(ctx, sql, q, limit)
	if err != nil {
		log.Fatal(err)
	}
	out, err := pgx.CollectRows(rows, pgx.RowTo[string])
	if err != nil {
		log.Fatal(err)
	}
	took := time.Since(start)
	count := 0
	if countSQL != "" {
		if err := pool.QueryRow(ctx, countSQL, q).Scan(&count); err != nil {
			log.Fatal(err)
		}
	}
	if len(out) == 0 {
		out = []string{"(nothing)"}
	}
	return out, took, count
}
