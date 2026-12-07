---
id: fig-v-model
type: figure
title: Figure: system design and development as a V
summary: Ten stations on a V: down the left arm the FR and DP hierarchy is built top-down, at the bottom modules are defined, and up the right arm the physical entities are integrated bottom-up.
sources: suh-ch10 s16
skills: axiomatic-decompose
---

![A V of ten stations from customer needs down to define modules and up to the detailed system](../../visuals/v-model.svg)

Read the V from the top left, down to the bottom, and up to the top right.

Down the left arm the designer works in the functional and physical domains:

1. Customer needs
2. Define FRs
3. Map to DPs
4. Decompose

The deck labels this arm "Build FR-DP hierarchy (Top-down)". It is the work that [zigzagging](zigzagging.md) describes.

At the bottom stands the fifth station, "Define modules", with the caption "Mapping DPs into physical entities". Here the DPs at the ends of the hierarchy are assigned to parts that can be built.

Up the right arm the parts are put together:

6. Identify physical components
7. Establish interfaces
8. Construct local assemblies
9. Satisfy system morphology
10. Detailed system

The deck labels this arm "Integrate physical entities (Bottom-up)".

The blue boxes are steps that produce FRs and DPs. The orange boxes are steps that deal with physical entities. The two grey boxes are where the work starts and where it ends.

**What is redrawn.** Slide 16 of the deck is a picture only, titled "System Design & Development" with the subtitle "V-Model". It writes the stations as labels along two sloping lines. This drawing puts each station in a box and keeps the order, the three captions and the two directions. The slide has no further text, so the short explanations above are ours. The method itself is described in [V-model](v-model.md).

## Links

- depicts: [V-model](v-model.md)
