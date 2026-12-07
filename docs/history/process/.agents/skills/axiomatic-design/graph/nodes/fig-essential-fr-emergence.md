---
id: fig-essential-fr-emergence
type: figure
title: Figure: how essential FRs emerge and are decomposed
summary: The business domain feeds the essential FRs (step 1). Each essential FR gets a DP (steps 2, 4, 6), and each DP leads back to derived child FRs (steps 3, 5, 7).
sources: homay-2026 p7
skills: axiomatic-formulate axiomatic-decompose
---

![Business domain on the left, essential FRs with their derived children in the middle, DPs on the right, and seven numbered steps](../../visuals/essential-fr-emergence.svg)

Read the drawing by its numbers.

- **Step 1** is [problem formulation](problem-formulation.md). The needs in the business domain are translated into the [essential FRs](essential-fr.md) FR1, FR2 up to FRn. No DP exists yet, so these FRs rest on the needs alone.
- **Steps 2, 4 and 6** are zigs. Each essential FR is mapped to a DP in the physical domain.
- **Steps 3, 5 and 7** are zags. From each chosen DP the designer goes back and writes the child FRs under its essential FR. These are [derived FRs](derived-fr.md).

The essential FRs have a thick solid border and the derived FRs a dashed one. The difference matters: a derived FR exists only because of the DP that was chosen above it, and a different DP would give different children. An essential FR does not depend on any DP. This is why the arrows of step 1 point only one way.

The numbers follow the paper, which finishes one essential FR before it starts the next. The dots between FR2 and FRn stand for the essential FRs that are left out.

**What is redrawn.** This is Fig. 2 of the paper (page 7), with the same boxes and the same seven numbers. Two things are changed. Step 1 is drawn as one line that branches to the three essential FRs, where the paper draws three separate arrows. The two lines of text under the drawing are ours; they are built from the paper's caption and from its sections 3.2 and 4, where the knowledge behind each step is named. That knowledge is drawn in [knowledge growth](fig-knowledge-growth.md).

## Links

- depicts: [essential FR](essential-fr.md), [derived FR](derived-fr.md), [problem formulation](problem-formulation.md), [zigzagging](zigzagging.md)
