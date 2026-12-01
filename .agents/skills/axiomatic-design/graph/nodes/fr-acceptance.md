---
id: fr-acceptance
type: method
title: Acceptance of essential FRs
summary: An essential FR is complete when it states the what together with its input constraints and its design range. Capture both during formulation and not later.
sources: homay-2026 p4 p9 p10
skills: axiomatic-formulate
---

The paper asks when an [essential FR](essential-fr.md) is finished. Its answer: when the FR has absorbed the [input constraints](input-constraint.md) and the allowable [design range](design-range.md).

**The rule.** Input constraints are defined in the customer domain and become part of the essential FRs. "It is crucial that essential FRs explicitly absorb input constraints during problem formulation, as delaying their capture to a later stage could result in poor problem formulation." (page 9)

**Steps.** For each essential FR:

1. Name the what: the function that the system must perform.
2. Attach the input constraints that apply to this function.
3. Attach the design range: the band of values inside which the function counts as satisfied.

**Completion.** [Problem formulation](problem-formulation.md) at the level of the essential FRs is complete once the input constraints and the allowable design ranges have been captured.

**The paper's example.** A customer needs a system that reports a tank level. The what is to measure the level, the input constraint is continuous execution, and the design range is 10 ms to 50 ms. The FR reads: "Measure the tank level continuously within 10 ms to 50 ms." See [tank level](ex-tank-level.md).

**What stays out.** [System constraints](system-constraint.md) belong to one particular design. They result from the chosen DPs and are reflected in the [derived FRs](derived-fr.md), so they are not part of an essential FR.

**A strategy that the paper recommends.** Optimize the input constraints before the problem is formulated. They can change both how many essential FRs there are and how good they are, and so they affect the whole design.

## Links

- part-of: [problem formulation](problem-formulation.md)
- requires: [input constraint](input-constraint.md), [design range](design-range.md)
