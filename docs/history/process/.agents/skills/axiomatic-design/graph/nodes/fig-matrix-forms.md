---
id: fig-matrix-forms
type: figure
title: Figure: three forms of the design matrix
summary: Three 3 by 3 design matrices side by side: diagonal (uncoupled), triangular (decoupled) and any other form (coupled), with what each means for the order of setting DPs.
sources: suh-ch10 s12 s15 s22; homay-2026 p5
skills: axiomatic-decompose axiomatic-review
---

![Three design matrices with FR rows and DP columns: uncoupled, decoupled and coupled](../../visuals/matrix-forms.svg)

Each grid is a [design matrix](design-matrix.md). A row is an FR and a column is a DP. An X means that changing this DP changes this FR. A 0 means that it does not.

- **Uncoupled.** The X marks lie only on the diagonal. Each FR answers to one DP, so the DPs can be set in any order. See [uncoupled design](uncoupled-design.md).
- **Decoupled.** The X marks fill a triangle. DP1 also changes FR2 and FR3, but when DP1 is set first, DP2 can correct FR2 without touching FR1 again. The order DP1, DP2, DP3 is the [DP sequence](dp-sequence.md). See [decoupled design](decoupled-design.md).
- **Coupled.** X marks lie on both sides of the diagonal. Whatever DP is set last disturbs an FR that was set before, so no order works. See [coupled design](coupled-design.md).

The colours repeat what the positions say. A green X on the diagonal is the DP that was chosen for that FR. An orange X is a side effect that the order absorbs. A red, hatched X is a side effect that no order absorbs.

**What is redrawn.** Slide 12 of the deck shows the three forms with elements A11 to A33 and says only "all other design matrices" for the coupled case. Slide 15 shows them as 2 by 2 matrices with X and O. The lines about the order come from the equations of slide 22. The coupled example is the one in Eq. 3 of the paper (page 5). The paper draws the decoupled matrix as an upper triangle and the deck as a lower triangle; either triangle is decoupled, and the drawing uses the deck's. The cell colours and the legend are ours.

## Links

- depicts: [design matrix](design-matrix.md), [uncoupled design](uncoupled-design.md), [decoupled design](decoupled-design.md), [coupled design](coupled-design.md), [DP sequence](dp-sequence.md)
