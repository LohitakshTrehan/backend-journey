# 56 · Objects, interfaces and SOLID

Good object-oriented design puts each rule of the business in one small class behind an interface, and wires the classes together in one place. You'll pin a tangled Java class with tests before touching it, split it apart while a golden master proves nothing changed, and then add a new rule without editing any code that already works.

## You already split components

A React component that fetches, formats, validates and renders is hard to change: a new date format means reading the fetching code too. You split it into a hook, a formatter and a dumb view, and pass each piece what it needs as props. Backend code rots the same way and is fixed the same way, under older names.

Chapter 14 named the patterns the notes app already used, and gave the five SOLID principles a sentence or two each. This chapter does all five properly, in Java, on code that needs them: one class of about 120 lines that runs an online shop's checkout. It prices an order, applies coupons, a weekend sale and a loyalty discount, adds tax, picks shipping, saves the order and emails the customer. Every rule the shop has lives in one method, and the method has grown for years.

Machine-coding rounds and design reviews ask the same questions of such code. Where does a new rule go? What has to change when tax law changes? Can you test the discount without a database? This chapter answers each in code you can run.

## Java, for a TypeScript engineer

Part VII is in Java 21. Java's threads share memory, which Chapter 58 needs, and `javac` checks types at compile time, as `tsc` does. Objects also keep their class at run time, so a bad cast fails with a `ClassCastException`. Unlike `tsc` in strict mode, `javac` doesn't check for null, and generics are erased at run time. Most of what you know from TypeScript carries over:

| In TypeScript | In Java | What changes |
| --- | --- | --- |
| `class Order { constructor(private items: Item[]) {} }` | `final class Order { private final List<Item> items; Order(List<Item> items) { this.items = items; } }` | Fields are declared, with their types. `final` on a field means it's assigned once; on a class, that nobody can extend it |
| `interface Store { save(o: Order): void }` | `interface Store { void save(Order o); }` | Java's interfaces are nominal: a class must say `implements Store`. A class with the right methods but no `implements` isn't a `Store`, unlike TypeScript's structural typing |
| `type Line = { sku: string; qty: number }` (a plain data type) | `record Line(String sku, int quantity) {}` | A record is an immutable class whose constructor, accessors (`line.sku()`), `equals`, `hashCode` and `toString` Java writes for you |
| A union of string literals, such as `'REGULAR'` or `'GOLD'` | `enum Tier { REGULAR, GOLD }` | An enum is a class with a fixed set of instances. It can have fields and methods, and `switch` can check that every value is handled |
| A discriminated union with `switch (shape.kind)` | `sealed interface Shape permits Circle, Square {}`, then `switch (shape) { case Circle c -> ...; case Square s -> ...; }` | A sealed interface lists its only implementations, so the compiler knows a `switch` over it is complete. Pattern matching binds the variable as it matches |
| `number` | `int` (32 bits), `long` (64 bits), `double` | Integer division truncates: `7 / 2` is 3. Money goes in `long` cents, never `double` (Chapter 34) |
| `Array<T>`, generics checked by `tsc` | `List<T>`, `Map<K, V>`; generics checked by `javac`, then erased | At run time a `List<String>` is just a `List`. You can't write `new T()`, or check `instanceof List<String>` on an `Object` |
| `throw new Error(...)`, nothing to declare | Unchecked exceptions (`IllegalArgumentException`, `IllegalStateException`) and checked ones (`IOException`) | A method that can throw a checked exception must say so with `throws`, and its callers must catch it or say so too. The lab uses unchecked ones only |
| A type that may be `undefined`, with `?.` and `??` | `null`, and `Optional<T>` for a value that may be missing | Any reference can be `null`, and the compiler won't stop you. Return `Optional` where "nothing" is a normal answer; don't use it for fields or parameters |
| `items.filter(...).map(...)` | `items.stream().filter(...).map(...).toList()` | Streams are lazy and run once. A plain `for` loop is often clearer, and the lab mostly uses loops |
| `===` on objects compares references | `==` compares references; `a.equals(b)` compares values | Override `equals` and `hashCode` together, or a `HashMap` loses your keys. Records do both for you |
| ES modules and `export` | Packages (`package shop.tax;`, one folder each) and `public`, package-private (no keyword), `private` | A class without `public` is visible only inside its package, which hides helpers better than a missing `export` |
| `(a, b) => a + b` | `(a, b) -> a + b`, where an interface with one method is expected | A lambda in Java implements a functional interface, such as `Mailer` in the lab |

Four more habits. `List.of(...)` and `List.copyOf(...)` make lists that can't change, the way you'd `Object.freeze` an array, so a record that holds one stays immutable. `var` declares a local variable whose type the compiler infers. Text blocks, opened by three double quotes and a line break, hold multi-line strings such as an expected receipt. `static` methods belong to the class, not to an instance, as `Math.min` does.

A few more you'll meet in the labs. A record's **compact constructor**, `record Receipt(List<Line> lines) { Receipt { lines = List.copyOf(lines); } }`, checks or copies its fields before they're set. A **static nested class**, such as `Notifier.Builder`, is an ordinary class declared inside another for grouping. An **abstract class** can't be created on its own: subclasses fill in its `abstract` methods. **Annotations** such as `@Override` and `@Test` are labels the compiler or a tool reads; `@Override` makes the compiler check that the method really overrides one. And `Class<T>` is a class as a value: `type.isInstance(x)` and `type.cast(x)` check and cast at run time, as Chapter 57's event bus needs. Any Java editor helps here. IntelliJ IDEA is the usual one, and its core features for Java are free: JetBrains has replaced the separate Community Edition with one download.

**What Java 22 to 25 added.** The labs compile for Java 21, a long-term-support release, and need 21 or later. Java 25, the next long-term release, came out in September 2025. These are the language changes made final since 21; Chapter 58 lists the ones for concurrency.

| Change | Final in | What it does |
| --- | --- | --- |
| [Unnamed variables and patterns](https://openjdk.org/jeps/456) | Java 22 | `_` names a variable or pattern you never use, as in `catch (NumberFormatException _)` |
| [Markdown documentation comments](https://openjdk.org/jeps/467) | Java 23 | A doc comment whose lines start with `///` is written in Markdown, not HTML |
| [Module import declarations](https://openjdk.org/jeps/511) | Java 25 | `import module java.base;` imports every public class and interface of the packages a module exports |
| [Compact source files and instance main methods](https://openjdk.org/jeps/512) | Java 25 | A file can hold just `void main() { IO.println("hi"); }`, with no class around it |
| [Flexible constructor bodies](https://openjdk.org/jeps/513) | Java 25 | A constructor can check its arguments before it calls `super(...)` or `this(...)` |

### Maven and JUnit, in brief

Maven is Java's `npm` and build tool in one. A lab's `pom.xml` names the dependencies and plugins, each at a pinned version, as `package-lock.json` pins packages. `mvn test` downloads what's missing into `~/.m2`, compiles `src/main/java`, compiles `src/test/java`, and runs every test class through the Surefire plugin. Its report lists each failure with the file and line, and the files in `target/surefire-reports/` keep the details. A command such as `mvn org.pitest:pitest-maven:mutationCoverage` runs one goal of one plugin, and `-P` turns on a **profile**, a named set of extra settings in the `pom.xml`, as Chapter 58's `mvn test -Pfray` does.

JUnit 5 is the test framework. A test is a method marked `@Test`; `assertEquals(expected, actual)` fails with both values, `assertThrows` checks an exception, and `@BeforeEach` runs before every test of the class. JUnit 6 came out in 2025 with nearly the same API and a newer Java baseline; the labs pin JUnit 5.14.5, the latest 5.x as of December 2026.

## The tangled class

The lab's `OrderProcessor` is a typical piece of legacy code: it works, people depend on it, and nobody wants to touch it. Here is its main method:

```java
    /** Prices the order, saves it, emails the customer, and returns the receipt's text. */
    public String process(Order order) {
        if (order.lines() == null || order.lines().isEmpty()) {
            throw new IllegalArgumentException("order has no lines");
        }
        long subtotal = 0;
        for (Line l : order.lines()) {
            if (l.quantity() < 1 || l.quantity() > 99) {
                throw new IllegalArgumentException("bad quantity for " + l.sku());
            }
            subtotal += l.unitCents() * l.quantity();
        }

        // Coupons. Marketing asked for SAVE10 in 2019 and FLAT5 in 2021.
        long discount = 0;
        String coupon = order.coupon() == null ? "" : order.coupon().trim().toUpperCase(Locale.ROOT);
        if (coupon.equals("SAVE10")) {
            discount += subtotal / 10;
        } else if (coupon.equals("FLAT5") && subtotal >= 2500) {
            discount += 500;
        }

        // Weekend sale: 20% off books on Saturdays and Sundays (added 2022).
        DayOfWeek day = today().getDayOfWeek();
        if (day == DayOfWeek.SATURDAY || day == DayOfWeek.SUNDAY) {
            for (Line l : order.lines()) {
                if (l.category() == Category.BOOK) {
                    discount += l.unitCents() * l.quantity() * 20 / 100;
                }
            }
        }

        // Gold members get 5% off whatever is left.
        if (order.tier() == Tier.GOLD) {
            discount += Math.round((subtotal - discount) * 0.05);
        }
        if (discount > subtotal) {
            discount = subtotal;
        }
        long afterDiscount = subtotal - discount;

        // Tax, line by line, on the price before discounts. Food is never taxed; in New York,
        // clothing under $110 an item isn't either.
        int rate = rateFor(order.state());
        long tax = 0;
        for (Line l : order.lines()) {
            if (l.category() == Category.FOOD) {
                continue;
            }
            if (l.category() == Category.CLOTHING && order.state().equals("NY") && l.unitCents() < 11000) {
                continue;
            }
            tax += (l.unitCents() * l.quantity() * rate + 5000) / 10000;
        }

        long shipping = shippingCents(afterDiscount);
        long total = afterDiscount + tax + shipping;

        String id = LegacyDb.INSTANCE.nextOrderId();
        StringBuilder receipt = new StringBuilder("Order " + id + "\n");
        for (Line l : order.lines()) {
            receipt.append("  " + l.quantity() + " x " + l.sku() + " @ " + dollars(l.unitCents())
                + " = " + dollars(l.unitCents() * l.quantity()) + "\n");
        }
        receipt.append("Subtotal: " + dollars(subtotal) + "\n");
        if (discount > 0) {
            receipt.append("Discount: -" + dollars(discount) + "\n");
        }
        receipt.append("Tax: " + dollars(tax) + "\n");
        receipt.append("Shipping: " + dollars(shipping) + "\n");
        receipt.append("Total: " + dollars(total) + "\n");

        Smtp.send(order.email(), "Order " + id + " confirmed", receipt.toString());
        LegacyDb.INSTANCE.save(id, order.customerId(), total, receipt.toString());
        return receipt.toString();
    }
```

Count the reasons it might change. Marketing adds a coupon. A state changes its tax rate, or a new state starts collecting a fee. Finance decides tax should apply after discounts. Shipping gets a new tier. The database moves, or the email becomes a push notification. Every one of those edits lands in this one method, beside all the others, with nothing to tell you what you broke.

It also has three hidden dependencies, the kind that make code hard to test. It reads the date with `LocalDate.now()`, so a test can't choose the day. It writes through `LegacyDb.INSTANCE`, a global object shared by every caller. It sends mail through `Smtp.send`, a static method. In this lab the database keeps rows in memory and the mail goes into a list, so nothing leaves your laptop, but the shape is the one you'll meet at work. There's even a subclass, `ExpressOrderProcessor`, which overrides one method to change shipping.

## Pin it before you change it

You can't refactor code safely without tests, and this code has none. The first job is to record what it does today, right or wrong, so you'll know the moment a change alters it. Michael Feathers calls these **characterization tests**: tests that describe the code's actual behavior, not its intended behavior.

The recipe is mechanical. Write a test that runs the code on one input and asserts a value you know is wrong, such as 0. Run it. The failure message prints the real value. Paste that value into the test, and it passes. Now it pins that behavior, and any change that alters it fails loudly. Some values will surprise you: the legacy code taxes the price before discounts, for example. A characterization test pins that too. If it's a bug, you report it and fix it in its own change, with its own test, never in the middle of a refactoring.

To test code, you need a **seam**: a place where a test can change what the code does without editing it. There are three common kinds:

| Seam | How it works | Pros | Cons |
| --- | --- | --- | --- |
| Subclass and override | The code calls a `protected` method, such as `today()`; a test subclasses the class and overrides it | Needs no change to callers; works on legacy code as it stands | Only reaches methods that aren't `final` or `private`; tests depend on the class's insides |
| Parameterize the constructor | Add a constructor that takes the dependency, such as a `Clock`; the old constructor passes the real one | Explicit; the start of dependency injection | An edit to the class, made without tests, so keep it mechanical |
| Global with a reset | A test sets or clears global state, as `LegacyDb.INSTANCE.clear()` does | Works when nothing else can | Tests can't run in parallel, and one test's leftovers break the next |

The lab's legacy class already offers the first and third: `today()` is protected, and the database and mailbox can be cleared. That's realistic; someone added them when the last bug escaped.

Hand-written characterization tests pin a handful of cases. A **golden master** pins thousands. It runs many generated inputs through the old code and the new, and requires identical output, character for character. A golden master comes in two kinds. This lab's is live: it runs the old code beside the new on every test run. The other, an **approval test**, records the old code's output in a file once and compares every later run against that file.

| Way to pin behavior | Pros | Cons |
| --- | --- | --- |
| Characterization tests, one input each | Each test names one behavior; a failure says what broke | Covers only the cases you thought of |
| Golden master against the old code, live | Thousands of cases for free; no files to keep | Needs the old code to stay runnable beside the new; a failure shows a whole receipt, not the reason |
| Approval file, recorded once | Works after the old code is deleted; diffs read well in review | The file must be re-recorded, and reviewed, whenever behavior changes on purpose |

Random inputs rarely land on a rule's edge, such as a coupon's $25 minimum. When this chapter's golden master first ran, a mutation-testing tool, which makes small changes to the code and reports each one no test notices, showed that a change refusing the coupon at exactly $25 slipped past its 3,000 random orders. So the golden master now runs a list of edge cases first: each threshold, one cent either side. Mutation testing, which Hard problem 1 sets up with PIT, is how you find such holes in any test suite.

## SOLID, one letter at a time

SOLID is five principles for code that is easy to change, set out by Robert C. Martin in his 2000 paper "Design Principles and Design Patterns" and named SOLID by Michael Feathers around 2004. Each answers one question you'll ask of the tangled class.

### S: a single responsibility

A class should have one reason to change, which usually means it answers to one group of people. The tangled class answers to marketing (coupons), finance (tax), operations (shipping), and whoever owns the database and the email. The fix is to give each its own class: discount rules, tax rules, shipping policies, a repository and a notifier, with one class, `Checkout`, that only runs them in order. A tax change then edits only tax code, and the diff in review shows exactly that.

The cost is more files, and a reader who must jump between them to follow one order. That is why the split follows reasons to change, not a rule of one method per class. `StateSalesTax` keeps New York's clothing exemption inside it, because the two change together.

### O: open for extension, closed for modification

You should be able to add behavior by adding code, not by editing code that works. In the lab the shop starts shipping to Colorado, with a delivery fee. With the tangled class, that means another `if` in the middle of a long method. With the split design, it's a new class, `DeliveryFee`, that implements `TaxRule`, plus one line where the rules are wired together. The classes that already work aren't touched, so they can't break.

The principle has limits. A design is open only along the axes it anticipated: a new tax rule is easy, but a tax that depends on the discount needs `TaxRule`'s signature to change. Don't add extension points nobody has asked for. The usual advice is to wait for the second time a kind of change happens, then make the code open to it.

### L: subtypes keep the contract

Barbara Liskov's principle says that code written against an interface must work with every implementation of it. That's only possible if the interface has a contract, written down, that every implementation keeps. `DiscountRule`'s contract says a rule never takes more than what's left, never returns a negative amount, and gives the same answer for the same order. `Checkout` relies on all three: it never re-checks the total.

A rule that ignores the contract, such as "$10 off for gold members" applied to a $5.67 balance, would compile, pass its own unit test and make a negative total. So the lab has a **contract test**: one test that runs every rule the shop wires in through the same checks, on 2,000 generated orders. A rule added later is checked without anyone editing the test. The orders go to six states and fall in early January 2027, so a discount rule that never applies to them, such as one for August, passes without being exercised. A tax rule that never charges on them fails, with `never charged anything in 2,000 orders`: widen the test's states or dates for it.

### I: small interfaces

A client should depend only on the methods it uses. The legacy `LegacyDb` would grow to dozens of methods, for reports, refunds and support tools. `Checkout` needs two: take an id, save an order. So its interface, `OrderRepository`, has exactly those two, and a test's fake needs only those two. `Notifier` has one method, and `Mailer` has one, so a test can pass a lambda.

Splitting too far has a cost too: ten one-method interfaces that always travel together are noise. Split where clients differ, as checkout and a reporting tool do.

### D: depend on abstractions, and own them

High-level policy, such as "save, then tell the customer", shouldn't depend on low-level details, such as which database or which mail service. Both should depend on an abstraction. The subtle part is who owns it. `OrderRepository` and `Notifier` live in the `checkout` package, beside the code that calls them, and the storage and email code implement them. The arrow of the dependency points from `store` to `checkout`, the opposite of the call, which is where the principle gets its name: the dependency is inverted.

The picture draws the two kinds of arrow apart. On the left both point down. On the right the dashed arrow between the two packages has turned: to implement an interface, a class has to name it, and nothing in `checkout` names the class.

![The call still goes down to storage; the dependency now points up](../images/ch56-two-arrows.png)

Something still has to create the concrete classes. One class, `Shop`, the **composition root**, does it and is the only class that names them. The rest of the code receives what it needs through its constructor, which is dependency injection without a framework:

| Way to supply dependencies | Example | Pros | Cons |
| --- | --- | --- | --- |
| Constructor injection, wired by hand | `new Checkout(rules, taxes, shipping, orders, notifier, clock)` in `Shop` | Explicit; the compiler checks the wiring; no magic | The composition root grows with the app |
| A DI framework | Google's Guice (at run time) or Dagger (at compile time), Spring in much of the industry | Wiring is declared once and shared; scopes such as one per request | A missing binding fails at start-up (Guice), or at compile time with messages about generated code (Dagger); a learning curve |
| A service locator | `Registry.get(OrderRepository.class)` inside the class | Easy to retrofit | Dependencies are hidden again; tests must set up the registry |
| Setter injection | `checkout.setNotifier(...)` after construction | Optional dependencies | An object can be used half-built |

The lab wires by hand, so every dependency is visible. At Google you'll see Guice or Dagger doing the same job at scale.

## Beyond SOLID: the other acronyms

Design reviews and LLD (low-level design) interviews use a handful of other names, and each is a rule of thumb with a cost, like SOLID's five. Saying which one a choice follows, and what it costs, is most of a good answer:

| Principle | In plain words | In the lab | When it stops paying |
| --- | --- | --- | --- |
| DRY, don't repeat yourself | Each piece of knowledge lives in one place | How a typed coupon code is read, trimmed and in upper case, lives in one helper both coupon rules share | When two pieces of code look alike but change for different reasons: merging them ties them together, and the next change needs a flag to tell them apart |
| KISS, keep it simple | Prefer the simplest design that does the job | The rules are a list, applied in order: no rule engine, no rules in a config file | When the simple version can't meet a real need, such as marketing changing coupons without a deploy |
| YAGNI, you aren't gonna need it | Don't build for needs nobody has yet | `TaxRule` gets the order and the day, not a plug-in system for every tax you can imagine | When a change is certain and costly to make later, such as the shape of a public API |
| The Law of Demeter, talk to your friends | A method calls methods on its own fields, its parameters and what it creates, not on objects those hand back | `Checkout` tells its `Notifier` an order was placed; it never reaches through it to the `Mailer` to build the email | Plain data: `order.lines()` then `line.amountCents()` is fine, since records are mostly data, and chaining their accessors couples you to nothing hidden |
| Tell, don't ask | Ask an object to do the work, rather than pulling out its data and deciding for it | `Line.amountCents()` computes a line's price where the data lives, and `Receipt.render()` formats itself | When behavior on the data would drag in a dependency, such as a receipt that sends its own email |
| High cohesion, low coupling | What changes together lives together, and parts know as little as possible about each other | Each package holds one kind of rule, and the architecture tests keep the packages from reaching into each other | When splitting one cohesive thing into many small parts makes them talk through interfaces all day |

Composition over inheritance belongs on this list too, and the next section gives it room of its own. SOLID, DRY and the rest are not laws. Each names a pressure, and good design balances them: DRY pulls code together while a single responsibility pulls it apart.

## Composition or inheritance

`ExpressOrderProcessor` extends `OrderProcessor` and overrides `shippingCents`. That's inheritance used to vary one behavior, and it's fragile: the subclass depends on how the parent calls its own methods. Break it 1 shows it. A harmless-looking edit in the parent, which skips the call for orders of $50 and over, makes every large express order ship free, and nothing in the subclass changed.

The split design varies shipping by composition instead. `ShippingPolicy` is an interface with a standard and an express implementation, and a third, `ByOrderType`, picks one per order. Checkout holds a policy; it doesn't inherit one.

The picture puts the two side by side, with Break it 1's edit in the parent only. Compare **Before the edit** and **After the edit** at $60: only the express order changes, so a test with standard orders alone would pass. Then choose **$49.99** and compare them again. The code counts in cents, so its 5000 is $50.

What composition gives is a class for each rule: the $50 rule lives in the standard policy, so an edit to it can't reach express. It doesn't protect the call, though. **Edit Checkout too** puts the same shortcut in `Checkout`, and express ships free there as well.

![One edit in the parent, and express orders of $50 and over ship free](../images/ch56-skipped-call.png)

*[Click here to play with this interaction](../assets/ch56-skipped-call/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#31f94621-23a0).*

|  | Inheritance (`extends`) | Composition (hold an interface) |
| --- | --- | --- |
| Example | `ExpressOrderProcessor extends OrderProcessor` | `Checkout` holds a `ShippingPolicy` |
| Pros | Little code; reuses the parent's code as is | Behaviors combine freely; each can be tested alone; swap at run time |
| Cons | The subclass depends on the parent's insides (the fragile base class problem); one parent only; behaviors don't combine (express and gold would need a third class) | More small types; the wiring has to live somewhere |
| When it pays | A closed family of subclasses that share real code; a framework's template method (Chapter 57) that you fill in | Almost every time a behavior varies |

## Checking the design with tests

A design lasts only as long as nobody breaks its rules, and reviews miss things. ArchUnit, a library, reads your compiled classes and checks rules about their dependencies as ordinary JUnit tests: "the pricing package depends on nothing in storage", "only `Shop` names a concrete repository", "the packages have no cycles". A violation fails the build with the class, the method and the line.

Two details matter. ArchUnit fails a rule that matched no classes at all, since a rule that checks nothing is usually a typo, so some of the lab's rules fail until you write the classes they're about. And to adopt rules in old code that already breaks them, ArchUnit's `FreezingArchRule` records today's violations and fails only on new ones.

![Every dependency points at an interface, and only Shop names the classes](../images/ch56-design.png)

## What the lab builds

The lab builds the design above in four steps, on the legacy code you've just seen. First the characterization tests, then the rules, shipping and email, each behind its interface. Then `Checkout`, the repository and the composition root, which must match the legacy code on every order of the golden master and pass the architecture rules. Last, Colorado: a new tax rate and a delivery fee, added without editing a class that already works.

## Read alongside

**Core, this week:**

- **AlgoMaster** Low Level Design: [Single Responsibility Principle (SRP)](https://algomaster.io/learn/low-level-design/srp), [Open-Closed Principle (OCP) with Examples](https://algomaster.io/learn/low-level-design/ocp), [Liskov Substitution Principle (LSP)](https://algomaster.io/learn/low-level-design/lsp), [Interface Segregation Principle (ISP)](https://algomaster.io/learn/low-level-design/isp), [Dependency Inversion Principle (DIP)](https://algomaster.io/learn/low-level-design/dip). Beyond SOLID: [Composition in OOP with Examples](https://algomaster.io/learn/low-level-design/composition), [Coupling and Cohesion](https://algomaster.io/learn/low-level-design/coupling-and-cohesion), [DRY Principle (Don't Repeat Yourself)](https://algomaster.io/learn/low-level-design/dry), [KISS Principle (Keep It Simple, Stupid)](https://algomaster.io/learn/low-level-design/kiss), [YAGNI Principle (You Aren't Gonna Need It)](https://algomaster.io/learn/low-level-design/yagni) and [Law of Demeter (LoD) with Code Examples](https://algomaster.io/learn/low-level-design/lod). Practice: [Refactor Order Processing](https://algomaster.io/practice/low-level-design/refactor-order-processing), the same kind of class as this lab's.
- **Free:** Michael Feathers, [Characterization Testing](https://michaelfeathers.silvrback.com/characterization-testing). Oracle's Java 21 guides to [Record Classes](https://docs.oracle.com/en/java/javase/21/language/records.html), [Sealed Classes](https://docs.oracle.com/en/java/javase/21/language/sealed-classes-and-interfaces.html) and [Pattern Matching for switch Expressions and Statements](https://docs.oracle.com/en/java/javase/21/language/pattern-matching-switch.html). The [ArchUnit User Guide](https://www.archunit.org/userguide/html/000_Index.html), its sections on what to check and on `FreezingArchRule`. Apache's [Maven in 5 Minutes](https://maven.apache.org/guides/getting-started/maven-in-five-minutes.html).

**Go deeper:**

- **AlgoMaster** Low Level Design: [OOPs Concepts: 15 Must-Know OOP Concepts](https://algomaster.io/learn/low-level-design/15-must-know-oop-concepts), [Interfaces](https://algomaster.io/learn/low-level-design/interfaces), [Inheritance in OOP: Types and Examples](https://algomaster.io/learn/low-level-design/inheritance), [Polymorphism in OOP: Compile-time vs Runtime](https://algomaster.io/learn/low-level-design/polymorphism), [Composing Objects Principle](https://algomaster.io/learn/low-level-design/composing-objects), [Dependency Injection Pattern](https://algomaster.io/learn/low-level-design/dependency-injection), [UML Class Diagram Explained with Examples](https://algomaster.io/learn/low-level-design/class-diagram) and [How to Write Clean Code in LLD Interviews](https://algomaster.io/learn/low-level-design/writing-clean-code).
- **Jordan has no life** (YouTube): [TicTacToe](https://www.youtube.com/watch?v=Mw0fHf7d-38), episode 1 of the channel's Low Level Design series, a whole design talked through.
- **Free:** Barbara Liskov and Jeannette Wing, [A Behavioral Notion of Subtyping](https://www.cs.cmu.edu/~wing/publications/LiskovWing94.pdf) (1994), the paper behind the L. Refactoring.Guru's [refactoring catalog](https://refactoring.guru/refactoring) and its list of [code smells](https://refactoring.guru/refactoring/smells). [PIT's Maven quickstart](https://pitest.org/quickstart/maven/). The [JUnit User Guide](https://docs.junit.org/5.14.5/user-guide/). [Approval Tests](https://approvaltests.com/), a library for approval files. [Dagger](https://dagger.dev/), Google's compile-time DI framework.
- **Paid books:** Michael Feathers, *Working Effectively with Legacy Code* (2004), the source of seams and characterization tests. Martin Fowler, *Refactoring*, second edition (2018). Joshua Bloch, *Effective Java*, third edition (2018), 90 short items on writing Java well.

## Lab

This lab stands alone. Install Maven first, as Start here's Lab setup says, and check that `mvn -v` names Java 21. From the repo root:

```bash
cd labs/ch56-solid
mvn test
```

The first run downloads JUnit, ArchUnit and Maven's plugins, about 20 MB, so it takes a minute. Then 29 of the 33 tests fail. The 4 that pass are architecture rules that hold until you break them. Each step below says how many pass when it's done.

The folder holds the legacy code (`shop/legacy/`), the data types (`shop/model/`), the interfaces the design hangs on, the composition root with its methods left for you (`Shop.java`), a `Checkout` to fill in, and the tests. The packages for your classes already exist where an interface lives: `pricing`, `tax`, `shipping` and `notify`; create `store` yourself. Name your classes as you like: the tests reach them only through `Shop`. Commit after each step; Step 4 asks you to show your diff.

### Step 1: pin the legacy code

`CharacterizationTest.java` runs the legacy processor on eight orders, each chosen to show one behavior. Each test ends with a value to fill in:

```java
    @Test
    void save10RoundsDown() {
        String receipt = place(order("CA", Tier.REGULAR, "SAVE10", false, new Line("TY-101", Category.TOY, 1999, 1)), MONDAY);
        assertEquals(0 /* fill in (Step 1) */, cents(receipt, "Discount"));
    }
```

Run the tests, read each failure's "but was" value, and write it in place of the 0. Before you paste each one, predict it from the legacy code, and note where you were wrong: those are the behaviors you'd have broken. To run one test class, use `mvn test -Dtest=CharacterizationTest`.

Then write two more characterization tests of your own, for behaviors the eight don't cover, such as an unknown coupon or a gold member's order on a weekend. With the eight filled in, 12 of the lab's tests pass, 14 with your two; the counts below are the lab's own.

<details><summary>Hint 1: the expected order of assertEquals</summary>

JUnit's `assertEquals(expected, actual)` takes the expected value first. The failure reads `expected: <0> but was: <199>`, and 199 is the value to keep.

</details>

### Step 2: the rules, shipping and email, behind their interfaces

Write the parts the legacy method mixes together, each as its own class implementing the interface in its package, and return them from `Shop`:

```java
/**
 * One discount the shop offers. Checkout asks each rule in turn, and subtracts what it returns.
 *
 * <p>The contract every rule keeps, so checkout can call any rule in any position:
 * <ul>
 *   <li>the result is between 0 and {@code remainingCents}, both included;</li>
 *   <li>the same arguments always give the same result;</li>
 *   <li>it never changes the order, and never throws for an order checkout accepted.</li>
 * </ul>
 */
public interface DiscountRule {

    /**
     * How much this rule takes off the order.
     *
     * @param order          the order being placed
     * @param subtotalCents  the order's price before any discount
     * @param remainingCents what is left after the rules before this one (at most the subtotal)
     * @param today          the day the order is placed
     * @return the discount, in cents
     */
    long discountCents(Order order, long subtotalCents, long remainingCents, LocalDate today);
}
```

```java
/**
 * One tax or fee on an order. A rule that applies returns its charge, which the receipt shows
 * on its own line, even when the amount is zero; a rule that doesn't apply returns empty.
 *
 * <p>The contract: the charge's name is not blank and its cents are never negative; the same
 * order and day always give the same result. A rule throws {@link IllegalArgumentException}
 * only for an order the shop can't take, such as one to a state it doesn't ship to.
 */
public interface TaxRule {

    Optional<Charge> charge(Order order, LocalDate today);
}
```

`Shop.discountRules()` returns the four discounts in the legacy code's order: SAVE10, FLAT5, the weekend book sale, and gold's 5%. `taxRulesAsBefore()` returns state sales tax with the legacy rates, which `Shop` already holds in `LEGACY_RATES`. For now, `taxRules()` returns the same. `shipping()` returns one policy that picks standard or express per order, and `emailNotifier(mailer)` returns a `Notifier` that sends the legacy code's subject and the receipt.

`PartsTest` checks each part on its own, and `ContractTest` runs every rule through its interface's contract. With them, 21 tests pass.

<details><summary>Hint 1: one coupon rule or two?</summary>

Two coupons with different shapes, a percentage and a fixed amount with a minimum, make two small classes, each holding its code. A shared helper can read the typed code the legacy way: trimmed, in upper case, with `Locale.ROOT`.

</details>

<details><summary>Hint 2: what's left</summary>

The contract says a rule never takes more than `remainingCents`. Wrap each rule's amount in `Math.min(amount, remainingCents)`. In the legacy order it never matters, but the contract test calls each rule with random amounts left.

</details>

<details><summary>Hint 3: gold rounds half up</summary>

The legacy code computes `Math.round(left * 0.05)` in floating point. In whole cents, `(left * 5 + 50) / 100` gives the same answer for every amount from 0 to $1,000,000, checked cent by cent for this book, far beyond any order the lab makes, and it never touches a `double`.

</details>

### Step 3: checkout, storage and the composition root

Fill in `Checkout`: its fields, a constructor that takes what it needs, and `place`:

```java
public final class Checkout {

    // Step 3: add your own fields and constructor here.

    /**
     * Places one order and returns its receipt. Throws {@link IllegalArgumentException}, with the
     * legacy code's message, for an order with no lines, a quantity outside 1 to 99, or a state
     * the shop doesn't ship to; such an order takes no id and saves and sends nothing. Saves the
     * order before telling the customer, so a failed save sends nothing.
     */
    public Receipt place(Order order) {
        throw new UnsupportedOperationException("place: not written yet (Step 3)");
    }
}
```

Then write an `OrderRepository` that keeps orders in memory and numbers them from ORD-1001, in a new `shop.store` package, and wire everything in `Shop.inMemoryOrders()`, `asBefore` and `standard` (for now the same as `asBefore`).

`CheckoutTest` drives `Checkout` through fakes, so it sees each call: an id, then the save, then the notification, and nothing at all for an order the shop refuses. One behavior changes on purpose: the legacy code emailed before saving, so a failed save still sent a confirmation; yours must not. That breaks the rule in "Pin it before you change it" on purpose: the change is small, `CheckoutTest` pins it on its own, and the golden master compares receipts, rows and emails, not which came first. `GoldenMasterTest` runs 3,035 orders, 35 edge cases and then 3,000 seeded ones, through the legacy processor and through `Shop.asBefore`, and compares every receipt, error message, saved row and email. `ArchitectureTest` checks the dependencies. With them, 31 tests pass.

<details><summary>Hint 1: the order of the work</summary>

Validate the lines, then price, then compute every tax rule, and only then take an id. An order the shop refuses, such as one to an unknown state, must not use up an id, or every later id is off by one and the golden master fails from there on.

</details>

<details><summary>Hint 2: reading a golden master failure</summary>

The message names the order's index and prints both receipts; the second test names the saved row or email that differs. Find the first line that differs, then the rule that writes it. Indexes below 35 are the edge cases, listed in `OrderGenerator.edges()`.

</details>

<details><summary>Hint 3: an architecture rule that "failed to check any classes"</summary>

ArchUnit fails a rule whose subject is empty. "Classes that implement `TaxRule`" is empty until you write one, and so is "classes in `shop.store`". So is "classes in `shop.notify`" if `Shop.emailNotifier` returns a lambda: the tests want a class there, in its package.

</details>

<details><summary>Hint 4: which day it is</summary>

Read the day with `LocalDate.now(clock)` on every order, which uses the clock's own time and zone. `LocalDate.now()` ignores the test's clock and gives today's real date. The tests' clock is in UTC+14, so its instant read in your machine's zone, through `ZoneId.systemDefault()`, is the day before, and the weekend sale starts a day late.

</details>

### Step 4: Colorado, without editing what works

`DeliveryFeeTest` describes the change: the shop now ships to Colorado, where state tax is 2.9% and every delivery with a taxable line pays a 30-cent fee, on its own receipt line after the tax. (Colorado's real retail delivery fee is set each year; 30 cents is the lab's.) Add the fee as a new class implementing `TaxRule`, and change only `Shop`: `taxRules()` gets Colorado's rate and the fee, and `asBefore` keeps refusing Colorado.

When all 33 tests pass, run `git diff --stat` against your Step 3 commit. It should list your new class and `Shop.java`, and nothing else. `ContractTest` checks the new rule with no edit, because it reads the rules from `Shop`.

<details><summary>Hint 1: where the Colorado rate goes</summary>

The state rates are data passed to your sales tax class's constructor, so a new state is a change to the data in `Shop`, not to the class. If you wrote the rates inside the class, that's the edit this step wants you to notice.

</details>

## Break it

Do each on a copy, or revert after.

1. **The fragile base class.** In `legacy/OrderProcessor.java`, change `long shipping = shippingCents(afterDiscount);` to `long shipping = afterDiscount >= 5000 ? 0 : shippingCents(afterDiscount);`, which looks like a harmless shortcut. Three tests fail. `CharacterizationTest.expressAlwaysPays:79 expected: <1499> but was: <0>`: the subclass never changed, yet large express orders now ship free. Both golden master tests fail too, from order 8 on. Your shipping policies can't break each other: the express policy doesn't call the standard one, so an edit inside one can't change the other. The same shortcut in `Checkout` would still ship large express orders free.
2. **A rule that breaks the contract.** Add a class `TenOffForGold` to `shop.pricing` whose `discountCents` returns `order.tier() == Tier.GOLD ? 1000 : 0`, and add it last in `Shop.discountRules()`. Four tests fail. The golden master and `PartsTest.goldComesLastAndRoundsHalfUp:57 expected: <51> but was: <1051>` fail because prices changed, which a new rule may do. `ContractTest` fails because the rule broke its promise: `TenOffForGold took 1000 with 567 left of 1386, for Order[...] on 2027-01-06`.
3. **A dependency pointing the wrong way.** In `Checkout`'s constructor, write `this.orders = orders == null ? new shop.store.InMemoryOrderRepository() : orders;` (with your in-memory repository's name), a "convenient default". Three architecture rules fail. One says `Constructor <shop.checkout.Checkout.<init>(...)> calls constructor <shop.store.InMemoryOrderRepository.<init>()> in (Checkout.java:36)`, and the cycle rule says `Cycle detected: Slice checkout -> Slice store -> Slice checkout`, over three lines. (Your line number and class name may differ.)
4. **Discounts in the wrong order.** In `Shop.discountRules()`, move gold's 5% to the front. `GoldenMasterTest` fails at `order 26 of the golden master`, a gold member's $19.99 book on a Saturday: the legacy code takes the weekend's 20% and then 5% of what's left, a discount of $4.79; gold first gives $4.99. `PartsTest.goldComesLastAndRoundsHalfUp:60 expected: <145> but was: <150>` fails too. `ContractTest` stays green, because each rule still keeps its contract: order matters, and only tests that compare amounts notice.

## Check

**1. What's the difference between a characterization test and an ordinary unit test?**

<details><summary>Answer</summary>

A unit test states what the code should do, and is often written before the code. A characterization test records what existing code actually does, found by running it, including its bugs. It protects a refactoring: any change in behavior fails it. A bug it reveals gets its own fix, in its own change.

</details>

**2. The lab's `OrderRepository` interface lives in the `checkout` package, not in `store`. Why?**

<details><summary>Answer</summary>

Dependency inversion: the high-level code owns the abstraction, and the low-level code implements it. So `store` depends on `checkout`, and `checkout` depends on nothing below it. Had the interface lived in `store`, checkout would depend on the storage package, and a new storage package would mean a new interface for checkout to import.

</details>

**3. Adding Colorado's delivery fee needed no edit to the sales tax class. What change would force an edit to `TaxRule` itself, and what does that say about the open-closed principle?**

<details><summary>Answer</summary>

A tax computed on the price after discounts: `TaxRule.charge` gets the order and the day, not the discounted amount, so its signature would change, and every rule with it. A design is open only along the kinds of change it anticipated. You add an extension point when a kind of change has happened, not for every change you can imagine.

</details>

**4. Why is `ExpressOrderProcessor extends OrderProcessor` fragile, and why is `ByOrderType` not?**

<details><summary>Answer</summary>

The subclass depends on when and how the parent calls `shippingCents`, an internal detail the parent may change without warning, as Break it 1 shows. `ByOrderType` depends only on the `ShippingPolicy` interface and its contract; each policy is called only through that interface, and neither calls the other, so an edit inside one can't change the other.

</details>

**5. The golden master compared 3,000 random orders, yet a mutation tool found a change it missed. What was missing, and how do you find such gaps in general?**

<details><summary>Answer</summary>

Orders on the rules' edges: random prices almost never land exactly on a threshold such as the $25 minimum, so the coupon's `>=` changed to `>` went unnoticed. Mutation testing finds such gaps: it makes many small wrong versions of the code and reports each one no test fails.

</details>

## Hard problems

**1. Measure your characterization tests.** The lab's `pom.xml` configures PIT, a mutation-testing tool, to mutate the legacy classes and run only `CharacterizationTest`. Run `mvn test-compile org.pitest:pitest-maven:mutationCoverage` and open `target/pit-reports/index.html`. With the lab's eight tests, PIT kills 45 of its 60 mutants. Add characterization tests until it kills more.

Done when PIT kills 59 of the 60, and you can say why the last one can't be killed.

<details><summary>Answer</summary>

The one survivor is `discount > subtotal` changed to `>=`, which is equivalent: setting the discount to the subtotal when they're equal changes nothing. PIT reports `today()` returning null as not covered, since every one of the eight tests overrides `today()`; a test that runs the real processor on an order with no books, whose price doesn't depend on the day, kills it. The others need a test each: FLAT5 at exactly $25, shipping at exactly $50, quantity 99, New York clothing under $110 alone, a quantity above 1, gold after SAVE10, shipping figured after a discount, a book on a weekday, an order with no discount, and Washington's rate.

</details>

**2. A sales tax holiday.** Some states drop sales tax on items under a price during a few days each year. Add one: in Texas, from 2027-08-06 to 2027-08-08, lines under $100 an item are tax-free. Write the tests first.

Done when your tests pass, the contract and golden master tests still pass, and you can say which existing class you had to edit and why the open-closed principle didn't save you here.

<details><summary>Answer</summary>

A holiday doesn't add a charge, it removes part of one: it changes how the sales tax class treats a line. So the first holiday forces one edit, an exemption hook the sales tax class consults (an interface such as `Exemption`, with New York's clothing rule moved into one). After that edit, the next holiday is a new class. That's the "wait for the second time" rule in practice.

</details>

**3. Freeze a rule on the legacy code.** Write an ArchUnit rule the legacy package breaks today, such as "no class depends on `LegacyDb` except through an interface". Wrap it in `FreezingArchRule.freeze(...)`. ArchUnit won't create the store of known violations unless you allow it: add `src/test/resources/archunit.properties` holding the line `freeze.store.default.allowStoreCreation=true`, or the first run fails with `Creating new violation store is disabled`. Then run it: it passes and stores the current violations in `archunit_store/`, which you commit. Teams usually turn creation off again in CI, so a missing store fails there. Then add a new violation and watch it fail.

Done when the rule passes with the stored violations, fails with your new one, and you can explain how a team adopts a design rule in a large codebase this way.

**4. An approval file.** Replace the live golden master with an approval test: record the 3,035 receipts in `src/test/resources/receipts.approved.txt` once, then compare every run with the file, writing `receipts.received.txt` on a mismatch. Then delete the legacy package, with what uses it: `CharacterizationTest`, `Fakes.legacy` and the PIT target in `pom.xml`.

Done when the test passes without the legacy code, a change to any rule shows up as a readable diff between the two files, and you can say which of the two kinds of golden master you'd keep at work, and why.

**5. The Gilded Rose.** Emily Bache's [Gilded Rose kata](https://github.com/emilybache/GildedRose-Refactoring-Kata) is a well-known legacy-code exercise, with a Java version among its many languages: a tangled `updateQuality` method, a spec, and a new requirement. Do it in Java: pin it with an approval test, refactor with the tests green, then add the "Conjured" items.

Done when the new requirement is a new class plus a line of wiring, and every original behavior still passes.

## Write-up

Write `notes/ch56.md`: the five principles, each in one sentence of your own with an example from the lab; the behavior of the legacy code that surprised you most in Step 1, and whether you'd call it a bug; and what your `git diff --stat` for Step 4 showed.

## At work

Find a class in your team's code with more than one reason to change: a component that fetches, transforms and renders, or a handler that validates, computes and saves. Write characterization tests for it, or find the tests that pin it, and propose the split in a short doc or a review comment. Log the kind of change and the role of who reviewed it in `notes/work-log.md`, in general terms.
