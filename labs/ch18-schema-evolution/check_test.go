package evolution

import (
	"fmt"
	"slices"
	"strings"
	"testing"

	"google.golang.org/protobuf/reflect/protodesc"
	"google.golang.org/protobuf/reflect/protoreflect"
)

// base is the old schema for these tests. Each case edits it into a new one.
const base = `syntax = "proto3";
package demo;

message Item {
  string title = 1;
  map<string, Inner> parts = 13;
  map<string, int32> sizes = 14;
  int32 count = 2;
  repeated string labels = 3;
  Inner inner = 4;
  float score = 5;
  double weight = 6;
  map<string, string> attrs = 7;
  Color color = 8;
  sint32 delta = 9;
  fixed32 hash = 10;
  fixed64 stamp = 11;

  message Inner {
    string note = 1;
  }
}

message Other {
  string b = 2;
  bool ok = 1;

  message Inner {
    string note = 1;
  }

  enum Color {
    OTHER_COLOR_UNSPECIFIED = 0;
  }
}

enum Color {
  COLOR_UNSPECIFIED = 0;
  RED = 1;
}

enum Size {
  SIZE_UNSPECIFIED = 0;
  SMALL = 1;
}

message Last {
  string note = 1;
  oneof choice {
    string left = 2;
    int32 right = 3;
  }
  optional int32 maybe = 4;
}
`

type checkCase struct {
	name string
	from string // the text of base to replace
	to   string
	want []string // each Problem's String(), in order; none means compatible
}

func runChecks(t *testing.T, cases []checkCase) {
	t.Helper()
	old, err := Compile("demo.proto", base)
	must(t, "compile base", err)
	for _, c := range cases {
		src := strings.Replace(base, c.from, c.to, 1)
		if src == base {
			t.Fatalf("%s: the edit changed nothing", c.name)
		}
		new, err := Compile("demo.proto", src)
		if err != nil {
			t.Fatalf("%s: the new schema doesn't compile: %v", c.name, err)
		}
		var got []string
		for _, p := range Check(old, new) {
			got = append(got, p.String())
		}
		if fmt.Sprint(got) != fmt.Sprint(c.want) {
			t.Errorf("%s:\n got  %q\n want %q", c.name, got, c.want)
		}
	}
}

func TestCheckDeletedFields(t *testing.T) {
	runChecks(t, []checkCase{
		{"a field added", "  fixed64 stamp = 11;\n", "  fixed64 stamp = 11;\n  bool done = 12;\n", nil},
		{"count deleted", "  int32 count = 2;\n", "", []string{"demo.Item.count = 2: deleted field"}},
		{"count deleted, its number reserved", "  int32 count = 2;\n", "  reserved 2;\n  reserved \"count\";\n", nil},
		{"count deleted, only its name reserved", "  int32 count = 2;\n", "  reserved \"count\";\n", []string{"demo.Item.count = 2: deleted field"}},
		{"count and labels deleted, a range reserved", "  int32 count = 2;\n  repeated string labels = 3;\n", "  reserved 2 to 3;\n", nil},
		{"count and labels deleted, only count's number reserved", "  int32 count = 2;\n  repeated string labels = 3;\n", "  reserved 2;\n", []string{"demo.Item.labels = 3: deleted field"}},
		{"count renumbered", "  int32 count = 2;\n", "  int32 count = 12;\n", []string{"demo.Item.count = 2: deleted field"}},
		{"count renumbered, its old number reserved: old data under 2 is still lost", "  int32 count = 2;\n", "  reserved 2;\n  int32 count = 12;\n", []string{"demo.Item.count = 2: deleted field"}},
		{"count renumbered and renamed, its JSON name kept", "  int32 count = 2;\n", "  reserved 2;\n  int32 total = 12 [json_name = \"count\"];\n", []string{"demo.Item.count = 2: deleted field"}},
		{"a oneof's field deleted", "    int32 right = 3;\n", "", []string{"demo.Last.right = 3: deleted field"}},
		{"a nested field deleted", "    string note = 1;\n", "", []string{"demo.Item.Inner.note = 1: deleted field"}},
		{"a map deleted, its number reserved", "  map<string, string> attrs = 7;\n", "  reserved 7;\n  reserved \"attrs\";\n", nil},
	})
}

func TestCheckTypeChanges(t *testing.T) {
	runChecks(t, []checkCase{
		{"int32 to int64", "int32 count = 2;", "int64 count = 2;", nil},
		{"int32 to uint32", "int32 count = 2;", "uint32 count = 2;", nil},
		{"int32 to uint64", "int32 count = 2;", "uint64 count = 2;", nil},
		{"int32 to bool: fine in binary, but JSON sends true and false", "int32 count = 2;", "bool count = 2;", []string{"demo.Item.count = 2: changed type"}},
		{"int32 to an enum: fine in binary, but JSON sends the value's name", "int32 count = 2;", "Color count = 2;", []string{"demo.Item.count = 2: changed type"}},
		{"an enum to int32", "Color color = 8;", "int32 color = 8;", []string{"demo.Item.color = 8: changed type"}},
		{"one enum to another", "Color color = 8;", "Size color = 8;", []string{"demo.Item.color = 8: changed type"}},
		{"to another enum with the same short name", "Color color = 8;", "Other.Color color = 8;", []string{"demo.Item.color = 8: changed type"}},
		{"int32 to sint32", "int32 count = 2;", "sint32 count = 2;", []string{"demo.Item.count = 2: changed type"}},
		{"int32 to fixed32", "int32 count = 2;", "fixed32 count = 2;", []string{"demo.Item.count = 2: changed type"}},
		{"int32 to double", "int32 count = 2;", "double count = 2;", []string{"demo.Item.count = 2: changed type"}},
		{"int32 to string", "int32 count = 2;", "string count = 2;", []string{"demo.Item.count = 2: changed type"}},
		{"sint32 to sint64", "sint32 delta = 9;", "sint64 delta = 9;", nil},
		{"sint32 to fixed32", "sint32 delta = 9;", "fixed32 delta = 9;", []string{"demo.Item.delta = 9: changed type"}},
		{"fixed32 to sfixed32", "fixed32 hash = 10;", "sfixed32 hash = 10;", nil},
		{"fixed32 to fixed64", "fixed32 hash = 10;", "fixed64 hash = 10;", []string{"demo.Item.hash = 10: changed type"}},
		{"fixed64 to sfixed64", "fixed64 stamp = 11;", "sfixed64 stamp = 11;", nil},
		{"string to bytes: fine in binary, but JSON sends bytes as base64", "string title = 1;", "bytes title = 1;", []string{"demo.Item.title = 1: changed type"}},
		{"string to a message", "string title = 1;", "Inner title = 1;", []string{"demo.Item.title = 1: changed type"}},
		{"one message to another", "Inner inner = 4;", "Other inner = 4;", []string{"demo.Item.inner = 4: changed type"}},
		{"to another message with the same short name", "Inner inner = 4;", "Other.Inner inner = 4;", []string{"demo.Item.inner = 4: changed type"}},
		{"bool to a message", "bool ok = 1;", "Item ok = 1;", []string{"demo.Other.ok = 1: changed type"}},
		{"bool to string", "bool ok = 1;", "string ok = 1;", []string{"demo.Other.ok = 1: changed type"}},
		{"float to double", "float score = 5;", "double score = 5;", []string{"demo.Item.score = 5: changed type"}},
		{"float to fixed32", "float score = 5;", "fixed32 score = 5;", []string{"demo.Item.score = 5: changed type"}},
		{"double to fixed64", "double weight = 6;", "fixed64 weight = 6;", []string{"demo.Item.weight = 6: changed type"}},
		{"a map's values changed", "map<string, string> attrs = 7;", "map<string, int32> attrs = 7;", []string{"demo.Item.attrs = 7: changed type"}},
		{"a map's keys changed", "map<string, string> attrs = 7;", "map<int32, string> attrs = 7;", []string{"demo.Item.attrs = 7: changed type"}},
		{"a map's message values changed", "map<string, Inner> parts = 13;", "map<string, Other> parts = 13;", []string{"demo.Item.parts = 13: changed type"}},
		{"a map's int32 values to int64", "map<string, int32> sizes = 14;", "map<string, int64> sizes = 14;", nil},
		{"a map to one string", "map<string, string> attrs = 7;", "string attrs = 7;", []string{"demo.Item.attrs = 7: changed type"}},
		{"a map to repeated strings", "map<string, string> attrs = 7;", "repeated string attrs = 7;", []string{"demo.Item.attrs = 7: changed type"}},
		{"a map to repeated messages: fine in binary, but not in JSON", "map<string, string> attrs = 7;", "repeated Inner attrs = 7;", []string{"demo.Item.attrs = 7: changed type"}},
	})

	// Every type against every other, both ways: only types in one group read each other's values.
	groups := [][]string{
		{"int32", "int64", "uint32", "uint64"}, {"sint32", "sint64"}, {"fixed32", "sfixed32"}, {"fixed64", "sfixed64"},
		{"bool"}, {"string"}, {"bytes"}, {"float"}, {"double"}, {"Color"}, {"Outer.Color"}, {"Inner"}, {"Outer.Inner"},
		{"map<int32, int32>", "map<int64, uint32>"}, {"map<string, int32>"}, {"map<string, bytes>"}, {"map<string, Color>"}, {"map<string, Outer.Color>"},
	}
	files := map[string]protoreflect.FileDescriptor{}
	for _, g := range groups {
		for _, typ := range g {
			fd, err := Compile("types.proto", "syntax = \"proto3\";\npackage types;\nmessage M { "+typ+" f = 1; }\nenum Color { NONE = 0; }\nmessage Inner {}\n"+
				"message Outer { enum Color { NONE = 0; } message Inner {} }\n")
			must(t, "compile a field of type "+typ, err)
			files[typ] = fd
		}
	}
	for _, g := range groups {
		for _, from := range g {
			for to, fd := range files {
				want := "[types.M.f = 1: changed type]"
				if slices.Contains(g, to) {
					want = "[]"
				}
				if got := fmt.Sprint(Check(files[from], fd)); got != want {
					t.Errorf("%s to %s: got %s, want %s", from, to, got, want)
				}
			}
		}
	}
}

func TestCheckCardinality(t *testing.T) {
	runChecks(t, []checkCase{
		{"repeated to singular", "repeated string labels = 3;", "string labels = 3;", []string{"demo.Item.labels = 3: changed cardinality"}},
		{"singular to repeated", "string title = 1;", "repeated string title = 1;", []string{"demo.Item.title = 1: changed cardinality"}},
		{"optional to singular", "optional int32 maybe = 4;", "int32 maybe = 4;", nil},
		{"labels made singular and renamed: the cardinality is reported", "repeated string labels = 3;", "string label = 3;", []string{"demo.Item.labels = 3: changed cardinality"}},
		{"singular to optional", "int32 count = 2;", "optional int32 count = 2;", nil},
		{"repeated strings to one int32: the type is reported", "repeated string labels = 3;", "int32 labels = 3;", []string{"demo.Item.labels = 3: changed type"}},
	})
}

func TestCheckJSONNames(t *testing.T) {
	runChecks(t, []checkCase{
		{"title renamed", "string title = 1;", "string headline = 1;", []string{"demo.Item.title = 1: changed JSON name"}},
		{"title renamed, its JSON name kept", "string title = 1;", "string headline = 1 [json_name = \"title\"];", nil},
		{"a JSON name added", "string title = 1;", "string title = 1 [json_name = \"itemTitle\"];", []string{"demo.Item.title = 1: changed JSON name"}},
		{"a JSON name that differs only in case", "string title = 1;", "string title = 1 [json_name = \"Title\"];", []string{"demo.Item.title = 1: changed JSON name"}},
		{"a field renamed to the same camelCase", "Inner inner = 4;", "Inner INNER = 4 [json_name = \"inner\"];", nil},
		{"a map renamed", "map<string, string> attrs = 7;", "map<string, string> attributes = 7;", []string{"demo.Item.attrs = 7: changed JSON name"}},
		{"a repeated field renamed", "repeated string labels = 3;", "repeated string names = 3;", []string{"demo.Item.labels = 3: changed JSON name"}},
		{"renamed, and its type changed: only the type is reported", "int32 count = 2;", "string total = 2;", []string{"demo.Item.count = 2: changed type"}},
		{"a map renamed, its JSON name kept", "map<string, string> attrs = 7;", "map<string, string> attributes = 7 [json_name = \"attrs\"];", nil},
	})

	// A descriptor built by hand may leave json_name out. JSONName() then gives the default.
	old, err := Compile("demo.proto", base)
	must(t, "compile base", err)
	renamed, err := Compile("demo.proto", strings.Replace(base, "string title = 1;", "string headline = 1;", 1))
	must(t, "compile the renamed schema", err)
	p := protodesc.ToFileDescriptorProto(renamed)
	p.MessageType[0].Field[0].JsonName = nil
	bare, err := protodesc.NewFile(p, nil)
	must(t, "protodesc.NewFile", err)
	if got := fmt.Sprint(Check(old, bare)); got != "[demo.Item.title = 1: changed JSON name]" {
		t.Errorf("title renamed, in a descriptor that sets no json_name: got %s, want the changed JSON name", got)
	}
}

func TestCheckMessages(t *testing.T) {
	runChecks(t, []checkCase{
		{"Other deleted", "message Other {\n  string b = 2;\n  bool ok = 1;\n\n  message Inner {\n    string note = 1;\n  }\n\n  enum Color {\n    OTHER_COLOR_UNSPECIFIED = 0;\n  }\n}\n", "", []string{"demo.Other: deleted message", "demo.Other.Inner: deleted message"}},
		{"Item renamed", "message Item {", "message Thing {", []string{"demo.Item: deleted message", "demo.Item.Inner: deleted message"}},
		{"a message added", "enum Color {", "message New {}\n\nenum Color {", nil},
		{"several at once, in the old schema's order",
			"  int32 count = 2;\n  repeated string labels = 3;\n  Inner inner = 4;\n  float score = 5;\n  double weight = 6;\n  map<string, string> attrs = 7;\n  Color color = 8;\n  sint32 delta = 9;\n  fixed32 hash = 10;\n  fixed64 stamp = 11;\n\n  message Inner {\n    string note = 1;\n  }\n}\n\nmessage Other {\n  string b = 2;\n  bool ok = 1;\n\n  message Inner {\n    string note = 1;\n  }\n\n  enum Color {\n    OTHER_COLOR_UNSPECIFIED = 0;\n  }\n}\n",
			"  string count = 2;\n  string labels = 3;\n  Inner inner = 4;\n  float score = 5;\n  double weight = 6;\n  map<string, string> attrs = 7;\n  Color color = 8;\n  sint32 delta = 9;\n  fixed32 hash = 10;\n  fixed64 stamp = 11;\n\n  message Inner {\n  }\n}\n",
			[]string{"demo.Item.count = 2: changed type", "demo.Item.labels = 3: changed cardinality", "demo.Item.Inner.note = 1: deleted field", "demo.Other: deleted message", "demo.Other.Inner: deleted message"}},
		{"a deleted message, then a later message's field",
			"  message Inner {\n    string note = 1;\n  }\n\n  enum Color {\n    OTHER_COLOR_UNSPECIFIED = 0;\n  }\n}\n\nenum Color {\n  COLOR_UNSPECIFIED = 0;\n  RED = 1;\n}\n\nenum Size {\n  SIZE_UNSPECIFIED = 0;\n  SMALL = 1;\n}\n\nmessage Last {\n  string note = 1;\n",
			"}\n\nenum Color {\n  COLOR_UNSPECIFIED = 0;\n}\n\nmessage Last {\n  int32 note = 1;\n",
			[]string{"demo.Other.Inner: deleted message", "demo.Last.note = 1: changed type"}},
		{"fields in the order the message declares them, not by number", "  string b = 2;\n  bool ok = 1;\n", "  int32 b = 2;\n  int32 ok = 1;\n",
			[]string{"demo.Other.b = 2: changed type", "demo.Other.ok = 1: changed type"}},
	})

	// A file may declare no message at all.
	old, err := Compile("demo.proto", base)
	must(t, "compile base", err)
	empty, err := Compile("demo.proto", "syntax = \"proto3\";\npackage demo;\n")
	must(t, "compile a file with no messages", err)
	if got := Check(empty, old); len(got) != 0 {
		t.Errorf("from a file with no messages: got %v, want nothing", got)
	}
	if got, want := fmt.Sprint(Check(old, empty)), "[demo.Item: deleted message demo.Item.Inner: deleted message demo.Other: deleted message demo.Other.Inner: deleted message demo.Last: deleted message]"; got != want {
		t.Errorf("to a file with no messages:\n got  %s\n want %s", got, want)
	}
}
