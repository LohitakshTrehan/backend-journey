// Package replication measures how far Postgres replicas lag behind their primary, and routes each
// user's reads to replicas without showing them stale data.
package replication

import (
	"fmt"
	"strconv"
	"strings"
)

// LSN is a log sequence number: a byte position in Postgres's write-ahead log, the WAL. The primary's
// LSN grows with every write. A replica's replay LSN says how much of the WAL it has applied.
type LSN uint64

// ParseLSN reads an LSN as Postgres prints it: two hex numbers, the high and low 32 bits, as in
// 0/3000148.
func ParseLSN(s string) (LSN, error) {
	hi, lo, ok := strings.Cut(s, "/")
	if !ok {
		return 0, fmt.Errorf("not an LSN: %q", s)
	}
	h, err := strconv.ParseUint(hi, 16, 32)
	if err != nil {
		return 0, fmt.Errorf("not an LSN: %q", s)
	}
	l, err := strconv.ParseUint(lo, 16, 32)
	if err != nil {
		return 0, fmt.Errorf("not an LSN: %q", s)
	}
	return LSN(h<<32 | l), nil
}

func (l LSN) String() string { return fmt.Sprintf("%X/%X", uint64(l)>>32, uint64(l)&0xffffffff) }
