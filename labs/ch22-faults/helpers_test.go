package faults

import (
	"context"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"syscall"
	"testing"
	"time"
)

// results is Maelstrom's verdict on one run, read from store/latest/results.edn.
type results struct {
	dir  string // where the run's files are, such as runs/TestUniqueIDs
	tree map[string]any
}

// get returns the value at a path of keys, such as get(":workload", ":lost-count"), or nil.
func (r results) get(path ...string) any {
	var v any = r.tree
	for _, k := range path {
		m, ok := v.(map[string]any)
		if !ok {
			return nil
		}
		v = m[k]
	}
	return v
}

// num returns the number at a path of keys, or -1 if there's none.
func (r results) num(path ...string) float64 {
	if f, ok := r.get(path...).(float64); ok {
		return f
	}
	return -1
}

// valid reports Maelstrom's overall verdict.
func (r results) valid() bool {
	return r.get(":valid?") == true
}

// where tells the learner where to look.
func (r results) where() string {
	return fmt.Sprintf("Maelstrom's files are in %s: maelstrom.log has its output, store/latest/results.edn its verdict, store/latest/node-logs/ what each node printed, and store/latest/messages.svg the messages", r.dir)
}

// runMaelstrom builds ./cmd/<bin> and runs `maelstrom test --bin <it> <args>` in runs/<name>, which it
// empties first. It fails the test if Maelstrom can't run or writes no results.
func runMaelstrom(t *testing.T, name, bin string, timeLimit time.Duration, args ...string) results {
	t.Helper()
	tool := os.Getenv("MAELSTROM")
	if tool == "" {
		tool = filepath.Join("maelstrom", "maelstrom")
	}
	tool, err := filepath.Abs(tool)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(tool); err != nil {
		t.Fatalf("Maelstrom isn't at %s. Download it and unpack it in this folder, as the chapter's Lab section says, or set MAELSTROM to its path.", tool)
	}
	if out, err := exec.Command("java", "-version").CombinedOutput(); err != nil {
		t.Fatalf("Maelstrom needs Java (the book installs Java 21), but `java -version` failed: %v\n%s\nThe chapter's Lab section says how to put Homebrew's openjdk@21 on your PATH.", err, out)
	}

	dir, err := filepath.Abs(filepath.Join("runs", name))
	if err != nil {
		t.Fatal(err)
	}
	if err := os.RemoveAll(dir); err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(dir, 0o755); err != nil {
		t.Fatal(err)
	}
	exe := filepath.Join(dir, bin)
	if out, err := exec.Command("go", "build", "-o", exe, "./cmd/"+bin).CombinedOutput(); err != nil {
		t.Fatalf("go build ./cmd/%s failed: %v\n%s", bin, err, out)
	}

	ctx, cancel := context.WithTimeout(context.Background(), timeLimit+3*time.Minute)
	defer cancel()
	cmd := exec.CommandContext(ctx, tool, append([]string{"test", "--bin", exe, "--time-limit", fmt.Sprint(int(timeLimit.Seconds()))}, args...)...)
	cmd.Dir = dir
	logFile, err := os.Create(filepath.Join(dir, "maelstrom.log"))
	if err != nil {
		t.Fatal(err)
	}
	defer logFile.Close()
	cmd.Stdout, cmd.Stderr = logFile, logFile
	// Maelstrom runs Java, which runs your nodes: on a timeout, stop all of them.
	cmd.SysProcAttr = &syscall.SysProcAttr{Setpgid: true}
	cmd.Cancel = func() error { return syscall.Kill(-cmd.Process.Pid, syscall.SIGKILL) }
	cmd.WaitDelay = 10 * time.Second
	t.Logf("running Maelstrom for %v, in %s", timeLimit, dir)
	runErr := cmd.Run()

	r := results{dir: dir}
	edn, err := os.ReadFile(filepath.Join(dir, "store", "latest", "results.edn"))
	if err != nil {
		t.Fatalf("Maelstrom wrote no results (it exited with %v). The end of its output:\n%s\n%s", runErr, tail(filepath.Join(dir, "maelstrom.log"), 25), r.where())
	}
	tree, err := parseEDN(string(edn))
	if err != nil {
		t.Fatalf("reading results.edn: %v. %s", err, r.where())
	}
	r.tree, _ = tree.(map[string]any)
	if ex, _ := r.get(":exceptions", ":exceptions").([]any); len(ex) > 0 {
		t.Fatalf("Maelstrom met %d exceptions, such as a reply it couldn't read; see :exceptions in results.edn. %s", len(ex), r.where())
	}
	return r
}

// checkReads fails the test if any read in the run's history returned the same value twice.
func checkReads(t *testing.T, r results) {
	t.Helper()
	b, err := os.ReadFile(filepath.Join(r.dir, "store", "latest", "history.txt"))
	if err != nil {
		t.Fatal(err)
	}
	for _, line := range strings.Split(string(b), "\n") {
		f := strings.Split(line, "\t")
		if len(f) < 4 || f[1] != ":ok" || f[2] != ":read" {
			continue
		}
		seen := map[string]bool{}
		for _, v := range strings.Fields(strings.Trim(f[3], "[]")) {
			if seen[v] {
				t.Fatalf("a read returned value %s twice: %s. Keep each value once. %s", v, f[3][:min(len(f[3]), 80)], r.where())
			}
			seen[v] = true
		}
	}
}

// tail returns the last n lines of a file.
func tail(path string, n int) string {
	b, err := os.ReadFile(path)
	if err != nil {
		return err.Error()
	}
	lines := strings.Split(strings.TrimRight(string(b), "\n"), "\n")
	return strings.Join(lines[max(0, len(lines)-n):], "\n")
}

// brief shows the first few items of a list, or the first few keys of a map, from results.edn.
func brief(v any) string {
	var items []string
	switch v := v.(type) {
	case []any:
		for _, x := range v {
			items = append(items, fmt.Sprint(x))
		}
	case map[string]any:
		for k := range v {
			items = append(items, k)
		}
		slices.Sort(items)
	default:
		return fmt.Sprint(v)
	}
	if len(items) > 5 {
		return fmt.Sprintf("[%s ...]", strings.Join(items[:5], " "))
	}
	return fmt.Sprintf("[%s]", strings.Join(items, " "))
}
