# The mock interview

A timed machine-coding round on a problem you haven't seen. Three are sealed in this folder; you'll get one of them. Don't open `prompts.md`, `followups.md`, `interviewer.md` or `after.md` until the round calls for it: reading them early spoils the round.

## The round, 90 minutes

| Minutes | What happens |
| --- | --- |
| 0 to 10 | Read the problem, ask questions, write down the rules and what's out of scope |
| 10 to 65 | Design, then build it in Java with a few tests of your own |
| 65 to 85 | The interviewer's follow-up: change the build to absorb it |
| 85 to 90 | Walk through the design, then score it |

Work in a new folder, outside `labs/`, with a copy of this lab's `pom.xml` (rename the `artifactId`) and an empty `src/`. Score yourself with the lab's `rubric.md` afterwards, before you look at anything else; then open `after.md`.

## Three ways to run it

**With Claude as the interviewer (the default).** Copy the interviewer's prompt without reading it, and paste it into a new Claude chat:

```bash
pbcopy < mock/interviewer.md
```

Then say "ready". The interviewer picks a problem, answers your questions, keeps the time if you tell it when you start and stop, gives the follow-up when you say the core is done or at minute 65, and scores the design with the rubric when you paste your code at the end. It won't write code for you.

**With a peer.** Your peer reads `interviewer.md` (and you don't), plays the interviewer, and scores you with the rubric.

**Alone.** Roll a number from 1 to 3 (`echo $((RANDOM % 3 + 1))`), start a 90-minute timer, then open `prompts.md` and read only that problem. At minute 65, open `followups.md` and read only its follow-up. You answer your own questions by writing down an assumption for each.
