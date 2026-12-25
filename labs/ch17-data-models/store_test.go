package datamodels

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"
)

func TestNotePage(t *testing.T) {
	forEachStore(t, func(t *testing.T, ctx context.Context, s subject, p ids) {
		must(t, "CreateAuthor", s.store.CreateAuthor(ctx, Author{ID: p.id("ada"), Name: "Ada"}))
		tagged := Note{ID: p.id("n1"), AuthorID: p.id("ada"), Title: "Engines", Body: "B-trees & <b>LSM</b>",
			Tags: []string{p.id("design"), p.id("go")}, Created: at(1)}
		bare := Note{ID: p.id("n2"), AuthorID: p.id("ada"), Title: "Untagged", Body: "", Created: at(2)}
		// The longest body the app allows, in characters of 3 bytes each: 30 KB.
		long := Note{ID: p.id("n3"), AuthorID: p.id("ada"), Title: "Long", Body: strings.Repeat("注", 10_000),
			Tags: []string{p.id("a"), p.id("b"), p.id("c")}, Created: at(3)}
		must(t, "CreateNote", s.store.CreateNote(ctx, tagged))
		must(t, "CreateNote without tags", s.store.CreateNote(ctx, bare))
		must(t, "CreateNote with a body of 10,000 characters", s.store.CreateNote(ctx, long))

		for _, n := range []Note{tagged, bare, long} {
			page, err := s.store.NotePage(ctx, n.ID)
			must(t, "NotePage", err)
			wantNote(t, page.Note, n)
			if page.AuthorName != "Ada" {
				t.Errorf("NotePage(%q): AuthorName %q, want %q", n.ID, page.AuthorName, "Ada")
			}
			if len(page.Comments) != 0 {
				t.Errorf("NotePage(%q): %d comments, want none", n.ID, len(page.Comments))
			}
		}
	})
}

func TestMissingNotesAndAuthors(t *testing.T) {
	forEachStore(t, func(t *testing.T, ctx context.Context, s subject, p ids) {
		must(t, "CreateAuthor", s.store.CreateAuthor(ctx, Author{ID: p.id("ada"), Name: "Ada"}))
		must(t, "CreateNote", s.store.CreateNote(ctx, Note{ID: p.id("real"), AuthorID: p.id("ada"), Title: "Real", Created: at(1)}))

		if _, err := s.store.NotePage(ctx, p.id("nope")); !errors.Is(err, ErrNotFound) {
			t.Errorf("NotePage of a note that doesn't exist: got %v, want ErrNotFound", err)
		}

		orphan := Note{ID: p.id("orphan"), AuthorID: p.id("ghost"), Title: "Orphan", Tags: []string{p.id("lost")}, Created: at(2)}
		if err := s.store.CreateNote(ctx, orphan); !errors.Is(err, ErrNotFound) {
			t.Errorf("CreateNote by an author who doesn't exist: got %v, want ErrNotFound", err)
		}
		if _, err := s.store.NotePage(ctx, orphan.ID); !errors.Is(err, ErrNotFound) {
			t.Errorf("after CreateNote failed, NotePage found the note: got %v, want ErrNotFound", err)
		}
		if notes, _ := s.store.NotesByTag(ctx, p.id("lost"), 10); len(notes) != 0 {
			t.Errorf("after CreateNote failed, NotesByTag found %d notes, want none", len(notes))
		}
		if counts, _ := s.store.TagCounts(ctx); counts[p.id("lost")] != 0 {
			t.Errorf("after CreateNote failed, TagCounts counted its tag %d times, want 0", counts[p.id("lost")])
		}

		err := s.store.AddComment(ctx, Comment{ID: p.id("c1"), NoteID: p.id("later"), AuthorID: p.id("ada"), Text: "too early", Created: at(3)})
		if !errors.Is(err, ErrNotFound) {
			t.Errorf("AddComment to a note that doesn't exist: got %v, want ErrNotFound", err)
		}
		must(t, "CreateNote", s.store.CreateNote(ctx, Note{ID: p.id("later"), AuthorID: p.id("ada"), Title: "Later", Created: at(4)}))
		if page, err := s.store.NotePage(ctx, p.id("later")); err != nil || len(page.Comments) != 0 {
			t.Errorf("a comment refused before its note existed showed up once the note was created: %d comments, %v",
				len(page.Comments), err)
		}
		must(t, "RenameAuthor", s.store.RenameAuthor(ctx, p.id("ada"), "Ada L."))
		if page, err := s.store.NotePage(ctx, p.id("later")); err != nil || len(page.Comments) != 0 {
			t.Errorf("renaming the author of a refused comment put it on the note: %d comments, %v. Did AddComment write a row before it checked the note?",
				len(page.Comments), err)
		}

		err = s.store.AddComment(ctx, Comment{ID: p.id("c2"), NoteID: p.id("real"), AuthorID: p.id("ghost"), Text: "boo", Created: at(5)})
		if !errors.Is(err, ErrNotFound) {
			t.Errorf("AddComment by an author who doesn't exist: got %v, want ErrNotFound", err)
		}
		if page, err := s.store.NotePage(ctx, p.id("real")); err != nil || len(page.Comments) != 0 {
			t.Errorf("after AddComment failed, the note has %d comments (%v), want none", len(page.Comments), err)
		}

		if err := s.store.RenameAuthor(ctx, p.id("nobody"), "Nobody"); !errors.Is(err, ErrNotFound) {
			t.Errorf("RenameAuthor of an author who doesn't exist: got %v, want ErrNotFound", err)
		}
		err = s.store.CreateNote(ctx, Note{ID: p.id("n3"), AuthorID: p.id("nobody"), Title: "?", Created: at(6)})
		if !errors.Is(err, ErrNotFound) {
			t.Errorf("RenameAuthor created the author it couldn't find: CreateNote by them then gave %v, want ErrNotFound", err)
		}

		// An author who exists but has written nothing yet: no note or comment carries their name.
		must(t, "CreateAuthor", s.store.CreateAuthor(ctx, Author{ID: p.id("quiet"), Name: "Quiet"}))
		if err := s.store.RenameAuthor(ctx, p.id("quiet"), "Still Quiet"); err != nil {
			t.Errorf("RenameAuthor of an author who exists but has written nothing yet: got %v, want nil", err)
		}
		must(t, "CreateNote", s.store.CreateNote(ctx, Note{ID: p.id("first"), AuthorID: p.id("quiet"), Title: "First", Created: at(7)}))
		if page, err := s.store.NotePage(ctx, p.id("first")); err != nil || page.AuthorName != "Still Quiet" {
			t.Errorf("an author renamed before writing anything wrote a note, and its page shows the name %q (%v), want %q",
				page.AuthorName, err, "Still Quiet")
		}
	})
}

// A database that can't be reached is an error, not a missing note, an empty list or no tags.
func TestErrorsAreErrors(t *testing.T) {
	forEachStore(t, func(t *testing.T, ctx context.Context, s subject, p ids) {
		must(t, "CreateAuthor", s.store.CreateAuthor(ctx, Author{ID: p.id("ada"), Name: "Ada"}))
		must(t, "CreateAuthor", s.store.CreateAuthor(ctx, Author{ID: p.id("grace"), Name: "Grace"}))
		must(t, "CreateNote", s.store.CreateNote(ctx, Note{ID: p.id("n"), AuthorID: p.id("ada"), Title: "", Tags: []string{p.id("x")}, Created: at(1)}))
		must(t, "Setup, again", s.store.Setup(ctx))
		if _, err := s.store.NotePage(ctx, p.id("n")); err != nil {
			t.Errorf("NotePage of a note with an empty title, after Setup ran again: %v", err)
		}
		names := map[string]string{p.id("c"): "Ada L."}
		for i := range 60 { // more copies of Ada's name than one Cassandra batch holds
			id := p.id(fmt.Sprint("b", i))
			names[id] = "Ada L."
			must(t, "AddComment", s.store.AddComment(ctx, Comment{ID: id, NoteID: p.id("n"), AuthorID: p.id("ada"), Text: "+1", Created: at(4)}))
		}
		for i := range 110 { // MongoDB answers with 101 documents first, and with the rest in a second call
			must(t, "CreateNote", s.store.CreateNote(ctx, Note{ID: p.id(fmt.Sprint("m", i)), AuthorID: p.id("grace"), Title: "T", Tags: []string{p.id("many")}, Created: at(i)}))
		}
		if notes, err := s.store.NotesByTag(ctx, p.id("many"), 200); err != nil || len(notes) != 110 {
			t.Errorf("NotesByTag(limit 200) of a tag with 110 notes: got %d notes, %v", len(notes), err)
		}
		for _, op := range []struct {
			what string
			f    func(context.Context) error
		}{
			{"NotePage", func(ctx context.Context) error { _, err := s.store.NotePage(ctx, p.id("n")); return err }},
			{"NotesByTag", func(ctx context.Context) error { _, err := s.store.NotesByTag(ctx, p.id("many"), 200); return err }},
			{"TagCounts", func(ctx context.Context) error { _, err := s.store.TagCounts(ctx); return err }},
			{"CreateNote", func(ctx context.Context) error {
				return s.store.CreateNote(ctx, Note{ID: p.id("n2"), AuthorID: p.id("ada"), Title: "2", Tags: []string{p.id("x")}, Created: at(2)})
			}},
			{"AddComment", func(ctx context.Context) error {
				return s.store.AddComment(ctx, Comment{ID: p.id("c"), NoteID: p.id("n"), AuthorID: p.id("ada"), Text: "hi", Created: at(3)})
			}},
			{"RenameAuthor", func(ctx context.Context) error { return s.store.RenameAuthor(ctx, p.id("ada"), "Ada L.") }},
		} {
			what, f := op.what, op.f
			// Fail its first call, then its second, and so on, until it makes no more.
			for n := 1; ; n++ {
				err := f(s.calls.failCall(ctx, n))
				if !s.calls.failed() {
					must(t, what, err)
					break
				}
				if err == nil || errors.Is(err, ErrNotFound) {
					t.Errorf("%s returned %v after its call %d to the database failed, want the error", what, err, n)
				}
			}
		}
		// Every write failed at least once, at each of its calls, then ran whole.
		page, err := s.store.NotePage(ctx, p.id("n"))
		must(t, "NotePage", err)
		wantNames(t, "after a rename that failed, then ran again", page.Comments, names)
		if page.AuthorName != "Ada L." {
			t.Errorf("after a rename that failed, then ran again, the note shows author %q, want %q", page.AuthorName, "Ada L.")
		}
	})
}

func TestComments(t *testing.T) {
	forEachStore(t, func(t *testing.T, ctx context.Context, s subject, p ids) {
		must(t, "CreateAuthor", s.store.CreateAuthor(ctx, Author{ID: p.id("ada"), Name: "Ada"}))
		must(t, "CreateAuthor", s.store.CreateAuthor(ctx, Author{ID: p.id("grace"), Name: "Grace"}))
		must(t, "CreateNote", s.store.CreateNote(ctx, Note{ID: p.id("n"), AuthorID: p.id("ada"), Title: "Talk", Created: at(0)}))
		// Added out of order: the page shows them by time, and by ID when the times are equal.
		added := []Comment{
			{ID: p.id("c-b"), AuthorID: p.id("grace"), Text: "third", Created: at(2)},
			{ID: p.id("c-z"), AuthorID: p.id("ada"), Text: "first", Created: at(1)},
			{ID: p.id("c-a"), AuthorID: p.id("grace"), Text: "second", Created: at(2)},
		}
		for _, c := range added {
			c.NoteID = p.id("n")
			must(t, "AddComment", s.store.AddComment(ctx, c))
		}
		page, err := s.store.NotePage(ctx, p.id("n"))
		must(t, "NotePage", err)
		want := []PageComment{
			{ID: p.id("c-z"), AuthorID: p.id("ada"), AuthorName: "Ada", Text: "first", Created: at(1)},
			{ID: p.id("c-a"), AuthorID: p.id("grace"), AuthorName: "Grace", Text: "second", Created: at(2)},
			{ID: p.id("c-b"), AuthorID: p.id("grace"), AuthorName: "Grace", Text: "third", Created: at(2)},
		}
		if !sameComments(page.Comments, want) {
			t.Errorf("NotePage comments:\n got  %s\n want %s", showComments(page.Comments), showComments(want))
		}
	})
}

func TestNotesByTag(t *testing.T) {
	forEachStore(t, func(t *testing.T, ctx context.Context, s subject, p ids) {
		must(t, "CreateAuthor", s.store.CreateAuthor(ctx, Author{ID: p.id("ada"), Name: "Ada"}))
		must(t, "CreateAuthor", s.store.CreateAuthor(ctx, Author{ID: p.id("grace"), Name: "Grace"}))
		tag, other := p.id("db"), p.id("ops")
		// n4 is created before n2, at the same time: the list orders them by ID, not by when they arrived.
		notes := []Note{
			{ID: p.id("n1"), AuthorID: p.id("ada"), Title: "one", Tags: []string{tag}, Created: at(1)},
			{ID: p.id("n4"), AuthorID: p.id("grace"), Title: "four", Tags: []string{tag}, Created: at(3)},
			{ID: p.id("n2"), AuthorID: p.id("grace"), Title: "two", Tags: []string{tag, other}, Created: at(3)},
			{ID: p.id("n3"), AuthorID: p.id("ada"), Title: "three", Tags: []string{other}, Created: at(2)},
			{ID: p.id("n5"), AuthorID: p.id("ada"), Title: "five", Tags: []string{tag}, Created: at(4)},
		}
		for _, n := range notes {
			must(t, "CreateNote", s.store.CreateNote(ctx, n))
		}
		got, err := s.store.NotesByTag(ctx, tag, 10)
		must(t, "NotesByTag", err)
		want := []NoteSummary{
			{ID: p.id("n5"), Title: "five", AuthorID: p.id("ada"), AuthorName: "Ada", Created: at(4)},
			{ID: p.id("n2"), Title: "two", AuthorID: p.id("grace"), AuthorName: "Grace", Created: at(3)},
			{ID: p.id("n4"), Title: "four", AuthorID: p.id("grace"), AuthorName: "Grace", Created: at(3)},
			{ID: p.id("n1"), Title: "one", AuthorID: p.id("ada"), AuthorName: "Ada", Created: at(1)},
		}
		if !sameSummaries(got, want) {
			t.Errorf("NotesByTag(%q, 10), newest first, ties by ID:\n got  %s\n want %s", tag, showSummaries(got), showSummaries(want))
		}
		got, err = s.store.NotesByTag(ctx, tag, 2)
		must(t, "NotesByTag", err)
		if !sameSummaries(got, want[:2]) {
			t.Errorf("NotesByTag(%q, 2):\n got  %s\n want %s", tag, showSummaries(got), showSummaries(want[:2]))
		}
		got, err = s.store.NotesByTag(ctx, p.id("unused"), 10)
		if err != nil || len(got) != 0 {
			t.Errorf("NotesByTag of a tag no note has: got %s, %v; want no notes and no error", showSummaries(got), err)
		}
	})
}

func TestRenameAuthor(t *testing.T) {
	forEachStore(t, func(t *testing.T, ctx context.Context, s subject, p ids) {
		ada := p.id("ada")
		must(t, "CreateAuthor", s.store.CreateAuthor(ctx, Author{ID: ada, Name: "Ada"}))
		must(t, "CreateAuthor", s.store.CreateAuthor(ctx, Author{ID: p.id("grace"), Name: "Grace"}))
		t1, t2, t3, t4 := p.id("t1"), p.id("t2"), p.id("t3"), p.id("t4")
		notes := []Note{
			{ID: p.id("na"), AuthorID: ada, Title: "A", Tags: []string{t1, t2}, Created: at(1)},
			{ID: p.id("ng"), AuthorID: p.id("grace"), Title: "G", Tags: []string{t1}, Created: at(2)},
			{ID: p.id("na2"), AuthorID: ada, Title: "A2", Tags: []string{t1}, Created: at(3)},
			// The same moment as na2, with four tags; and a note with none.
			{ID: p.id("na3"), AuthorID: ada, Title: "A3", Tags: []string{t1, t2, t3, t4}, Created: at(3)},
			{ID: p.id("na4"), AuthorID: ada, Title: "A4", Created: at(8)},
			{ID: p.id("nbig"), AuthorID: p.id("grace"), Title: "Big", Created: at(9)},
		}
		for _, n := range notes {
			must(t, "CreateNote", s.store.CreateNote(ctx, n))
		}
		comments := []Comment{
			{ID: p.id("c1"), NoteID: p.id("ng"), AuthorID: ada, Text: "on Grace's note", Created: at(4)},
			{ID: p.id("c5"), NoteID: p.id("ng"), AuthorID: ada, Text: "at the same moment", Created: at(4)},
			{ID: p.id("c2"), NoteID: p.id("na"), AuthorID: ada, Text: "on my own", Created: at(5)},
			{ID: p.id("c3"), NoteID: p.id("na"), AuthorID: p.id("grace"), Text: "from Grace", Created: at(6)},
			{ID: p.id("c4"), NoteID: p.id("ng"), AuthorID: ada, Text: "again", Created: at(7)},
		}
		for _, c := range comments {
			must(t, "AddComment", s.store.AddComment(ctx, c))
		}
		// Ada also wrote 1,000 comments on one note: too many copies for one Cassandra batch.
		big := map[string]string{}
		var wg sync.WaitGroup
		errs := make(chan error, 8)
		for w := range 8 {
			wg.Add(1)
			go func() {
				defer wg.Done()
				for i := w; i < 1000; i += 8 {
					id := p.id(fmt.Sprint("b", i))
					if err := s.store.AddComment(ctx, Comment{ID: id, NoteID: p.id("nbig"), AuthorID: ada, Text: "+1", Created: at(10).Add(time.Duration(i) * time.Millisecond)}); err != nil {
						errs <- err
						return
					}
				}
			}()
			for i := w; i < 1000; i += 8 {
				big[p.id(fmt.Sprint("b", i))] = ""
			}
		}
		wg.Wait()
		close(errs)
		must(t, "AddComment, 1,000 times", <-errs)

		for _, name := range []string{"Ada Lovelace", "A. Lovelace"} {
			must(t, "RenameAuthor", s.store.RenameAuthor(ctx, ada, name))
			pages := map[string]NotePage{}
			for _, n := range notes {
				page, err := s.store.NotePage(ctx, n.ID)
				must(t, "NotePage", err)
				pages[n.ID] = page
				want := name
				if n.AuthorID != ada {
					want = "Grace"
				}
				if page.AuthorName != want {
					t.Errorf("after renaming Ada to %q, note %q shows author %q, want %q", name, n.ID, page.AuthorName, want)
				}
			}
			wantNames(t, "Ada's note", pages[p.id("na")].Comments, map[string]string{p.id("c2"): name, p.id("c3"): "Grace"})
			wantNames(t, "Grace's note", pages[p.id("ng")].Comments, map[string]string{p.id("c1"): name, p.id("c4"): name, p.id("c5"): name})
			for id := range big {
				big[id] = name
			}
			wantNames(t, "the note with 1,000 comments", pages[p.id("nbig")].Comments, big)
			for _, tag := range []string{t1, t2, t3, t4} {
				list, err := s.store.NotesByTag(ctx, tag, 10)
				must(t, "NotesByTag", err)
				for _, n := range list {
					want := map[string]string{p.id("na"): name, p.id("na2"): name, p.id("na3"): name, p.id("ng"): "Grace"}[n.ID]
					if n.AuthorName != want {
						t.Errorf("after renaming Ada to %q, NotesByTag(%q) shows %q as the author of %q, want %q", name, tag, n.AuthorName, n.ID, want)
					}
				}
			}
		}

		// A rename to the name Ada already has is no error, and what she writes next carries her new name.
		must(t, "RenameAuthor to the same name", s.store.RenameAuthor(ctx, ada, "A. Lovelace"))
		must(t, "CreateNote", s.store.CreateNote(ctx, Note{ID: p.id("na5"), AuthorID: ada, Title: "A5", Tags: []string{t1}, Created: at(20)}))
		must(t, "AddComment", s.store.AddComment(ctx, Comment{ID: p.id("c6"), NoteID: p.id("ng"), AuthorID: ada, Text: "later", Created: at(21)}))
		na5, err := s.store.NotePage(ctx, p.id("na5"))
		must(t, "NotePage", err)
		ng, err := s.store.NotePage(ctx, p.id("ng"))
		must(t, "NotePage", err)
		if na5.AuthorName != "A. Lovelace" {
			t.Errorf("a note Ada wrote after her rename shows author %q, want %q: did the rename change her own record?", na5.AuthorName, "A. Lovelace")
		}
		wantNames(t, "Grace's note, after a later comment", ng.Comments,
			map[string]string{p.id("c1"): "A. Lovelace", p.id("c4"): "A. Lovelace", p.id("c5"): "A. Lovelace", p.id("c6"): "A. Lovelace"})
	})
}

func TestTagCounts(t *testing.T) {
	forEachStore(t, func(t *testing.T, ctx context.Context, s subject, p ids) {
		must(t, "CreateAuthor", s.store.CreateAuthor(ctx, Author{ID: p.id("ada"), Name: "Ada"}))
		go1, db := p.id("go"), p.id("db")
		must(t, "CreateNote", s.store.CreateNote(ctx, Note{ID: p.id("n1"), AuthorID: p.id("ada"), Title: "1", Tags: []string{db, go1}, Created: at(1)}))
		must(t, "CreateNote", s.store.CreateNote(ctx, Note{ID: p.id("n2"), AuthorID: p.id("ada"), Title: "2", Tags: []string{go1}, Created: at(2)}))
		must(t, "CreateNote", s.store.CreateNote(ctx, Note{ID: p.id("n3"), AuthorID: p.id("ada"), Title: "3", Created: at(3)}))
		must(t, "CreateNote", s.store.CreateNote(ctx, Note{ID: p.id("n4"), AuthorID: p.id("ada"), Title: "4", Tags: []string{go1, db, p.id("x"), p.id("y")}, Created: at(4)}))
		counts, err := s.store.TagCounts(ctx)
		must(t, "TagCounts", err)
		mine := map[string]int{}
		for tag, n := range counts {
			if strings.HasPrefix(tag, string(p)) {
				mine[strings.TrimPrefix(tag, string(p))] = n
			}
		}
		if want := map[string]int{"db": 2, "go": 3, "x": 1, "y": 1}; fmt.Sprint(mine) != fmt.Sprint(want) {
			t.Errorf("TagCounts for this test's tags: got %v, want %v", mine, want)
		}
	})
}

func wantNote(t *testing.T, got, want Note) {
	t.Helper()
	if got.ID != want.ID || got.AuthorID != want.AuthorID || got.Title != want.Title || got.Body != want.Body ||
		!got.Created.Equal(want.Created) || !slices.Equal(got.Tags, want.Tags) {
		t.Errorf("NotePage(%q).Note:\n got  %+v\n want %+v", want.ID, got, want)
	}
}

func wantNames(t *testing.T, where string, got []PageComment, want map[string]string) {
	t.Helper()
	if len(got) != len(want) {
		t.Errorf("%s: %d comments, want %d", where, len(got), len(want))
	}
	for _, c := range got {
		if c.AuthorName != want[c.ID] {
			t.Errorf("%s: comment %q shows author %q, want %q", where, c.ID, c.AuthorName, want[c.ID])
		}
	}
}

func sameComments(got, want []PageComment) bool {
	return slices.EqualFunc(got, want, func(a, b PageComment) bool {
		return a.ID == b.ID && a.AuthorID == b.AuthorID && a.AuthorName == b.AuthorName && a.Text == b.Text && a.Created.Equal(b.Created)
	})
}

func sameSummaries(got, want []NoteSummary) bool {
	return slices.EqualFunc(got, want, func(a, b NoteSummary) bool {
		return a.ID == b.ID && a.Title == b.Title && a.AuthorID == b.AuthorID && a.AuthorName == b.AuthorName && a.Created.Equal(b.Created)
	})
}

func showComments(cs []PageComment) string {
	var parts []string
	for _, c := range cs {
		parts = append(parts, fmt.Sprintf("{%s %s %q %s}", c.ID, c.AuthorName, c.Text, c.Created.UTC().Format("15:04")))
	}
	return "[" + strings.Join(parts, " ") + "]"
}

func showSummaries(ns []NoteSummary) string {
	var parts []string
	for _, n := range ns {
		parts = append(parts, fmt.Sprintf("{%s %q %s %s}", n.ID, n.Title, n.AuthorName, n.Created.UTC().Format("15:04")))
	}
	return "[" + strings.Join(parts, " ") + "]"
}
