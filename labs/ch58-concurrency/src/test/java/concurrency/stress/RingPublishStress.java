package concurrency.stress;

import static org.openjdk.jcstress.annotations.Expect.ACCEPTABLE;
import static org.openjdk.jcstress.annotations.Expect.FORBIDDEN;

import org.openjdk.jcstress.annotations.Actor;
import org.openjdk.jcstress.annotations.JCStressTest;
import org.openjdk.jcstress.annotations.Outcome;
import org.openjdk.jcstress.annotations.State;
import org.openjdk.jcstress.infra.results.J_Result;

import concurrency.Rings;
import concurrency.SpscRing;

/**
 * Message passing: the producer writes a message and publishes the tail; the consumer, if it
 * sees the tail, must see the whole message. A plain tail store, or a plain tail load, allows the
 * consumer to see the tail and then old bytes, on ARM or after the JIT reorders them.
 */
@JCStressTest
@Outcome(id = "-1", expect = ACCEPTABLE, desc = "The consumer polled before the message was published.")
@Outcome(id = "72623859790382856", expect = ACCEPTABLE, desc = "The whole message: 0x0102030405060708.")
@Outcome(expect = FORBIDDEN, desc = "The consumer saw the new tail but not the message's bytes.")
@State
public class RingPublishStress {

    private final SpscRing ring = Rings.inMemory(2, 16);

    @Actor
    public void producer() {
        ring.offer(Rings.MESSAGE);
    }

    @Actor
    public void consumer(J_Result r) {
        r.r1 = Rings.decode(ring.poll());
    }
}
