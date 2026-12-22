package concurrency.stress;

import static org.openjdk.jcstress.annotations.Expect.ACCEPTABLE;
import static org.openjdk.jcstress.annotations.Expect.FORBIDDEN;

import org.openjdk.jcstress.annotations.Actor;
import org.openjdk.jcstress.annotations.JCStressTest;
import org.openjdk.jcstress.annotations.Outcome;
import org.openjdk.jcstress.annotations.State;
import org.openjdk.jcstress.infra.results.JJ_Result;

import concurrency.Rings;
import concurrency.SpscRing;

/**
 * Slot reuse: a ring of one slot holds message A. The consumer takes it while the producer tries
 * to put message B in the same slot. The producer may only write the slot after it sees the
 * consumer's new head, and the consumer must have read A by then. A plain head store, or a plain
 * head load, allows the consumer to read B: the load buffering the ARM memory model permits.
 */
@JCStressTest
@Outcome(id = "72623859790382856, 0", expect = ACCEPTABLE, desc = "Consumer took A; the producer found the ring still full.")
@Outcome(id = "72623859790382856, 1", expect = ACCEPTABLE, desc = "Consumer took A; then the producer added B.")
@Outcome(expect = FORBIDDEN, desc = "The consumer read the slot after the producer reused it.")
@State
public class RingReuseStress {

    private final SpscRing ring = Rings.inMemory(1, 16);

    public RingReuseStress() {
        ring.offer(Rings.MESSAGE);
    }

    @Actor
    public void consumer(JJ_Result r) {
        r.r1 = Rings.decode(ring.poll());
    }

    @Actor
    public void producer(JJ_Result r) {
        r.r2 = ring.offer(Rings.OTHER) ? 1 : 0;
    }
}
