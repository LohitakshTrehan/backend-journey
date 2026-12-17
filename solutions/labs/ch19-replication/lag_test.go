package replication

import (
	"context"
	"errors"
	"slices"
	"testing"
	"time"
)

func TestLagListsReplicas(t *testing.T) {
	lags, err := Lag(t.Context(), primary)
	must(t, "Lag", err)
	if len(lags) != 2 || lags[0].Name != "replica1" || lags[1].Name != "replica2" {
		t.Fatalf("Lag: got %+v; want replica1 and replica2, in that order", lags)
	}
	for _, l := range lags {
		if l.State != "streaming" {
			t.Errorf("%s is %q, want streaming", l.Name, l.State)
		}
	}
}

func TestLagSeesTheDelayedReplica(t *testing.T) {
	ctx := t.Context()
	_, err := primary.Exec(ctx, `INSERT INTO notes (id, title) VALUES ($1, 'lag')`, newID(t))
	must(t, "INSERT", err)
	start := time.Now()
	var replica1CaughtUp, replica2Behind, replica2CaughtUp time.Duration
	var replica2MaxLag time.Duration
	// Poll until half a second after replica2 catches up: replay_lag comes from samples, and can update
	// after the bytes do.
	for time.Since(start) < 6*time.Second && (replica2CaughtUp == 0 || time.Since(start) < replica2CaughtUp+500*time.Millisecond) {
		lags, err := Lag(ctx, primary)
		must(t, "Lag", err)
		if len(lags) != 2 {
			t.Fatalf("Lag: got %+v, want 2 replicas", lags)
		}
		at := time.Since(start)
		if lags[0].BytesBehind == 0 && replica1CaughtUp == 0 {
			replica1CaughtUp = at
		}
		if lags[1].BytesBehind > 0 && replica2Behind == 0 {
			replica2Behind = at
		}
		if lags[1].BytesBehind == 0 && replica2Behind > 0 && replica2CaughtUp == 0 {
			replica2CaughtUp = at
		}
		replica2MaxLag = max(replica2MaxLag, lags[1].ReplayLag)
		time.Sleep(20 * time.Millisecond)
	}
	if replica1CaughtUp == 0 || replica1CaughtUp > time.Second {
		t.Errorf("replica1 never showed 0 bytes behind within a second of the write")
	}
	if replica2Behind == 0 {
		t.Fatalf("replica2 never showed any bytes behind, though it applies the write 2 seconds late")
	}
	if replica2CaughtUp == 0 {
		t.Errorf("replica2 still showed bytes behind 6 seconds after the write")
	}
	if replica2MaxLag < time.Second || replica2MaxLag > 5*time.Second {
		t.Errorf("replica2's replay lag peaked at %v; want about 2s, its apply delay: read replay_lag, in seconds", replica2MaxLag)
	}
}

func TestMeasureLag(t *testing.T) {
	ctx := t.Context()
	var fast []time.Duration
	for range 3 {
		d, err := MeasureLag(ctx, primary, replica1)
		must(t, "MeasureLag of replica1", err)
		fast = append(fast, d)
	}
	slow, err := MeasureLag(ctx, primary, replica2)
	must(t, "MeasureLag of replica2", err)
	if quickest := slices.Min(fast); quickest <= 0 || quickest > 50*time.Millisecond {
		t.Errorf("MeasureLag(replica1) three times: %v; want the quickest under 50ms. replica1 replays within a few milliseconds, so look for the heartbeat every millisecond", fast)
	}
	if slow < 1900*time.Millisecond || slow > 5*time.Second {
		t.Errorf("MeasureLag(replica2) = %v; want about 2s, its apply delay", slow)
	}
}

func TestMeasureLagStopsWithItsContext(t *testing.T) {
	ctx, cancel := context.WithTimeout(t.Context(), 300*time.Millisecond)
	defer cancel()
	start := time.Now()
	_, err := MeasureLag(ctx, primary, replica2)
	if !errors.Is(err, context.DeadlineExceeded) {
		t.Errorf("MeasureLag of replica2 with a 300ms deadline: got %v, want an error matching context.DeadlineExceeded", err)
	}
	if took := time.Since(start); took > time.Second {
		t.Errorf("MeasureLag took %v to give up after its 300ms deadline", took)
	}
}
