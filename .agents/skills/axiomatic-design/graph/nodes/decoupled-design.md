---
id: decoupled-design
type: concept
title: Decoupled design
summary: A design whose matrix is triangular. The FRs stay independent when the DPs are set in the order that the triangle gives.
sources: suh-ch10 s12 s15 s22 s66; homay-2026 p3 p5
skills: axiomatic-decompose axiomatic-review
---

Slide 12 gives the matrix of a decoupled design as equation (1.5):

```
        | A11  0   0  |
[A] =   | A21 A22  0  |
        | A31 A32 A33 |
```

DP1 affects all three FRs, DP2 affects FR2 and FR3, and DP3 affects only FR3. The FRs can still be met one at a time, if the designer keeps to one order: set DP1 for FR1, then set DP2 for FR2 with DP1 held, then set DP3 for FR3. That order is the [DP sequence](dp-sequence.md).

Slide 22 shows the order in its formulas. Each line uses the results of the lines above it:

```
ΔDP1 = ΔFR1 / A11
ΔDP2 = (ΔFR2 − |A21·ΔDP1|) / A22
ΔDP3 = (ΔFR3 − |A31·ΔDP1| − |A32·ΔDP2|) / A33
```

The subtracted terms are the price of the elements off the diagonal. The slide prints them under the title "Coupling decreases the design range and thus robustness"; see [coupling shrinks the design range](coupling-shrinks-design-range.md).

A decoupled design satisfies the [Independence Axiom](independence-axiom.md). The paper says that the axiom "ensures that the design is either uncoupled or decoupled" (page 3) and that a triangular matrix means a decoupled design (page 5).

Either triangle counts. The deck draws the lower triangle. The paper draws the upper one in its equation 3 (page 5).

The triangle can be hidden by the order in which the FRs and DPs happen to be written. The freezer of the [refrigerator](ex-refrigerator.md) shows a lower triangle only when FR12 and DP12 are put first (slide 66). Missing such a triangle is one of the [common mistakes](mistake-unrecognized-decoupled.md).

## Links

- satisfies: [Independence Axiom](independence-axiom.md)
- requires: [DP sequence](dp-sequence.md)
- judged-by: [design matrix](design-matrix.md)
- contrasts-with: [uncoupled design](uncoupled-design.md), [coupled design](coupled-design.md)
