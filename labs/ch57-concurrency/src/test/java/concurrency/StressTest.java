package concurrency;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.fail;

import java.io.File;
import java.io.IOException;
import java.nio.file.Files;
import java.util.concurrent.TimeUnit;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;

/**
 * Step 6: runs the jcstress tests in {@code concurrency.stress} in a separate JVM, as jcstress
 * needs, and fails if any outcome they forbid was seen. Its mode comes from the jcstress.mode
 * property in pom.xml ("quick", about half a minute); {@code mvn test -Djcstress.mode=default}
 * runs longer and harder. jcstress's output goes to target/jcstress-output.txt, and the test stops
 * jcstress after jcstress.minutes minutes (20 unless you pass {@code -Djcstress.minutes=N}).
 */
@Timeout(value = 6, unit = TimeUnit.HOURS) // a backstop: the test itself stops jcstress after jcstress.minutes
class StressTest {

    @Test
    void theRingShowsNoForbiddenOutcome() throws IOException, InterruptedException {
        String mode = System.getProperty("jcstress.mode", "quick");
        long minutes = Long.parseLong(System.getProperty("jcstress.minutes", "20"));
        String java = ProcessHandle.current().info().command().orElse("java");
        File log = new File("target", "jcstress-output.txt").getAbsoluteFile();
        Process jcstress = new ProcessBuilder(java, "-cp", System.getProperty("java.class.path"),
            "org.openjdk.jcstress.Main", "-t", "concurrency\\.stress\\.", "-m", mode, "-r", "jcstress-results")
            // jcstress writes its raw results file into the folder it runs in, so run it in target/
            .directory(new File("target"))
            .redirectErrorStream(true)
            .redirectOutput(log)
            .start();
        if (!jcstress.waitFor(minutes, TimeUnit.MINUTES)) {
            jcstress.descendants().forEach(ProcessHandle::destroyForcibly);
            jcstress.destroyForcibly();
            jcstress.waitFor(10, TimeUnit.SECONDS);
            fail("jcstress (" + mode + " mode) was still running after " + minutes + " minutes, so the test stopped it;"
                + " pass a larger -Djcstress.minutes, and see target/jcstress-output.txt");
        }
        String output = Files.readString(log.toPath());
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
