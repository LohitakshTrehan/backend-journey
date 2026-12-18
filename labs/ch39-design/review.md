# Running a design review

A review gets the right people to find what the author missed while changing course is still cheap.
This is a script for a 45-minute mock review with two or three people, or for reviewing your own
design against a reference.

## Before the meeting

1. The author shares the doc two working days ahead, with its open questions at the top of the
   comment thread, and names what kind of review they want: "is the approach right?" early, or
   "is anything missing?" late.
2. `node checkdoc.mjs` passes, so nobody spends the meeting on missing sections.
3. Each reviewer reads it and leaves comments, marking each one: **blocking** (the design can't go
   ahead without an answer), **question**, or **nit**.

## The meeting (45 minutes)

| Minutes | What happens |
| --- | --- |
| 0 to 5 | The author restates the problem and the decision they want. No slides: everyone read the doc. |
| 5 to 25 | Blocking comments first, one at a time. For each: the reviewer states the concern, the author answers, and someone records the outcome: resolved, changed, or open with an owner. |
| 25 to 35 | Questions, as time allows. |
| 35 to 40 | Each reviewer scores the rubric, silently. |
| 40 to 45 | The decision: approved, approved with changes, or another review after named changes. |

## Roles in a mock review

- **Author:** answers, and resists defending: "I hadn't considered that" is a fine answer.
- **Reliability reviewer:** asks what fails, how it's detected, and what pages.
- **Security reviewer:** asks who can do what, and what a leaked token or a malicious input does.
- **Product reviewer:** asks whether the goals are what users need, and what the non-goals cost.

## After the meeting

Record the decision and its reasons at the top of the doc, change its Status, and close or assign
every open comment. A disagreement that stays open goes to whoever owns the decision, with both
positions written down; once decided, everyone commits to it.

## The review record

```text
Design: <title and link>
Date: <YYYY-MM-DD>
Reviewers: <roles>
Rubric average: <n> (lowest: <dimension>)
Blocking comments: <count>, resolved <count>
Decision: <approved, approved with changes, or re-review>
Changes asked for: <list>
```
