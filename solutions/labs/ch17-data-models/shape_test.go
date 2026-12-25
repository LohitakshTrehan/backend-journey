package datamodels

import (
	"context"
	"fmt"
	"net/url"
	"slices"
	"strings"
	"testing"
	"time"

	"go.mongodb.org/mongo-driver/v2/bson"
)

// The tests in this file check the shape of each store's work, not only its answers: how many calls
// a page costs, and whether every Cassandra query names its partition.

func TestNotePageReadsOnce(t *testing.T) {
	forEachStore(t, func(t *testing.T, ctx context.Context, s subject, p ids) {
		must(t, "CreateAuthor", s.store.CreateAuthor(ctx, Author{ID: p.id("ada"), Name: "Ada"}))
		must(t, "CreateNote", s.store.CreateNote(ctx, Note{ID: p.id("n"), AuthorID: p.id("ada"), Title: "T", Tags: []string{p.id("x")}, Created: at(0)}))
		for i := range 3 {
			must(t, "AddComment", s.store.AddComment(ctx, Comment{ID: p.id(fmt.Sprint("c", i)), NoteID: p.id("n"), AuthorID: p.id("ada"), Text: "hi", Created: at(i + 1)}))
		}
		sent := calls(t, s, "NotePage", func() error { _, err := s.store.NotePage(ctx, p.id("n")); return err })
		if s.name == "postgres" {
			t.Logf("postgres: %d queries, joining four tables", len(sent))
			return
		}
		if len(sent) != 1 {
			t.Errorf("NotePage of a note with 3 comments sent %d calls, want 1: the note, its author's name and its comments should be one %s:\n%s",
				len(sent), map[string]string{"mongodb": "document", "cassandra": "partition"}[s.name], strings.Join(sent, "\n"))
		}
	})
}

func TestNotesByTagReadsOnce(t *testing.T) {
	forEachStore(t, func(t *testing.T, ctx context.Context, s subject, p ids) {
		must(t, "CreateAuthor", s.store.CreateAuthor(ctx, Author{ID: p.id("ada"), Name: "Ada"}))
		for i := range 12 {
			must(t, "CreateNote", s.store.CreateNote(ctx, Note{ID: p.id(fmt.Sprint("n", i)), AuthorID: p.id("ada"), Title: "T", Body: strings.Repeat("b", 10_000), Tags: []string{p.id("x")}, Created: at(i)}))
		}
		s.calls.reset()
		sent := calls(t, s, "NotesByTag", func() error { _, err := s.store.NotesByTag(ctx, p.id("x"), 10); return err })
		if len(sent) != 1 {
			t.Errorf("NotesByTag sent %d calls, want 1: a list should come from one query, with the author's name already in it:\n%s",
				len(sent), strings.Join(sent, "\n"))
		}
		if n := s.calls.reads(); n > 10 {
			t.Errorf("NotesByTag(limit 10) read %d rows or documents for a tag with 12 notes: send the limit, and the order, to the database", n)
		}
		if n := s.calls.bytesReceived(); n > 10_000 {
			t.Errorf("NotesByTag(limit 10) brought back %d bytes for 10 short titles: ask only for the fields a list shows, not for each note's body and comments", n)
		}
	})
}

func TestCassandraQueriesNameAPartition(t *testing.T) {
	cs := subjectNamed(t, "cassandra")
	ctx, cancel := context.WithTimeout(t.Context(), time.Minute)
	defer cancel()
	sent, _ := workload(t, ctx, cs, newIDs())
	wantOneCall(t, sent, "TagCounts")
	// A note goes to several tables, and a comment to two: one logged batch each, so a failure can't leave
	// half of one. A note's counters are a second batch.
	for op, want := range map[string]int{"CreateNote, 3 tags": 2, "AddComment": 1, "RenameAuthor, 3 notes and 11 comments": 2} {
		if got := sent[op+", writes"]; got > want {
			t.Errorf("%s sent %d calls that write, want at most %d: put its writes in one logged batch", op, got, want)
		}
	}
	for _, f := range []func() error{
		func() error { _, err := cs.store.NotePage(ctx, "nobody's"); return err },
		func() error { _, err := cs.store.NotesByTag(ctx, "no tag", 1); return err },
	} {
		cs.calls.reset()
		f()
		for _, stmt := range cs.calls.snapshot() {
			if n, table := partitionsRead(t, ctx, stmt); n < 2 {
				t.Errorf("all of %s is one partition, so one machine serves every read of it: make what this query knows its partition key:\n%s", table, stmt)
			}
		}
	}
	for _, stmt := range allCQL.snapshot() {
		cql := strings.Join(strings.Fields(strings.ToLower(stmt)), " ")
		switch {
		case strings.HasPrefix(cql, "begin unlogged batch"):
			t.Error("an unlogged batch that fails half way leaves some of its writes out for good: use gocql.LoggedBatch")
		case strings.Contains(cql, "allow filtering"):
			t.Errorf("ALLOW FILTERING can read every partition to find a few rows. Design a table whose partition key this query names:\n%s", stmt)
		case strings.Contains(cql, "create index") || strings.Contains(cql, "create custom index") || strings.Contains(cql, "materialized view"):
			t.Errorf("no secondary indexes or materialized views in this lab: design a table for the query instead:\n%s", stmt)
		case (strings.HasPrefix(cql, "select") || strings.HasPrefix(cql, "update") || strings.HasPrefix(cql, "delete")) && !strings.Contains(cql, " where "):
			t.Errorf("this statement reads or changes every partition; name the partition key in a WHERE clause:\n%s", stmt)
		case strings.Contains(cql, "token("):
			t.Errorf("a token range walks partitions in hash order, so it reads every partition; name the partition key instead:\n%s", stmt)
		}
	}
}

// partitionsRead returns how many partitions the table that a SELECT reads has.
func partitionsRead(t *testing.T, ctx context.Context, stmt string) (int, string) {
	t.Helper()
	words := strings.Fields(strings.ToLower(stmt))
	from := slices.Index(words, "from")
	if from < 0 || from+1 == len(words) {
		t.Fatalf("no table in %s", stmt)
	}
	table := words[from+1]
	u, _ := url.Parse(envOr("TEST_DATABASE_URL", "postgres://localhost/notes_test"))
	keyspace := strings.TrimPrefix(u.Path, "/") + "_ch17"
	var keys []string
	iter := cassandraAdmin.Query(`SELECT column_name, kind FROM system_schema.columns WHERE keyspace_name = ? AND table_name = ?`, keyspace, table).IterContext(ctx)
	var column, kind string
	for iter.Scan(&column, &kind) {
		if kind == "partition_key" {
			keys = append(keys, column)
		}
	}
	must(t, "reading the schema", iter.Close())
	all := cassandraAdmin.Query("SELECT DISTINCT " + strings.Join(keys, ", ") + " FROM " + keyspace + "." + table).IterContext(ctx)
	n := all.NumRows()
	must(t, "counting partitions", all.Close())
	return n, table
}

func TestMongoQueriesUseIndexes(t *testing.T) {
	ms := subjectNamed(t, "mongodb")
	ctx, cancel := context.WithTimeout(t.Context(), time.Minute)
	defer cancel()
	before := len(allMongo.mongoCommands())
	sent, _ := workload(t, ctx, ms, newIDs())
	wantOneCall(t, sent, "TagCounts")
	if n := sent["RenameAuthor, 3 notes and 11 comments"]; n > 4 {
		t.Errorf("RenameAuthor of an author with 3 notes sent %d calls, want at most 4: UpdateMany changes every matching document in one", n)
	}
	for _, cmd := range allMongo.mongoCommands()[before:] {
		kind := cmd.Index(0).Key()
		if strings.Contains(cmd.String(), `"$lookup"`) {
			t.Errorf("this pipeline joins collections with $lookup: in this lab, a note's document holds its comments and its author's name:\n%s", cmd)
		}
		switch kind {
		case "find", "update", "delete", "count":
		case "aggregate":
			if first, err := cmd.LookupErr("pipeline", "0", "$match"); err != nil || first.Type != bson.TypeEmbeddedDocument {
				continue // a pipeline that filters nothing first, such as TagCounts's, reads every note on purpose
			}
		default:
			continue // an insert finds nothing
		}
		if sort, err := cmd.LookupErr("sort"); err == nil && sort.Type == bson.TypeEmbeddedDocument {
			if _, err := sort.Document().LookupErr("_id"); err != nil {
				t.Errorf("this %s sorts by %s, which doesn't say which of two notes made at the same moment comes first: add _id", kind, sort)
			}
		}
		// Ask MongoDB's query planner how it would run the very command the store sent.
		query := bson.D{}
		for _, key := range []string{kind, "filter", "sort", "projection", "limit", "skip", "hint", "updates", "deletes", "query", "pipeline", "cursor"} {
			if v, err := cmd.LookupErr(key); err == nil {
				query = append(query, bson.E{Key: key, Value: v})
			}
		}
		var plan bson.Raw
		err := mongoDB.RunCommand(ctx, bson.D{{Key: "explain", Value: query}, {Key: "verbosity", Value: "queryPlanner"}}).Decode(&plan)
		must(t, "explain", err)
		stages := winningStages(plan)
		if pipeline, err := plan.LookupErr("stages"); err == nil {
			// An aggregation's stages that run after the query layer: a $sort there sorts in memory.
			vals, _ := pipeline.Array().Values()
			for _, v := range vals {
				if first, err := v.Document().IndexErr(0); err == nil && first.Key() == "$sort" {
					stages = append(stages, "SORT")
				}
			}
		}
		shown, _ := bson.Marshal(query)
		if slices.Contains(stages, "COLLSCAN") {
			t.Errorf("this %s reads every document in its collection (COLLSCAN in %v). Create an index in Setup on the field it filters by:\n%s",
				kind, stages, bson.Raw(shown))
		} else if slices.Contains(stages, "SORT") {
			t.Errorf("an index finds the notes, but MongoDB sorts them in memory (SORT in %v). Make one index give them in order too: the tag, then the newest first:\n%s",
				stages, bson.Raw(shown))
		}
	}
}

func wantOneCall(t *testing.T, sent map[string]int, op string) {
	t.Helper()
	if sent[op] != 1 {
		t.Errorf("%s sent %d calls, want 1", op, sent[op])
	}
}

// winningStages lists the stages of every winning plan in an explain result, ignoring rejected plans.
func winningStages(doc bson.Raw) []string {
	var stages []string
	var walk func(v bson.RawValue, inWinning bool)
	walk = func(v bson.RawValue, inWinning bool) {
		var elems []bson.RawElement
		switch v.Type {
		case bson.TypeEmbeddedDocument:
			elems, _ = v.Document().Elements()
		case bson.TypeArray:
			elems, _ = bson.Raw(v.Array()).Elements()
		default:
			return
		}
		for _, e := range elems {
			key := e.Key()
			if key == "rejectedPlans" {
				continue
			}
			if inWinning && key == "stage" {
				stages = append(stages, e.Value().StringValue())
			}
			walk(e.Value(), inWinning || key == "winningPlan")
		}
	}
	walk(bson.RawValue{Type: bson.TypeEmbeddedDocument, Value: doc}, false)
	return stages
}

// subjectNamed returns the store named name, and skips the test when STORES leaves it out.
func subjectNamed(t *testing.T, name string) subject {
	t.Helper()
	for _, s := range subjects {
		if s.name == name {
			return s
		}
	}
	t.Skipf("STORES leaves out %s", name)
	return subject{}
}

// TestCompare runs the same work on each store, and prints how many calls each operation sent and how
// many rows or documents it wrote.
// Run it with -v to see the table.
func TestCompare(t *testing.T) {
	if len(subjects) < 3 {
		t.Skip("TestCompare needs all three stores; unset STORES")
	}
	ctx, cancel := context.WithTimeout(t.Context(), time.Minute)
	defer cancel()
	sent, written := map[string]map[string]int{}, map[string]map[string]int{}
	for _, s := range subjects {
		sent[s.name], written[s.name] = workload(t, ctx, s, newIDs())
	}
	var b strings.Builder
	for _, table := range []struct {
		title  string
		counts map[string]map[string]int
		ops    []string
	}{
		{"Calls sent", sent, workloadOps},
		{"Rows or documents written", written, []string{workloadOps[0], workloadOps[1], workloadOps[4]}},
	} {
		fmt.Fprintf(&b, "\n%-40s %9s %9s %9s\n", table.title, "postgres", "mongodb", "cassandra")
		for _, op := range table.ops {
			fmt.Fprintf(&b, "%-40s %9d %9d %9d\n", op, table.counts["postgres"][op], table.counts["mongodb"][op], table.counts["cassandra"][op])
		}
	}
	t.Log(b.String())
}

var workloadOps = []string{
	"CreateNote, 3 tags",
	"AddComment",
	"NotePage, 7 comments",
	"NotesByTag, 10 notes",
	"RenameAuthor, 3 notes and 11 comments",
	"TagCounts",
}

// workload builds the same small data set in any store, and returns the calls each operation sent
// and the rows or documents it wrote.
func workload(t *testing.T, ctx context.Context, s subject, p ids) (sent, written map[string]int) {
	t.Helper()
	sent, written = map[string]int{}, map[string]int{}
	measure := func(op string, f func() error) {
		calls, rows := callsAndWrites(t, s, s.name+": "+op, f)
		sent[op], written[op] = len(calls), rows
		for _, c := range calls {
			if strings.HasPrefix(c, "BATCH") || isWrite(c) {
				sent[op+", writes"]++
			}
		}
	}
	must(t, "CreateAuthor", s.store.CreateAuthor(ctx, Author{ID: p.id("ada"), Name: "Ada"}))
	must(t, "CreateAuthor", s.store.CreateAuthor(ctx, Author{ID: p.id("grace"), Name: "Grace"}))
	tags := []string{p.id("db"), p.id("go"), p.id("ops")}
	for i := range 10 {
		author := "grace"
		if i < 3 {
			author = "ada"
		}
		n := Note{ID: p.id(fmt.Sprint("n", i)), AuthorID: p.id(author), Title: fmt.Sprint("note ", i), Tags: tags, Created: at(i)}
		if i == 0 {
			measure("CreateNote, 3 tags", func() error { return s.store.CreateNote(ctx, n) })
		} else {
			must(t, "CreateNote", s.store.CreateNote(ctx, n))
		}
	}
	for i := range 21 {
		c := Comment{ID: p.id(fmt.Sprint("c", i)), NoteID: p.id(fmt.Sprint("n", i%3)), AuthorID: p.id([]string{"ada", "grace"}[i%2]),
			Text: "comment", Created: at(20 + i)}
		if i == 20 {
			measure("AddComment", func() error { return s.store.AddComment(ctx, c) })
		} else {
			must(t, "AddComment", s.store.AddComment(ctx, c))
		}
	}
	measure("NotePage, 7 comments", func() error { _, err := s.store.NotePage(ctx, p.id("n0")); return err })
	measure("NotesByTag, 10 notes", func() error { _, err := s.store.NotesByTag(ctx, p.id("go"), 10); return err })
	measure("RenameAuthor, 3 notes and 11 comments", func() error { return s.store.RenameAuthor(ctx, p.id("ada"), "Ada L.") })
	measure("TagCounts", func() error { _, err := s.store.TagCounts(ctx); return err })
	return sent, written
}
