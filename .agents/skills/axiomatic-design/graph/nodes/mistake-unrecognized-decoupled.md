---
id: mistake-unrecognized-decoupled
type: pitfall
title: Mistake ii: not recognizing a decoupled design
summary: A design looks coupled because its matrix is written in an unlucky order. Reordering rows and columns shows a triangle and the order in which to set the DPs.
sources: suh-ch10 s22 s66 s81
skills: axiomatic-review
---

Slide 81 lists the mistake in four words: "Not Recognizing a Decoupled Design". The deck says no more at that place. Its [refrigerator example](ex-refrigerator.md) shows what the mistake looks like.

The freezer has three FRs and three DPs. Slide 66 gives the relations between them. Written in the order of the indices, the relations give this matrix:

|      | DP11 | DP12 | DP13 |
|------|------|------|------|
| FR11 | X    | X    | 0    |
| FR12 | 0    | X    | 0    |
| FR13 | 0    | X    | X    |

One X lies above the diagonal and one below it. In this order the matrix is neither diagonal nor triangular, and it looks like a [coupled design](coupled-design.md).

Slide 66 writes the same relations with FR12 and DP12 first:

|      | DP12 | DP11 | DP13 |
|------|------|------|------|
| FR12 | X    | 0    | 0    |
| FR11 | X    | X    | 0    |
| FR13 | X    | 0    | X    |

Now the matrix is lower triangular, and the deck concludes: "Equation (a) indicates that the design is a decoupled design." The deck prints only this second matrix. The first one above is the same content in the order of the indices.

A designer who misses the triangle makes one of two errors. Either the designer rejects a design that satisfies the [Independence Axiom](independence-axiom.md). Or the designer keeps the design and sets its DPs in an order that the matrix does not allow, so that each setting disturbs an FR that was already met. In a [decoupled design](decoupled-design.md) the order is part of the design (slide 22).

**Check.** Before a design is called coupled, try to reorder the rows and columns of its matrix into a triangle. The method and the tool are in [DP sequence](dp-sequence.md).

## Links

- part-of: [common mistakes](common-mistakes.md)
- contrasts-with: [coupled design](coupled-design.md)
- requires: [design matrix](design-matrix.md)
