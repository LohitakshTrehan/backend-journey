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
func Decode(b []byte) ([]Field, error) {
	var fields []Field
	total := len(b)
	for len(b) > 0 {
		tag, n, err := varint(b)
		if err != nil {
			return nil, fmt.Errorf("tag at byte %d: %w", total-len(b), err)
		}
		b = b[n:]
		f := Field{Number: int32(tag >> 3), Type: WireType(tag & 7)}
		if tag>>3 == 0 || tag>>3 > 1<<29-1 {
			return nil, fmt.Errorf("field number %d: %w", tag>>3, ErrInvalid)
		}
		switch f.Type {
		case Varint:
			f.Value, n, err = varint(b)
		case Fixed64:
			f.Value, n, err = fixed(b, 8)
		case Fixed32:
			f.Value, n, err = fixed(b, 4)
		case Len:
			var size uint64
			size, n, err = varint(b)
			if err == nil && size > uint64(len(b)-n) {
				err = ErrTruncated
			}
			if err == nil {
				f.Bytes = b[n : n+int(size)]
				n += int(size)
			}
		default:
			return nil, fmt.Errorf("field %d has wire type %d: %w", f.Number, f.Type, ErrInvalid)
		}
		if err != nil {
			return nil, fmt.Errorf("field %d: %w", f.Number, err)
		}
		b = b[n:]
		fields = append(fields, f)
	}
	return fields, nil
}

// varint reads a base-128 varint: 7 bits per byte, least significant group first, and the top bit set
// on every byte but the last. It returns the value and how many bytes it read. A uint64 needs at most
// 10 bytes, and the 10th holds only its top bit.
func varint(b []byte) (uint64, int, error) {
	var v uint64
	for i := 0; i < 10; i++ {
		if i >= len(b) {
			return 0, 0, ErrTruncated
		}
		if i == 9 && b[i] > 1 {
			return 0, 0, ErrInvalid
		}
		v |= uint64(b[i]&0x7f) << (7 * i)
		if b[i] < 0x80 {
			return v, i + 1, nil
		}
	}
	return 0, 0, ErrInvalid
}

// fixed reads a little-endian integer of size bytes.
func fixed(b []byte, size int) (uint64, int, error) {
	if len(b) < size {
		return 0, 0, ErrTruncated
	}
	var v uint64
	for i := size - 1; i >= 0; i-- {
		v = v<<8 | uint64(b[i])
	}
	return v, size, nil
}
