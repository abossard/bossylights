---
id: redundant-design
type: concept
title: Redundant design
summary: A design with more DPs than FRs. It may or may not violate the Independence Axiom, and the deck lists having more DPs than FRs as a common mistake.
sources: suh-ch10 s56 s71 s72 s81
skills: axiomatic-decompose axiomatic-review
---

Slide 71 defines the term as the second of three cases, under the heading "Case 2: Number of DPs > Number of FRs: Redundant Design". The text reads: "When there are more design parameters than the functional requirements, the design is called a redundant design. A redundant design may or may not violate the Independence Axiom."

Slide 72 gives an example with two FRs and five DPs and refers to "Theorem 3 in Appendix 1-A" of Suh's book. The deck does not print the theorem.

|     | DP1 | DP2 | DP3 | DP4 | DP5 |
|-----|-----|-----|-----|-----|-----|
| FR1 | A11 | 0   | A13 | A14 | A15 |
| FR2 | A21 | A22 | 0   | A24 | 0   |

The deck adds no comment. The matrix itself shows why the answer is "may or may not":

- DP2 affects only FR2. DP3 and DP5 affect only FR1.
- DP1 and DP4 affect both FRs.

A designer who holds DP1, DP4 and DP5 fixed and works with DP3 and DP2 has a diagonal matrix. A designer who works with DP1 and DP4 has a full one. Whether the FRs stay independent depends on which DPs are varied and which are held.

The [van seat](ex-van-seat.md) is a redundant design in the deck's own words: "This design has one FR ... This is a function of 10 DPs" (slide 56).

Slide 81 lists "Having more DPs than the number of FRs" as mistake iii of the [common mistakes](common-mistakes.md). See [more DPs than FRs](mistake-excess-dps.md).

The three cases by count are fewer DPs ([Theorem 1](theorem-1-insufficient-dps.md)), more DPs (this node) and equal numbers (the [ideal design](ideal-design.md)).

## Links

- judged-by: [design matrix](design-matrix.md)
- contrasts-with: [ideal design](ideal-design.md), [Theorem 1](theorem-1-insufficient-dps.md)
