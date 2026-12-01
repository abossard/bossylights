---
id: design-knowledge
type: equation
title: Design knowledge: KW, KH and KD
summary: Knowledge of the what joined with knowledge of the how gives the design knowledge. Each chosen DP adds system constraints that narrow the what of the next level.
sources: homay-2026 p5 p6
---

The paper writes the knowledge that a designer works with as three sets.

| Symbol | Meaning |
|--------|---------|
| KW | Knowledge of the "what" that is desired, for example customer preferences and constraints. |
| KH | Knowledge of the "how", for example the candidate DPs when the designer moves between the functional and the physical domain. |
| KD | The total available knowledge: the design knowledge. |
| Csys | The [system constraints](system-constraint.md) that emerge from the chosen DPs. |

```
KW ∪ KH ⊢ KD                 what joined with how yields design knowledge
K'W = KW ∩ Csys              the next what is narrowed by the system constraints
KH ∪ (KW ∩ Csys) ⊢ KD        the design knowledge after that step
```

**How to read it along the zigzag.**

- [Problem formulation](problem-formulation.md) starts with the initial KW only. This knowledge comes from the customer attributes and the input constraints, by inductive or abductive reasoning. Its result is the set of [essential FRs](essential-fr.md).
- The "zig" into the physical domain builds KH: the designer conceives solutions and chooses DPs.
- The "zag" back can add to KH, because it captures the system constraints that the chosen DPs bring. These constraints reduce the scope of the next "what" and make it more detailed.
- A [derived FR](derived-fr.md) is therefore written with the full design knowledge of its level. An essential FR is not.

**Why it matters.** KD is updated step by step as the design is decomposed. Each step constrains both the what and the how, so fewer design decisions remain open. The paper says that this curbs arbitrariness in the design process and mitigates the "seductive flexibility" of software systems, a term that it takes from Booch. Certainty in the design decisions grows as the design advances.

![KW and KH join into KD, and Csys narrows the next KW](../../visuals/knowledge-growth.svg)

The paper gives formulas only. The drawing is ours ([figure node](fig-knowledge-growth.md)).

## Links

- requires: [zigzagging](zigzagging.md), [system constraint](system-constraint.md)
- supports: [ontological asymmetry](ontological-asymmetry.md)
- refines: [bidirectional design](bidirectional-design.md)
