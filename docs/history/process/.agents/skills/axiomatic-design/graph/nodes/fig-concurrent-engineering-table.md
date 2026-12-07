---
id: fig-concurrent-engineering-table
type: figure
title: Table: the concurrent engineering matrix [C] = [A][B]
summary: Six combinations of a product design matrix [A] and a process design matrix [B], and the form of their product [C]. Only three combinations keep [C] diagonal or triangular.
sources: suh-ch10 s70
skills: axiomatic-review
---

The table is about designing a product and its process together. [A] relates FRs to DPs in the [design equation](design-equation.md). [B] relates DPs to PVs in the [process design equation](process-design-equation.md). Their product [C] relates the FRs straight to the PVs, and it is the [concurrent engineering matrix](concurrent-engineering-matrix.md).

Read each row as a multiplication: the form of [A], the form of [B], and the form that [C] takes.

| Case | [A] | [B] | [C] = [A][B] |
|------|-----|-----|--------------|
| 1 | diagonal | diagonal | diagonal |
| 2 | diagonal | full | full |
| 3 | diagonal | lower triangular | lower triangular |
| 4 | lower triangular | lower triangular | lower triangular |
| 5 | lower triangular | upper triangular | full |
| 6 | full | full | full |

A diagonal [C] is uncoupled, a triangular [C] is decoupled, and a full [C] is coupled. The product and its process can therefore be designed side by side only in cases 1, 3 and 4.

Case 5 is the one that surprises. Each matrix is triangular and so passes the [Independence Axiom](independence-axiom.md) alone, but the two triangles point in opposite directions and their product is full. A product design and a process design can each be acceptable and still be coupled when they are put together.

**What is redrawn.** This is Table 1.3 on slide 70 of the deck, under the title "Requirements for Concurrent Engineering". The deck writes the forms as symbols: a backslash for diagonal, LT and UT for the two triangles, X for full. The table above writes them as words. The sentences that judge the six cases are our reading of the table; the slide gives only the table and the title.

**Deck erratum.** The heading of the last column is printed as "[C] = [A] {B]". It should read [C] = [A][B].

## Links

- depicts: [concurrent engineering matrix](concurrent-engineering-matrix.md), [design equation](design-equation.md), [process design equation](process-design-equation.md)
