---
id: dp-sequence
type: method
title: DP sequence
summary: In a decoupled design, set the DPs in the order of the triangular matrix: start with the FR whose row has a single X, then go down row by row.
sources: suh-ch10 s12 s22 s66
skills: axiomatic-decompose axiomatic-review
---

A [decoupled design](decoupled-design.md) keeps its FRs independent only when the DPs are set in the right order. For the lower triangular matrix of slide 12 the order can be read from the rows:

```
| FR1 |   | A11  0   0  | | DP1 |
| FR2 | = | A21 A22  0  | | DP2 |
| FR3 |   | A31 A32 A33 | | DP3 |
```

1. Row 1 has one element. Set DP1 so that FR1 is met.
2. Row 2 holds DP1 and DP2. DP1 is now fixed, so set DP2 so that FR2 is met.
3. Row 3 holds all three. DP1 and DP2 are fixed, so set DP3 so that FR3 is met.

The formulas of slide 22 follow the same order. The line for ΔDP2 uses ΔDP1, and the line for ΔDP3 uses ΔDP1 and ΔDP2.

The matrix also shows what a later change costs. A change to DP1 can move FR2 and FR3, so DP2 and DP3 must be set again. A change to DP3 moves nothing else.

**Finding the order.** The triangle may be hidden. Rows and columns can be moved freely, because the order in which FRs and DPs are written carries no meaning. Slide 66 does this for the freezer of the [refrigerator](ex-refrigerator.md). With FR12 and DP12 put first, the matrix is lower triangular:

|      | DP12 | DP11 | DP13 |
|------|------|------|------|
| FR12 | X    | 0    | 0    |
| FR11 | X    | X    | 0    |
| FR13 | X    | 0    | X    |

The deck concludes that "the design is a decoupled design." The sequence is DP12 (the air circulation) first. DP11 and DP13 follow in either order, because neither affects the other's FR.

When no reordering gives a triangle, the design is [coupled](coupled-design.md).

The tool searches for the order: `python3 ../../tools/adx.py matrix <file>`.

## Links

- requires: [design matrix](design-matrix.md)
- fixes: [not recognizing a decoupled design](mistake-unrecognized-decoupled.md)
