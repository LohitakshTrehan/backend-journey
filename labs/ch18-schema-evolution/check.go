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
	// DeletedField: a field is gone and its number isn't reserved, so a later field may reuse it.
	DeletedField Rule = "deleted field"
	// ChangedType: the field's number now has a type that reads the old bytes differently.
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
// TODO: write it. For each message of the old schema (messages(old) lists them, nested ones too):
//   - If the new schema has no message of that full name: DeletedMessage.
//   - Then, for each of its fields, find the new field with the same number (Fields().ByNumber):
//   - None, and the number isn't in the new message's ReservedRanges(): DeletedField.
//   - A type from a different group: ChangedType. These read each other's bytes as the same values:
//     int32, int64, uint32, uint64, bool and enums; sint32 and sint64; fixed32 and sfixed32; fixed64
//     and sfixed64; string and bytes; a message only with the same message (compare full names).
//     Float and double each go only with themselves.
//   - IsList() or IsMap() changed: ChangedCardinality.
//   - JSONName() changed: ChangedJSONName.
//
// Report at most one problem per field, the first that applies in this list.
func Check(old, new protoreflect.FileDescriptor) []Problem {
	return nil
}

// messages returns every message a file declares, nested ones included, in declaration order.
func messages(fd protoreflect.FileDescriptor) []protoreflect.MessageDescriptor {
	var all []protoreflect.MessageDescriptor
	var walk func(ms protoreflect.MessageDescriptors)
	walk = func(ms protoreflect.MessageDescriptors) {
		for i := 0; i < ms.Len(); i++ {
			all = append(all, ms.Get(i))
			walk(ms.Get(i).Messages())
		}
	}
	walk(fd.Messages())
	return all
}
