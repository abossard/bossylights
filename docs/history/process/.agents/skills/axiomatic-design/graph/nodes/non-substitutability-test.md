---
id: non-substitutability-test
type: heuristic
title: Non-substitutability test
summary: An essential FR is a function that cannot be removed or swapped for another without changing what kind of system it is. Remove each candidate in turn and ask whether the identity survives.
sources: homay-2026 p8 p9
skills: axiomatic-formulate
---

The paper gives one test for finding [essential FRs](essential-fr.md):

"an essential FR is a non-substitutable system function: removing it or replacing it with an alternative can change the system's identity." (pages 8 and 9, punctuation adapted)

**Check.** For each candidate FR, ask two questions.

1. If the system did not do this, would people still call it the same kind of system?
2. If this function were replaced by a different one, would it still be the same kind of system?

When the answer is no, the FR is essential. When the answer is yes, the candidate is not essential. It may be a [derived FR](derived-fr.md), which belongs to one way of building the system.

**The paper's cases.**

- A road vehicle has the essential FRs go forward, go backward, stop and turn. Leave one out and the artifact is no longer a road vehicle ([road vehicle](ex-road-vehicle.md)).
- A phone must receive a call and make a call. A device that does not satisfy both cannot be called a phone ([phone](ex-phone.md)).

**Why the test carries weight.** The essential FRs capture the essential attributes of the customer needs. [Zigzagging](zigzagging.md) can produce a correct decomposition only when they are identified correctly, and [Theorem S3](theorem-s3.md) says that a mistake here cannot be repaired further down.

The paper adds that prototyping, where it is feasible, can help to identify the essential FRs correctly.

## Links

- part-of: [problem formulation](problem-formulation.md)
- requires: [functional requirement](functional-requirement.md)
