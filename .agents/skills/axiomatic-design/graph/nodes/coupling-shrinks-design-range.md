---
id: coupling-shrinks-design-range
type: claim
title: Coupling shrinks the design range
summary: The deck claims that coupling decreases the design range and thus robustness: every element off the diagonal uses up part of the variation that an FR allows.
sources: suh-ch10 s20-s22
---

The claim is the title of slide 22: "Coupling decreases the design range and thus robustness!!" The deck builds it up over three slides.

Slide 20 sets the scene. Most engineered systems must satisfy many FRs at each level, and "the relationship between the FRs determines how difficult it will be to satisfy the FRs within the desired certainty and thus complexity."

Slide 21 shows the trouble: "If FRs are not independent from each other, the following situation may exist." It draws two plots. In the plot for FR1, the system range overlaps the design range only in part, and an arrow pushes the system range toward the design range. In the plot for FR2, the system range lies beside its design range, and an arrow pushes it further away. The change that helps FR1 harms FR2.

Slide 22 gives the formulas for three FRs:

```
Uncoupled                  Decoupled
ΔDP1 = ΔFR1 / A11          ΔDP1 = ΔFR1 / A11
ΔDP2 = ΔFR2 / A22          ΔDP2 = (ΔFR2 − |A21·ΔDP1|) / A22
ΔDP3 = ΔFR3 / A33          ΔDP3 = (ΔFR3 − |A31·ΔDP1| − |A32·ΔDP2|) / A33
```

The slide prints the formulas without comment. Read with the title, ΔFR is the variation that an FR allows and ΔDP is the variation that its DP may then have. In the [uncoupled design](uncoupled-design.md) the whole allowance of FR2 is available to DP2. In the [decoupled design](decoupled-design.md) the variation of DP1 already uses up the part |A21·ΔDP1|, and DP2 gets what is left. Each further element off the diagonal takes another part.

Two things follow from the formulas. A decoupled design satisfies the [Independence Axiom](independence-axiom.md) and still pays this price, so an uncoupled design is the more robust of the two. And the more elements lie off the diagonal, the less room remains, which gives a reason to prefer designs with few of them.

![Adjusting for FR1 moves the system range of FR2 away from its design range](../../visuals/coupling-range.svg)

## Links

- supports: [Independence Axiom](independence-axiom.md)
- requires: [design range](design-range.md), [design matrix](design-matrix.md)
- leads-to: [complexity](complexity.md)
