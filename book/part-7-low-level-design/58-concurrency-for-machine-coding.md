# 58 · Concurrency for machine coding

Two threads that share memory can each be correct alone and wrong together. Over two weeks you'll build a bounded queue, a thread pool and a bank that can't deadlock, then a ring buffer that two Java processes share through one file, kept correct on your ARM Mac by the memory model.

## What Node kept from you

In Node, one thread runs your JavaScript. Between two `await`s, nothing else touches your variables, so `count++` is always safe. Chapter 14's promise pool limited how many tasks were in flight, but no two lines of your code ever ran at the same instant. Chapter 15 showed you the other world: goroutines run in parallel, share memory, and need a mutex, and Go's race detector catches some of the mistakes.

Java is that other world, with fewer safety nets. A Java thread is an operating-system thread by default, your M1 runs eight of them at once, and every object two threads can reach is shared. Nothing stops two threads from writing the same field at the same time, and nothing warns you.

|  | Node | Go (Chapter 15) | Java |
| --- | --- | --- | --- |
| What runs your code at once | One thread, plus worker threads that share nothing by default | Goroutines, on all cores | Threads, on all cores |
| Shared memory | Only `SharedArrayBuffer` | Yes | Yes, every reachable object |
| Mutual exclusion | Rarely needed | `sync.Mutex` | `synchronized`, `ReentrantLock` |
| Waiting for a condition | `await` a promise | Channels, `sync.Cond` | `Condition`, `wait` and `notify` |
| Built-in race check | None needed | `go test -race` | None in the JDK |

Machine-coding interviews ask for this because it's where designs break. A parking lot, a rate limiter or a booking system each gets a follow-up: "now make it thread-safe". This chapter gives you the parts that answer it.

## Week 1: threads that share memory

### A race in one line

`count++` looks like one step, but the processor does three: read `count`, add one, write it back. Two threads can both read 41, both add one, and both write 42. One increment is lost. That's Chapter 21's lost update, inside one process instead of a database.

A **race condition** is any result that depends on how threads happen to interleave. The code that touches shared state is a **critical section**, and the fix is to let only one thread in at a time.

### Three ways to make a critical section

Java gives you three tools, and a design review will ask why you picked yours.

`synchronized` takes an object's built-in lock, its **monitor**, for a block or a method. It releases the lock when the block ends, even by an exception, so you can't forget to unlock. It's **reentrant**: a thread that holds a lock can take it again, as a method calling another `synchronized` method on the same object does.

`ReentrantLock` is a lock as an object. You call `lock()` and must call `unlock()` in a `finally`. In return it can wait with a timeout (`tryLock`), give up when interrupted (`lockInterruptibly`), serve waiters in arrival order (fair mode), and have several `Condition`s, which the queue below needs.

Atomic classes such as `AtomicLong` update one variable without a lock, with the processor's **compare-and-set**: write the new value only if the variable still holds the value you read, else read again and retry. For a plain increment, the JVM uses a single atomic-add instruction where the processor has one, as x86 and the M1 do.

| Tool | Example | Pros | Cons |
| --- | --- | --- | --- |
| `synchronized` | `synchronized (account) { ... }` | Can't forget to unlock; short; the JVM optimizes uncontended locks | No timeout; one condition per lock; on Java 21, blocks a virtual thread's carrier (see below) |
| `ReentrantLock` | `lock.lock(); try { ... } finally { lock.unlock(); }` | Timeouts, interruptible waits, fairness, many conditions | Forgetting `unlock` leaves the lock held forever |
| Atomics | `counter.incrementAndGet()` | No lock, no waiting, fast under light contention | One variable only: two atomics updated in turn are not atomic together |

### Waiting for a condition

A consumer that finds the queue empty must wait for an item. Spinning in a loop wastes a core, and sleeping between checks adds delay. A **condition variable** does it properly: `await()` releases the lock and sleeps, another thread changes the state and calls `signal()`, and the sleeper wakes up holding the lock again.

Two rules keep this correct.

1. **Wait in a `while` loop, never an `if`.** A woken thread must check the state again. Another consumer may have taken the item between the signal and the wakeup, and the JVM may also wake a thread with no signal at all, a **spurious wakeup**. With an `if`, the thread runs on as if the item were there.
2. **Change the state, then signal, both under the lock.** A signal sent when no one is waiting is lost. If the state changes outside the lock, a thread can check, find nothing, and go to sleep just after the signal went out: a **lost wakeup**, and it may sleep forever.

`Object.wait()` and `notify()` are the same idea for `synchronized`, with one waiting set per object. A `ReentrantLock` can have two: producers wait on `notFull` and consumers on `notEmpty`. With only one, a `signal()` meant for a consumer can wake another producer, which finds the queue still full and waits again, and the signal is gone. `signalAll()` avoids that by waking everyone, at the price of a crowd of threads that mostly go back to sleep. `java.util.concurrent.ArrayBlockingQueue` uses two conditions, and so does the lab.

Here is that wrong turn, with two producers, two consumers and a queue that holds one item. With a `ReentrantLock`, a `signal()` wakes the thread that has waited longest on that condition. Step through **One condition**, then **Two conditions**, and compare step 4.

![With one condition, a signal can wake the wrong thread, and then it's gone](../images/ch58-wrong-thread.png)

*[Click here to play with this interaction](../assets/ch58-wrong-thread/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#8cf6ec59-6ecc).*

### Interrupts

Java can't stop another thread by force. Instead, `thread.interrupt()` sets a flag on that thread, much as `controller.abort()` sets an `AbortSignal` in the browser, and the thread decides what to do about it. Three rules follow from that.

- A thread blocked in `sleep`, `join`, `Condition.await`, `take` or `lockInterruptibly` wakes at once with an `InterruptedException`, and the flag is cleared.
- A thread that's running code, not waiting, notices nothing until it checks `Thread.currentThread().isInterrupted()` or calls a blocking method. Interruption is cooperative: `shutdownNow()` can't stop a task that loops without checking.
- Code that catches `InterruptedException` and can't throw it on should set the flag again with `Thread.currentThread().interrupt()`, so the code that called it still sees the request. Chapter 57's retry decorator does exactly that.

### A bounded queue

A **producer-consumer queue** lets one set of threads hand work to another. Bounded means it has a fixed capacity: when it's full, producers wait. That's backpressure: a fast producer slows to the consumer's pace instead of filling memory. Chapter 28's concurrency limit did the opposite, refusing what didn't fit, as the pool's `ABORT` policy below does.

The lab's `BoundedQueue` keeps its items in a circular array, with a lock and the two conditions. `put` and `take` wait as long as they need to; `offer` and `poll` wait at most a timeout, by calling `awaitNanos` in the loop with the time left. A thread interrupted while it waits gets an `InterruptedException`, and the queue is left as it was.

At work you'd use `ArrayBlockingQueue` or `LinkedBlockingQueue`. You build one here because the interview asks you to, and because the same three ideas, a lock, a condition and a `while` loop, are in every other blocking structure you'll write.

### A thread pool

Starting a platform thread asks the operating system for a thread with its own stack (1 MB reserved by default on x86-64 Linux; `java -XX:+PrintFlagsFinal -version` lists yours as `ThreadStackSize`, in KB), and a busy service can't afford thousands of them. A **thread pool** starts a few workers once and feeds them tasks through a queue. That's the shape of `ThreadPoolExecutor`, which `Executors.newFixedThreadPool` returns.

The lab's `WorkerPool` has three parts to get right.

**Results and failures.** `submit` takes a `Callable<T>`, a task that returns a value or throws, where a `Runnable` returns nothing. It wraps each task in a `FutureTask`, which runs it and keeps its result or its exception. A task that throws doesn't kill its worker; the caller sees the exception when it calls `get()`.

**A full queue.** The pool needs a **rejection policy**, the same choices `ThreadPoolExecutor` offers:

| Policy | What `submit` does when the queue is full | Pros | Cons |
| --- | --- | --- | --- |
| `ABORT` | Throws `RejectedExecutionException` | The caller knows at once and can shed load | Every caller must handle it |
| `CALLER_RUNS` | Runs the task in the caller's thread | Natural backpressure: a busy caller can't submit more | The caller's own work waits; a request thread may run a slow task |
| `DISCARD` | Drops the task, returning a canceled future | Never blocks or throws | Silent loss, unless something watches the count |

`ThreadPoolExecutor` also has a fourth, `DiscardOldestPolicy`, which drops the oldest queued task to make room: right for stale data such as position updates, wrong for anything that must happen. And its `DiscardPolicy` isn't the lab's `DISCARD`: `submit` then returns a future that never completes, so a caller's `get()` waits forever.

**Shutting down.** `shutdown()` refuses new tasks and lets the queued ones finish. `shutdownNow()` also interrupts the running tasks and returns the queued ones that never started. `awaitTermination` waits for the workers to exit. The hard part is a race: a task submitted at the same moment as `shutdown()` must either be refused or run, never accepted and then dropped. The lab checks `shutdown` and adds the task to the queue under one lock, and a worker exits only when shutdown is set and the queue is empty. Since Java 19, an `ExecutorService` is also `AutoCloseable`: `close()` shuts it down and waits, so `try (var pool = ...)` cleans up.

An idle worker must notice a shutdown. There are three ways to wake it:

| Way | How | Pros | Cons |
| --- | --- | --- | --- |
| A timed poll | Workers `poll` with a short timeout (the lab's 20 ms) and check the flag | Simple; nothing extra to get right | Each idle worker wakes 50 times a second |
| A poison pill | `shutdown` queues one special "stop" task per worker | No polling | Needs room in the queue; a full queue blocks `shutdown` |
| Interrupt idle workers | `shutdown` interrupts the workers waiting in `take` | Wakes them at once | Must not interrupt a worker running a task: `ThreadPoolExecutor` tracks which are idle |

### Deadlock

A **deadlock** is two or more threads each waiting for a lock another holds, forever. It needs four conditions at once: locks are exclusive, a thread holds one lock while waiting for another, nobody takes a lock away, and the waiting goes in a circle. Break any one and it can't happen.

The lab's bank shows the classic case. `transferNaive(a, b)` locks account `a`, then `b`. Run it from `a` to `b` in one thread and from `b` to `a` in another, and each takes its first lock and waits for the other's:

```java
    public boolean transferNaive(int from, int to, long amount) {
        Account source = accounts[from];
        Account target = accounts[to];
        synchronized (source) {
            synchronized (target) {
                return move(source, target, amount);
            }
        }
    }
```

The fix breaks the circle: always lock the account with the smaller id first. Every thread then takes locks in the same global order, so no cycle can form. The alternatives each cost something:

| Fix | Pros | Cons |
| --- | --- | --- |
| A global lock order (the lab's) | No deadlock, and transfers between other accounts still run in parallel | Every lock needs an order; one call that skips it brings the deadlock back |
| `tryLock` with a timeout, then back off and retry | Works without an order | Two threads can keep backing off in step (livelock); needs random delays |
| One lock for the whole bank | Can't deadlock | No parallelism at all |

A database finds deadlocks for you: Chapter 21's Postgres aborts one transaction with error 40P01. The JVM doesn't. Deadlocked threads stay stuck until the process dies. You can find them, though: `jstack <pid>` prints "Found one Java-level deadlock", and `ThreadMXBean.findDeadlockedThreads()` returns their ids, which is how the lab's test detects one.

### Virtual threads

A **platform thread** is an operating-system thread, and a blocking call such as a sleep, a socket read or a lock wait holds it idle. Java 21's **virtual threads** (JEP 444) are scheduled by the JVM instead. A virtual thread runs on a **carrier**, a platform thread from a small pool sized to the cores, and when it blocks, it unmounts and frees the carrier for another. A million virtual threads can wait at once.

The lab's `virtual` experiment runs 10,000 tasks that each block for 100 ms:

| Threads | Tasks | Each blocks for | Wall time |
| --- | --- | --- | --- |
| 200 platform threads | 10,000 | 100 ms | 5.03 to 5.06 s |
| A virtual thread per task | 10,000 | 100 ms | 0.12 to 0.21 s |

Measured in the sandbox, Java 21.0.13.1 on 4 cores, three runs. The pool takes 10,000 × 100 ms / 200 = 5 s, as expected. The virtual threads all wait at once.

Virtual threads help only with waiting. A task that computes for 100 ms gets nothing from them, because the cores are the limit. Don't pool them: they're cheap to create, so make one per task, and limit concurrency with a `Semaphore` where a downstream service needs it.

On Java 21, a virtual thread that blocks inside `synchronized` **pins** its carrier: it can't unmount, so the carrier is stuck too. The `pinning` experiment shows it, with 200 virtual threads that each sleep 50 ms while holding a lock:

| Lock held while sleeping | Virtual threads | Each sleeps for | Wall time |
| --- | --- | --- | --- |
| `synchronized` | 200 | 50 ms | 2.52 s |
| `ReentrantLock` | 200 | 50 ms | 0.05 to 0.06 s |

With `synchronized`, only 4 carriers run, so it takes 200 × 50 ms / 4 = 2.5 s. Your M1 has 8 cores, so expect about half that. Run it with `-Djdk.tracePinnedThreads=short`, and Java 21 prints a pinned thread's stack, with the line that held the monitor (`reason:MONITOR`), once for each place that pins, not once per thread. Java Flight Recorder records the same as `jdk.VirtualThreadPinned` events.

Java 24 removed this pinning (JEP 491): a virtual thread blocked in `synchronized`, or in `Object.wait()`, now unmounts. The same experiment on Java 25 took 0.05 to 0.07 s for both locks. Pinning still happens in a few places, such as native code that calls back into Java and blocks, or class initialization. The book stays on Java 21, a long-term-support release, and the one it installs, so prefer `ReentrantLock` around blocking calls in code that virtual threads run.

## Week 2: the memory model

### Why writes arrive out of order

You'd expect a write in one thread to be visible to another thread right after. It isn't, for two reasons.

**The compiler.** The JIT compiler may reorder memory accesses, keep a value in a register, or read a field once instead of every time, as long as one thread alone can't tell the difference. The lab's `hoist` experiment spins until a flag is set:

```java
while (!plainStop) {
    spins++;
}
```

Main sets the flag after half a second. With a plain `boolean`, the loop never stopped in any run, on an x86 machine: the JIT read the flag once, before the loop. Declared `volatile`, it stopped every time.

**The processor.** Each core has a store buffer: its writes wait there before they reach the cache that other cores read. Cores also run instructions out of order and read ahead. So the order another core sees your writes in can differ from the order you wrote them.

### x86 and ARM

Processors differ in how much reordering they let other cores see, and this is where your Mac matters. A reordering is named by the two accesses, in program order, that can appear swapped:

| Reordering | Example | x86 | ARMv8 (your M1) |
| --- | --- | --- | --- |
| Store, then store | Write the message, then the "ready" flag | Never | Allowed |
| Load, then load | Read the flag, then the message | Never | Allowed |
| Load, then store | Read a slot, then mark it free | Never | Allowed |
| Store, then load | Write my flag, then read yours | Allowed (the store buffer) | Allowed |

These are for different memory locations with no barrier or dependency between them. x86 keeps almost everything in order, a model called total store order. ARM allows all four unless the code asks for order. So code with a missing barrier can pass every test on an x86 laptop and fail on an M1 or an ARM server. An emulator doesn't help: it runs ARM instructions on the x86 host's memory system, which never shows the three reorderings ARM adds.

The first two rows are two ways to one bug. A writer stores a message, then sets a flag; a reader sees the flag, then reads the message, and finds the old value. On **ARM**, turn on **The writer asks for order** and **The reader asks for order**, one at a time, and see whether each side's own two lines still cross: that crossing is a swap. A writer's line that crosses a reader's only shows how the two threads mixed. Then try **x86**. The next two sections say how Java code asks.

![On ARM, a flag can be seen before its message, unless both sides ask for order](../images/ch58-ask-for-order.png)

*[Click here to play with this interaction](../assets/ch58-ask-for-order/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#8cf6ec59-6ecc).*

### Happens-before

Java's answer is the **Java memory model**, section 17.4 of the Java Language Specification. It doesn't talk about caches or processors. It defines a relation, **happens-before**: if one action happens-before another, the second sees the effects of the first. These create it:

- **Program order:** each action in a thread happens-before the thread's later actions.
- **Locks:** unlocking a monitor or a `Lock` happens-before every later lock of the same one.
- **`volatile`:** a write to a volatile field happens-before every later read of it (all volatile accesses fall in one order), so every read that sees the value.
- **Threads:** `Thread.start()` happens-before the started thread's first action, and a thread's last action happens-before another thread's return from `join()`.
- **Interrupts:** interrupting a thread happens-before any point where a thread learns it was interrupted (an `InterruptedException`, `isInterrupted`, `interrupted`).
- **The JDK's concurrent classes**, which say so in their documentation. `ExecutorService`'s says that submitting a task happens-before the task runs, which happens-before `Future.get()` returns.

Happens-before is transitive, which is what makes it useful. A producer writes a message with plain writes, then writes a volatile flag. A consumer reads the flag and sees it set, then reads the message. Program order, then the volatile write and read, then program order again: the message writes happen-before the message reads.

The picture draws that chain. Switch to **The flag is plain**: two of the arrows go, and nothing orders the message's write and its read any more. That is a data race, which the next paragraph defines.

![One volatile flag also carries the message written before it](../images/ch58-volatile-flag.png)

*[Click here to play with this interaction](../assets/ch58-volatile-flag/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#8cf6ec59-6ecc).*

Two accesses to the same variable, at least one a write, with no happens-before between them, are a **data race**. A program with a data race gets few guarantees. A read may see a stale value; a `long` or `double` that isn't volatile may come half from one write and half from another; and a reference may point to an object whose fields don't look set yet. Data spread over several fields, such as a message in the ring, can mix writes. You can't count on seeing a race happen, but you can detect one. The lab's `RaceCheckTest` rewrites the classes so that every field access, array element, lock, volatile access, call on a `java.util` collection and thread start is recorded. It keeps the happens-before relation with vector clocks, as race detectors such as VMLens do: each thread counts its synchronization steps, and knows how far it has seen into every other thread's. A field one thread wrote and another read with nothing ordering them fails the test, even when this machine showed the new value.

**Safe publication** is how you hand a new object to other threads so they see it fully built: store it in a volatile field, in a field guarded by a lock, in a static initializer, or in a concurrent collection. `final` fields have a guarantee of their own: once the constructor ends, any thread that sees the object sees its final fields as the constructor set them, as long as the constructor didn't let `this` escape. That's why immutable objects with final fields can be shared without locks.

### VarHandle's access modes

`volatile` is all or nothing for a field. Java 9 added `VarHandle`, which lets each access choose how much ordering it needs. From weakest to strongest:

| Mode | Methods | What it guarantees | Use it for |
| --- | --- | --- | --- |
| Plain | `get`, `set` | Nothing for other threads: an ordinary field access | Data only one thread touches, or that something else orders |
| Opaque | `getOpaque`, `setOpaque` | The access really happens, in order for that one variable, and is eventually seen; no ordering of other variables | A stop flag or a progress counter read approximately |
| Acquire and release | `getAcquire`, `setRelease` | Everything before a release store is seen by a thread whose acquire load sees the value | Handing data from one thread to another: the ring buffer |
| Volatile | `getVolatile`, `setVolatile` | Acquire and release, plus one total order of all volatile accesses | When two threads each write a flag and then read the other's |

The `hoist` loop needs only opaque: it doesn't care about other variables, only that the flag is read each time. A separate run with `getOpaque` stopped every time. The ring buffer below needs release and acquire, because the index it publishes must carry the message written before it. In the ARM picture above, the writer asks for order with a release store, and the reader with an acquire load.

Volatile adds one thing over acquire and release: a store, then a load of another variable, stays in order. That's the fourth row of the x86 and ARM table, the one even x86 reorders. You need it when two threads each set their own flag and then check the other's, as in a lock built from two flags. With release and acquire, both threads can read the other's flag as still unset.

ARM has an instruction for each half of acquire and release: a store-release, `STLR`, and a load-acquire, `LDAR`. The litmus tests in Step 6 use them.

### Memory shared between processes

Two processes don't share memory by default: each has its own address space. They can map the same file with `mmap`, which in Java is `FileChannel.map` in `READ_WRITE` mode. Both processes' page tables then point at the same pages of the operating system's page cache, so a store by one is a store to the RAM the other reads.

That's the fastest way for two processes on one machine to talk: no system call per message, no copy through the kernel. Trading systems and logging libraries use it.

Node has the same thing between threads. A `SharedArrayBuffer` handed to a worker with `postMessage` is one block of memory both threads see, where every other value is copied. Plain reads and writes of a typed array over it aren't ordered between threads. `Atomics.load` and `Atomics.store` are, and they're sequentially consistent, as a Java `volatile` is. `Atomics.wait` blocks a thread until another calls `Atomics.notify` on the same element, the pair a condition gives Java; a browser's main thread may not call `wait`. Node itself has no call that maps a file into memory, so between processes it has nothing like this built in.

Three things change when the other side is a process, not a thread.

- **Ordering is still the processor's.** The two processes run on different cores, so the same reorderings apply, and the same acquire and release fix them. The Java memory model only speaks of threads in one program, so across processes you rely on the JIT emitting the same ordering for these access modes. The barrier check and runs on real ARM check that; the two-process test checks the protocol end to end.
- **No objects.** Only bytes are shared, so the layout is a format you design, with fixed offsets.
- **A crash is different.** If one process dies, its writes are already in the page cache, and the other process keeps reading them. Only a crash of the whole machine loses what hasn't reached disk: `MappedByteBuffer.force()` writes it, the way Chapter 16's log called fsync.

### A ring buffer for one producer and one consumer

A **ring buffer** is an array used in a circle, with two counters: **tail**, how many messages the producer has added, and **head**, how many the consumer has taken. Slot `tail % capacity` is the next to fill. With a capacity that's a power of two, `tail & (capacity - 1)` computes the same thing without a division. The ring is empty when head equals tail and full when tail minus head equals the capacity. The counters are 64-bit numbers that only grow; they'd take centuries to overflow.

Press **Offer**, which adds a message, until the ring refuses one. Then press **Poll**, which takes the oldest, until the ring is empty. Both times the two pointers meet at one slot, and only the counters tell full from empty.

![The counters only grow; the slots are used again and again](../images/ch58-ring-slots.png)

*[Click here to play with this interaction](../assets/ch58-ring-slots/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#8cf6ec59-6ecc).*

With one producer and one consumer, it needs no lock and no compare-and-set. Each counter has exactly one writer: only the producer writes tail, only the consumer writes head. Each side reads its own counter plainly and the other's with an acquire load, and publishes its own with a release store.

![Each side publishes its own index with a release store; the other reads it with an acquire load](../images/ch58-ring.png)

The release and acquire pairs guard against two different bugs, and the lab tests each one.

1. **Message passing.** The producer writes a message into a slot, then publishes the new tail. If the consumer could see the new tail before the message's bytes, it would read an old or half-written message. The producer's release store of tail and the consumer's acquire load of it forbid that.
2. **Slot reuse.** The consumer reads a slot, then publishes the new head, which tells the producer the slot is free. If the producer could see that head before the consumer finished reading, it would overwrite a message still being read. The consumer's release store of head and the producer's acquire load of it forbid that.

The layout puts head and tail 128 bytes apart. Cores move memory in cache lines, and if head and tail shared a line, every write by one side would take the line from the other side's core, slowing both. That's **false sharing**. Apple's M-series chips report 128-byte lines (`sysctl hw.cachelinesize`); most x86 chips use 64.

```java
/**
 * A ring buffer for one producer and one consumer, which may be two different processes: its
 * memory is a file both map. Messages are byte arrays of at most {@code slotSize - 4} bytes.
 *
 * <p>The layout, in little-endian bytes:
 * <pre>
 *   0    magic, a long: "SPSCRNG1"
 *   8    capacity, an int: how many slots (a power of two)
 *   12   slotSize, an int: bytes per slot (a multiple of 8, at least 16)
 *   128  head, a long: how many messages the consumer has taken (only the consumer writes it)
 *   256  tail, a long: how many messages the producer has added (only the producer writes it)
 *   384  the slots: slot i holds a message's length (an int), then its bytes
 * </pre>
 * Head and tail sit 128 bytes apart, so each has a cache line of its own, even on an M1, whose
 * lines are 128 bytes: two cores writing the same line would slow each other (false sharing).
 *
 * <p>The protocol: the producer writes a message into slot {@code tail % capacity}, then
 * publishes {@code tail + 1} with a release store; the consumer reads tail with an acquire load,
 * then reads the message. The consumer publishes {@code head + 1} with a release store after it
 * has read the slot; the producer reads head with an acquire load before it reuses a slot.
 * Release and acquire make each side's writes before the store visible to the other side after
 * its load: without them, an ARM processor may let the consumer see the new tail before the
 * message, or let the producer overwrite a slot the consumer is still reading.
 */
```

`LONGS` reads and writes a `long` at a byte offset of the mapped buffer, with any access mode: `LONGS.setRelease(buffer, TAIL, tail + 1)` publishes the tail. `volatile` everywhere would also be correct, only stronger than needed.

### Testing what x86 hides

A barrier bug is the hardest kind to catch: the tests pass on your machine, and the code fails somewhere else, rarely. The lab checks the ring buffer five ways, because each sees something the others miss. To measure them, the reference's six barrier mutants each drop one acquire or release, to plain or opaque, and 13 subtler ones put an acquire on the wrong index, a fence in the wrong place, or a release before the slot's bytes.

| Check | What it does | Barrier mutants caught | Cost |
| --- | --- | --- | --- |
| Two threads, then two processes | A million messages between two threads, then 200,000 each way between two processes, each one checked | 0 of 6 on x86 | Seconds |
| jcstress (`StressTest`) | The JDK team's harness: runs two tiny actors millions of times and counts each outcome | 0 of 6 on x86; 2 of 6 on GitHub's ARM runner, in quick mode | About 35 s in quick mode |
| The barrier check (`BarrierCheckTest`) | Records every access `offer` and `poll` make, through a rewritten copy of the compiled class, and checks each acquire's and release's index and place, and that neither index is written before its slot is done | All 19, on any machine | Milliseconds |
| herd7 litmus tests | Checks the protocol, as four ARM instructions, against ARM's formal memory model | Proves plain accesses wrong and release and acquire right | Seconds, outside Maven |
| Real ARM | Your Mac, or GitHub's ARM runner through `tools/arm-test.sh` | The truth, but only when a reordering happens | Minutes per run |

On the ARM runner, with the barrier check left out, jcstress failed for only the two mutants that weakened the producer's release of tail. It missed both mutants of the consumer's acquire of tail, the one of its release of head, and the one of the producer's acquire of head. The producer's acquire is a special case. `offer` writes the slot only after a branch on the head it read, and ARM keeps a load in order before a store that depends on it through a branch, a control dependency. So no ARM run can catch that mutant: herd7's `LB+rel+ctrl` says `Never`. Only the Java memory model, which lets the JIT reorder, requires that acquire. The other reorderings are allowed on ARM, but may still be rare on a given chip. Of all 19 barrier mutants, the subtler ones included, jcstress and the two-thread test together caught 7 there. That's why the barrier check exists. It sees which index each acquire and release is on and where each sits around the slot's bytes, on the paths its offers and polls take; it can't see an access it doesn't record, such as one through `Unsafe`. Together with a careful read of your code against the protocol, the barrier check and the herd7 proof cover most of what the stress tests can't.

jcstress's tests are short. This one checks message passing: if the consumer sees the tail, it must see the whole message.

```java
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
```

**herd7** belongs to herdtools7, from the researchers who formalized ARM's and x86's memory models. A litmus test is a few instructions per thread and a question: can this outcome happen? Here, the producer stores the message, then the tail with `STLR`; the consumer loads the tail with `LDAR`, then the message. Can the consumer see the tail as 1 and the message as 0?

```
AArch64 MP+rel+acq
"The ring's publish as the lab writes it: a release store of the tail (STLR), an acquire load of it (LDAR)."
{
uint64_t message; uint64_t tail;
0:X1=message; 0:X3=tail;
1:X1=message; 1:X3=tail;
}
 P0           | P1           ;
 MOV X0,#42   | LDAR X2,[X3] ;
 STR X0,[X1]  | LDR X4,[X1]  ;
 MOV X2,#1    |              ;
 STLR X2,[X3] |              ;
exists (1:X2=1 /\ 1:X4=0)
```

herd7 answers `Never` for this test, and `Sometimes` for the same code with plain `STR` and `LDR`. The lab's `litmus/` folder also has the slot-reuse test, `LB` (load buffering). On x86, with plain moves, both `MP` and `LB` are `Never`, which is why x86 can't find these bugs.

**Fray**, from Carnegie Mellon, tests lock-based code a different way: it controls the thread scheduler, runs a test under hundreds of different orders of the threads' steps, and reports the failing order. It runs in the lab's `fray` profile, on its own JDK 25. Fray found the one-condition queue's lost wakeup as a deadlock within about 100 schedules, and the pool's shutdown race within 540, a race the ordinary tests never caught. Fray reorders whole steps of threads, not memory accesses within a thread, so it can't see what ARM reorders. It fits week 1's code; jcstress and herd7 fit week 2's.

### What Java 22 to 25 changed for concurrency

The book stays on Java 21. These newer features are worth knowing when you meet a newer codebase:

| Version | Feature | What it changes |
| --- | --- | --- |
| 22 | Foreign Function and Memory API (JEP 454) | `FileChannel.map` can return a `MemorySegment`, which can be larger than a `MappedByteBuffer`'s 2 GB and is unmapped when its `Arena` closes, not whenever the garbage collector gets to it |
| 24 | Virtual threads without pinning (JEP 491) | `synchronized` no longer pins a virtual thread's carrier, and `-Djdk.tracePinnedThreads` no longer does anything |
| 24 | Warnings for `sun.misc.Unsafe` memory access (JEP 498) | Code that used `Unsafe` for ordered access, as older libraries did, should move to `VarHandle` |
| 25 | Scoped values (JEP 506) | An immutable value visible for the length of one call and the calls it makes: a cheaper, safer `ThreadLocal` for request context |
| 25 | Structured concurrency, fifth preview (JEP 505) | Subtasks forked inside a scope end with it: one fails, the others are canceled. Still a preview, so not for production yet |

## What the lab builds

Week 1 builds `BoundedQueue`, `WorkerPool` on top of it, and a deadlock-free `Bank.transfer`, then runs the virtual-thread experiments. Week 2 builds `SpscRing`'s `offer` and `poll`, which a second JVM uses through a file, and runs the checks that x86 can't do. Chapter 60's movie booking has concurrent buyers, and Chapter 61's logger hands lines to a writer thread through a queue like week 1's: both build on what you write here, in labs of their own.

## Read alongside

**Core, week 1:**

- **AlgoMaster** Concurrency Interview: [Creating Threads](https://algomaster.io/learn/concurrency-interview/java-creating-threads), [Race Conditions and Critical Sections](https://algomaster.io/learn/concurrency-interview/race-conditions-and-critical-sections), [Synchronized vs ReentrantLock](https://algomaster.io/learn/concurrency-interview/java-synchronized-vs-reentrantlock), [Condition Variables](https://algomaster.io/learn/concurrency-interview/condition-variables), [Lost Signal / Wakeup](https://algomaster.io/learn/concurrency-interview/lost-signal), [Spurious Wakeup](https://algomaster.io/learn/concurrency-interview/spurious-wakeups), [Producer-Consumer Pattern](https://algomaster.io/learn/concurrency-interview/producer-consumer-pattern), [Thread Pool Pattern](https://algomaster.io/learn/concurrency-interview/thread-pool-pattern), [Deadlock](https://algomaster.io/learn/concurrency-interview/deadlock) and [Virtual Threads](https://algomaster.io/learn/concurrency-interview/java-virtual-threads). Low Level Design: [How to Handle Concurrency in LLD Interviews](https://algomaster.io/learn/low-level-design/handling-concurrency).
- **Free:** Oracle's Java tutorial [Lesson: Concurrency](https://docs.oracle.com/javase/tutorial/essential/concurrency/), and Oracle's Java 21 guide to [Virtual Threads](https://docs.oracle.com/en/java/javase/21/core/virtual-threads.html).

**Core, week 2:**

- **AlgoMaster** Concurrency Interview: [Java Memory Model](https://algomaster.io/learn/concurrency-interview/java-memory-model) and [Compare-And-Swap (CAS)](https://algomaster.io/learn/concurrency-interview/compare-and-swap). Operating Systems: [Shared Memory](https://algomaster.io/learn/operating-systems/shared-memory), [mmap and Memory-Mapped Files](https://algomaster.io/learn/operating-systems/mmap-and-memory-mapped-files) and [Memory Ordering, Barriers, and False Sharing](https://algomaster.io/learn/operating-systems/memory-ordering-and-false-sharing).
- **Free:** the Java Language Specification's [chapter 17, Threads and Locks](https://docs.oracle.com/javase/specs/jls/se21/html/jls-17.html), section 17.4, the memory model: read 17.4.4 and 17.4.5 on happens-before closely. Doug Lea's [Using JDK 9 Memory Order Modes](https://gee.cs.oswego.edu/dl/html/j9mm.html), the clearest account of plain, opaque, release and acquire, and volatile, by the author of `java.util.concurrent`.

**Go deeper:**

- **AlgoMaster** Concurrency Interview: [java.util.concurrent Package Tour](https://algomaster.io/learn/concurrency-interview/java-util-concurrent-package-tour), [Bounded Buffer](https://algomaster.io/learn/concurrency-interview/bounded-buffer), [Design Thread-Safe Blocking Queue](https://algomaster.io/learn/concurrency-interview/design-thread-safe-blocking-queue) and [Design Lock-Free Queue](https://algomaster.io/learn/concurrency-interview/design-lock-free-queue). Low Level Design: [Thread Pool Pattern](https://algomaster.io/learn/low-level-design/thread-pool) and [Producer-Consumer Pattern](https://algomaster.io/learn/low-level-design/producer-consumer).
- **Free:** Aleksey Shipilev's [Java Memory Model Pragmatics](https://shipilev.net/blog/2014/jmm-pragmatics/), a long transcript that explains why the model is built as it is. The [jcstress samples](https://github.com/openjdk/jcstress/tree/master/jcstress-samples), grouped as api, jmm, primitives and problems: the jmm group demonstrates each rule above. Arm's [Learn the architecture: Memory Systems, Ordering, and Barriers](https://support.arm.com/documentation/102336/0100/Memory-ordering). herdtools7's [herd7 manual](https://diy.inria.fr/doc/herd.html) and its [repository](https://github.com/herd/herdtools7), and Cambridge's [Relaxed-Memory Concurrency](https://www.cl.cam.ac.uk/~pes20/weakmemory/) page, the research behind the models.
- **Free, newer Java:** [JEP 444: Virtual Threads](https://openjdk.org/jeps/444), [JEP 491: Synchronize Virtual Threads without Pinning](https://openjdk.org/jeps/491), [JEP 454: Foreign Function & Memory API](https://openjdk.org/jeps/454), [JEP 506: Scoped Values](https://openjdk.org/jeps/506) and [JEP 505: Structured Concurrency (Fifth Preview)](https://openjdk.org/jeps/505).
- **Free tools:** [Fray](https://github.com/cmu-pasta/fray), which the lab's profile runs; [Lincheck](https://github.com/JetBrains/lincheck), from JetBrains, which checks that a concurrent data structure behaves like a sequential one, by stress testing or by model checking; and [VMLens](https://vmlens.com/), which runs a test under every interleaving and fails it on a data race.
- **Paid books:** Goetz and others, *Java Concurrency in Practice* (2006): old, but still the best book on threads, locks, pools and the memory model (its chapter 16). Herlihy, Shavit, Luchangco and Spear, *The Art of Multiprocessor Programming*, second edition (2020), for lock-free structures.

## Lab

This lab stands alone. From the repo root:

```bash
cd labs/ch58-concurrency
mvn test
```

40 of the 41 tests fail. The one that passes, `naiveTransfersInOppositeDirectionsDeadlock`, runs the complete `transferNaive` from two threads and checks that they deadlock. The first run downloads JUnit, jcstress and ASM. Every test has a time limit and runs in a thread of its own, so a hang fails with a message instead of stopping the build. `StressTest` runs jcstress in a JVM of its own, which takes about half a minute once your ring works. The folder holds the classes you fill in (`BoundedQueue`, `WorkerPool`, `Bank.transfer`, and `SpscRing`'s `offer` and `poll`), complete code (`Experiments`, `RingMain`, the rest of `SpscRing` and `Bank`), the tests, the jcstress tests in `src/test/java/concurrency/stress/`, the Fray tests in `src/fray/java/`, and the litmus tests in `litmus/`.

Every test that starts a thread or a process has a timeout, so a deadlock in your code fails with a message instead of hanging.

### Step 1: the bounded queue

Write `BoundedQueue`: fields for the items, a lock and two conditions, then `put`, `offer`, `take`, `poll` and `size`.

```java
/**
 * A first-in, first-out queue with a fixed capacity, safe for any number of threads: the
 * producer-consumer queue. {@code put} waits while the queue is full and {@code take} while it's
 * empty; {@code offer} and {@code poll} wait at most a timeout, and give up only if the queue stayed
 * full or empty all that time. Elements can't be null. A thread interrupted while it waits gets an
 * {@link InterruptedException}, and the queue is left as it was.
 */
public final class BoundedQueue<T> {
```

Keep the items in an array used as a circle, with the index of the oldest item and a count. Signal `notEmpty` after you add an item and `notFull` after you remove one. For the timed methods, turn the timeout into nanoseconds with `TimeUnit.NANOSECONDS.convert(timeout)`, which stops at the largest long where `toNanos()` throws. Keep what `awaitNanos` returns. Each time you wake, check the queue first, and return `false` or `null` only if it's still full or empty and no time is left: a waiter woken just as its time runs out may find the room or the item it waited for. Set a slot to null when you take its item, so the queue doesn't keep it alive. Read `count` under the lock in `size` too: a read without it can stay stale forever, as week 2 explains. `SpuriousWakeupTest` makes every wait wake early, at least every 10 ms, as Java allows, so a wait in an `if`, or a timed wait that starts its timeout over, fails every run. It also makes a woken waiter resume only at its deadline, so a timed wait that gives up without looking at the queue fails too. Now 13 of 41 pass: the nine queue tests, including 6 producers and 6 consumers moving 120,000 items through a queue of 4, the two early-wakeup tests, the queue's race check, and the deadlock demonstration.

### Step 2: the thread pool

Write `WorkerPool`, using your queue:

```java
/**
 * A fixed set of worker threads taking tasks from a {@link BoundedQueue}: a thread pool, as
 * {@code java.util.concurrent.ThreadPoolExecutor} is one, built small enough to read.
 * <ul>
 *   <li>{@code submit} queues a task and returns its {@link Future}. A task that throws doesn't
 *       kill its worker: the exception is in the future.</li>
 *   <li>When the queue is full, the policy decides: {@code ABORT} throws
 *       {@link RejectedExecutionException}, {@code CALLER_RUNS} runs the task in the submitting
 *       thread, {@code DISCARD} drops it and returns a canceled future.</li>
 *   <li>{@code shutdown} refuses new tasks with {@link RejectedExecutionException}, whatever the
 *       policy, and lets the queued ones finish; {@code shutdownNow} also returns every queued
 *       task, none of which will start, and interrupts the running ones.</li>
 * </ul>
 * Workers are named {@code worker-1}, {@code worker-2} and so on.
 */
public final class WorkerPool {

    /** What {@code submit} does when the queue is full. */
    public enum Rejection { ABORT, CALLER_RUNS, DISCARD }
```

Name the workers `worker-1` and so on. In `submit`, check the shutdown flag and add the task in one critical section, with the same lock `shutdown` takes; apply the rejection policy outside it, so a caller that runs a task doesn't hold the pool's lock. Once the pool is shut down, `submit` refuses every task, whatever the policy. In `shutdownNow`, take the queued tasks out before you interrupt the workers: an interrupt frees a worker, which would otherwise start one of them. Have each worker `poll` the queue with a 20 ms timeout, so an idle worker notices a shutdown. A worker exits when the pool is stopped, or when a poll finds nothing and the pool is shut down with its queue empty; a stray interrupt doesn't end it. `isTerminated` is true only once every worker has exited, and if `submit` catches an `InterruptedException`, it sets the flag again. A field one thread writes and another reads without the pool's lock, such as a flag, must be `volatile`, or `RaceCheckTest` fails; week 2 explains how it knows. 26 of 41 pass.

### Step 3: a transfer that can't deadlock

Write `Bank.transfer`: lock both accounts in id order, then move the money if the source has enough. A transfer from an account to itself changes nothing, and `balance` reads under the account's lock. 32 of 41 pass. One test runs 8 threads of 100,000 random transfers among 10 accounts and checks that the total is the same at the end; another reads `total()` while transfers run, and a third races withdrawals from one account, which must never go below zero.

### Step 4: virtual threads

Run the experiments, two or three times each, and write down your numbers:

```bash
mvn -q compile exec:java -Dexec.args=virtual
mvn -q compile exec:java -Dexec.args=pinning
```

Check that the pinned time is about 200 × 50 ms divided by your core count. If `synchronized` is as fast as `ReentrantLock`, Maven is running on Java 24 or later, where `synchronized` no longer pins a virtual thread: check `mvn -v`, and point `JAVA_HOME` at Java 21, as Start here's note says. Then run it once more with Java 21's pinning trace, and find the line it names:

```bash
java -Djdk.tracePinnedThreads=short -cp target/classes concurrency.Experiments pinning
```

Nothing to code in this step; it's still 32 of 41.

### Step 5: the ring buffer

First run `mvn -q compile exec:java -Dexec.args=hoist`, the stop-flag loop from the lesson, and see the plain flag's loop still spinning. Then write `SpscRing.offer` and `poll`. Read the class's comment first: it gives the layout and the protocol.

- `offer`: refuse a message longer than `maxMessage()`. Read your own tail plainly and the consumer's head with `getAcquire`. If the ring is full, return false. Otherwise write the length and the bytes into the slot, then publish `tail + 1` with `setRelease`.
- `poll`: read your own head plainly and the producer's tail with `getAcquire`. If they're equal, return null. Otherwise read the length and the bytes, then publish `head + 1` with `setRelease`.

All 41 pass. `TwoProcessTest` starts a second JVM from the test's own classpath, sends 200,000 messages each way through a file in a temporary folder, and checks every byte, and that no message is left over.

### Step 6: prove the ordering

The suite passes. On an x86 machine, only the barrier check would have noticed a missing barrier, so check the ordering in more ways. Do these on your Mac:

1. Do Break it 3 and 4, and read the barrier check's and Fray's messages.
2. Run `mvn test -Djcstress.mode=default`, about 5 minutes in the sandbox, and read `target/jcstress-results/index.html`; jcstress's own output is in `target/jcstress-output.txt`. Its `tough` mode ran for over an hour in the sandbox, so `StressTest` stops jcstress after 20 minutes unless you pass, say, `-Djcstress.minutes=180`: save it for an evening with the Mac plugged in.
3. Run `mvn test -Pfray`. Its first run downloads Fray's JDK 25 into `target/fray`: in the sandbox, 220 MB, 800 MB once unpacked, and again after `mvn clean`. Fray ships an agent for macOS on ARM, but the profile hasn't run on a Mac yet. If it fails there, run it in a Linux container, since Fray's checks don't depend on the processor, and record what happened.
4. Install herdtools7 (`brew install opam`, `opam init`, then `opam install herdtools7`) then open a new terminal so `herd7` is on your PATH, and run it on each file in `litmus/`. The install compiles OCaml and herdtools7, so it takes several minutes. Its `README.md` says what each should answer.
5. From the lab's folder, run `REPEAT=5 ../../tools/arm-test.sh`. On your M1 it runs the suite five times on ARM.

Record each result in your write-up.

## Break it

Do each on a copy, or revert after.

1. **Waiting wrong, two ways.** First, in `take`, wait with `if (count == 0)`. A consumer wakes to an empty queue and takes from it anyway, so the count goes below zero, and `manyProducersAndConsumersLoseAndRepeatNothing` fails in one of two ways. Usually a thread is left stuck, such as `consumer-2 is still WAITING after 20 s: a lost wakeup leaves threads waiting with work to do`; in about one run in three a producer crashes first, with `errors: [java.lang.ArrayIndexOutOfBoundsException: Index -3 out of bounds for length 4, ...]`. `SpuriousWakeupTest` fails every run: `take returned null from an empty queue after an early wakeup: wait in a while loop, and check the queue again each time you wake`. Under `mvn test -Pfray`, both queue tests fail, `twoConsumersOneProducer` in its first few schedules: `Cannot invoke "java.lang.Integer.intValue()" because the return value of "concurrency.BoundedQueue.take()" is null`.

   Then put `while` back, and make `notEmpty` the same object as `notFull`. The same load test fails with `producer-0 is still WAITING after 20 s: a lost wakeup leaves threads waiting with work to do`: a signal meant for a consumer woke a producer. Fray reports it as `org.pastalab.fray.runtime.DeadlockException` in `twoProducersTwoConsumers`.
2. **Lock in the order given.** In `transfer`, lock the source first, as `transferNaive` does. `transfersNeverDeadlockAndConserveMoney` and `totalNeverSeesATransferHalfDone` each fail after 30 s with `transfers still running after 30 s; deadlocked threads:` and a list naming each stuck thread, the lock it waits for (an `Account`, shown with its identity hash, not its id), and the thread that holds it.
3. **A plain release.** In `offer`, publish the tail with `LONGS.set` instead of `setRelease`. On x86, only the barrier check fails: `offer publishes tail with set, not a release after the slot's bytes. offer's accesses: [R get @256, R getAcquire @128, W data @384, W data @388, W set @256]`. On your M1, `StressTest` may fail too, with `jcstress (quick mode) saw an outcome it forbids`: on GitHub's ARM runner, it caught this one.
4. **A worker that exits too early.** In your worker loop, exit as soon as the pool is shut down and a poll finds nothing, without checking the queue again. Plain `mvn test` passes. `mvn test -Pfray` fails two of the pool's Fray tests: `the pool terminated with a queued task that never ran`, and `the pool accepted a task, then terminated without running it`.

## Check

**1. Why must `take` wait in a `while` loop, and what goes wrong with an `if`?**

<details><summary>Answer</summary>

A woken thread isn't promised that the queue has an item. Another consumer may have taken it between the signal and the wakeup, and the JVM allows spurious wakeups with no signal at all. The `while` checks again and waits again. With an `if`, the thread removes an item that isn't there: it returns null from an emptied slot, and the count goes below zero, which later leaves other threads waiting forever or sends a producer's index out of the array.

</details>

**2. The pool's `submit` checks the shutdown flag and adds the task under one lock. What breaks if it checks the flag first and adds the task after?**

<details><summary>Answer</summary>

Between the check and the add, `shutdown()` can run, and a worker can then find the queue empty, see the flag, and exit. The task is added after the last worker left: accepted, never run, and `awaitTermination` says the pool is done. Under one lock, either `shutdown` comes first and the task is refused, or the task is in the queue before the flag is set, and the workers don't exit while it's there.

</details>

**3. Why can't transfers that lock the smaller account id first deadlock, and why does `total()` take every lock in the same order?**

<details><summary>Answer</summary>

A deadlock needs a cycle: thread A holds lock 1 and waits for 2 while B holds 2 and waits for 1. If every thread takes locks in increasing id order, a thread holding lock 2 never waits for lock 1, so no cycle can form. `total()` holds every account's lock at once, so it can't see a transfer half done; taking them in the same id order means it can't deadlock with a transfer either.

</details>

**4. The ring uses release and acquire. When would you need volatile accesses, and what does x86 have to do with it?**

<details><summary>Answer</summary>

Volatile adds a total order of all volatile accesses, which keeps a store followed by a load of a different variable in order. You need that when two threads each write their own flag and then read the other's, as in a lock made of two flags: with release and acquire, both can read the other's flag as unset and enter together. That store-then-load reordering is the one x86 allows too, through its store buffer, so this bug shows up even on x86. The ring has one writer per index and never needs it.

</details>

**5. Your ring passes every test on an x86 laptop. What could still be wrong on your M1, and which checks would find it?**

<details><summary>Answer</summary>

Little that the barrier check would miss, because it doesn't depend on the processor: it saw each acquire and release on the paths its offers and polls took, on the right index and in the right place, with neither index written before the slot was done. What it can't see is an access it doesn't record, such as one through `Unsafe`, or a path those few calls didn't take. On x86, which keeps stores in order and loads in order, such a mistake usually behaves as if it were right; only the JIT's own reordering, which jcstress looks for, could show it there. On ARM the consumer could read a new tail before the message's bytes, or the producer could overwrite a slot still being read. Find it by reading your code against the protocol the litmus tests state, then by running jcstress and the suite on the Mac. Even real ARM may not show a rare reordering: GitHub's runner caught 2 of 6 barrier mutants, and a missing acquire in `offer` can't fail on ARM at all, because of the control dependency.

</details>

## Hard problems

**1. A lock-free queue for many producers.** Write a bounded queue that several producers and several consumers use without locks. Use per-slot sequence numbers, as Dmitry Vyukov's bounded queue does: each slot holds a sequence number that tells a producer or consumer whether the slot is ready for it, and each side claims a position with compare-and-set on its counter. Explain why a plain compare-and-set on one shared index isn't enough, and what the ABA problem is.

- Done when: 4 producers and 4 consumers move a million items with nothing lost or repeated, 50 runs in a row; a jcstress test with two producers and a consumer has no forbidden outcome on your Mac; and you can explain each `VarHandle` mode you used.
- Interview practice: AlgoMaster's [Design Lock-Free Queue](https://algomaster.io/learn/concurrency-interview/design-lock-free-queue) and [Lock-Free Programming - Exercises](https://algomaster.io/learn/concurrency-interview/lock-free-exercises).

<details><summary>Answer</summary>

A compare-and-set on the tail claims a position, but claiming and filling are two steps: a producer that wins still has to write the slot, and a consumer that sees the new tail can read the slot before it's written. Each slot's sequence number publishes that slot on its own: the producer writes the item, then sets the slot's sequence with a release, and a consumer reads the sequence with an acquire before it takes the item. The ABA problem: compare-and-set checks only that a value is what it was, not that nothing happened in between. A thread that stalls between reading a value and its compare-and-set can succeed on a stale view, after the value went from A to B and back to A. Vyukov's queue avoids it with positions that only grow, 64-bit counters that never wrap in practice, and sequence numbers that say which lap a slot is on.

</details>

**2. Idle workers woken by interrupts.** Replace the pool's 20 ms poll: idle workers wait in `take`, and `shutdown` interrupts only the workers that are idle, as `ThreadPoolExecutor` does. A worker running a task must never be interrupted by `shutdown`.

- Done when: the whole suite passes, a new Fray test in `src/fray/java/` shows that `shutdown` never interrupts a running task, and an idle pool uses no CPU (check with `top`).

**3. VMLens and Lincheck.** Write a VMLens test of a counter with no lock, and of your queue, and a Lincheck test of your queue in both of its modes. In the sandbox, VMLens 1.2.28 failed the build on the unlocked counter's data race in about 20 seconds and passed the queue; Lincheck 4.0 passed the queue in both modes, but its default settings took about 15 minutes while other work shared the CPU.

- Done when: each tool runs from `mvn test` in a copy of the lab, each catches a bug you plant (the counter, and Break it 1 for Lincheck), and your write-up compares the three tools with Fray: setup, run time, and what each can and can't see.

<details><summary>Answer</summary>

VMLens needs its own Maven plugin (`com.vmlens:vmlens-maven-plugin`, goal `test`) and the `com.vmlens:api` dependency; it runs on Java 9 to 25 and writes its report in `target/vmlens-report`. Lincheck is one test dependency (`org.jetbrains.lincheck:lincheck`), with `StressOptions` and `ModelCheckingOptions`; cut its iterations for a test you run often. Neither sees ARM's reorderings: they check interleavings and data races under the Java memory model, as Fray checks schedules.

</details>

**4. A consumer that sleeps.** The ring's consumer spins while the ring is empty, which burns a core. Make it wait without spinning, across processes: for example, spin briefly, then `Thread.sleep(1)` with a backoff, or have the producer signal through a second channel, such as a pipe or a datagram socket, when the ring goes from empty to non-empty.

- Done when: an idle consumer uses under 1% of a core, and you've measured the latency from `offer` to `poll` on your Mac, at the 50th and 99th percentiles, for spinning and for your way. Your write-up says which you'd pick for a log shipper and which for a trading system.

<details><summary>Answer</summary>

A log shipper can wait. A millisecond of latency costs nothing there, and a core burned on every machine that ships logs costs a lot, so spin briefly, then sleep with a backoff, or block on the second channel. A trading system pays for latency. It gives the consumer a core of its own and spins, with `Thread.onSpinWait()`, accepting the burned core, because waking from a sleep takes at least the sleep's length, a millisecond with `Thread.sleep(1)`. Expect your measurements to show it: spinning's latency in microseconds, a sleeping consumer's near the length of its sleep.

</details>

**5. The interview set.** Do six of AlgoMaster's concurrency practice problems, 30 minutes each, each with a test that runs it from many threads: [Design Bounded Blocking Queue](https://algomaster.io/practice/concurrency/design-bounded-blocking-queue), [Design a Thread Pool](https://algomaster.io/practice/concurrency/design-thread-pool), [Design a Deadlock-Free Two-Key Executor](https://algomaster.io/practice/concurrency/design-deadlock-free-two-key-executor), [Design a Closable Bounded Queue](https://algomaster.io/practice/concurrency/design-closable-bounded-queue), [The Dining Philosophers](https://algomaster.io/practice/concurrency/dining-philosophers) and [Print in Order](https://algomaster.io/practice/concurrency/print-in-order).

- Done when: each passes its own test 20 times in a row, and for each you can name the bug the interviewer is looking for (a lost wakeup, a lock-order cycle, a missed close).

## Write-up

Write `notes/ch58.md`: your virtual-thread and pinning numbers against the sandbox's, with your core count; what each check in Step 6 said on your Mac; and the bug that took you longest, with the test that found it. Then, in two sentences each, say when you'd use `synchronized`, `ReentrantLock`, an atomic, and acquire and release.

## At work

Find code in your team's services that shares state between threads or requests: a cache, a counter, a lazily built client, a pool. Check how it publishes and guards that state, against this chapter's rules: a lock or a concurrent class around every shared write, safe publication, waits in loops. Write what you find as a short review comment or doc, and log the kind of review and the role of who read it in `notes/work-log.md`, in general terms. If you find a real bug, report it through your team's usual channel, not the log.
