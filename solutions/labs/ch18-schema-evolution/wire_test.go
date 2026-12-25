package evolution

import (
	"bytes"
	"errors"
	"fmt"
	"math/rand/v2"
	"runtime"
	"testing"

	"google.golang.org/protobuf/encoding/protowire"
	"google.golang.org/protobuf/proto"
)

func TestDecodeDocsExamples(t *testing.T) {
	// The protobuf docs' first examples: a = 150 as field 1, and b = "testing" as field 2.
	wantFields(t, []byte{0x08, 0x96, 0x01}, []Field{{Number: 1, Type: Varint, Value: 150}})
	wantFields(t, []byte{0x12, 0x07, 't', 'e', 's', 't', 'i', 'n', 'g'}, []Field{{Number: 2, Type: Len, Bytes: []byte("testing")}})
	wantFields(t, nil, nil)
	// A varint may be longer than it has to be. Go's encoder never writes one, but its decoder reads them.
	wantFields(t, []byte{0x08, 0x81, 0x00}, []Field{{Number: 1, Type: Varint, Value: 1}})
	wantFields(t, append(append([]byte{0x08}, bytes.Repeat([]byte{0x80}, 9)...), 0x00), []Field{{Number: 1, Type: Varint, Value: 0}})
}

func TestDecodeEveryWireType(t *testing.T) {
	var b []byte
	b = protowire.AppendTag(b, 1, protowire.VarintType)
	b = protowire.AppendVarint(b, 1<<64-1) // the largest varint: 10 bytes
	b = protowire.AppendTag(b, 2, protowire.Fixed64Type)
	b = protowire.AppendFixed64(b, 0x0102030405060708)
	b = protowire.AppendTag(b, 3, protowire.Fixed32Type)
	b = protowire.AppendFixed32(b, 0xdeadbeef)
	b = protowire.AppendTag(b, 4, protowire.BytesType)
	b = protowire.AppendBytes(b, nil)
	b = protowire.AppendTag(b, 5, protowire.VarintType)
	b = protowire.AppendVarint(b, ^uint64(0)) // an int32 of -1 is sent as these same 10 bytes
	b = protowire.AppendTag(b, 300, protowire.BytesType)
	b = protowire.AppendBytes(b, []byte{0xff, 0x00})
	b = protowire.AppendTag(b, 19_000, protowire.VarintType) // reserved in a schema, not on the wire
	b = protowire.AppendVarint(b, 2)
	b = protowire.AppendTag(b, protowire.MaxValidNumber, protowire.VarintType)
	b = protowire.AppendVarint(b, 1)
	wantFields(t, b, []Field{
		{Number: 1, Type: Varint, Value: 1<<64 - 1},
		{Number: 2, Type: Fixed64, Value: 0x0102030405060708},
		{Number: 3, Type: Fixed32, Value: 0xdeadbeef},
		{Number: 4, Type: Len, Bytes: []byte{}},
		{Number: 5, Type: Varint, Value: 1<<64 - 1},
		{Number: 300, Type: Len, Bytes: []byte{0xff, 0x00}},
		{Number: 19_000, Type: Varint, Value: 2},
		{Number: int32(protowire.MaxValidNumber), Type: Varint, Value: 1},
	})
}

func TestDecodeNote(t *testing.T) {
	md := message(t, "old/notes.proto", "notes.v1.Note")
	m := oldNote(t, md)
	b, err := proto.MarshalOptions{Deterministic: true}.Marshal(m.Interface())
	must(t, "Marshal", err)
	fields, err := Decode(b)
	must(t, "Decode", err)
	var got []string
	for _, f := range fields {
		got = append(got, fmt.Sprintf("%d:%d:%q", f.Number, f.Type, f.Bytes))
	}
	wantNumbers := []int32{1, 2, 3, 4, 4, 5, 6}
	if len(fields) != len(wantNumbers) {
		t.Fatalf("Decode of a Note: got %d fields %v, want %d with numbers %v: a repeated string is one field per element", len(fields), got, len(wantNumbers), wantNumbers)
	}
	for i, f := range fields {
		if f.Number != wantNumbers[i] || f.Type != Len {
			t.Errorf("field %d: got number %d, wire type %d; want number %d, wire type %d (Len)", i, f.Number, f.Type, wantNumbers[i], Len)
		}
	}
	if string(fields[1].Bytes) != "Engines" || string(fields[3].Bytes) != "db" || string(fields[4].Bytes) != "go" {
		t.Errorf("Decode of a Note: got %v", got)
	}
	// A Timestamp is a message inside the message: its bytes decode the same way.
	created, err := Decode(fields[5].Bytes)
	must(t, "Decode of create_time's bytes", err)
	wantFieldsEqual(t, "create_time", created, []Field{{Number: 1, Type: Varint, Value: 1_800_000_000}, {Number: 2, Type: Varint, Value: 1_000_000}})
}

func TestDecodeRejectsBadInput(t *testing.T) {
	tooLong := append([]byte{0x08}, bytes.Repeat([]byte{0xff}, 10)...)
	tooBig := append(append([]byte{0x08}, bytes.Repeat([]byte{0xff}, 9)...), 0x02)
	cutInTenth := append([]byte{0x08}, bytes.Repeat([]byte{0xff}, 9)...)
	lengthMax := append(append([]byte{0x0a}, bytes.Repeat([]byte{0xff}, 9)...), 0x01) // 2^64-1
	moreInTenth := append(append([]byte{0x08}, bytes.Repeat([]byte{0xff}, 9)...), 0x81)
	lengthTooBig := append(append([]byte{0x0a}, bytes.Repeat([]byte{0xff}, 9)...), 0x02)
	tagTooBig := append(append([]byte{0x88}, bytes.Repeat([]byte{0x80}, 8)...), 0x02, 0x01)
	for _, c := range []struct {
		name  string
		input []byte
		want  error
	}{
		{"a tag cut short", []byte{0x80}, ErrTruncated},
		{"a varint cut short", []byte{0x08, 0x96}, ErrTruncated},
		{"a length past the end", []byte{0x0a, 0x05, 'a'}, ErrTruncated},
		{"a huge length", []byte{0x0a, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0x7f}, ErrTruncated},
		{"a length of 2^64-1, which is -1 as an int", lengthMax, ErrTruncated},
		{"a varint cut short in its 10th byte", cutInTenth, ErrTruncated},
		{"a fixed64 cut short", []byte{0x09, 1, 2, 3}, ErrTruncated},
		{"a fixed32 cut short", []byte{0x0d, 1}, ErrTruncated},
		{"field number 0", []byte{0x00, 0x01}, ErrInvalid},
		{"wire type 3, a group", []byte{0x0b}, ErrInvalid},
		{"wire type 4, a group's end", []byte{0x0c}, ErrInvalid},
		{"wire type 6", []byte{0x0e, 0x01}, ErrInvalid},
		{"wire type 7", []byte{0x0f, 0x01}, ErrInvalid},
		{"a varint whose 10 bytes all say more is to come", tooLong, ErrInvalid},
		{"a varint whose 10th byte is 1, but says more is to come", moreInTenth, ErrInvalid},
		{"a length above 64 bits", lengthTooBig, ErrInvalid},
		{"a varint above 64 bits", tooBig, ErrInvalid},
		{"a field number above 2^29-1", protowire.AppendVarint(nil, uint64(protowire.MaxValidNumber+1)<<3), ErrInvalid},
		{"a field number of 2^32+1, which is 1 as an int32", append(protowire.AppendVarint(nil, (1<<32+1)<<3), 0x01), ErrInvalid},
		{"a tag above 64 bits", tagTooBig, ErrInvalid},
		{"a good field, then garbage", []byte{0x08, 0x01, 0x0a, 0x09}, ErrTruncated},
	} {
		fields, err := Decode(c.input)
		if !errors.Is(err, c.want) {
			t.Errorf("Decode(% x), %s: got %v, %v; want an error matching %v", c.input, c.name, fields, err, c.want)
		}
	}

	// A length is only a claim. Making room for it before checking it lets six bytes take 256 MB.
	claim := []byte{0x0a, 0xff, 0xff, 0xff, 0x7f, 'a'}
	var before, after runtime.MemStats
	runtime.ReadMemStats(&before)
	_, err := Decode(claim)
	runtime.ReadMemStats(&after)
	if took := after.TotalAlloc - before.TotalAlloc; !errors.Is(err, ErrTruncated) || took > 1<<20 {
		t.Errorf("Decode(% x), a length of 268,435,455 with one byte left: got error %v, and took %d bytes of memory; want ErrTruncated before making room", claim, err, took)
	}
}

// TestDecodeMatchesProtowire compares Decode with Go's own protowire package on random messages,
// on every prefix of them, which cuts fields short, and on random bytes.
func TestDecodeMatchesProtowire(t *testing.T) {
	md := message(t, "old/notes.proto", "notes.v1.ListNotesResponse")
	r := rand.New(rand.NewPCG(1, 2))
	var inputs [][]byte
	for range 200 {
		b, err := proto.MarshalOptions{Deterministic: true}.Marshal(randomNote(t, md, r).Interface())
		must(t, "Marshal", err)
		for n := 0; n <= len(b); n++ {
			inputs = append(inputs, b[:n])
		}
		junk := make([]byte, r.IntN(12))
		for i := range junk {
			junk[i] = byte(r.Uint32())
		}
		inputs = append(inputs, junk)
	}
	for _, in := range inputs {
		want, wantOK := protowireDecode(in)
		got, err := Decode(in)
		if wantOK != (err == nil) {
			t.Fatalf("Decode(% x): got %v, error %v; protowire decodes it: %v", in, got, err, wantOK)
		}
		if wantOK {
			wantFieldsEqual(t, fmt.Sprintf("Decode(% x)", in), got, want)
		}
	}
}

// protowireDecode decodes b with protowire, the Go protobuf library's own wire-format package.
func protowireDecode(b []byte) ([]Field, bool) {
	var out []Field
	for len(b) > 0 {
		num, typ, n := protowire.ConsumeTag(b)
		if n < 0 || num > protowire.MaxValidNumber {
			return nil, false
		}
		b = b[n:]
		f := Field{Number: int32(num), Type: WireType(typ)}
		switch typ {
		case protowire.VarintType:
			f.Value, n = protowire.ConsumeVarint(b)
		case protowire.Fixed64Type:
			f.Value, n = protowire.ConsumeFixed64(b)
		case protowire.Fixed32Type:
			var v uint32
			v, n = protowire.ConsumeFixed32(b)
			f.Value = uint64(v)
		case protowire.BytesType:
			f.Bytes, n = protowire.ConsumeBytes(b)
		default:
			return nil, false
		}
		if n < 0 {
			return nil, false
		}
		b = b[n:]
		out = append(out, f)
	}
	return out, true
}

func wantFields(t *testing.T, input []byte, want []Field) {
	t.Helper()
	got, err := Decode(input)
	if err != nil {
		t.Fatalf("Decode(% x): %v", input, err)
	}
	wantFieldsEqual(t, fmt.Sprintf("Decode(% x)", input), got, want)
}

func wantFieldsEqual(t *testing.T, what string, got, want []Field) {
	t.Helper()
	same := len(got) == len(want)
	for i := 0; same && i < len(got); i++ {
		same = got[i].Number == want[i].Number && got[i].Type == want[i].Type && got[i].Value == want[i].Value &&
			bytes.Equal(got[i].Bytes, want[i].Bytes)
	}
	if !same {
		t.Fatalf("%s:\n got  %s\n want %s", what, showFields(got), showFields(want))
	}
}

func showFields(fs []Field) string {
	var b bytes.Buffer
	for _, f := range fs {
		if f.Type == Len {
			fmt.Fprintf(&b, "{%d Len %q} ", f.Number, f.Bytes)
		} else {
			fmt.Fprintf(&b, "{%d type %d value %d} ", f.Number, f.Type, f.Value)
		}
	}
	return "[" + b.String() + "]"
}
