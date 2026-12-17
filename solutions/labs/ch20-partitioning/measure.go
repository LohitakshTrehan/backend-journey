package partitioning

// Moved returns the fraction of keys, from 0 to 1, that before and after give to different owners:
// the share of the data that has to be copied to another node when before changes into after.
func Moved(keys []string, before, after Partitioner) float64 {
	if len(keys) == 0 {
		return 0
	}
	moved := 0
	for _, k := range keys {
		if before.Owner(k) != after.Owner(k) {
			moved++
		}
	}
	return float64(moved) / float64(len(keys))
}
