# Barrier mutants for GitHub's ARM runner: each drops one acquire or release in the ring's
# protocol. Judged without BarrierCheckTest, so the result says what the stress tests alone
# (two threads, two processes, jcstress) catch on real ARM. On x86 they catch none of them.
P = "src/main/java/concurrency/SpscRing.java"
MVN_ARGS = ["-Dtest=!BarrierCheckTest", "-Dsurefire.failIfNoSpecifiedTests=false"]
MUTANTS = [
    ("offer plain release", P, "        LONGS.setRelease(buffer, TAIL, tail + 1);", "        LONGS.set(buffer, TAIL, tail + 1);"),
    ("offer plain acquire", P, "        long head = (long) LONGS.getAcquire(buffer, HEAD);", "        long head = (long) LONGS.get(buffer, HEAD);"),
    ("poll plain acquire", P, "        long tail = (long) LONGS.getAcquire(buffer, TAIL);\n        if (head == tail) {", "        long tail = (long) LONGS.get(buffer, TAIL);\n        if (head == tail) {"),
    ("poll plain release", P, "        LONGS.setRelease(buffer, HEAD, head + 1);", "        LONGS.set(buffer, HEAD, head + 1);"),
    ("offer opaque release", P, "        LONGS.setRelease(buffer, TAIL, tail + 1);", "        LONGS.setOpaque(buffer, TAIL, tail + 1);"),
    ("poll opaque acquire", P, "        long tail = (long) LONGS.getAcquire(buffer, TAIL);\n        if (head == tail) {", "        long tail = (long) LONGS.getOpaque(buffer, TAIL);\n        if (head == tail) {"),
]
