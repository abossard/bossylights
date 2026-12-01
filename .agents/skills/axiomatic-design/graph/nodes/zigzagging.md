---
id: zigzagging
type: method
title: Zigzagging
summary: Decompose by alternating between domains: choose the DP for an FR, then go back and write the child FRs that this DP needs. The chosen how shapes the next what.
sources: suh-ch10 s14 s16 s57 s61; homay-2026 p4 p6 p8
skills: axiomatic-decompose
---

Slide 14 calls decomposition "zigzagging" and describes it as the "process of developing detailed requirements and concepts by moving between functional and physical domain". Slide 57 shows the result: one tree of FRs and one tree of DPs.

The paper gives the steps (page 4):

1. Take an FR at the current level. At the top this is an [essential FR](essential-fr.md), such as FR1.
2. Zig. Go to the physical domain and identify the DP that satisfies it, DP1.
3. Write the [design equation](design-equation.md) for the level and check the [Independence Axiom](independence-axiom.md). The paper asks for this "at each level".
4. Zag. Return to the functional domain and write the sub-requirements, FR1.1 and FR1.2, "based on the chosen DP1".
5. Repeat for each new FR, until "no further breakdown is needed".

The FRs cannot be decomposed alone, because the children of an FR depend on the DP that was chosen for it. The deck's [refrigerator](ex-refrigerator.md) shows this. FR1 is to freeze food, and DP1 is the freezer section. Slide 61 then begins: "Having chosen the DP1, we can now decompose FR1", and the three child FRs are about the temperature, the uniformity and the humidity of that freezer section. The paper calls such children [derived FRs](derived-fr.md) and says that their formulation depends on the chosen DPs (page 8).

The zag also brings back knowledge. The paper notes that the designer captures the [system constraints](system-constraint.md) that the chosen DP creates, and that they narrow what can be asked for at the next level (page 6). See [design knowledge](design-knowledge.md).

The outcome is the [FR and DP hierarchy](fr-dp-hierarchy.md). In the deck's [V-model](v-model.md), zigzagging is the left arm: define FRs, map to DPs, decompose (slide 16).

![Zigzagging between the FR tree and the DP tree](../../visuals/zigzag.svg)

## Links

- refines: [mapping](mapping.md)
- requires: [design equation](design-equation.md)
- leads-to: [FR and DP hierarchy](fr-dp-hierarchy.md), [derived FR](derived-fr.md)
- part-of: [V-model](v-model.md)
