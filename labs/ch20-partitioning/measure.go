package partitioning

import "errors"

// errNotWritten is what the starters return, here and in cluster.go. Delete it when nothing uses it.
var errNotWritten = errors.New("not written yet")

// Moved returns the fraction of keys, from 0 to 1, that before and after give to different owners:
// the share of the data that has to be copied to another node when before changes into after.
//
// TODO: count the keys whose before.Owner and after.Owner differ, and divide by len(keys). No keys
// moved no data: return 0.
func Moved(keys []string, before, after Partitioner) float64 {
	return 0
}
