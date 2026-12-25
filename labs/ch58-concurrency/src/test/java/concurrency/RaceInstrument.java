package concurrency;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.function.Predicate;

import org.objectweb.asm.ClassReader;
import org.objectweb.asm.ClassVisitor;
import org.objectweb.asm.FieldVisitor;
import org.objectweb.asm.Label;
import org.objectweb.asm.MethodVisitor;
import org.objectweb.asm.Opcodes;
import org.objectweb.asm.Type;

/**
 * Rewrites a class so that {@link Race} sees what the memory model orders by: every access to a
 * field of the rewritten classes that is neither final nor volatile, every array element read or
 * written outside a constructor or static initializer, every volatile access, every monitor
 * entered and left (a synchronized method leaves its monitor however it ends, a throw from a callee
 * included), and every call that synchronizes: locks (a read-write lock's two halves as one lock,
 * with readers not ordering each other), conditions, latches, futures, atomics, thread-safe
 * collections and queues (code they call back, such as a compute function or a getDelay, runs as
 * if under the object's own lock),
 * {@code Object.wait}, {@code Thread.start} and {@code join}. Every call on one of java.util's
 * collections, and on a view of one (its keySet, values, an iterator, a sublist), counts as a read
 * or a write of that collection's contents, and so does passing it to a copy constructor,
 * {@code addAll}, {@code Map.copyOf} or one of {@code Collections}' methods. Whether a collection
 * orders itself depends on the object, not on the type the code declared: a ConcurrentHashMap held
 * in a Map field is still one. A call goes through a small static bridge added to the class, which
 * tells {@link Race} before or after it.
 *
 * <p>What it can't see: code inside the JDK beyond those calls (an array passed to
 * {@code Arrays.sort}, a {@code Map.Entry}'s {@code setValue}), reflection, and memory shared with
 * native code.
 */
public final class RaceInstrument {

    private static final String RACE = "concurrency/Race";
    private static final Map<String, Map<String, Integer>> FIELDS = new HashMap<>();

    private RaceInstrument() {
    }

    /** How a call synchronizes, by its receiver. */
    private enum Kind { START, JOIN, WAIT, LOCK, TRYLOCK, UNLOCK, AWAIT, RELEASE, RELEASE_AFTER, ACQUIRE, FENCE, READS, WRITES,
        VIEW, RWREAD, RWWRITE, STATIC_COLL, STATIC_VIEW, HANDOFF, BUILDER_START, VIRTUAL_START, TIMED_WAIT, TIMED_JOIN }

    private record Bridge(String name, int op, String owner, String method, String desc, boolean itf, Kind kind, String site) {
    }

    /** java.util's collections, whose contents a call reads or writes; java.util.concurrent's are not among them. */
    private static final java.util.Set<String> COLLECTIONS = java.util.Set.of("Map", "HashMap", "LinkedHashMap",
        "TreeMap", "SortedMap", "NavigableMap", "SequencedMap", "EnumMap", "IdentityHashMap", "WeakHashMap",
        "Collection", "SequencedCollection", "List", "ArrayList", "LinkedList", "Set", "HashSet", "LinkedHashSet",
        "TreeSet", "SortedSet", "NavigableSet", "SequencedSet", "EnumSet", "Deque", "ArrayDeque", "Queue",
        "PriorityQueue", "Iterable", "Iterator", "ListIterator");

    /** Calls that return a view of the receiver's contents: what's done through the view is done to the receiver. */
    private static final java.util.Set<String> VIEWS = java.util.Set.of("keySet", "values", "entrySet", "iterator",
        "listIterator", "subList", "headMap", "tailMap", "subMap", "headSet", "tailSet", "subSet", "descendingMap",
        "descendingSet", "navigableKeySet", "descendingKeySet", "descendingIterator", "sequencedKeySet",
        "sequencedValues", "sequencedEntrySet", "reversed", "spliterator");

    /** Static methods of java.util.Collections that change their first argument. */
    private static final java.util.Set<String> STATIC_WRITE0 = java.util.Set.of("sort", "shuffle", "reverse", "swap",
        "fill", "rotate", "copy", "addAll");

    private static final java.util.Set<String> WRITES = java.util.Set.of("put", "putAll", "putIfAbsent", "remove",
        "removeIf", "removeAll", "retainAll", "clear", "add", "addAll", "addFirst", "addLast", "offer", "offerFirst",
        "offerLast", "poll", "pollFirst", "pollLast", "pop", "push", "set", "compute", "computeIfAbsent",
        "computeIfPresent", "merge", "replace", "replaceAll", "sort", "removeFirst", "removeLast", "putFirst",
        "putLast", "pollFirstEntry", "pollLastEntry");

    /** The visitor that rewrites a class; {@code tracked} says which classes' fields to watch. */
    public static ClassVisitor visitor(ClassVisitor next, Predicate<String> tracked) {
        return new ClassVisitor(Opcodes.ASM9, next) {
            private String className;
            private String superName;
            private final List<Bridge> bridges = new ArrayList<>();

            @Override
            public void visit(int version, int access, String name, String signature, String superName, String[] interfaces) {
                this.className = name;
                this.superName = superName;
                super.visit(version, access, name, signature, superName, interfaces);
            }

            @Override
            public MethodVisitor visitMethod(int access, String name, String desc, String sig, String[] ex) {
                MethodVisitor mv = super.visitMethod(access, name, desc, sig, ex);
                if ((access & (Opcodes.ACC_ABSTRACT | Opcodes.ACC_NATIVE)) != 0) {
                    return mv;
                }
                return new Methods(mv, access, name);
            }

            @Override
            public void visitEnd() {
                for (Bridge b : bridges) {
                    emit(b);
                }
                super.visitEnd();
            }

            private void emit(Bridge b) {
                boolean isStatic = b.op() == Opcodes.INVOKESTATIC;
                String desc = isStatic ? b.desc() : "(L" + b.owner() + ";" + b.desc().substring(1);
                MethodVisitor mv = super.visitMethod(Opcodes.ACC_PRIVATE | Opcodes.ACC_STATIC | Opcodes.ACC_SYNTHETIC,
                    b.name(), desc, null, null);
                mv.visitCode();
                if (b.kind() == Kind.BUILDER_START || b.kind() == Kind.VIRTUAL_START) {
                    // A thread a builder starts: make it unstarted, record the start, then start it.
                    if (b.kind() == Kind.BUILDER_START) {
                        mv.visitVarInsn(Opcodes.ALOAD, 0);
                        mv.visitVarInsn(Opcodes.ALOAD, 1);
                        mv.visitMethodInsn(Opcodes.INVOKEINTERFACE, b.owner(), "unstarted", "(Ljava/lang/Runnable;)Ljava/lang/Thread;", true);
                    } else {
                        mv.visitMethodInsn(Opcodes.INVOKESTATIC, "java/lang/Thread", "ofVirtual", "()Ljava/lang/Thread$Builder$OfVirtual;", false);
                        mv.visitVarInsn(Opcodes.ALOAD, 0);
                        mv.visitMethodInsn(Opcodes.INVOKEINTERFACE, "java/lang/Thread$Builder$OfVirtual", "unstarted",
                            "(Ljava/lang/Runnable;)Ljava/lang/Thread;", true);
                    }
                    mv.visitInsn(Opcodes.DUP);
                    mv.visitMethodInsn(Opcodes.INVOKESTATIC, RACE, "starting", "(Ljava/lang/Thread;)V", false);
                    mv.visitInsn(Opcodes.DUP);
                    mv.visitMethodInsn(Opcodes.INVOKEVIRTUAL, "java/lang/Thread", "start", "()V", false);
                    mv.visitInsn(Opcodes.ARETURN);
                    mv.visitMaxs(0, 0);
                    mv.visitEnd();
                    return;
                }
                Label start = new Label();
                Label end = new Label();
                Label handler = new Label();
                Type[] args = Type.getArgumentTypes(desc);
                int[] slots = new int[args.length];
                for (int i = 0, slot = 0; i < args.length; slot += args[i].getSize(), i++) {
                    slots[i] = slot;
                }
                boolean coll = switch (b.kind()) {
                    case READS, WRITES, VIEW, STATIC_COLL, STATIC_VIEW -> true;
                    default -> false;
                };
                // The collections a call touches, by argument slot: the receiver, then any collection argument.
                List<Integer> touched = new ArrayList<>();
                List<Boolean> writes = new ArrayList<>();
                if (coll) {
                    for (int i = 0; i < args.length; i++) {
                        boolean receiver = !isStatic && i == 0;
                        if (receiver || isCollection(args[i])) {
                            touched.add(slots[i]);
                            writes.add(receiver ? b.kind() == Kind.WRITES
                                : isStatic && i == 0 && STATIC_WRITE0.contains(b.method()));
                        }
                    }
                }
                boolean fence = b.kind() == Kind.FENCE || b.kind() == Kind.HANDOFF;
                boolean always = coll || b.kind() == Kind.AWAIT || b.kind() == Kind.WAIT || b.kind() == Kind.TIMED_WAIT || fence;
                if (always) {
                    mv.visitTryCatchBlock(start, end, handler, null);
                }
                switch (b.kind()) {
                    case START -> hook(mv, "starting", "(Ljava/lang/Thread;)V");
                    case UNLOCK -> hook(mv, "unlocking", "(Ljava/lang/Object;)V");
                    case AWAIT -> mv.visitMethodInsn(Opcodes.INVOKESTATIC, RACE, "awaitBefore", "()V", false);
                    case WAIT, RELEASE -> hook(mv, "release", "(Ljava/lang/Object;)V");
                    case FENCE -> hook(mv, "enterFence", "(Ljava/lang/Object;)V");
                    case HANDOFF -> {
                        hook(mv, "enterFence", "(Ljava/lang/Object;)V");
                        // The task the executor runs is wrapped: what this thread did happens before it runs.
                        String task = args[1].getInternalName();
                        mv.visitVarInsn(Opcodes.ALOAD, slots[1]);
                        mv.visitMethodInsn(Opcodes.INVOKESTATIC, RACE, "handoff", "(L" + task + ";)L" + task + ";", false);
                        mv.visitVarInsn(Opcodes.ASTORE, slots[1]);
                    }
                    case LOCK, TRYLOCK -> mv.visitMethodInsn(Opcodes.INVOKESTATIC, RACE, "pause", "()V", false);
                    case TIMED_WAIT -> {
                        // TimeUnit.timedWait(monitor, n) is monitor.wait: it releases the monitor its argument names.
                        mv.visitVarInsn(Opcodes.ALOAD, slots[1]);
                        mv.visitMethodInsn(Opcodes.INVOKESTATIC, RACE, "release", "(Ljava/lang/Object;)V", false);
                    }
                    default -> {
                    }
                }
                for (int k = 0; k < touched.size(); k++) {
                    mv.visitVarInsn(Opcodes.ALOAD, touched.get(k));
                    mv.visitInsn(writes.get(k) ? Opcodes.ICONST_1 : Opcodes.ICONST_0);
                    mv.visitLdcInsn(b.site());
                    mv.visitMethodInsn(Opcodes.INVOKESTATIC, RACE, "contents", "(Ljava/lang/Object;ZLjava/lang/String;)V", false);
                }
                mv.visitLabel(start);
                for (int i = 0; i < args.length; i++) {
                    mv.visitVarInsn(args[i].getOpcode(Opcodes.ILOAD), slots[i]);
                }
                mv.visitMethodInsn(b.op(), b.owner(), b.method(), b.desc(), b.itf());
                mv.visitLabel(end);
                for (int slot : touched) {
                    mv.visitVarInsn(Opcodes.ALOAD, slot);
                    mv.visitMethodInsn(Opcodes.INVOKESTATIC, RACE, "contentsDone", "(Ljava/lang/Object;)V", false);
                }
                switch (b.kind()) {
                    case LOCK -> hook(mv, "locked", "(Ljava/lang/Object;)V");
                    case TRYLOCK -> {
                        mv.visitInsn(Opcodes.DUP);
                        mv.visitVarInsn(Opcodes.ALOAD, 0);
                        mv.visitInsn(Opcodes.SWAP);
                        mv.visitMethodInsn(Opcodes.INVOKESTATIC, RACE, "triedLock", "(Ljava/lang/Object;Z)V", false);
                    }
                    case AWAIT -> mv.visitMethodInsn(Opcodes.INVOKESTATIC, RACE, "awaitAfter", "()V", false);
                    case JOIN -> hook(mv, "joined", "(Ljava/lang/Thread;)V");
                    case RELEASE_AFTER -> hook(mv, "release", "(Ljava/lang/Object;)V");
                    case WAIT, ACQUIRE -> hook(mv, "acquire", "(Ljava/lang/Object;)V");
                    case TIMED_WAIT -> {
                        mv.visitVarInsn(Opcodes.ALOAD, slots[1]);
                        mv.visitMethodInsn(Opcodes.INVOKESTATIC, RACE, "acquire", "(Ljava/lang/Object;)V", false);
                    }
                    case TIMED_JOIN -> {
                        mv.visitVarInsn(Opcodes.ALOAD, slots[1]);
                        mv.visitMethodInsn(Opcodes.INVOKESTATIC, RACE, "joined", "(Ljava/lang/Thread;)V", false);
                    }
                    case FENCE, HANDOFF -> hook(mv, "exitFence", "(Ljava/lang/Object;)V");
                    case VIEW, STATIC_VIEW -> {
                        mv.visitInsn(Opcodes.DUP);
                        mv.visitVarInsn(Opcodes.ALOAD, 0);
                        mv.visitMethodInsn(Opcodes.INVOKESTATIC, RACE, "view", "(Ljava/lang/Object;Ljava/lang/Object;)V", false);
                    }
                    case RWREAD, RWWRITE -> {
                        mv.visitInsn(Opcodes.DUP);
                        mv.visitVarInsn(Opcodes.ALOAD, 0);
                        mv.visitInsn(b.kind() == Kind.RWWRITE ? Opcodes.ICONST_1 : Opcodes.ICONST_0);
                        mv.visitMethodInsn(Opcodes.INVOKESTATIC, RACE, "rwView", "(Ljava/lang/Object;Ljava/lang/Object;Z)V", false);
                    }
                    default -> {
                    }
                }
                mv.visitInsn(Type.getReturnType(b.desc()).getOpcode(Opcodes.IRETURN));
                if (always) {
                    mv.visitLabel(handler);
                    if (b.kind() == Kind.AWAIT) {
                        mv.visitMethodInsn(Opcodes.INVOKESTATIC, RACE, "awaitAfter", "()V", false);
                    } else if (b.kind() == Kind.TIMED_WAIT) {
                        mv.visitVarInsn(Opcodes.ALOAD, slots[1]);
                        mv.visitMethodInsn(Opcodes.INVOKESTATIC, RACE, "acquire", "(Ljava/lang/Object;)V", false);
                    } else if (coll) {
                        for (int slot : touched) {
                            mv.visitVarInsn(Opcodes.ALOAD, slot);
                            mv.visitMethodInsn(Opcodes.INVOKESTATIC, RACE, "contentsDone", "(Ljava/lang/Object;)V", false);
                        }
                    } else if (fence) {
                        hook(mv, "exitFence", "(Ljava/lang/Object;)V");
                    } else {
                        hook(mv, "acquire", "(Ljava/lang/Object;)V");
                    }
                    mv.visitInsn(Opcodes.ATHROW);
                }
                mv.visitMaxs(0, 0);
                mv.visitEnd();
            }

            private void hook(MethodVisitor mv, String name, String desc) {
                mv.visitVarInsn(Opcodes.ALOAD, 0);
                mv.visitMethodInsn(Opcodes.INVOKESTATIC, RACE, name, desc, false);
            }

            final class Methods extends MethodVisitor {
                private final boolean isStatic;
                private final boolean isSync;
                private final boolean isInit;
                private final boolean isClinit;
                private final String site;
                private boolean initialized;
                // A synchronized method's body runs inside a catch-all that leaves the monitor for
                // Race too, however the method ends: a throw from a callee skips its returns.
                private final Label syncStart = new Label();
                private final Label syncEnd = new Label();
                private final Label syncHandler = new Label();
                private boolean syncOpen;

                Methods(MethodVisitor mv, int access, String name) {
                    super(Opcodes.ASM9, mv);
                    this.isStatic = (access & Opcodes.ACC_STATIC) != 0;
                    this.isSync = (access & Opcodes.ACC_SYNCHRONIZED) != 0;
                    this.isInit = name.equals("<init>");
                    this.isClinit = name.equals("<clinit>");
                    this.site = simple(className) + "." + name;
                    this.initialized = !isInit;
                }

                private void monitor() {
                    if (isStatic) {
                        super.visitLdcInsn(Type.getObjectType(className));
                    } else {
                        super.visitVarInsn(Opcodes.ALOAD, 0);
                    }
                }

                @Override
                public void visitCode() {
                    super.visitCode();
                    if (isSync) {
                        monitor();
                        super.visitMethodInsn(Opcodes.INVOKESTATIC, RACE, "acquire", "(Ljava/lang/Object;)V", false);
                    }
                }

                /** Opens the synchronized method's catch-all before its first instruction, after its own handlers. */
                private void open() {
                    if (isSync && !syncOpen) {
                        syncOpen = true;
                        super.visitTryCatchBlock(syncStart, syncEnd, syncHandler, null);
                        super.visitLabel(syncStart);
                    }
                }

                @Override
                public void visitMaxs(int maxStack, int maxLocals) {
                    if (syncOpen) {
                        super.visitLabel(syncEnd);
                        super.visitLabel(syncHandler);
                        monitor();
                        super.visitMethodInsn(Opcodes.INVOKESTATIC, RACE, "release", "(Ljava/lang/Object;)V", false);
                        super.visitInsn(Opcodes.ATHROW);
                    }
                    super.visitMaxs(maxStack, maxLocals);
                }

                @Override
                public void visitLabel(Label label) {
                    open();
                    super.visitLabel(label);
                }

                @Override
                public void visitLineNumber(int line, Label startLabel) {
                    open();
                    super.visitLineNumber(line, startLabel);
                }

                @Override
                public void visitFrame(int type, int numLocal, Object[] local, int numStack, Object[] stack) {
                    open();
                    super.visitFrame(type, numLocal, local, numStack, stack);
                }

                @Override
                public void visitIntInsn(int op, int operand) {
                    open();
                    super.visitIntInsn(op, operand);
                }

                @Override
                public void visitVarInsn(int op, int var) {
                    open();
                    super.visitVarInsn(op, var);
                }

                @Override
                public void visitTypeInsn(int op, String type) {
                    open();
                    super.visitTypeInsn(op, type);
                }

                @Override
                public void visitInvokeDynamicInsn(String name, String desc, org.objectweb.asm.Handle bsm, Object... bsmArgs) {
                    open();
                    super.visitInvokeDynamicInsn(name, desc, bsm, bsmArgs);
                }

                @Override
                public void visitJumpInsn(int op, Label label) {
                    open();
                    super.visitJumpInsn(op, label);
                }

                @Override
                public void visitLdcInsn(Object value) {
                    open();
                    super.visitLdcInsn(value);
                }

                @Override
                public void visitIincInsn(int var, int increment) {
                    open();
                    super.visitIincInsn(var, increment);
                }

                @Override
                public void visitTableSwitchInsn(int min, int max, Label dflt, Label... labels) {
                    open();
                    super.visitTableSwitchInsn(min, max, dflt, labels);
                }

                @Override
                public void visitLookupSwitchInsn(Label dflt, int[] keys, Label[] labels) {
                    open();
                    super.visitLookupSwitchInsn(dflt, keys, labels);
                }

                @Override
                public void visitMultiANewArrayInsn(String desc, int dims) {
                    open();
                    super.visitMultiANewArrayInsn(desc, dims);
                }

                @Override
                public void visitInsn(int op) {
                    open();
                    if (isSync && op >= Opcodes.IRETURN && op <= Opcodes.RETURN) {
                        monitor();
                        super.visitMethodInsn(Opcodes.INVOKESTATIC, RACE, "release", "(Ljava/lang/Object;)V", false);
                    }
                    boolean arrays = !isInit && !isClinit;
                    if (arrays && op >= Opcodes.IALOAD && op <= Opcodes.SALOAD) {
                        super.visitInsn(Opcodes.DUP2);
                        super.visitLdcInsn(site);
                        super.visitMethodInsn(Opcodes.INVOKESTATIC, RACE, "elementRead", "(Ljava/lang/Object;ILjava/lang/String;)V", false);
                        super.visitInsn(op);
                        return;
                    }
                    if (arrays && op >= Opcodes.IASTORE && op <= Opcodes.SASTORE) {
                        super.visitLdcInsn(site);
                        String[] store = switch (op) {
                            case Opcodes.IASTORE -> new String[] {"iastore", "([IIILjava/lang/String;)V"};
                            case Opcodes.LASTORE -> new String[] {"lastore", "([JIJLjava/lang/String;)V"};
                            case Opcodes.FASTORE -> new String[] {"fastore", "([FIFLjava/lang/String;)V"};
                            case Opcodes.DASTORE -> new String[] {"dastore", "([DIDLjava/lang/String;)V"};
                            case Opcodes.AASTORE -> new String[] {"aastore", "([Ljava/lang/Object;ILjava/lang/Object;Ljava/lang/String;)V"};
                            case Opcodes.BASTORE -> new String[] {"bastore", "(Ljava/lang/Object;IILjava/lang/String;)V"};
                            case Opcodes.CASTORE -> new String[] {"castore", "([CICLjava/lang/String;)V"};
                            default -> new String[] {"sastore", "([SISLjava/lang/String;)V"};
                        };
                        super.visitMethodInsn(Opcodes.INVOKESTATIC, RACE, store[0], store[1], false);
                        return;
                    }
                    if (op == Opcodes.MONITORENTER) {
                        super.visitMethodInsn(Opcodes.INVOKESTATIC, RACE, "pause", "()V", false);
                        super.visitInsn(Opcodes.DUP);
                        super.visitInsn(op);
                        super.visitMethodInsn(Opcodes.INVOKESTATIC, RACE, "acquire", "(Ljava/lang/Object;)V", false);
                        return;
                    }
                    if (op == Opcodes.MONITOREXIT) {
                        super.visitInsn(Opcodes.DUP);
                        super.visitMethodInsn(Opcodes.INVOKESTATIC, RACE, "release", "(Ljava/lang/Object;)V", false);
                        super.visitInsn(op);
                        return;
                    }
                    super.visitInsn(op);
                }

                @Override
                public void visitFieldInsn(int op, String owner, String name, String desc) {
                    open();
                    Integer access = initialized && tracked.test(owner.replace('/', '.')) ? fieldAccess(owner, name) : null;
                    if (access == null || (access & Opcodes.ACC_FINAL) != 0) {
                        super.visitFieldInsn(op, owner, name, desc);
                        return;
                    }
                    String key = simple(owner) + "." + name;
                    boolean wide = Type.getType(desc).getSize() == 2;
                    boolean vol = (access & Opcodes.ACC_VOLATILE) != 0;
                    switch (op) {
                        case Opcodes.GETFIELD -> {
                            if (vol) {
                                super.visitInsn(Opcodes.DUP);
                                super.visitFieldInsn(op, owner, name, desc);
                                if (wide) {
                                    super.visitInsn(Opcodes.DUP2_X1);
                                    super.visitInsn(Opcodes.POP2);
                                } else {
                                    super.visitInsn(Opcodes.SWAP);
                                }
                                super.visitLdcInsn(key);
                                super.visitMethodInsn(Opcodes.INVOKESTATIC, RACE, "volatileRead", "(Ljava/lang/Object;Ljava/lang/String;)V", false);
                            } else {
                                super.visitInsn(Opcodes.DUP);
                                super.visitLdcInsn(key);
                                super.visitLdcInsn(site);
                                super.visitMethodInsn(Opcodes.INVOKESTATIC, RACE, "read", "(Ljava/lang/Object;Ljava/lang/String;Ljava/lang/String;)V", false);
                                super.visitFieldInsn(op, owner, name, desc);
                            }
                        }
                        case Opcodes.PUTFIELD -> {
                            if (wide) {
                                super.visitInsn(Opcodes.DUP2_X1);
                                super.visitInsn(Opcodes.POP2);
                                super.visitInsn(Opcodes.DUP_X2);
                            } else {
                                super.visitInsn(Opcodes.DUP2);
                                super.visitInsn(Opcodes.POP);
                            }
                            super.visitLdcInsn(key);
                            if (vol) {
                                super.visitMethodInsn(Opcodes.INVOKESTATIC, RACE, "volatileWrite", "(Ljava/lang/Object;Ljava/lang/String;)V", false);
                            } else {
                                super.visitLdcInsn(site);
                                super.visitMethodInsn(Opcodes.INVOKESTATIC, RACE, "write", "(Ljava/lang/Object;Ljava/lang/String;Ljava/lang/String;)V", false);
                            }
                            super.visitFieldInsn(op, owner, name, desc);
                        }
                        case Opcodes.GETSTATIC -> {
                            if (vol) {
                                super.visitFieldInsn(op, owner, name, desc);
                                super.visitLdcInsn(Type.getObjectType(owner));
                                super.visitLdcInsn(key);
                                super.visitMethodInsn(Opcodes.INVOKESTATIC, RACE, "volatileRead", "(Ljava/lang/Object;Ljava/lang/String;)V", false);
                            } else {
                                super.visitLdcInsn(Type.getObjectType(owner));
                                super.visitLdcInsn(key);
                                super.visitLdcInsn(site);
                                super.visitMethodInsn(Opcodes.INVOKESTATIC, RACE, "read", "(Ljava/lang/Object;Ljava/lang/String;Ljava/lang/String;)V", false);
                                super.visitFieldInsn(op, owner, name, desc);
                            }
                        }
                        default -> {
                            super.visitLdcInsn(Type.getObjectType(owner));
                            super.visitLdcInsn(key);
                            if (vol) {
                                super.visitMethodInsn(Opcodes.INVOKESTATIC, RACE, "volatileWrite", "(Ljava/lang/Object;Ljava/lang/String;)V", false);
                            } else {
                                super.visitLdcInsn(site);
                                super.visitMethodInsn(Opcodes.INVOKESTATIC, RACE, "write", "(Ljava/lang/Object;Ljava/lang/String;Ljava/lang/String;)V", false);
                            }
                            super.visitFieldInsn(op, owner, name, desc);
                        }
                    }
                }

                @Override
                public void visitMethodInsn(int op, String owner, String name, String desc, boolean itf) {
                    open();
                    if (op == Opcodes.INVOKESPECIAL && name.equals("<init>") && owner.startsWith("java/util/")
                            && COLLECTIONS.contains(owner.substring("java/util/".length()))) {
                        Type[] args = Type.getArgumentTypes(desc);
                        if (args.length == 1 && isCollection(args[0])) {
                            // new ArrayList<>(other): the constructor reads other, where Race can't see it.
                            super.visitInsn(Opcodes.DUP);
                            super.visitLdcInsn(site);
                            super.visitMethodInsn(Opcodes.INVOKESTATIC, RACE, "copied", "(Ljava/lang/Object;Ljava/lang/String;)V", false);
                        }
                    }
                    if (isInit && !initialized && op == Opcodes.INVOKESPECIAL && name.equals("<init>")
                            && (owner.equals(superName) || owner.equals(className))) {
                        super.visitMethodInsn(op, owner, name, desc, itf);
                        initialized = true;
                        return;
                    }
                    Kind kind = classify(op, owner, name, desc);
                    if (kind == null) {
                        super.visitMethodInsn(op, owner, name, desc, itf);
                        return;
                    }
                    Bridge b = new Bridge("race$" + bridges.size() + "$" + name, op, owner, name, desc, itf, kind, site);
                    bridges.add(b);
                    String bridgeDesc = op == Opcodes.INVOKESTATIC ? desc : "(L" + owner + ";" + desc.substring(1);
                    super.visitMethodInsn(Opcodes.INVOKESTATIC, className, b.name(), bridgeDesc, false);
                }
            }
        };
    }

    private static Kind classify(int op, String owner, String name, String desc) {
        if (op == Opcodes.INVOKESTATIC && owner.equals("java/lang/Thread") && name.equals("startVirtualThread")) {
            return Kind.VIRTUAL_START;
        }
        if (op == Opcodes.INVOKEINTERFACE && owner.startsWith("java/lang/Thread$Builder") && name.equals("start")
                && desc.equals("(Ljava/lang/Runnable;)Ljava/lang/Thread;")) {
            return Kind.BUILDER_START;
        }
        if (op == Opcodes.INVOKESTATIC) {
            if (owner.equals("java/util/Collections")) {
                if (name.startsWith("unmodifiable") || name.equals("newSetFromMap")) {
                    return Kind.STATIC_VIEW;
                }
                if (name.startsWith("synchronized") || name.startsWith("checked")) {
                    return null;
                }
                for (Type t : Type.getArgumentTypes(desc)) {
                    if (isCollection(t)) {
                        return Kind.STATIC_COLL;
                    }
                }
                return null;
            }
            boolean copyOf = name.equals("copyOf") && (owner.equals("java/util/List") || owner.equals("java/util/Set")
                || owner.equals("java/util/Map"));
            return copyOf ? Kind.STATIC_COLL : null;
        }
        if (op != Opcodes.INVOKEVIRTUAL && op != Opcodes.INVOKEINTERFACE) {
            return null;
        }
        if ((name.equals("start") || name.equals("join")) && isThread(owner)) {
            return name.equals("start") ? (desc.equals("()V") ? Kind.START : null) : Kind.JOIN;
        }
        if (owner.equals("java/lang/Thread")) {
            return null;
        }
        if (name.equals("wait") && (desc.equals("()V") || desc.equals("(J)V") || desc.equals("(JI)V"))) {
            return Kind.WAIT;
        }
        if (owner.startsWith("java/util/concurrent/locks/")) {
            if (owner.endsWith("ReadWriteLock") && (name.equals("readLock") || name.equals("writeLock"))) {
                return name.equals("readLock") ? Kind.RWREAD : Kind.RWWRITE;
            }
            if (owner.endsWith("Condition") || owner.endsWith("$ConditionObject")) {
                return name.startsWith("await") ? Kind.AWAIT : null;
            }
            if (owner.endsWith("LockSupport")) {
                return null;
            }
            return switch (name) {
                case "lock", "lockInterruptibly" -> Kind.LOCK;
                case "tryLock" -> Kind.TRYLOCK;
                case "unlock" -> Kind.UNLOCK;
                case "newCondition" -> null;
                default -> Kind.FENCE;
            };
        }
        if (owner.equals("java/util/concurrent/CountDownLatch")) {
            return name.equals("countDown") ? Kind.RELEASE : Kind.ACQUIRE;
        }
        if (owner.equals("java/util/concurrent/FutureTask") || owner.equals("java/util/concurrent/RunnableFuture")) {
            return name.equals("run") ? Kind.RELEASE_AFTER : Kind.FENCE;
        }
        if (owner.equals("java/util/concurrent/TimeUnit")) {
            return name.equals("timedWait") ? Kind.TIMED_WAIT : name.equals("timedJoin") ? Kind.TIMED_JOIN : null;
        }
        if (owner.startsWith("java/util/concurrent/") && HANDOFFS.contains(name)) {
            Type[] params = Type.getArgumentTypes(desc);
            if (params.length > 0 && (params[0].getInternalName().equals("java/lang/Runnable")
                    || params[0].getInternalName().equals("java/util/concurrent/Callable"))) {
                return Kind.HANDOFF;
            }
        }
        if (owner.startsWith("java/util/concurrent/") && !owner.equals("java/util/concurrent/TimeUnit")
                && !owner.equals("java/util/concurrent/ThreadLocalRandom")) {
            return Kind.FENCE;
        }
        if (owner.startsWith("java/util/") && COLLECTIONS.contains(owner.substring("java/util/".length()))) {
            if (VIEWS.contains(name) && Type.getReturnType(desc).getSort() == Type.OBJECT) {
                return Kind.VIEW;
            }
            return WRITES.contains(name) ? Kind.WRITES : Kind.READS;
        }
        if (owner.equals("java/lang/Iterable")) {
            return VIEWS.contains(name) ? Kind.VIEW : Kind.READS;
        }
        return null;
    }

    /** Executor methods that hand a task to another thread. */
    private static final java.util.Set<String> HANDOFFS = java.util.Set.of("execute", "submit", "schedule",
        "scheduleAtFixedRate", "scheduleWithFixedDelay");

    private static final Map<String, Boolean> THREADS = new HashMap<>();

    /** Whether a class is java.lang.Thread or extends it: a lab class by its class file, a JDK class by loading it. */
    private static synchronized boolean isThread(String owner) {
        Boolean known = THREADS.get(owner);
        if (known != null) {
            return known;
        }
        boolean is;
        if (owner.equals("java/lang/Thread")) {
            is = true;
        } else if (owner.startsWith("java/") || owner.startsWith("jdk/") || owner.startsWith("sun/")) {
            try {
                is = Thread.class.isAssignableFrom(Class.forName(owner.replace('/', '.'), false, ClassLoader.getSystemClassLoader()));
            } catch (ClassNotFoundException e) {
                is = false;
            }
        } else {
            String parent;
            try {
                parent = new ClassReader(Rewritten.original(owner.replace('/', '.'))).getSuperName();
            } catch (RuntimeException e) {
                parent = null;
            }
            is = parent != null && isThread(parent);
        }
        THREADS.put(owner, is);
        return is;
    }

    /** A java.util collection, an iterator or an Iterable, as a call's declared parameter type. */
    private static boolean isCollection(Type t) {
        if (t.getSort() != Type.OBJECT) {
            return false;
        }
        String name = t.getInternalName();
        return name.equals("java/lang/Iterable")
            || name.startsWith("java/util/") && COLLECTIONS.contains(name.substring("java/util/".length()));
    }

    /** A field's access flags, from the owner's class file; null if it has no such field. */
    private static synchronized Integer fieldAccess(String owner, String name) {
        Map<String, Integer> fields = FIELDS.computeIfAbsent(owner, o -> {
            Map<String, Integer> found = new HashMap<>();
            new ClassReader(Rewritten.original(o.replace('/', '.'))).accept(new ClassVisitor(Opcodes.ASM9) {
                @Override
                public FieldVisitor visitField(int access, String field, String d, String s, Object value) {
                    found.put(field, access);
                    return null;
                }
            }, ClassReader.SKIP_CODE);
            return found;
        });
        return fields.get(name);
    }

    private static String simple(String internalName) {
        return internalName.substring(internalName.lastIndexOf('/') + 1);
    }
}
