---
id: input-constraint
type: concept
title: Input constraint
summary: A constraint that comes with the design specifications. Every proposed design must satisfy it, and the paper asks that the essential FRs absorb it during problem formulation.
sources: suh-ch10 s6 s48; homay-2026 p4 p9 p10
skills: axiomatic-formulate
---

The deck defines the term on slide 6: "Input constraints are imposed as part of the design specifications." Slide 48 lists it as the first of the two kinds of [constraint](constraint.md).

The paper says the same in more words. Input constraints are "specific to the design goals, are imposed through design specifications and must be satisfied by all proposed designs" (page 4).

The paper then says where they belong. Input constraints "are defined in the customer domain and will be part of the essential FRs" (page 9). The [essential FRs](essential-fr.md) should absorb them during [problem formulation](problem-formulation.md), because "delaying their capture to a later stage could result in poor problem formulation." The method is in [acceptance of essential FRs](fr-acceptance.md).

The paper's [tank level example](ex-tank-level.md) shows one. The customer wants the level reported continuously, so "continuous execution" is the input constraint, and it goes into the FR: "Measure the tank level continuously within 10 ms to 50 ms." (page 10)

The paper adds one piece of advice: optimize the input constraints before problem formulation, because they can change both the number and the quality of the essential FRs (page 10).

## Links

- is-a: [constraint](constraint.md)
- contrasts-with: [system constraint](system-constraint.md)
