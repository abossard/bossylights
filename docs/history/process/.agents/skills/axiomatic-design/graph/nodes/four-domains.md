---
id: four-domains
type: concept
title: Four domains of the design world
summary: Customer, functional, physical and process domain. Each holds a vector (CAs, FRs, DPs, PVs), and each neighbouring pair stands as what to how.
sources: suh-ch10 s3 s4; homay-2026 p3
skills: axiomatic-design axiomatic-formulate
---

The deck divides the design world into four domains (slide 3). Each domain has a characteristic vector, written in braces.

| Domain | Vector | Holds |
|--------|--------|-------|
| Customer | {CAs} | the [customer attributes](customer-attribute.md): what the customer wants |
| Functional | {FRs} | the [functional requirements](functional-requirement.md): what the design must do |
| Physical | {DPs} | the [design parameters](design-parameter.md): how the design does it |
| Process | {PVs} | the [process variables](process-variable.md): how the DPs are produced |

A [mapping](mapping.md) connects each domain to the next one. The domain on the left states what is wanted, and the domain on the right states how it is achieved. The functional domain is therefore the how of the customer domain and the what of the physical domain. The paper prints this double role under its Figure 1 (page 3).

The paper calls the first domain the business domain. It also names the three steps: translation from CAs to FRs, decomposition by [zigzagging](zigzagging.md) between FRs and DPs, and transformation from DPs to PVs (page 3).

The domains are general. Slide 4 gives the content of each domain for manufacturing, materials, software, organizations, systems and business. That table has [its own node](fig-domain-table.md), and [the software reading](sw-domains.md) starts from its software row.

![The four domains with their vectors and the three mappings](../../visuals/four-domains.svg)

## Links

- part-of: [Axiomatic Design](axiomatic-design.md)
- requires: [mapping](mapping.md)
