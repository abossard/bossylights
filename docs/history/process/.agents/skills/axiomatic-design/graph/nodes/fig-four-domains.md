---
id: fig-four-domains
type: figure
title: Figure: the four domains
summary: Customer, functional, physical and process domain in a row, with the three mappings between them and the what and how of each neighbouring pair.
sources: suh-ch10 s3; homay-2026 p3
skills: axiomatic-design axiomatic-formulate
---

![Four domains in a row, each holding its vector, with a mapping arrow between each neighbouring pair](../../visuals/four-domains.svg)

Read the drawing from left to right. Each rounded box is one of the [four domains](four-domains.md) and holds the vector that describes a design there: [customer attributes](customer-attribute.md) {CA}, [functional requirements](functional-requirement.md) {FR}, [design parameters](design-parameter.md) {DP} and [process variables](process-variable.md) {PV}.

An arrow between two boxes is a [mapping](mapping.md). The word under each arrow is the name that the paper gives to that mapping: translation from needs to FRs, decomposition by zigzagging between FRs and DPs, and transformation from DPs to PVs. The middle arrow has two heads, because [zigzagging](zigzagging.md) goes back and forth.

The two rows at the bottom show that what and how are relative. In every neighbouring pair the left domain says what is wanted and the right domain says how it is achieved. The functional domain is therefore the how of the customer domain and the what of the physical domain.

**What is redrawn.** The four boxes, the vectors and the three "mapping" arrows come from slide 3 of the deck (after Figure 1.2 in Suh 2001). The names of the mappings and the what and how rows come from Fig. 1 of the paper (page 3). The paper calls the first domain the business domain; the drawing keeps the deck's name and notes the other one. The colours are ours: blue marks the functional side and orange the physical side in every drawing of this graph.

## Links

- depicts: [four domains](four-domains.md), [mapping](mapping.md), [customer attribute](customer-attribute.md), [functional requirement](functional-requirement.md), [design parameter](design-parameter.md), [process variable](process-variable.md)
