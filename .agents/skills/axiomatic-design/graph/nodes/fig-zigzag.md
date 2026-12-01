---
id: fig-zigzag
type: figure
title: Figure: zigzagging between the FR tree and the DP tree
summary: An FR tree and a DP tree side by side. Numbered arrows show the order: map the FRs of a level to DPs (zig), then write the child FRs from the chosen DP (zag).
sources: suh-ch10 s14 s57; homay-2026 p4 p7
skills: axiomatic-decompose
---

![FR tree on the left, DP tree on the right, numbered zig and zag arrows between them](../../visuals/zigzag.svg)

The left panel is the functional domain and holds the FR tree. The right panel is the physical domain and holds the DP tree. Together the two trees are the [FR and DP hierarchy](fr-dp-hierarchy.md). Every FR has one DP at the same place in the other tree: FR12 belongs to DP12.

Follow the numbers to read the order of the work:

1. Zig. Choose DP1 and DP2 for FR1 and FR2.
2. Zag. Go back to the functional domain and write FR11 and FR12. They are the things that DP1 must do, so they cannot be written before DP1 is chosen.
3. Zig. Choose DP11 and DP12.
4. Zag. Write FR121 and FR122 from DP12.
5. Zig. Choose DP121 and DP122.

A solid arrow is a zig and a dashed arrow is a zag. The design equation is written at each zig, so the [Independence Axiom](independence-axiom.md) is checked level by level. The drawing stops at three levels; a real decomposition stops where a DP can be built without further design.

**What is redrawn.** Slide 57 of the deck (after Figure 1.3 in Suh 2001) shows the two trees in two rounded areas with dashed arrows crossing between them. Slide 14 shows the same idea with a deeper tree. This drawing keeps the two areas and the FR11, FR12 numbering of the deck, cuts the trees to three levels, and adds the numbers on the arrows. The paper describes the same steps in section 2.2 (page 4) and numbers them in its Fig. 2 (page 7), which is redrawn in [essential FR emergence](fig-essential-fr-emergence.md).

## Links

- depicts: [zigzagging](zigzagging.md), [FR and DP hierarchy](fr-dp-hierarchy.md)
