package datamodels

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"strings"
	"testing"
)

func TestNotePage(t *testing.T) {
	forEachStore(t, func(t *testing.T, ctx context.Context, s subject, p ids) {
		must(t, "CreateAuthor", s.store.CreateAuthor(ctx, Author{ID: p.id("ada"), Name: "Ada"}))
		tagged := Note{ID: p.id("n1"), AuthorID: p.id("ada"), Title: "Engines", Body: "B-trees & <b>LSM</b>",
			Tags: []string{p.id("design"), p.id("go")}, Created: at(1)}
		bare := Note{ID: p.id("n2"), AuthorID: p.id("ada"), Title: "Untagged", Body: "", Created: at(2)}
		must(t, "CreateNote", s.store.CreateNote(ctx, tagged))
		must(t, "CreateNote without tags", s.store.CreateNote(ctx, bare))

		for _, n := range []Note{tagged, bare} {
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
		must(t, "CreateAuthor", s.store.CreateAuthor(ctx, Author{ID: p.id("ada"), Name: "Ada"}))
		must(t, "CreateAuthor", s.store.CreateAuthor(ctx, Author{ID: p.id("grace"), Name: "Grace"}))
		t1, t2 := p.id("t1"), p.id("t2")
		must(t, "CreateNote", s.store.CreateNote(ctx, Note{ID: p.id("na"), AuthorID: p.id("ada"), Title: "A", Tags: []string{t1, t2}, Created: at(1)}))
		must(t, "CreateNote", s.store.CreateNote(ctx, Note{ID: p.id("ng"), AuthorID: p.id("grace"), Title: "G", Tags: []string{t1}, Created: at(2)}))
		must(t, "CreateNote", s.store.CreateNote(ctx, Note{ID: p.id("na2"), AuthorID: p.id("ada"), Title: "A2", Tags: []string{t1}, Created: at(3)}))
		comments := []Comment{
			{ID: p.id("c1"), NoteID: p.id("ng"), AuthorID: p.id("ada"), Text: "on Grace's note", Created: at(4)},
			{ID: p.id("c2"), NoteID: p.id("na"), AuthorID: p.id("ada"), Text: "on my own", Created: at(5)},
			{ID: p.id("c3"), NoteID: p.id("na"), AuthorID: p.id("grace"), Text: "from Grace", Created: at(6)},
			{ID: p.id("c4"), NoteID: p.id("ng"), AuthorID: p.id("ada"), Text: "again", Created: at(7)},
		}
		for _, c := range comments {
			must(t, "AddComment", s.store.AddComment(ctx, c))
		}

		for _, name := range []string{"Ada Lovelace", "A. Lovelace"} {
			must(t, "RenameAuthor", s.store.RenameAuthor(ctx, p.id("ada"), name))
			na, err := s.store.NotePage(ctx, p.id("na"))
			must(t, "NotePage", err)
			na2, err := s.store.NotePage(ctx, p.id("na2"))
			must(t, "NotePage", err)
			ng, err := s.store.NotePage(ctx, p.id("ng"))
			must(t, "NotePage", err)
			if na.AuthorName != name || na2.AuthorName != name {
				t.Errorf("after renaming Ada to %q, her two notes' pages show %q and %q", name, na.AuthorName, na2.AuthorName)
			}
			if ng.AuthorName != "Grace" {
				t.Errorf("after renaming Ada, Grace's note shows author %q", ng.AuthorName)
			}
			wantNames(t, "Ada's note", na.Comments, map[string]string{p.id("c2"): name, p.id("c3"): "Grace"})
			wantNames(t, "Grace's note", ng.Comments, map[string]string{p.id("c1"): name, p.id("c4"): name})
			for _, tag := range []string{t1, t2} {
				list, err := s.store.NotesByTag(ctx, tag, 10)
				must(t, "NotesByTag", err)
				for _, n := range list {
					want := map[string]string{p.id("na"): name, p.id("na2"): name, p.id("ng"): "Grace"}[n.ID]
					if n.AuthorName != want {
						t.Errorf("after renaming Ada to %q, NotesByTag(%q) shows %q as the author of %q, want %q", name, tag, n.AuthorName, n.ID, want)
					}
				}
			}
		}
	})
}

func TestTagCounts(t *testing.T) {
	forEachStore(t, func(t *testing.T, ctx context.Context, s subject, p ids) {
		must(t, "CreateAuthor", s.store.CreateAuthor(ctx, Author{ID: p.id("ada"), Name: "Ada"}))
		go1, db := p.id("go"), p.id("db")
		must(t, "CreateNote", s.store.CreateNote(ctx, Note{ID: p.id("n1"), AuthorID: p.id("ada"), Title: "1", Tags: []string{db, go1}, Created: at(1)}))
		must(t, "CreateNote", s.store.CreateNote(ctx, Note{ID: p.id("n2"), AuthorID: p.id("ada"), Title: "2", Tags: []string{go1}, Created: at(2)}))
		must(t, "CreateNote", s.store.CreateNote(ctx, Note{ID: p.id("n3"), AuthorID: p.id("ada"), Title: "3", Created: at(3)}))
		counts, err := s.store.TagCounts(ctx)
		must(t, "TagCounts", err)
		mine := map[string]int{}
		for tag, n := range counts {
			if strings.HasPrefix(tag, string(p)) {
				mine[strings.TrimPrefix(tag, string(p))] = n
			}
		}
		if fmt.Sprint(mine) != fmt.Sprint(map[string]int{"db": 1, "go": 2}) {
			t.Errorf("TagCounts for this test's tags: got %v, want map[db:1 go:2]", mine)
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
