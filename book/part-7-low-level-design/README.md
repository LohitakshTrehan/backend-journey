# Part VII · Low-level design

Part VII is optional. It takes the code design Chapter 14 started in Node and goes all the way, in Java: objects behind interfaces and all five SOLID principles, the design patterns that pay for themselves, and concurrency down to the memory model. Then it practices them as machine-coding builds, the interview round that hands you a short spec and 90 minutes. Part VII runs from week 77 to week 85. Chapter 56 runs a little over a 6 to 8 hour week, inside its own week, because it adds Java itself to the lesson.

It ends with nine machine-coding builds, each finished in its time and scored by the rubric, and a timed mock interview on a prompt you have never seen.

| Chapter | Estimated hours | Weeks |
| --- | --- | --- |
| [56 · Objects, interfaces and SOLID](56-objects-interfaces-and-solid.md) | 8–10 | 77 |
| [57 · Design patterns that earn their place](57-design-patterns-that-earn-their-place.md) | 6–8 | 78 |
| [58 · Concurrency for machine coding](58-concurrency-for-machine-coding.md) | 12–16 | 79–80 |
| [59 · Machine coding: state machines](59-machine-coding-state-machines.md) | 6–8 | 81 |
| [60 · Machine coding: bookings and money](60-machine-coding-bookings-and-money.md) | 12–16 | 82–83 |
| [61 · Machine coding: infrastructure classes](61-machine-coding-infrastructure-classes.md) | 12–16 | 84–85 |

The labs are standalone Maven projects in `labs/`, one per chapter, in Java 21 with JUnit 5: `mvn test` inside one compiles it and runs its tests. Install Maven when the part begins, as Start here's Lab setup says; Java 21 is already on your Mac from Chapter 22. Chapters 56 to 58 teach, each with a lab in steps, as earlier parts do. Chapters 59 to 61 share one format. You get a short spec and a small facade the tests drive: one class whose few methods are the system's whole interface, like an interview's starter code. You have 90 minutes to build it. Then a second test file brings the interviewer's follow-up, a twist a good design absorbs, and a rubric scores the design as well as the tests.

Each build on the right of this map starts from one short spec, against a timer, and some point back to an earlier chapter. Press **Back** and **Next** to go through the chapters.

![Three chapters of parts, then nine builds against a timer](../images/part-7-map.png)

*[Click here to play with this interaction](../assets/part-7-map/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#714c2538-c8b3).*

Chapter 14 already taught interfaces, composition, an LRU cache and a promise task pool, and Part VII builds on them without repeating them. It moves to Java because Java's threads share memory, so Chapter 58 can teach what Node's single thread hides from you: locks, conditions, thread pools and the memory model. Your M1 is an ARM machine, which reorders memory accesses that an x86 laptop never reorders, so Chapter 58 also shows how to write and test code that stays correct on both. Part VII cites no DDIA.
