package concurrency;

import java.nio.ByteBuffer;
import java.nio.file.Path;
import java.util.Arrays;

/**
 * The other process in the two-process tests: {@code produce FILE COUNT} sends COUNT numbered
 * messages through the ring in FILE; {@code consume FILE COUNT} takes COUNT and checks each. Both
 * print one line when done, such as "consumed 200000 ok".
 */
public final class RingMain {

    private RingMain() {
    }

    /** Message n: its number, (n % 40) bytes made from n, then its number again, scrambled. */
    public static byte[] message(long n) {
        int extra = (int) (n % 40);
        ByteBuffer out = ByteBuffer.allocate(16 + extra);
        out.putLong(n);
        for (int i = 0; i < extra; i++) {
            out.put((byte) (n * 31 + i));
        }
        out.putLong(n ^ 0x5DEECE66DL);
        return out.array();
    }

    /** Null if the bytes are message n, or else what's wrong with them. */
    public static String check(byte[] got, long n) {
        byte[] want = message(n);
        if (Arrays.equals(got, want)) {
            return null;
        }
        long seen = got.length >= 8 ? ByteBuffer.wrap(got).getLong() : -1;
        return "expected message " + n + " (" + want.length + " bytes), got " + got.length + " bytes starting with number " + seen;
    }

    public static void main(String[] args) throws Exception {
        String mode = args[0];
        Path file = Path.of(args[1]);
        long count = Long.parseLong(args[2]);
        try (SpscRing ring = SpscRing.open(file)) {
            if (mode.equals("produce")) {
                for (long n = 0; n < count; n++) {
                    byte[] message = message(n);
                    while (!ring.offer(message)) {
                        Thread.onSpinWait();
                    }
                }
                System.out.println("produced " + count);
            } else {
                for (long n = 0; n < count; n++) {
                    byte[] got;
                    while ((got = ring.poll()) == null) {
                        Thread.onSpinWait();
                    }
                    String problem = check(got, n);
                    if (problem != null) {
                        System.out.println("consumed " + n + " bad: " + problem);
                        System.exit(3);
                    }
                }
                System.out.println("consumed " + count + " ok");
            }
        }
    }
}
