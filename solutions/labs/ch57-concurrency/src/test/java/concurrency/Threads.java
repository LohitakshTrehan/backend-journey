package concurrency;

import java.lang.management.ManagementFactory;
import java.lang.management.ThreadInfo;
import java.lang.management.ThreadMXBean;
import java.util.ArrayList;
import java.util.List;

/** Helpers the concurrency tests share. Public, for the rewritten classes that call {@link #afterInterrupt}. */
public final class Threads {

    private Threads() {
    }

    /** Starts a daemon thread, so a thread stuck by a bug can't keep the test run alive. */
    static Thread start(String name, Runnable body) {
        Thread thread = new Thread(body, name);
        thread.setDaemon(true);
        thread.start();
        return thread;
    }

    /** Waits up to 5 seconds for the thread to block in a wait; fails if it doesn't. */
    static void awaitWaiting(Thread thread) throws InterruptedException {
        long deadline = System.nanoTime() + 5_000_000_000L;
        while (System.nanoTime() < deadline) {
            Thread.State state = thread.getState();
            if (state == Thread.State.WAITING || state == Thread.State.TIMED_WAITING) {
                return;
            }
            Thread.sleep(1);
        }
        throw new AssertionError(thread.getName() + " never waited; it is " + thread.getState());
    }

    /**
     * Called by a rewritten class right after each of its {@code Thread.interrupt()} calls: a pause,
     * so an interrupted thread has time to act before the interrupting code goes on.
     */
    public static void afterInterrupt() {
        try {
            Thread.sleep(100);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
    }

    /** Sends each {@code Thread.interrupt()} call in a class through {@link #afterInterrupt} once it's made. */
    static org.objectweb.asm.ClassVisitor pauseAfterInterrupt(org.objectweb.asm.ClassVisitor next) {
        return new org.objectweb.asm.ClassVisitor(org.objectweb.asm.Opcodes.ASM9, next) {
            @Override
            public org.objectweb.asm.MethodVisitor visitMethod(int access, String name, String desc, String sig, String[] ex) {
                return new org.objectweb.asm.MethodVisitor(org.objectweb.asm.Opcodes.ASM9, super.visitMethod(access, name, desc, sig, ex)) {
                    @Override
                    public void visitMethodInsn(int op, String owner, String method, String d, boolean itf) {
                        super.visitMethodInsn(op, owner, method, d, itf);
                        if (method.equals("interrupt") && d.equals("()V") && op == org.objectweb.asm.Opcodes.INVOKEVIRTUAL) {
                            super.visitMethodInsn(org.objectweb.asm.Opcodes.INVOKESTATIC, "concurrency/Threads", "afterInterrupt",
                                "()V", false);
                        }
                    }
                };
            }
        };
    }

    /** The threads deadlocked right now, each with what it waits for and who holds it; empty if none. */
    static List<String> deadlocks() {
        ThreadMXBean threads = ManagementFactory.getThreadMXBean();
        long[] ids = threads.findDeadlockedThreads();
        List<String> found = new ArrayList<>();
        if (ids == null) {
            return found;
        }
        for (ThreadInfo info : threads.getThreadInfo(ids)) {
            found.add(info.getThreadName() + " waits for " + info.getLockName() + " held by " + info.getLockOwnerName());
        }
        return found;
    }
}
