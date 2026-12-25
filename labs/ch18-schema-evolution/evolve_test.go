package evolution

import (
	"encoding/json"
	"slices"
	"strings"
	"testing"

	"google.golang.org/protobuf/encoding/protojson"
	"google.golang.org/protobuf/proto"
	"google.golang.org/protobuf/reflect/protodesc"
	"google.golang.org/protobuf/reflect/protoreflect"
	"google.golang.org/protobuf/types/descriptorpb"
	"google.golang.org/protobuf/types/dynamicpb"
)

// These tests read old/notes.proto, Chapter 10's schema, and new/notes.proto, the version you write.
// Old code and new code run side by side during every deploy, and data outlives both, so each
// version must read what the other writes.

func schemas(t *testing.T) (old, new protoreflect.MessageDescriptor) {
	t.Helper()
	return message(t, "old/notes.proto", "notes.v1.Note"), message(t, "new/notes.proto", "notes.v1.Note")
}

// newNote is a note as a client of the new schema writes it: it still fills tags, for old clients.
func newNote(t *testing.T, md protoreflect.MessageDescriptor) protoreflect.Message {
	t.Helper()
	m := dynamicpb.NewMessage(md)
	setString(t, m, "name", "notes/2")
	setString(t, m, "headline", "Pinned")
	setString(t, m, "body", "<b>colors</b>")
	setStrings(t, m, "tags", "db", "go")
	setTime(t, m, "create_time", 1_800_000_000, 0)
	m.Set(field(t, md, "pinned", protoreflect.BoolKind, false), protoreflect.ValueOfBool(true))
	tagDetails := field(t, md, "tag_details", protoreflect.MessageKind, true)
	if tagDetails.Message().FullName() != "notes.v1.Tag" {
		t.Fatalf("tag_details holds %s messages; want notes.v1.Tag", tagDetails.Message().FullName())
	}
	details := m.Mutable(tagDetails).List()
	for _, tag := range [][2]string{{"db", "blue"}, {"go", "green"}} {
		e := details.NewElement()
		setString(t, e.Message(), "name", tag[0])
		setString(t, e.Message(), "color", tag[1])
		details.Append(e)
	}
	return m
}

func TestOldDataInNewSchema(t *testing.T) {
	oldMD, newMD := schemas(t)
	b, err := proto.Marshal(oldNote(t, oldMD).Interface())
	must(t, "Marshal", err)
	m := dynamicpb.NewMessage(newMD)
	if err := proto.Unmarshal(b, m); err != nil {
		t.Fatalf("the new schema can't read a note an old client wrote: %v", err)
	}
	if got := getString(t, m, "headline"); got != "Engines" {
		t.Errorf("an old note's title, read with the new schema: headline is %q, want %q. The number is what travels, not the name", got, "Engines")
	}
	if got := getString(t, m, "body"); got != "LSM & B-trees" {
		t.Errorf("body: got %q, want %q", got, "LSM & B-trees")
	}
	if got := getStrings(t, m, "tags"); !slices.Equal(got, []string{"db", "go"}) {
		t.Errorf("tags: got %q, want [db go]", got)
	}
	if got := getSeconds(t, m, "create_time"); got != 1_800_000_000 {
		t.Errorf("create_time: got %d seconds, want 1800000000", got)
	}
	if m.Get(field(t, newMD, "pinned", protoreflect.BoolKind, false)).Bool() {
		t.Error("an old note reads as pinned: a field the writer didn't know must read as its default, false")
	}
}

func TestNewDataInOldClients(t *testing.T) {
	oldMD, newMD := schemas(t)
	b, err := proto.Marshal(newNote(t, newMD).Interface())
	must(t, "Marshal", err)
	m := dynamicpb.NewMessage(oldMD)
	if err := proto.Unmarshal(b, m); err != nil {
		t.Fatalf("an old client can't read a note the new schema wrote: %v", err)
	}
	if got := getString(t, m, "title"); got != "Pinned" {
		t.Errorf("an old client reads the title as %q, want %q", got, "Pinned")
	}
	if got := getStrings(t, m, "tags"); !slices.Equal(got, []string{"db", "go"}) {
		t.Errorf("an old client reads the tags as %q, want [db go]", got)
	}
	if len(m.GetUnknown()) == 0 {
		t.Error("the old client kept no unknown fields: pinned and tag_details should arrive as fields it doesn't know")
	}

	// The old client edits the note and writes it back. Go keeps the fields it didn't know, so the new
	// fields survive the trip (DDIA's Figure 4-7 shows what goes wrong when they don't).
	setString(t, m, "title", "Edited by an old client")
	b, err = proto.Marshal(m.Interface())
	must(t, "Marshal", err)
	back := dynamicpb.NewMessage(newMD)
	must(t, "Unmarshal", proto.Unmarshal(b, back))
	if got := getString(t, back, "headline"); got != "Edited by an old client" {
		t.Errorf("after the round trip, headline is %q", got)
	}
	if !back.Get(field(t, newMD, "pinned", protoreflect.BoolKind, false)).Bool() {
		t.Error("after an old client edited the note, it isn't pinned any more")
	}
	if n := back.Get(field(t, newMD, "tag_details", protoreflect.MessageKind, true)).List().Len(); n != 2 {
		t.Errorf("after an old client edited the note, it has %d tag details, want 2", n)
	}
}

func TestJSONClients(t *testing.T) {
	oldMD, newMD := schemas(t)

	// An old client sends ProtoJSON, as a REST client would.
	oldJSON, err := protojson.Marshal(oldNote(t, oldMD).Interface())
	must(t, "protojson.Marshal", err)
	m := dynamicpb.NewMessage(newMD)
	if err := protojson.Unmarshal(oldJSON, m); err != nil {
		t.Fatalf("the new schema can't read an old client's JSON, %s: %v", oldJSON, err)
	}
	if got := getString(t, m, "headline"); got != "Engines" {
		t.Errorf("an old client's JSON title reads as headline %q, want %q", got, "Engines")
	}

	// The server answers in the new schema's JSON. Old clients look for "title".
	newJSON, err := protojson.Marshal(newNote(t, newMD).Interface())
	must(t, "protojson.Marshal", err)
	var keys map[string]any
	must(t, "json.Unmarshal", json.Unmarshal(newJSON, &keys))
	for _, key := range []string{"title", "body", "tags", "pinned", "tagDetails"} {
		if _, ok := keys[key]; !ok {
			t.Errorf("the new schema's JSON has no %q key: %s", key, newJSON)
		}
	}
	// A tolerant old client ignores keys it doesn't know.
	o := dynamicpb.NewMessage(oldMD)
	if err := (protojson.UnmarshalOptions{DiscardUnknown: true}).Unmarshal(newJSON, o); err != nil {
		t.Fatalf("an old JSON client can't read the new JSON: %v", err)
	}
	if got := getString(t, o, "title"); got != "Pinned" {
		t.Errorf("an old JSON client reads the title as %q, want %q", got, "Pinned")
	}
}

func TestNewSchemaPassesYourChecker(t *testing.T) {
	oldFile, err := Load("old/notes.proto")
	must(t, "Load", err)
	// First, make sure Check finds a break that is really there: tags turned into messages.
	src := strings.Replace(mustRead(t, "old/notes.proto"), "repeated string tags = 4;", "repeated Tag tags = 4;", 1) +
		"\nmessage Tag {\n  string name = 1;\n}\n"
	broken, err := Compile("broken.proto", src)
	must(t, "compile the broken schema", err)
	if problems := Check(oldFile, broken); len(problems) == 0 {
		t.Fatal("Check found nothing wrong with tags = 4 changing from strings to messages; write Check first")
	}
	newFile, err := Load("new/notes.proto")
	must(t, "Load new/notes.proto", err)
	for _, p := range Check(oldFile, newFile) {
		t.Errorf("new/notes.proto breaks compatibility: %s", p)
	}

	// "Nothing else changes": put the three changes back, and the old schema must be left.
	oldP, newP := protodesc.ToFileDescriptorProto(oldFile), protodesc.ToFileDescriptorProto(newFile)
	newP.MessageType = slices.DeleteFunc(newP.MessageType, func(m *descriptorpb.DescriptorProto) bool { return m.GetName() == "Tag" })
	for _, m := range newP.MessageType {
		if m.GetName() != "Note" {
			continue
		}
		m.OneofDecl = nil // an optional bool pinned would add a hidden one
		m.Field = slices.DeleteFunc(m.Field, func(f *descriptorpb.FieldDescriptorProto) bool {
			return f.GetName() == "pinned" || f.GetName() == "tag_details"
		})
		for _, f := range m.Field {
			if f.GetName() == "headline" {
				f.Name = proto.String("title")
			}
		}
	}
	byNumber := func(a, b *descriptorpb.FieldDescriptorProto) int { return int(a.GetNumber() - b.GetNumber()) }
	left := map[string]*descriptorpb.DescriptorProto{}
	for _, m := range newP.MessageType {
		slices.SortFunc(m.Field, byNumber)
		left[m.GetName()] = m
	}
	for _, m := range oldP.MessageType {
		slices.SortFunc(m.Field, byNumber)
		if !proto.Equal(m, left[m.GetName()]) {
			t.Errorf("message %s changed beyond the change list: nothing but pinned, headline, tag_details and Tag may differ from old/notes.proto", m.GetName())
		}
	}
	if len(newP.MessageType) > len(oldP.MessageType) || !slices.EqualFunc(oldP.Service, newP.Service, func(a, b *descriptorpb.ServiceDescriptorProto) bool { return proto.Equal(a, b) }) {
		t.Error("new/notes.proto adds a message besides Tag, or changes the Notes service; nothing else should change")
	}
}
