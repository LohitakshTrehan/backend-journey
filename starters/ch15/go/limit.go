package main

import (
	"net/http"
	"time"
)

// limitInFlight lets at most max requests through at once. A request that finds every slot taken
// waits up to maxWait for one, then gets a 503: load shedding. Under a spike, a quick "try again" is
// better than a queue that makes every request slow.
//
// TODO: write it. Make the slots a buffered channel, created once, outside the handler: sending takes
// a slot, and receiving gives one back. For each request:
//   - Take a free slot at once if there is one. A select with a default case tries without waiting.
//   - Otherwise wait, in one select, for whichever comes first: a slot, maxWait (time.NewTimer), or the
//     client giving up (r.Context().Done()). When maxWait runs out, set the Retry-After header to "1"
//     and writeError(w, http.StatusServiceUnavailable, "overloaded",
//     "Too many requests in flight. Try again shortly."). When the client gives up, just return.
//   - Give the slot back however the handler ends, a panic included.
func limitInFlight(max int, maxWait time.Duration) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			writeError(w, http.StatusNotImplemented, "not_implemented", "limitInFlight is not written yet")
		})
	}
}
