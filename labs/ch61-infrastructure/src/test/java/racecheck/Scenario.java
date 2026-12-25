package racecheck;

import static org.junit.jupiter.api.Assertions.assertTrue;

import java.lang.reflect.InvocationTargetException;
import java.lang.reflect.Method;
import java.net.URL;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.function.Predicate;

/**
 * One race check, as in Chapters 58 and 60: loads a package's main classes rewritten so that
 * {@link Race} sees every field access, every call on a java.util collection, and every lock,
 * volatile and thread start; lets the test call them; and fails if two threads touched a field or a
 * collection with nothing ordering them. Create it first thing in a test, on the test's own thread:
 * JUnit runs a timed test on a thread of its own.
 */
public final class Scenario {
    private final ClassLoader loader;

    /**
     * Every main class in {@code pkg} (such as "ratelimit"), whatever you named them, except the
     * given types named in {@code given}: they hold no state, and the tests use them as they are.
     */
    public Scenario(String pkg, String... given) {
        Set<String> plain = new HashSet<>();
        for (String g : given) plain.add(pkg + "." + g);
        Predicate<String> lab = name -> {
            if (!name.startsWith(pkg + ".") || plain.contains(name) || name.contains("$") && plain.contains(name.substring(0, name.indexOf('$')))) return false;
            URL url = Scenario.class.getClassLoader().getResource(name.replace('.', '/') + ".class");
            return url != null && !url.toString().contains("test-classes");
        };
        loader = new Rewritten(lab, next -> RaceInstrument.visitor(next, lab));
        Race.reset();
        Thread.currentThread().setName("the test");
    }

    public Class<?> load(String className) {
        try {
            return loader.loadClass(className);
        } catch (ClassNotFoundException e) {
            throw new IllegalStateException(e);
        }
    }

    /** Calls the public method {@code name} with {@code args.length} parameters on {@code target}. */
    public static Object call(Object target, String name, Object... args) {
        Class<?> type = target instanceof Class<?> c ? c : target.getClass();
        Object receiver = target instanceof Class<?> ? null : target;
        for (Method m : type.getMethods()) {
            if (m.getName().equals(name) && m.getParameterCount() == args.length) {
                try {
                    return m.invoke(receiver, args);
                } catch (InvocationTargetException e) {
                    throw new IllegalStateException(name + " threw", e.getCause());
                } catch (IllegalAccessException | IllegalArgumentException e) {
                    continue;
                }
            }
        }
        throw new IllegalStateException("no method " + name + " with " + args.length + " arguments on " + type);
    }

    /** Starts {@code body} on a thread {@link Race} knows was started by this one. */
    public static Thread fork(String name, Runnable body) {
        Thread t = new Thread(body, name);
        Race.starting(t);
        t.start();
        return t;
    }

    /** Joins without telling {@link Race}: only your classes' own locks and volatiles order things. */
    public static void join(Thread... threads) throws InterruptedException {
        for (Thread t : threads) t.join(10_000);
    }

    public static void assertNoRaces(String what) {
        List<String> races = Race.races();
        assertTrue(races.isEmpty(), what + ": data races, with nothing ordering the two accesses:\n" + String.join("\n", races));
    }
}
