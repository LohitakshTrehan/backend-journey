# Design review rubric

Score each line from 1 to 4, then average them. Use it to review your own design against a
reference, a colleague's doc, or a drill. A 4 is what a senior reviewer would approve without asking
for changes; a 1 means the review can't start until it's fixed.

| Dimension | 1 | 2 | 3 | 4 |
| --- | --- | --- | --- | --- |
| Problem and scope | No clear problem | Problem stated, scope vague | Problem and scope clear | Clear, with non-goals that stop the obvious follow-up questions |
| Requirements | None, or adjectives ("fast") | Some numbers | Latency, availability and scale as numbers | Numbers, with where each comes from |
| Estimates | None | Numbers without arithmetic | Arithmetic a reader can check | Checked, and they visibly change the design |
| Design clarity | A list of technologies | Parts named, flows missing | Parts and the main flow | Main flow and every failure path, at the right level of detail |
| Data | Not discussed | Tables listed | Schema, keys and access patterns | Plus consistency, retention and growth |
| Alternatives | None | Named, not compared | Each with pros and cons | Each with the requirement that decided it, including "do nothing" where it fits |
| Reliability | Not discussed | "It's replicated" | An SLO and the main failure modes | Plus detection, mitigation and how it degrades |
| Security and privacy | Not discussed | Authentication only | Authorization on every path | Plus abuse, data retention and what a leak exposes |
| Operability | Not discussed | Some metrics | Metrics, alerts and a runbook sketch | Plus rollout, rollback and migration steps |
| Writing | Hard to follow | Long or unordered | Clear | Short, ordered, and a reviewer can disagree with a specific sentence |

## Questions reviewers ask

- What happens when each dependency is slow, or down?
- Which number, if it were ten times bigger, would break this design first?
- What's the simplest version that would meet the goals? Why isn't it this one?
- Who is on call for it, and what will page them?
- How do you roll it back, and what data does a rollback leave behind?
- What can a malicious user, or a confused one, do with this API?
