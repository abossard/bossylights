---
id: system-constraint
type: concept
title: System constraint
summary: A constraint imposed by the system in which the solution must function. It results from DPs that were already chosen and narrows the FRs at the next level down.
sources: suh-ch10 s6 s48; homay-2026 p4 p6 p9 p10
skills: axiomatic-decompose
---

The deck defines the term on slide 6: "System constraints are constraints imposed by the system in which the design solution must function." Slide 48 lists it as the second of the two kinds of [constraint](constraint.md).

The paper explains where such a constraint comes from. System constraints "arise from the operational environment of the design and reflect decisions made during the design process in the physical domain" (page 4). They "are specific to a given design; they result from design decisions made (i.e., chosen DPs) and are reflected in the derived FRs" (page 9). The paper states the general rule on page 10: "In principle, all higher level design decisions will result in the generation of system constraints."

A system constraint therefore does not exist when the design starts. It appears during [zigzagging](zigzagging.md), each time the designer has chosen a DP and returns to the functional domain. The paper writes the effect as a formula (page 6): the knowledge of what is wanted at the next level is the earlier knowledge cut down by the system constraints.

```
K'W = KW ∩ Csys
```

The terms are explained in [design knowledge](design-knowledge.md).

One consequence follows for the lower levels. A [derived FR](derived-fr.md) is written under system constraints, so it cannot be fully [solution-neutral](solution-neutral.md) (page 9).

## Links

- is-a: [constraint](constraint.md)
- contrasts-with: [input constraint](input-constraint.md)
- leads-to: [derived FR](derived-fr.md)
