# Design: <what you're building, in a few words>

Status: <draft, in review, approved or superseded>
Author: <your role>
Reviewers: <roles: the owners of what this touches, security, reliability, product>
Last updated: <YYYY-MM-DD>

## Context and scope

<What exists today, what users or the business need, and what this doc covers. A reviewer who
knows nothing else should understand the problem after this section.>

## Goals and non-goals

### Goals

- <an outcome you can check, not an activity>
- <another>

### Non-goals

- <something a reader might expect that this design deliberately won't do>
- <another>

## Requirements

### Functional

- <what users and callers can do>

### Non-functional

- Latency: <a percentile and a time, such as p99 under 300 ms>
- Availability: <a percentage, such as 99.9% over 30 days>
- Scale: <users, or requests a second, now and in a year>

## Estimates

<Chapter 25's model. The first ```json block in the doc is what its checker reads, so keep this one
first. Then say which numbers change the design, and why.>

```json
{
  "inputs": {},
  "claims": {}
}
```

## Design

### Overview

<The parts and how a request moves through them. A diagram helps.>

### API

### Data model

### Flows

<The main path, and what happens when each part fails.>

## Alternatives considered

### <An alternative>

<What it is, in a sentence or two.>

- Pros: <...>
- Cons: <...>
- Why not: <the requirement or number that decided it>

### <Another alternative>

- Pros: <...>
- Cons: <...>
- Why not: <...>

## Cross-cutting concerns

### Security and privacy

### Reliability

<The SLO, as a percentage, and the failure modes.>

### Observability

### Cost

## Rollout

<Flags, migration, the steps to 100%, and how to roll back.>

## Open questions

- <what you want reviewers to decide or check>
