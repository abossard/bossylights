---
id: fr-dp-hierarchy
type: concept
title: FR and DP hierarchy
summary: The two trees that zigzagging builds: FRs in the functional domain and DPs in the physical domain, with one DP for each FR at every level.
sources: suh-ch10 s14 s15 s57 s67; homay-2026 p4 p7
skills: axiomatic-decompose
---

[Zigzagging](zigzagging.md) leaves two trees behind. Slide 14 calls them the "hierarchical FR-DP structure", and slide 57 draws them side by side: the FR hierarchy in the functional domain and the DP hierarchy in the physical domain.

The tree of slide 57:

```
FR                          DP
├─ FR1                      ├─ DP1
│  ├─ FR11                  │  ├─ DP11
│  └─ FR12                  │  └─ DP12
│     ├─ FR121              │     ├─ DP121
│     ├─ FR122              │     ├─ DP122
│     └─ FR123              │     └─ DP123
│        ├─ FR1231          │        ├─ DP1231
│        └─ FR1232          │        └─ DP1232
└─ FR2                      └─ DP2
```

The figures show three properties:

- The trees mirror each other. Every FR has a DP with the same index.
- The depth is uneven. A branch ends where, in the paper's words, "no further breakdown is needed" (page 4). On slide 57, FR2 and FR11 have no children.
- The index tells the place. A child adds one digit to the index of its parent, so FR12 is the second child of FR1. The paper writes the same with dots: FR1.1, FR1.2 (page 7).

The paper names the levels. The [essential FRs](essential-fr.md) "appear at the very top" (page 7), and every FR below them is a [derived FR](derived-fr.md).

Each level has its own [design matrix](design-matrix.md). The leaves can also be put into one full matrix for the whole design, as slide 67 does for the five leaf FRs and DPs of the [refrigerator](ex-refrigerator.md).

Two designs with the same top FRs and different trees are [equivalent designs](equivalent-and-identical-designs.md).

Slide 15 draws a small probability curve under each leaf of such a tree and one at the top. The deck gives no comment on that picture.

## Links

- requires: [zigzagging](zigzagging.md)
- part-of: [Axiomatic Design](axiomatic-design.md)
