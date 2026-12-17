// Command check compares two versions of a schema with your Check, the way buf breaking does:
//
//	go run ./cmd/check old/notes.proto new/notes.proto
package main

import (
	"fmt"
	"os"

	"evolution"
)

func main() {
	if len(os.Args) != 3 {
		fmt.Fprintln(os.Stderr, "usage: go run ./cmd/check OLD.proto NEW.proto")
		os.Exit(2)
	}
	old, err := evolution.Load(os.Args[1])
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(2)
	}
	new, err := evolution.Load(os.Args[2])
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(2)
	}
	problems := evolution.Check(old, new)
	for _, p := range problems {
		fmt.Println(p)
	}
	if len(problems) > 0 {
		os.Exit(1)
	}
	fmt.Println("no breaking changes")
}
