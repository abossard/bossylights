---
id: uncoupled-design
type: concept
title: Uncoupled design
summary: A design whose matrix is diagonal. Each FR depends on exactly one DP, so every DP can be set on its own and in any order.
sources: suh-ch10 s12 s15 s22 s60 s73
skills: axiomatic-decompose axiomatic-review
---

Slide 12 gives the matrix of an uncoupled design as equation (1.4):

```
        | A11  0   0  |
[A] =   |  0  A22  0  |
        |  0   0  A33 |
```

Each FR is satisfied by one DP, and no DP touches a second FR. Slide 22 writes what that means for a change:

```
ΔDP1 = ΔFR1 / A11
ΔDP2 = ΔFR2 / A22
ΔDP3 = ΔFR3 / A33
```

Each line holds one FR and one DP. A designer can change any FR through its own DP, at any time and in any order, and no other FR moves.

An uncoupled design satisfies the [Independence Axiom](independence-axiom.md) without any condition. A [decoupled design](decoupled-design.md) satisfies it only when the DPs are set in the right order, and the formulas on the same slide show that it leaves less room for variation. See [coupling shrinks the design range](coupling-shrinks-design-range.md).

The deck gives the sum form of the [information content](information-content.md) for this case: for n FRs of an uncoupled design, the total is the sum over the FRs (slide 73).

The top level of the [refrigerator](ex-refrigerator.md) is the deck's example (slide 60). FR1 (freeze food) is met by the freezer section, FR2 (keep food cold) by the chiller section:

|     | DP1 | DP2 |
|-----|-----|-----|
| FR1 | X   | 0   |
| FR2 | 0   | X   |

## Links

- satisfies: [Independence Axiom](independence-axiom.md)
- judged-by: [design matrix](design-matrix.md)
- contrasts-with: [decoupled design](decoupled-design.md), [coupled design](coupled-design.md)
