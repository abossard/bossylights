---
id: design-matrix
type: concept
title: Design matrix
summary: The matrix [A] that records which DP affects which FR. Its pattern of X and 0 sorts a design into uncoupled, decoupled or coupled.
sources: suh-ch10 s10-s12 s15 s66 s71
skills: axiomatic-decompose axiomatic-review
---

The design matrix is [A] in the [design equation](design-equation.md) {FRs} = [A]{DPs} (slide 10). It has one row for each FR and one column for each DP. Element Aij says how much FRi changes when DPj changes.

For judging a design, the size of an element matters less than whether it is zero. The deck therefore often writes X for a nonzero element and 0 (or O) for a zero one (slides 15 and 66).

The pattern gives three forms (slides 12 and 15):

| Pattern | Name | Independence Axiom |
|---------|------|--------------------|
| Diagonal: each FR has one X, on the diagonal | [uncoupled](uncoupled-design.md) | satisfied |
| Triangular: every X lies on the diagonal or on one side of it | [decoupled](decoupled-design.md) | satisfied, when the DPs are set in order |
| "All other design matrices" | [coupled](coupled-design.md) | violated |

Slide 15 shows the three forms for two FRs:

```
Uncoupled      Decoupled      Coupled
| X 0 |        | X 0 |        | X X |
| 0 X |        | X X |        | X X |
```

The order of the rows and columns carries no meaning. A matrix that looks coupled can show a triangle after its rows and columns are reordered, as the freezer of the refrigerator does on slide 66. See [DP sequence](dp-sequence.md) and [the mistake of missing a decoupled design](mistake-unrecognized-decoupled.md).

The matrix does not have to be square. Fewer columns than rows always means a [coupled design](theorem-1-insufficient-dps.md), and more columns than rows means a [redundant design](redundant-design.md) (slide 71).

The designer writes a matrix at each level of the [FR and DP hierarchy](fr-dp-hierarchy.md). The process has a matrix of the same form, [B], and the product of the two is the [concurrent engineering matrix](concurrent-engineering-matrix.md).

![The three forms of the design matrix](../../visuals/matrix-forms.svg)

For the reading in software see [the design matrix in software](sw-design-matrix.md).

## Links

- part-of: [design equation](design-equation.md)
- requires: [functional requirement](functional-requirement.md), [design parameter](design-parameter.md)
