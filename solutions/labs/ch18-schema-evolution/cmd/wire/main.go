// Command wire encodes one note and prints its bytes, then the fields your Decode finds in them:
//
//	go run ./cmd/wire          a note in Chapter 10's schema, old/notes.proto
//	go run ./cmd/wire new      a note in your new/notes.proto, with the fields old clients skip
package main

import (
	"fmt"
	"os"
	"strings"
	"unicode/utf8"

	"evolution"

	"google.golang.org/protobuf/proto"
	"google.golang.org/protobuf/reflect/protoreflect"
	"google.golang.org/protobuf/types/dynamicpb"
)

func main() {
	path, title := "old/notes.proto", "title"
	if len(os.Args) > 1 && os.Args[1] == "new" {
		path, title = "new/notes.proto", "headline"
	}
	fd, err := evolution.Load(path)
	check(err)
	md := fd.Messages().ByName("Note")
	m := dynamicpb.NewMessage(md)
	set := func(name string, v protoreflect.Value) {
		f := md.Fields().ByName(protoreflect.Name(name))
		if f == nil {
			check(fmt.Errorf("%s has no field %s", path, name))
		}
		m.Set(f, v)
	}
	set("name", protoreflect.ValueOfString("notes/1"))
	set(title, protoreflect.ValueOfString("Engines"))
	tags := m.Mutable(md.Fields().ByName("tags")).List()
	tags.Append(protoreflect.ValueOfString("db"))
	tags.Append(protoreflect.ValueOfString("go"))
	created := m.Mutable(md.Fields().ByName("create_time")).Message()
	created.Set(created.Descriptor().Fields().ByName("seconds"), protoreflect.ValueOfInt64(1_800_000_000))
	if f := md.Fields().ByName("pinned"); f != nil {
		m.Set(f, protoreflect.ValueOfBool(true))
	}
	if f := md.Fields().ByName("tag_details"); f != nil {
		detail := m.Mutable(f).List().NewElement()
		detail.Message().Set(f.Message().Fields().ByName("name"), protoreflect.ValueOfString("db"))
		detail.Message().Set(f.Message().Fields().ByName("color"), protoreflect.ValueOfString("blue"))
		m.Mutable(f).List().Append(detail)
	}
	b, err := proto.MarshalOptions{Deterministic: true}.Marshal(m)
	check(err)
	fmt.Printf("%d bytes: % x\n", len(b), b)
	print(b, "")
}

// print shows each field. A Len field may hold text, a message, or other bytes: the wire doesn't say
// which, so it prints the bytes as text when they are, and tries to decode them as a message.
func print(b []byte, indent string) {
	fields, err := evolution.Decode(b)
	check(err)
	for _, f := range fields {
		switch {
		case f.Type != evolution.Len:
			fmt.Printf("%sfield %d, %s: %d\n", indent, f.Number, map[evolution.WireType]string{0: "Varint", 1: "Fixed64", 5: "Fixed32"}[f.Type], f.Value)
		case utf8.Valid(f.Bytes) && !strings.ContainsFunc(string(f.Bytes), func(r rune) bool { return r < ' ' }):
			fmt.Printf("%sfield %d, Len, %d bytes: %q\n", indent, f.Number, len(f.Bytes), f.Bytes)
		default:
			fmt.Printf("%sfield %d, Len, %d bytes, a message?\n", indent, f.Number, len(f.Bytes))
			print(f.Bytes, indent+"  ")
		}
	}
}

func check(err error) {
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}
