package evolution

import (
	"errors"
	"fmt"
)

// WireType says how a field's value is laid out on the wire. It's all a reader needs to skip a field
// it doesn't know.
type WireType uint8

const (
	Varint  WireType = 0 // int32, int64, uint32, uint64, sint32, sint64, bool, enum
	Fixed64 WireType = 1 // fixed64, sfixed64, double: 8 bytes, little-endian
	Len     WireType = 2 // string, bytes, embedded messages, packed repeated numbers: a varint length, then the bytes
	Fixed32 WireType = 5 // fixed32, sfixed32, float: 4 bytes, little-endian
)

// Field is one field as it sits on the wire: its number, its wire type, and its raw value.
type Field struct {
	Number int32
	Type   WireType
	Value  uint64 // the value of a Varint, Fixed64 or Fixed32 field
	Bytes  []byte // the bytes of a Len field
}

var (
	// ErrTruncated means the input ends in the middle of a field.
	ErrTruncated = errors.New("truncated field")
	// ErrInvalid means the input isn't something Decode reads: a field number of 0 or above 2^29-1, a
	// wire type that isn't one of the four above (3 and 4 mark groups, which a full parser must still
	// skip), or a varint longer than 10 bytes or above 64 bits.
	ErrInvalid = errors.New("invalid wire format")
)

// Decode splits an encoded message into its fields, in the order they appear. It needs no schema.
//
// TODO: write it. Each field starts with a tag, a varint that holds field_number << 3 | wire_type.
// Then comes the value, laid out as its wire type says:
//   - Varint: a varint.
//   - Fixed64 and Fixed32: 8 or 4 bytes, little-endian.
//   - Len: a varint length, then that many bytes. Set Bytes to them.
//
// A varint stores 7 bits per byte, least significant group first, and sets the top bit (0x80) on every
// byte but the last. A uint64 takes at most 10 bytes, and the 10th can only be 0 or 1. Field numbers run
// from 1 to 2^29-1. Return an error matching ErrTruncated if the input ends in the middle of a field,
// and one matching ErrInvalid for anything else it can't read; never panic.
func Decode(b []byte) ([]Field, error) {
	return nil, fmt.Errorf("Decode: %w", errNotWritten)
}

var errNotWritten = errors.New("not written yet")
