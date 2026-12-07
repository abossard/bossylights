---
id: coupled-design
type: concept
title: Coupled design
summary: Any design whose matrix is neither diagonal nor triangular. Changing a DP to fix one FR disturbs another FR, so the design violates the Independence Axiom.
sources: suh-ch10 s12 s15 s21 s23 s24 s71; homay-2026 p5 p8
skills: axiomatic-decompose axiomatic-review
---

Slide 12 defines the coupled design by exclusion: "All other design matrices", meaning every matrix that is neither diagonal nor triangular. Slide 15 shows the case for two FRs:

```
| FR1 |   | X X | | DP1 |
| FR2 | = | X X | | DP2 |
```

The paper gives a three by three example in its equation 3 and the same rule: a diagonal matrix is uncoupled, a triangular one is decoupled, and "otherwise, the design is coupled" (page 5).

```
| X X 0 |
| X X X |
| 0 X X |
```

In a coupled design no order of setting the DPs meets the FRs one after another. Slide 21 draws the result: when an adjustment moves the system range of FR1 toward its design range, it also moves the system range of FR2 away from its own. See [coupling shrinks the design range](coupling-shrinks-design-range.md).

A coupled design violates the [Independence Axiom](independence-axiom.md).

The deck names one sure cause. When a design has fewer DPs than FRs, it is always coupled; that is [Theorem 1](theorem-1-insufficient-dps.md) (slide 71).

The deck's example is the [conventional electrical connector](ex-electrical-connector.md). Slide 23 asks what is wrong with it and answers: "It violates the Independence Axiom ... It is a coupled design." The answer that the deck gives on slide 24 is a different design, the woven connector.

Before a design is called coupled, its matrix should be checked for a hidden triangle. See [DP sequence](dp-sequence.md).

The paper adds a warning about the top level. Coupling that enters among the [essential FRs](essential-fr.md) "propagates irreversibly through the decomposition" (page 8). See [ontological asymmetry](ontological-asymmetry.md).

For the signs of a coupled design in code see [coupling signals in software](sw-coupling-signals.md).

## Links

- violates: [Independence Axiom](independence-axiom.md)
- judged-by: [design matrix](design-matrix.md)
- leads-to: [coupling shrinks the design range](coupling-shrinks-design-range.md), [complexity](complexity.md)
- contrasts-with: [decoupled design](decoupled-design.md)
