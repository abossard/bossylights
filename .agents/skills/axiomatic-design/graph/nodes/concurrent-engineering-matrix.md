---
id: concurrent-engineering-matrix
type: concept
title: Concurrent engineering matrix
summary: [C] = [A][B] carries the FRs straight to the process variables. Product and process fit together only when both matrices are diagonal or both are triangular of the same kind.
sources: suh-ch10 s10 s13 s70
---

The [design equation](design-equation.md) relates FRs to DPs through [A]. The [process design equation](process-design-equation.md) relates DPs to PVs through [B]. Putting the second into the first relates the FRs directly to the process variables:

```
{FRs} = [A] {DPs} = [A][B] {PVs} = [C] {PVs}
```

Slide 70, "Requirements for Concurrent Engineering", gives Table 1.3 with "the characteristic of concurrent engineering matrix [C]" for six pairs of [A] and [B]:

| Case | [A] | [B] | [C] = [A][B] |
|------|-----|-----|--------------|
| 1 | diagonal | diagonal | diagonal |
| 2 | diagonal | full | full |
| 3 | diagonal | lower triangular | lower triangular |
| 4 | lower triangular | lower triangular | lower triangular |
| 5 | lower triangular | upper triangular | full |
| 6 | full | full | full |

The deck gives the table and no comment. Read with the [three forms of the matrix](design-matrix.md), it says the following:

- The FRs stay independent all the way to the process only in cases 1, 3 and 4, where [C] is diagonal or triangular.
- A good product design is not enough. In case 2 the product design is uncoupled and a coupled process design spoils it.
- Two decoupled designs can make a coupled whole. In case 5 the two triangles point in opposite directions, and their product is full.

The product design and the process design must therefore be judged together, which is the point of the slide's title.

The same table, redrawn in the deck's own notation, is in [its figure node](fig-concurrent-engineering-table.md).

**Deck erratum.** The header of the table prints "[C] = [A] {B]". Read [C] = [A][B]. The slide does not print the chained equation above; it follows from slides 10 and 13.

## Links

- requires: [design equation](design-equation.md), [process design equation](process-design-equation.md)
- judged-by: [design matrix](design-matrix.md)
