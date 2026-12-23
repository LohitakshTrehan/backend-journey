package concurrency;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.fail;

import java.io.File;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.TimeUnit;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;

/**
 * Step 6: runs the jcstress tests in {@code concurrency.stress} in a separate JVM, as jcstress
 * needs, and fails if any outcome they forbid was seen. Its mode comes from the jcstress.mode
 * property in pom.xml ("quick", about half a minute on a 4-core laptop); try
 * {@code mvn test -Djcstress.mode=tough} for a longer, harder run.
 */
@Timeout(value = 30, unit = TimeUnit.MINUTES)
class StressTest {

    @Test
    void theRingShowsNoForbiddenOutcome() throws IOException, InterruptedException {
        String mode = System.getProperty("jcstress.mode", "quick");
        String java = ProcessHandle.current().info().command().orElse("java");
        Process jcstress = new ProcessBuilder(java, "-cp", System.getProperty("java.class.path"),
            "org.openjdk.jcstress.Main", "-t", "concurrency\\.stress\\.", "-m", mode, "-r", "jcstress-results")
            // jcstress writes its raw results file into the folder it runs in, so run it in target/
            .directory(new File("target"))
            .redirectErrorStream(true).start();
        String output = new String(jcstress.getInputStream().readAllBytes(), StandardCharsets.UTF_8);
        if (!jcstress.waitFor(25, TimeUnit.MINUTES)) {
            jcstress.destroyForcibly();
            fail("jcstress was still running after 25 minutes");
        }
        int from = output.indexOf("RUN RESULTS:");
        String results = from < 0 ? output : output.substring(from);
        int cut = results.indexOf("Exception in thread");
        if (cut >= 0) {
            results = results.substring(0, cut);
        }
        if (!output.contains("Failed tests: No matches.") || !output.contains("Error tests: No matches.")) {
            fail("jcstress (" + mode + " mode) saw an outcome it forbids, or a test errored:\n" + results);
        }
        assertEquals(0, jcstress.exitValue(), results);
    }
}
