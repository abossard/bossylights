---
id: ontological-asymmetry
type: claim
title: Ontological asymmetry in design decomposition
summary: A change to an essential FR changes the DPs and everything below them. A change to a DP never changes an essential FR. So an error or a coupling at the first level runs through the whole design.
sources: homay-2026 p7 p8 p12 p13
skills: axiomatic-formulate
---

The paper describes a one-way dependence at the top of the decomposition:

"This 'ontological asymmetry in design decomposition' arises only between essential FRs and first-level DPs: changes to the essential FRs affect the selected set of DPs, but not vise versa." (page 7)

Spelled out:

- When an [essential FR](essential-fr.md) changes, the DPs chosen for it change, and the change ripples through every level of the decomposition below.
- When a high-level DP changes, the [derived FRs](derived-fr.md) below it change. The essential FRs stay as they are.
- A modification of a DP or of a lower-level FR "cannot retroactively alter" the essential FRs (page 8).

The paper uses two words from philosophy for the two sides. Essential FRs are comparatively solution-neutral "and therefore ontological". Derived FRs are largely solution-contingent "and thus epistemological" (page 7). The paper does not define the two words further. In its use, the first side is about what the system is, and the second is about what the designer knows and has chosen so far.

**The consequence.** The paper draws one practical conclusion. Independence must be preserved at the first level, because "any coupling introduced here propagates irreversibly through the decomposition, increasing information content and system complexity" (page 8). See [Independence Axiom](independence-axiom.md), [information content](information-content.md) and [complexity](complexity.md).

[Theorem S3](theorem-s3.md) states the matching result for errors: a wrong first-level FR cannot be put right further down.

## Links

- requires: [essential FR](essential-fr.md), [derived FR](derived-fr.md)
- supports: [designer invariance](designer-invariance.md)
- refines: [FR and DP hierarchy](fr-dp-hierarchy.md)
