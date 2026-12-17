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
func Check(old, new protoreflect.FileDescriptor) []Problem {
	var problems []Problem
	newMessages := map[protoreflect.FullName]protoreflect.MessageDescriptor{}
	for _, m := range messages(new) {
		newMessages[m.FullName()] = m
	}
	for _, om := range messages(old) {
		nm, ok := newMessages[om.FullName()]
		if !ok {
			problems = append(problems, Problem{Message: string(om.FullName()), Rule: DeletedMessage})
			continue
		}
		for i := 0; i < om.Fields().Len(); i++ {
			of := om.Fields().Get(i)
			p := Problem{Message: string(om.FullName()), Field: string(of.Name()), Number: int32(of.Number())}
			nf := nm.Fields().ByNumber(of.Number())
			switch {
			case nf == nil:
				if !nm.ReservedRanges().Has(of.Number()) {
					p.Rule = DeletedField
				}
			case wireGroup(of) != wireGroup(nf):
				p.Rule = ChangedType
			case of.IsList() != nf.IsList() || of.IsMap() != nf.IsMap():
				p.Rule = ChangedCardinality
			case of.JSONName() != nf.JSONName():
				p.Rule = ChangedJSONName
			}
			if p.Rule != "" {
				problems = append(problems, p)
			}
		}
	}
	return problems
}

// wireGroup names the group of types a field's type belongs to. Types in the same group read each
// other's values the same way, in binary and in JSON. The binary rules come from the protobuf docs'
// "Updating A Message Type"; the ProtoJSON docs add that string and bytes differ.
func wireGroup(f protoreflect.FieldDescriptor) string {
	switch f.Kind() {
	case protoreflect.Int32Kind, protoreflect.Int64Kind, protoreflect.Uint32Kind, protoreflect.Uint64Kind,
		protoreflect.BoolKind, protoreflect.EnumKind:
		return "varint"
	case protoreflect.Sint32Kind, protoreflect.Sint64Kind:
		return "zigzag varint"
	case protoreflect.Fixed32Kind, protoreflect.Sfixed32Kind:
		return "fixed32"
	case protoreflect.Fixed64Kind, protoreflect.Sfixed64Kind:
		return "fixed64"
	case protoreflect.StringKind:
		return "string"
	case protoreflect.BytesKind:
		return "bytes" // binary reads valid UTF-8 bytes as a string, but JSON sends bytes as base64
	case protoreflect.MessageKind, protoreflect.GroupKind:
		return "message " + string(f.Message().FullName())
	}
	return f.Kind().String() // float and double: each only with itself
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
