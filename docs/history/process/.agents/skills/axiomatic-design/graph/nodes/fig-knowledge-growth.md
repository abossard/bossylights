---
id: fig-knowledge-growth
type: figure
title: Figure: how design knowledge grows from level to level
summary: At each level the knowledge of what is wanted joins the knowledge of how to do it. The chosen DPs add system constraints, which narrow what can be wanted at the next level.
sources: homay-2026 p6
skills: axiomatic-formulate axiomatic-decompose
---

![Two rows of boxes: KW joined with KH yields KD, and the system constraints of the chosen DPs narrow the KW of the next level](../../visuals/knowledge-growth.svg)

The paper describes [design knowledge](design-knowledge.md) with three formulas and no figure. This drawing is ours. It lays the formulas out as two levels of a decomposition.

```
KW ∪ KH ⊢ KD
KW′ = KW ∩ Csys
KH ∪ (KW ∩ Csys) ⊢ KD
```

KW is the knowledge of what is wanted. KH is the knowledge of how it can be done. KD is the design knowledge that the two yield together. Csys stands for the [system constraints](system-constraint.md) that appear once DPs are chosen.

The top row is one level. The designer joins KW and KH, and the result is KD.

The arrow that leaves KD carries the system constraints of the chosen DPs down to the next level. There they cut a piece out of KW: the hatched piece is what the earlier choices have ruled out. What is left is KW′, a narrower what.

The bottom row repeats the step with the narrower what. The KD on the right has grown, because it now also holds the constraints.

The point of the picture is the shrinking blue box. Every level leaves fewer free choices, and the paper argues that this is what keeps later design decisions from being arbitrary. At the very first step the box is at its widest and there is no KH and no Csys to lean on, which is why [problem formulation](problem-formulation.md) is the hard part.

**What is drawn from the source.** The three formulas and the meaning of the four symbols are from section 3.2 of the paper (page 6). The layout in two rows, the widths of the boxes and the hatched piece are our way of showing them.

## Links

- depicts: [design knowledge](design-knowledge.md), [system constraint](system-constraint.md)
