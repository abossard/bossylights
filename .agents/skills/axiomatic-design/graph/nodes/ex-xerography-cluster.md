---
id: ex-xerography-cluster
type: example
title: Example: xerography machine and machine cluster
summary: Three slides introduce system design with a modular machine, a cluster of two machines that are physically coupled, and a schematic of a xerography printing machine. No FRs are given.
sources: suh-ch10 s38-s40
---

These three slides open the part of the deck on system design. They show machines and give no FRs, DPs or matrix.

Slide 38 draws one machine seen from above. A robot moves on a track between two stacks of modules. A loading station is at one end and an unloading station at the other. The caption reads "Xerography machine design" and points to Example 9.2 of Suh 2001.

Slide 39 has the title "System integration". It draws machine A and machine B side by side, joined so that a part passes from one to the other. The caption reads: "A cluster of two machines that are physically coupled to manufacture a part."

Slide 40 is a schematic of a xerography based printing machine. Light carries the original image onto a selenium coated aluminum cylinder, where the image is created. A toner container coats toner onto the charged surface of the selenium. A paper feed roll brings the paper to the cylinder, and a wiper roll follows it.

The deck uses "physically coupled" here for machines that are joined to each other. That is a statement about the hardware. A [coupled design](coupled-design.md) is a statement about the design matrix: one DP disturbs more than one FR. The deck does not say whether the FRs of the cluster are coupled.

The contents slide of the deck lists "System design" as one part of [Axiomatic Design](axiomatic-design.md). The [V-model](v-model.md) slide shows the steps of that part.

## Links

- illustrates: [Axiomatic Design](axiomatic-design.md)
- contrasts-with: [coupled design](coupled-design.md)
