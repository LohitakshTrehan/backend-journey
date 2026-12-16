package main

import (
	"net/http"
	"time"
)

// limitInFlight lets at most max requests through at once. A request that finds every slot taken
// waits up to maxWait for one, then gets a 503 with Retry-After. This is load shedding: under a
// spike, a quick "try again" is better than a queue that makes every request slow.
//
// The slots are a buffered channel: sending takes a slot, receiving gives one back.
func limitInFlight(max int, maxWait time.Duration) func(http.Handler) http.Handler {
	slots := make(chan struct{}, max)
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			select {
			case slots <- struct{}{}: // a free slot: take it without waiting
			default:
				timer := time.NewTimer(maxWait)
				defer timer.Stop()
				select {
				case slots <- struct{}{}:
				case <-timer.C:
					w.Header().Set("Retry-After", "1")
					writeError(w, http.StatusServiceUnavailable, "overloaded", "Too many requests in flight. Try again shortly.")
					return
				case <-r.Context().Done():
					return // the client gave up while waiting: don't do its work
				}
			}
			defer func() { <-slots }() // runs however the handler ends, a panic included
			next.ServeHTTP(w, r)
		})
	}
}
