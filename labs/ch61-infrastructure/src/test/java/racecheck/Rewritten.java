package racecheck;

import java.io.IOException;
import java.io.InputStream;
import java.io.UncheckedIOException;
import java.util.function.Predicate;
import java.util.function.UnaryOperator;

import org.objectweb.asm.ClassReader;
import org.objectweb.asm.ClassVisitor;
import org.objectweb.asm.ClassWriter;

/**
 * A class loader that defines some of the lab's classes from rewritten bytecode, and takes every
 * other class from the tests' own loader. The rewritten classes call hooks in the tests' classes,
 * which the tests then read. The tests reach the rewritten classes through reflection.
 */
public final class Rewritten extends ClassLoader {

    private final Predicate<String> rewrite;
    private final UnaryOperator<ClassVisitor> visitor;

    /** Rewrites each class whose name {@code rewrite} accepts, through the visitor {@code visitor} makes. */
    public Rewritten(Predicate<String> rewrite, UnaryOperator<ClassVisitor> visitor) {
        super(Rewritten.class.getClassLoader());
        this.rewrite = rewrite;
        this.visitor = visitor;
    }

    @Override
    protected Class<?> loadClass(String name, boolean resolve) throws ClassNotFoundException {
        if (!rewrite.test(name)) {
            return super.loadClass(name, resolve);
        }
        synchronized (getClassLoadingLock(name)) {
            Class<?> loaded = findLoadedClass(name);
            if (loaded == null) {
                byte[] bytes = transform(original(name));
                loaded = defineClass(name, bytes, 0, bytes.length);
            }
            return loaded;
        }
    }

    static byte[] original(String name) {
        String path = name.replace('.', '/') + ".class";
        try (InputStream in = Rewritten.class.getClassLoader().getResourceAsStream(path)) {
            if (in == null) {
                throw new IllegalStateException("no class file for " + name);
            }
            return in.readAllBytes();
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }

    private byte[] transform(byte[] original) {
        ClassReader reader = new ClassReader(original);
        ClassWriter writer = new ClassWriter(reader, ClassWriter.COMPUTE_MAXS | ClassWriter.COMPUTE_FRAMES) {
            @Override
            protected String getCommonSuperClass(String a, String b) {
                try {
                    return super.getCommonSuperClass(a, b);
                } catch (RuntimeException | LinkageError e) {
                    return "java/lang/Object";
                }
            }

            @Override
            protected ClassLoader getClassLoader() {
                return Rewritten.class.getClassLoader();
            }
        };
        reader.accept(visitor.apply(writer), ClassReader.EXPAND_FRAMES);
        return writer.toByteArray();
    }
}
