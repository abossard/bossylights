---
id: v-model
type: method
title: V-model of system design and development
summary: Go down the left arm from customer needs to an FR and DP hierarchy, define modules at the bottom, then go up the right arm and integrate physical parts into the detailed system.
sources: suh-ch10 s16
---

Slide 16 is titled "System Design & Development" with the subtitle "V-Model". It draws the work on a system as a V. The slide is a picture without further text. It shows ten stations and three captions.

Left arm, going down. Caption: "Build FR-DP hierarchy (Top-down)".

1. Customer needs
2. Define FRs
3. Map to DPs
4. Decompose

Bottom of the V. Caption: "Mapping DPs into physical entities".

5. Define modules

Right arm, going up. Caption: "Integrate physical entities (Bottom-up)".

6. Identify physical components
7. Establish interfaces
8. Construct local assemblies
9. Satisfy system morphology
10. Detailed system

The left arm is the part of the theory that the rest of the deck covers. Stations 2 to 4 are [zigzagging](zigzagging.md), and their result is the [FR and DP hierarchy](fr-dp-hierarchy.md).

The bottom caption separates a DP from a physical part. The DPs are first defined in the hierarchy, and only then are they mapped into physical entities, the modules. The right arm then builds the system from those entities upward.

The deck's [design process](design-process.md) lists five steps for the same work and has no bottom-up arm.

![The V-model with its ten stations and three captions](../../visuals/v-model.svg)

## Links

- requires: [zigzagging](zigzagging.md), [FR and DP hierarchy](fr-dp-hierarchy.md)
- contrasts-with: [design process](design-process.md)
- part-of: [Axiomatic Design](axiomatic-design.md)
