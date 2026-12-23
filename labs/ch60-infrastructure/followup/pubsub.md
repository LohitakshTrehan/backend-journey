# The interviewer's follow-up: wildcard topics

Open this only when your 90 minutes on pub-sub are up.

"The audit service wants every order event, whatever its kind, without a subscription per kind." Change what `subscribe` takes: its topic may now be a pattern.

```java
/**
 * A part that is "*" matches any one part, and "#" as the last part matches any number of
 * parts, none included. "orders.*" matches "orders.created" but not "orders" or
 * "orders.eu.created"; "orders.#" matches all three; "#" matches every topic. A subscriber gets
 * each matching message once. Messages published to one topic reach all its subscribers,
 * wildcard or not, in one order, and messages one thread publishes reach a wildcard subscriber
 * in the order published, whatever their topics. Parts compare exactly, as topics do:
 * "orders.*" doesn't match "Orders.created". Publishing to a topic that only wildcard
 * subscribers match keeps nothing in the broker once publish returns. A "*" or "#" inside a
 * part ("ord*"), or a "#" before the last part, throws IllegalArgumentException; publish still
 * takes only a plain topic.
 */
public Subscription subscribe(String topicOrPattern, Consumer<String> handler)
```

Commit your core build first. Then copy the test in and run it:

```bash
cp followup/BrokerFollowUpTest.java src/test/java/pubsub/
mvn test -Dtest='pubsub/*'
```

You have 30 minutes. When the tests pass, run `git add -A` and then
`git diff --stat HEAD`, which lists what changed since your core commit, new files included.
