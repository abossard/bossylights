---
id: ideal-design
type: concept
title: Ideal design
summary: A design with as many DPs as FRs that also satisfies the Independence Axiom. Equal numbers alone are not enough.
sources: suh-ch10 s57 s71 s72
skills: axiomatic-decompose axiomatic-review
---

Slide 72 defines the term as the third of three cases, under the heading "Case 3: Number of DPs = Number of FRs: Ideal Design". The text reads: "When the number of FRs and DPs are the same, the design is an ideal design, provided that the Independence Axiom is satisfied." The slide refers to "Theorem 4 in Appendix 1-A" of Suh's book and does not print the theorem.

The definition has two conditions:

1. The numbers are equal: one DP for each FR.
2. The [Independence Axiom](independence-axiom.md) holds: the [design matrix](design-matrix.md) is diagonal or triangular.

A square matrix that is full meets the first condition and fails the second. It is a [coupled design](coupled-design.md).

The title of slides 71 and 72 calls the classification "a matter of relative numbers of DPs and FRs":

| DPs compared with FRs | Name | Independence |
|-----------------------|------|--------------|
| fewer | coupled | always violated ([Theorem 1](theorem-1-insufficient-dps.md)) |
| more | [redundant](redundant-design.md) | may or may not be violated (Theorem 3) |
| equal | ideal | must be shown by the matrix (Theorem 4) |

The trees that [zigzagging](zigzagging.md) builds keep the numbers equal by construction. On slide 57 every FR has exactly one DP with the same index.

## Links

- satisfies: [Independence Axiom](independence-axiom.md)
- requires: [design matrix](design-matrix.md)
- contrasts-with: [redundant design](redundant-design.md), [Theorem 1](theorem-1-insufficient-dps.md)
