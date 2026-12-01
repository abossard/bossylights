---
id: design-equation
type: equation
title: Design equation
summary: {FR} = [A]{DP}. The vector of FRs equals the design matrix times the vector of DPs. Element Aij says how much FRi changes when DPj changes.
sources: suh-ch10 s10 s11 s13; homay-2026 p4
skills: axiomatic-decompose
---

Slide 10 writes the relationship between the [functional requirements](functional-requirement.md) and the [design parameters](design-parameter.md) as an equation:

```
{FRs} = [A] {DPs}
```

The same equation in differential form:

```
{dFRs} = [A] {dDPs}
```

[A] is the [design matrix](design-matrix.md). Its elements are the partial derivatives:

```
Aij = ∂FRi / ∂DPj
```

For three FRs and three DPs, slide 11 writes the matrix and the equation out:

```
        | A11 A12 A13 |
[A] =   | A21 A22 A23 |
        | A31 A32 A33 |

FR1 = A11 DP1 + A12 DP2 + A13 DP3
FR2 = A21 DP1 + A22 DP2 + A23 DP3
FR3 = A31 DP1 + A32 DP2 + A33 DP3
```

Read a row to see every DP that affects one FR. Read a column to see every FR that one DP affects. A zero at Aij means that DPj has no effect on FRi. The pattern of zero and nonzero elements sorts the design into [uncoupled](uncoupled-design.md), [decoupled](decoupled-design.md) or [coupled](coupled-design.md).

The paper asks that the designer write this equation at each level while [zigzagging](zigzagging.md), "to ensure the Independence Axiom is satisfied" (page 4).

The mapping from DPs to process variables has an equation of the same form, the [process design equation](process-design-equation.md) (slide 13).

**Deck erratum.** Slide 10 prints `Aij = ∂FRi/∂DPi`. The second index must be j, as the equations of slide 11 show.

## Links

- requires: [functional requirement](functional-requirement.md), [design parameter](design-parameter.md)
- refines: [mapping](mapping.md)
- contrasts-with: [process design equation](process-design-equation.md)
