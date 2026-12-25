package evolution

import (
	"fmt"

	"google.golang.org/protobuf/reflect/protoreflect"
)

// Rule names one kind of breaking change.
type Rule string

const (
	// DeletedMessage: a message the old schema had is gone, or was renamed.
	DeletedMessage Rule = "deleted message"
	// DeletedField: a field's number is gone and isn't reserved, so a later field may reuse it; or the
	// field moved to another number, where nothing finds the values already stored under the old one.
	DeletedField Rule = "deleted field"
	// ChangedType: the field's number now has a type that reads old values differently, in binary or in JSON.
	ChangedType Rule = "changed type"
	// ChangedCardinality: a singular field became repeated, or a repeated one singular.
	ChangedCardinality Rule = "changed cardinality"
	// ChangedJSONName: the binary format doesn't care, but ProtoJSON clients send and expect the old name.
	ChangedJSONName Rule = "changed JSON name"
)

// Problem is one change that would break old readers or old writers.
type Problem struct {
	Message string // the message's full name in the old schema, such as notes.v1.Note
	Field   string // the field's name in the old schema; empty for a deleted message
	Number  int32  // the field's number; 0 for a deleted message
	Rule    Rule
}

func (p Problem) String() string {
	if p.Field == "" {
		return fmt.Sprintf("%s: %s", p.Message, p.Rule)
	}
	return fmt.Sprintf("%s.%s = %d: %s", p.Message, p.Field, p.Number, p.Rule)
}

// Check compares the old version of a schema with the new one, and returns every change that breaks
// compatibility, in the order the old schema declares its messages and fields. A message is matched
// by its full name, and a field by its number: the number is what travels on the wire.
//
// TODO: write it. For each message of the old schema (messages(old) lists them, nested ones too),
// find the new message with the same full name. If there is none, report DeletedMessage. Otherwise,
// for each old field, find the new field with the same number (Fields().ByNumber), and report the
// first of these that applies, if any:
//  1. There is none, and the number isn't in the new message's ReservedRanges(), or the field moved:
//     a new field under another number has its JSON name (Fields().ByJSONName): DeletedField.
//  2. Its type is in another group: ChangedType. Types in one group read each other's values, in
//     binary and in JSON, as long as each value fits: int32, int64, uint32 and uint64; sint32 and
//     sint64; fixed32 and sfixed32; fixed64 and sfixed64. Bool, string, bytes, float and double
//     each go only with themselves, an enum or a message only with the same one (compare full
//     names), and a map only with a map whose keys and values are in the same groups.
//  3. IsList() changed: ChangedCardinality.
//  4. JSONName() changed: ChangedJSONName.
func Check(old, new protoreflect.FileDescriptor) []Problem {
	return nil
}

// messages returns every message a file declares, nested ones included, in declaration order. It
// leaves out the hidden entry message behind each map field.
func messages(fd protoreflect.FileDescriptor) []protoreflect.MessageDescriptor {
	var all []protoreflect.MessageDescriptor
	var walk func(ms protoreflect.MessageDescriptors)
	walk = func(ms protoreflect.MessageDescriptors) {
		for i := 0; i < ms.Len(); i++ {
			if ms.Get(i).IsMapEntry() {
				continue // the hidden message behind a map field: the field itself is checked
			}
			all = append(all, ms.Get(i))
			walk(ms.Get(i).Messages())
		}
	}
	walk(fd.Messages())
	return all
}
