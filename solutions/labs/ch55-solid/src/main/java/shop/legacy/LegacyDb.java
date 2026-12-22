package shop.legacy;

import java.util.ArrayList;
import java.util.List;

/**
 * The legacy code's database: one global instance. In this lab it keeps rows in memory, so
 * the lab needs no database server.
 */
public final class LegacyDb {

    public static final LegacyDb INSTANCE = new LegacyDb();

    /** A saved order, as the orders table holds it. */
    public record SavedOrder(String id, String customerId, long totalCents, String receipt) {
    }

    private final List<SavedOrder> rows = new ArrayList<>();
    private long nextId = 1001;
    private boolean readOnly;

    private LegacyDb() {
    }

    public String nextOrderId() {
        return "ORD-" + nextId++;
    }

    public void save(String id, String customerId, long totalCents, String receipt) {
        if (readOnly) {
            throw new IllegalStateException("database is read-only");
        }
        rows.add(new SavedOrder(id, customerId, totalCents, receipt));
    }

    public List<SavedOrder> rows() {
        return List.copyOf(rows);
    }

    /** Maintenance mode: every save fails. */
    public void setReadOnly(boolean readOnly) {
        this.readOnly = readOnly;
    }

    /** Added for tests: forget every row and start ids at ORD-1001 again. */
    public void clear() {
        rows.clear();
        nextId = 1001;
        readOnly = false;
    }
}
