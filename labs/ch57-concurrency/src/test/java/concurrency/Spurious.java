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

    /** Sends each {@code Condition.await*} and {@code Object.wait} call in a class to the hooks above. */
    static ClassVisitor visitor(ClassVisitor next) {
        return new ClassVisitor(Opcodes.ASM9, next) {
            @Override
            public MethodVisitor visitMethod(int access, String name, String desc, String sig, String[] ex) {
                return new MethodVisitor(Opcodes.ASM9, super.visitMethod(access, name, desc, sig, ex)) {
                    @Override
                    public void visitMethodInsn(int op, String owner, String method, String d, boolean itf) {
                        String hooks = "concurrency/Spurious";
                        if ((owner.equals("java/util/concurrent/locks/Condition") || owner.endsWith("$ConditionObject"))
                                && method.startsWith("await")) {
                            super.visitMethodInsn(Opcodes.INVOKESTATIC, hooks, method,
                                "(Ljava/util/concurrent/locks/Condition;" + d.substring(1), false);
                            return;
                        }
                        if (method.equals("wait") && (op == Opcodes.INVOKEVIRTUAL)) {
                            super.visitMethodInsn(Opcodes.INVOKESTATIC, hooks, "waitOn",
                                "(Ljava/lang/Object;" + d.substring(1), false);
                            return;
                        }
                        super.visitMethodInsn(op, owner, method, d, itf);
                    }
                };
            }
        };
    }
}
