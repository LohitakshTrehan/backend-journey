package evolution

import (
	"fmt"
	"math/rand/v2"
	"os"
	"runtime"
	"strings"
	"testing"
	"time"

	"google.golang.org/protobuf/reflect/protoreflect"
	"google.golang.org/protobuf/types/dynamicpb"
)

// The tests build messages from the .proto files at run time, with dynamicpb, instead of from
// generated Go code: that way, editing new/notes.proto is all it takes to test a new schema.

// TestMain stops a run that will never end. A Decode that takes nothing off its input appends fields
// until the machine is out of memory, and then no test can say what went wrong.
func TestMain(m *testing.M) {
	stop := func(why string) {
		fmt.Fprintf(os.Stderr, "stopped: %s. Does Decode take each tag and each value off its input before the next field?\n", why)
		os.Exit(1)
	}
	go func() {
		started := time.Now()
		for range time.Tick(20 * time.Millisecond) {
			var s runtime.MemStats
			if runtime.ReadMemStats(&s); s.HeapAlloc > 1<<30 {
				stop("the tests hold more than 1 GB")
			}
			if time.Since(started) > 60*time.Second {
				stop("the tests have run for a minute, and need only seconds")
			}
		}
	}()
	os.Exit(m.Run())
}

func must(t *testing.T, what string, err error) {
	t.Helper()
	if err != nil {
		t.Fatalf("%s: %v", what, err)
	}
}

func mustRead(t *testing.T, path string) string {
	t.Helper()
	b, err := os.ReadFile(path)
	must(t, "ReadFile", err)
	return string(b)
}

// message loads a .proto file and returns one of its messages.
func message(t *testing.T, path string, name protoreflect.FullName) protoreflect.MessageDescriptor {
	t.Helper()
	fd, err := Load(path)
	if err != nil {
		t.Fatalf("%s doesn't compile: %v", path, err)
	}
	for _, md := range messages(fd) {
		if md.FullName() == name {
			return md
		}
	}
	t.Fatalf("%s has no message %s", path, name)
	return nil
}

// field returns a message's field by name, and fails the test unless it has the kind and cardinality
// the change list asks for.
func field(t *testing.T, md protoreflect.MessageDescriptor, name string, kind protoreflect.Kind, repeated bool) protoreflect.FieldDescriptor {
	t.Helper()
	f := md.Fields().ByName(protoreflect.Name(name))
	if f == nil {
		t.Fatalf("%s has no field named %s", md.FullName(), name)
	}
	if f.Kind() != kind || f.IsList() != repeated {
		want := kind.String()
		if repeated {
			want = "repeated " + want
		}
		t.Fatalf("%s.%s is %s %s; want %s", md.FullName(), name, map[bool]string{true: "repeated", false: "singular"}[f.IsList()], f.Kind(), want)
	}
	return f
}

func setString(t *testing.T, m protoreflect.Message, name, v string) {
	t.Helper()
	m.Set(field(t, m.Descriptor(), name, protoreflect.StringKind, false), protoreflect.ValueOfString(v))
}

func setStrings(t *testing.T, m protoreflect.Message, name string, vs ...string) {
	t.Helper()
	list := m.Mutable(field(t, m.Descriptor(), name, protoreflect.StringKind, true)).List()
	for _, v := range vs {
		list.Append(protoreflect.ValueOfString(v))
	}
}

func setTime(t *testing.T, m protoreflect.Message, name string, seconds int64, nanos int32) {
	t.Helper()
	ts := m.Mutable(field(t, m.Descriptor(), name, protoreflect.MessageKind, false)).Message()
	ts.Set(ts.Descriptor().Fields().ByName("seconds"), protoreflect.ValueOfInt64(seconds))
	ts.Set(ts.Descriptor().Fields().ByName("nanos"), protoreflect.ValueOfInt32(nanos))
}

func getString(t *testing.T, m protoreflect.Message, name string) string {
	t.Helper()
	return m.Get(field(t, m.Descriptor(), name, protoreflect.StringKind, false)).String()
}

func getStrings(t *testing.T, m protoreflect.Message, name string) []string {
	t.Helper()
	list := m.Get(field(t, m.Descriptor(), name, protoreflect.StringKind, true)).List()
	var out []string
	for i := 0; i < list.Len(); i++ {
		out = append(out, list.Get(i).String())
	}
	return out
}

func getSeconds(t *testing.T, m protoreflect.Message, name string) int64 {
	t.Helper()
	ts := m.Get(field(t, m.Descriptor(), name, protoreflect.MessageKind, false)).Message()
	return ts.Get(ts.Descriptor().Fields().ByName("seconds")).Int()
}

// oldNote is a note as a Chapter 10 client writes it.
func oldNote(t *testing.T, md protoreflect.MessageDescriptor) protoreflect.Message {
	t.Helper()
	m := dynamicpb.NewMessage(md)
	setString(t, m, "name", "notes/1")
	setString(t, m, "title", "Engines")
	setString(t, m, "body", "LSM & B-trees")
	setStrings(t, m, "tags", "db", "go")
	setTime(t, m, "create_time", 1_800_000_000, 1_000_000)
	setTime(t, m, "update_time", 1_800_000_000, 0)
	return m
}

// randomNote fills every field of a message with random values, nested messages included.
func randomNote(t *testing.T, md protoreflect.MessageDescriptor, r *rand.Rand) protoreflect.Message {
	t.Helper()
	m := dynamicpb.NewMessage(md)
	fill(m, r, 0)
	return m
}

func fill(m protoreflect.Message, r *rand.Rand, depth int) {
	fields := m.Descriptor().Fields()
	for i := 0; i < fields.Len(); i++ {
		f := fields.Get(i)
		if r.IntN(4) == 0 || f.IsMap() {
			continue // leave some fields unset: proto3 doesn't send them
		}
		if f.IsList() {
			list := m.Mutable(f).List()
			for range r.IntN(4) {
				if f.Kind() == protoreflect.MessageKind {
					if depth < 3 {
						e := list.NewElement()
						fill(e.Message(), r, depth+1)
						list.Append(e)
					}
				} else {
					list.Append(randomValue(f, r))
				}
			}
			continue
		}
		if f.Kind() == protoreflect.MessageKind {
			if depth < 3 {
				fill(m.Mutable(f).Message(), r, depth+1)
			}
			continue
		}
		m.Set(f, randomValue(f, r))
	}
}

func randomValue(f protoreflect.FieldDescriptor, r *rand.Rand) protoreflect.Value {
	switch f.Kind() {
	case protoreflect.StringKind:
		return protoreflect.ValueOfString(strings.Repeat(fmt.Sprint(r.IntN(1000)), r.IntN(60)))
	case protoreflect.BytesKind:
		return protoreflect.ValueOfBytes([]byte(fmt.Sprint(r.Uint64())))
	case protoreflect.BoolKind:
		return protoreflect.ValueOfBool(r.IntN(2) == 1)
	case protoreflect.Int32Kind, protoreflect.Sint32Kind, protoreflect.Sfixed32Kind:
		return protoreflect.ValueOfInt32(int32(r.Uint32()))
	case protoreflect.Int64Kind, protoreflect.Sint64Kind, protoreflect.Sfixed64Kind:
		return protoreflect.ValueOfInt64(int64(r.Uint64()))
	case protoreflect.Uint32Kind, protoreflect.Fixed32Kind:
		return protoreflect.ValueOfUint32(r.Uint32())
	case protoreflect.Uint64Kind, protoreflect.Fixed64Kind:
		return protoreflect.ValueOfUint64(r.Uint64())
	case protoreflect.FloatKind:
		return protoreflect.ValueOfFloat32(r.Float32())
	case protoreflect.DoubleKind:
		return protoreflect.ValueOfFloat64(r.Float64())
	case protoreflect.EnumKind:
		return protoreflect.ValueOfEnum(f.Enum().Values().Get(0).Number())
	}
	panic("no random value for " + f.Kind().String())
}
