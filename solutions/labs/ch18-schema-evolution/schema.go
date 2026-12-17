// Package evolution decodes protobuf's wire format by hand, and checks that a new version of a schema
// can still read old data and be read by old code.
package evolution

import (
	"context"
	"path/filepath"

	"github.com/bufbuild/protocompile"
	"google.golang.org/protobuf/reflect/protoreflect"
)

// Load compiles one .proto file from disk, the way protoc would, and returns its descriptor: the
// schema as data, which code can walk. Imports such as google/protobuf/timestamp.proto are built in.
func Load(path string) (protoreflect.FileDescriptor, error) {
	dir, name := filepath.Split(path)
	return compile(&protocompile.SourceResolver{ImportPaths: []string{dir}}, name)
}

// Compile compiles a schema given as source text, under the file name name.
func Compile(name, source string) (protoreflect.FileDescriptor, error) {
	return compile(&protocompile.SourceResolver{
		Accessor: protocompile.SourceAccessorFromMap(map[string]string{name: source}),
	}, name)
}

func compile(r protocompile.Resolver, name string) (protoreflect.FileDescriptor, error) {
	c := protocompile.Compiler{Resolver: protocompile.WithStandardImports(r)}
	files, err := c.Compile(context.Background(), name)
	if err != nil {
		return nil, err
	}
	return files[0], nil
}
