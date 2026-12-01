---
id: constraint
type: concept
title: Constraint (C)
summary: A bound on the acceptable solutions. Constraints come in two kinds, input and system, and unlike FRs they do not have to be independent.
sources: suh-ch10 s6 s41 s48; homay-2026 p4 p9
skills: axiomatic-formulate axiomatic-decompose
---

The deck defines the term on slide 6: "Constraints (Cs) are bounds on acceptable solutions."

Slide 48 adds how constraints differ from [functional requirements](functional-requirement.md): they "provide the bounds on the acceptable design solutions and differ from the FRs in that they do not have to be independent."

There are two kinds (slides 6 and 48):

- An [input constraint](input-constraint.md) is imposed as part of the design specifications.
- A [system constraint](system-constraint.md) is imposed by the system in which the design solution must function.

The [design process](design-process.md) places constraints around synthesis: the designer satisfies the FRs with DPs "within given constraints" (slide 41).

The paper defines constraints as "the limiting values, conditions, or bounds on acceptable solutions" (page 4) and ties each kind to a place in the design. Input constraints are defined in the customer domain, and every proposed design must satisfy them. System constraints result from the DPs that were already chosen, and they show up in the FRs of the lower levels (page 9).

For the reading in software see [constraints in software](sw-constraints.md).

## Links

- contrasts-with: [functional requirement](functional-requirement.md)
- part-of: [Axiomatic Design](axiomatic-design.md)
