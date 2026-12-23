package racecheck;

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
 * field of the rewritten classes that is neither final nor volatile, every volatile access, every
 * monitor entered and left, and every call that synchronizes: locks, conditions, latches,
 * futures, atomics, {@code Object.wait}, {@code Thread.start} and {@code join}. Every call on one
 * of java.util's collections counts as a read or a write of that collection's contents (Chapter 57's
 * version tracked fields only; a HashMap two threads share is the commonest race in machine coding).
 * A call goes through a small static bridge added to the class, which tells {@link Race} before or
 * after it.
 */
public final class RaceInstrument {

    private static final String RACE = "racecheck/Race";
    private static final Map<String, Map<String, Integer>> FIELDS = new HashMap<>();

    private RaceInstrument() {
    }

    /** How a call synchronizes, by its receiver. */
    private enum Kind { START, JOIN, WAIT, LOCK, TRYLOCK, UNLOCK, AWAIT, RELEASE, RELEASE_AFTER, ACQUIRE, FENCE, READS, WRITES }

    private record Bridge(String name, int op, String owner, String method, String desc, boolean itf, Kind kind, String site) {
    }

    /** java.util's collections, whose contents a call reads or writes; java.util.concurrent's are not among them. */
    private static final java.util.Set<String> COLLECTIONS = java.util.Set.of("Map", "HashMap", "LinkedHashMap",
        "TreeMap", "SortedMap", "NavigableMap", "SequencedMap", "EnumMap", "IdentityHashMap", "WeakHashMap",
        "Collection", "SequencedCollection", "List", "ArrayList", "LinkedList", "Set", "HashSet", "LinkedHashSet",
        "TreeSet", "SortedSet", "NavigableSet", "SequencedSet", "EnumSet", "Deque", "ArrayDeque", "Queue",
        "PriorityQueue", "Iterable");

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
                String desc = "(L" + b.owner() + ";" + b.desc().substring(1);
                MethodVisitor mv = super.visitMethod(Opcodes.ACC_PRIVATE | Opcodes.ACC_STATIC | Opcodes.ACC_SYNTHETIC,
                    b.name(), desc, null, null);
                mv.visitCode();
                Label start = new Label();
                Label end = new Label();
                Label handler = new Label();
                boolean always = b.kind() == Kind.AWAIT || b.kind() == Kind.WAIT || b.kind() == Kind.FENCE;
                if (always) {
                    mv.visitTryCatchBlock(start, end, handler, null);
                }
                switch (b.kind()) {
                    case START -> hook(mv, "starting", "(Ljava/lang/Thread;)V");
                    case UNLOCK -> hook(mv, "unlocking", "(Ljava/lang/Object;)V");
                    case AWAIT -> mv.visitMethodInsn(Opcodes.INVOKESTATIC, RACE, "awaitBefore", "()V", false);
                    case WAIT, RELEASE, FENCE -> hook(mv, "release", "(Ljava/lang/Object;)V");
                    case READS, WRITES -> {
                        mv.visitVarInsn(Opcodes.ALOAD, 0);
                        mv.visitInsn(b.kind() == Kind.WRITES ? Opcodes.ICONST_1 : Opcodes.ICONST_0);
                        mv.visitLdcInsn(b.site());
                        mv.visitMethodInsn(Opcodes.INVOKESTATIC, RACE, "contents", "(Ljava/lang/Object;ZLjava/lang/String;)V", false);
                    }
                    default -> {
                    }
                }
                mv.visitLabel(start);
                int slot = 0;
                for (Type arg : Type.getArgumentTypes(desc)) {
                    mv.visitVarInsn(arg.getOpcode(Opcodes.ILOAD), slot);
                    slot += arg.getSize();
                }
                mv.visitMethodInsn(b.op(), b.owner(), b.method(), b.desc(), b.itf());
                mv.visitLabel(end);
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
                    case WAIT, ACQUIRE, FENCE -> hook(mv, "acquire", "(Ljava/lang/Object;)V");
                    default -> {
                    }
                }
                mv.visitInsn(Type.getReturnType(b.desc()).getOpcode(Opcodes.IRETURN));
                if (always) {
                    mv.visitLabel(handler);
                    if (b.kind() == Kind.AWAIT) {
                        mv.visitMethodInsn(Opcodes.INVOKESTATIC, RACE, "awaitAfter", "()V", false);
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
                private final String site;
                private boolean initialized;

                Methods(MethodVisitor mv, int access, String name) {
                    super(Opcodes.ASM9, mv);
                    this.isStatic = (access & Opcodes.ACC_STATIC) != 0;
                    this.isSync = (access & Opcodes.ACC_SYNCHRONIZED) != 0;
                    this.isInit = name.equals("<init>");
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

                @Override
                public void visitInsn(int op) {
                    if (isSync && ((op >= Opcodes.IRETURN && op <= Opcodes.RETURN) || op == Opcodes.ATHROW)) {
                        monitor();
                        super.visitMethodInsn(Opcodes.INVOKESTATIC, RACE, "release", "(Ljava/lang/Object;)V", false);
                    }
                    if (op == Opcodes.MONITORENTER) {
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
                    super.visitMethodInsn(Opcodes.INVOKESTATIC, className, b.name(), "(L" + owner + ";" + desc.substring(1), false);
                }
            }
        };
    }

    private static Kind classify(int op, String owner, String name, String desc) {
        if (op != Opcodes.INVOKEVIRTUAL && op != Opcodes.INVOKEINTERFACE) {
            return null;
        }
        if (owner.equals("java/lang/Thread")) {
            return name.equals("start") ? Kind.START : name.equals("join") ? Kind.JOIN : null;
        }
        if (name.equals("wait") && (desc.equals("()V") || desc.equals("(J)V") || desc.equals("(JI)V"))) {
            return Kind.WAIT;
        }
        if (owner.startsWith("java/util/concurrent/locks/")) {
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
        if (owner.startsWith("java/util/concurrent/") && !owner.equals("java/util/concurrent/TimeUnit")
                && !owner.equals("java/util/concurrent/ThreadLocalRandom")) {
            return Kind.FENCE;
        }
        if (owner.startsWith("java/util/") && COLLECTIONS.contains(owner.substring("java/util/".length()))) {
            return WRITES.contains(name) ? Kind.WRITES : Kind.READS;
        }
        if (owner.equals("java/lang/Iterable")) {
            return Kind.READS;
        }
        return null;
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
