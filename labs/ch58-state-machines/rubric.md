# Machine-coding rubric

Score each row from 1 to 4 right after a build, before you look at the reference design. A row
that doesn't apply to a build (concurrency, for a single-threaded one) is left out. Write the
scores, the time you took and one thing to do differently in your write-up.

| Row | 1 | 2 | 3 | 4 |
| --- | --- | --- | --- | --- |
| Clarifying | Started coding at once | Asked about one rule | Listed the rules and the edge cases before coding | Also said what's out of scope, and wrote the answers down |
| Entities and responsibilities | Everything in the facade | Some classes, but one does most of the work | Each class owns one thing, and the facade only delegates | The same, and each class could be tested on its own |
| State and behavior | Flags and if-statements spread across methods | A state enum, but each method switches on it | One clear place per state's behavior (enum methods, State pattern or a table) | That, and the choice fits the problem, with a reason you can say |
| Extensibility | The follow-up needed a rewrite | The follow-up edited many files | The follow-up edited one or two places and added the rest | The follow-up mostly added code, and its edits were the ones you predicted |
| Correctness and tests | Under half the core tests pass at 90 minutes | Most pass | All pass | All pass, and you added a test of your own for a case you found |
| Naming and readability | Names like `data`, `flag2`, `handle` | Mixed | Names say what things are and do | Someone else could read it without you there |
| Concurrency | Shared state with no locking | Locks, but some access goes around them | Every shared field is guarded, and you can say by what | The same, and a test or a tool shows it holds under contention |
| Time | Core not done in 90 minutes | Core done in 90, follow-up not done in 30 | Both in time | Both in time, with minutes to tidy |

An average of 3 a row is a rough pass mark (a rule of thumb, not a published bar); the reference
designs aim for 4.
