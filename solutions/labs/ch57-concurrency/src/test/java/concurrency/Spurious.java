package concurrency;

import java.util.Date;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.locks.Condition;

import org.objectweb.asm.ClassVisitor;
import org.objectweb.asm.MethodVisitor;
import org.objectweb.asm.Opcodes;

/**
 * Waits that wake up early. Java lets {@code Condition.await} and {@code Object.wait} return with
 * no signal at all, a spurious wakeup, so correct code must check its condition again and keep
 * its deadline. These hooks wake a waiter at least every {@link #EVERY_MS} milliseconds, and
 * report the time left exactly as the real methods do. {@link #visitor} sends a class's waits here.
 */
public final class Spurious {

    static final long EVERY_MS = 10;
    private static final long EVERY_NANOS = TimeUnit.MILLISECONDS.toNanos(EVERY_MS);

    private Spurious() {
    }

    public static void await(Condition c) throws InterruptedException {
        c.awaitNanos(EVERY_NANOS);
    }

    public static void awaitUninterruptibly(Condition c) {
        long deadline = System.nanoTime() + EVERY_NANOS;
        boolean interrupted = false;
        while (true) {
            try {
                c.awaitNanos(Math.max(1, deadline - System.nanoTime()));
                break;
            } catch (InterruptedException e) {
                interrupted = true;
                if (System.nanoTime() >= deadline) {
                    break;
                }
            }
        }
        if (interrupted) {
            Thread.currentThread().interrupt();
        }
    }

    public static long awaitNanos(Condition c, long nanos) throws InterruptedException {
        long start = System.nanoTime();
        c.awaitNanos(Math.min(nanos, EVERY_NANOS));
        return nanos - (System.nanoTime() - start);
    }

    public static boolean await(Condition c, long time, TimeUnit unit) throws InterruptedException {
        return awaitNanos(c, unit.toNanos(time)) > 0;
    }

    public static boolean awaitUntil(Condition c, Date deadline) throws InterruptedException {
        long nanos = TimeUnit.MILLISECONDS.toNanos(deadline.getTime() - System.currentTimeMillis());
        return awaitNanos(c, nanos) > 0;
    }

    public static void waitOn(Object monitor) throws InterruptedException {
        monitor.wait(EVERY_MS);
    }

    public static void waitOn(Object monitor, long ms) throws InterruptedException {
        monitor.wait(ms == 0 ? EVERY_MS : Math.min(ms, EVERY_MS));
    }

    public static void waitOn(Object monitor, long ms, int nanos) throws InterruptedException {
        waitOn(monitor, ms == 0 && nanos > 0 ? 1 : ms);
    }

    /** {@code unit.timedWait(monitor, timeout)}, which is {@code monitor.wait} for that long, waking early too. */
    public static void timedWait(TimeUnit unit, Object monitor, long timeout) throws InterruptedException {
        long nanos = unit.toNanos(timeout);
        if (nanos > 0) {
            monitor.wait(Math.max(1, Math.min(TimeUnit.NANOSECONDS.toMillis(nanos), EVERY_MS)));
        }
    }

    // ---- Late wakeups: a waiter signaled before its deadline that runs again only after it, as a
    // thread the scheduler leaves waiting may. The condition it waited for holds, but no time is left.

    public static long lateAwaitNanos(Condition c, long nanos) throws InterruptedException {
        long deadline = System.nanoTime() + nanos;
        c.awaitNanos(nanos);
        sleepUntil(deadline);
        return deadline - System.nanoTime();
    }

    public static boolean lateAwait(Condition c, long time, TimeUnit unit) throws InterruptedException {
        return lateAwaitNanos(c, unit.toNanos(time)) > 0;
    }

    public static boolean lateAwaitUntil(Condition c, Date deadline) throws InterruptedException {
        long nanos = TimeUnit.MILLISECONDS.toNanos(deadline.getTime() - System.currentTimeMillis());
        return lateAwaitNanos(c, nanos) > 0;
    }

    public static void lateWaitOn(Object monitor, long ms) throws InterruptedException {
        if (ms == 0) {
            monitor.wait();
            return;
        }
        long deadline = System.nanoTime() + TimeUnit.MILLISECONDS.toNanos(ms);
        monitor.wait(ms);
        sleepUntil(deadline);
    }

    public static void lateWaitOn(Object monitor, long ms, int nanos) throws InterruptedException {
        lateWaitOn(monitor, ms == 0 && nanos > 0 ? 1 : ms);
    }

    public static void lateTimedWait(TimeUnit unit, Object monitor, long timeout) throws InterruptedException {
        long nanos = unit.toNanos(timeout);
        if (nanos > 0) {
            lateWaitOn(monitor, Math.max(1, TimeUnit.NANOSECONDS.toMillis(nanos)));
        }
    }

    /** Sleeps, holding whatever lock the caller holds, until {@code deadline}, as a thread that wasn't scheduled. */
    private static void sleepUntil(long deadline) {
        long left;
        while ((left = deadline - System.nanoTime()) > 0) {
            java.util.concurrent.locks.LockSupport.parkNanos(left);
        }
    }

    /** Sends each {@code Condition.await*}, {@code Object.wait} and {@code TimeUnit.timedWait} call in a class to the hooks above. */
    static ClassVisitor visitor(ClassVisitor next) {
        return rewriter(next, "");
    }

    /**
     * Sends each timed wait in a class to the late hooks: a waiter that was signaled resumes only at
     * its deadline. Untimed waits are left alone.
     */
    static ClassVisitor lateVisitor(ClassVisitor next) {
        return rewriter(next, "late");
    }

    private static ClassVisitor rewriter(ClassVisitor next, String prefix) {
        boolean late = !prefix.isEmpty();
        return new ClassVisitor(Opcodes.ASM9, next) {
            @Override
            public MethodVisitor visitMethod(int access, String name, String desc, String sig, String[] ex) {
                return new MethodVisitor(Opcodes.ASM9, super.visitMethod(access, name, desc, sig, ex)) {
                    @Override
                    public void visitMethodInsn(int op, String owner, String method, String d, boolean itf) {
                        String hooks = "concurrency/Spurious";
                        if ((owner.equals("java/util/concurrent/locks/Condition") || owner.endsWith("$ConditionObject"))
                                && method.startsWith("await")) {
                            boolean timed = method.equals("awaitNanos") || method.equals("awaitUntil")
                                || method.equals("await") && !d.equals("()V");
                            if (!late || timed) {
                                String hook = late ? "late" + Character.toUpperCase(method.charAt(0)) + method.substring(1) : method;
                                super.visitMethodInsn(Opcodes.INVOKESTATIC, hooks, hook,
                                    "(Ljava/util/concurrent/locks/Condition;" + d.substring(1), false);
                                return;
                            }
                        }
                        if (method.equals("wait") && (op == Opcodes.INVOKEVIRTUAL) && !(late && d.equals("()V"))) {
                            super.visitMethodInsn(Opcodes.INVOKESTATIC, hooks, late ? "lateWaitOn" : "waitOn",
                                "(Ljava/lang/Object;" + d.substring(1), false);
                            return;
                        }
                        if (owner.equals("java/util/concurrent/TimeUnit") && method.equals("timedWait")) {
                            super.visitMethodInsn(Opcodes.INVOKESTATIC, hooks, late ? "lateTimedWait" : "timedWait",
                                "(Ljava/util/concurrent/TimeUnit;" + d.substring(1), false);
                            return;
                        }
                        super.visitMethodInsn(op, owner, method, d, itf);
                    }
                };
            }
        };
    }
}
