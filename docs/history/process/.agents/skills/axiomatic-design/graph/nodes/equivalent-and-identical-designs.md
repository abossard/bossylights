---
id: equivalent-and-identical-designs
type: concept
title: Equivalent and identical designs
summary: Two designs are equivalent when they satisfy the same top-level FRs with different hierarchies, and identical when they satisfy the same FRs with the same architecture.
sources: suh-ch10 s58; homay-2026 p3 p8
---

Slide 58 defines both terms.

Equivalent design: "When two different designs satisfy the same set of the highest-level FRs but have different hierarchical architecture, the designs are defined to be equivalent designs."

Identical design: "When two different designs satisfy the same set of FRs and have the identical design architecture, the designs are defined to be identical designs."

| | Top-level FRs | Hierarchy |
|---|---|---|
| Equivalent | the same | different |
| Identical | the same | the same |

The difference lies in the [FR and DP hierarchy](fr-dp-hierarchy.md). When two designers start from the same top FRs and choose different DPs, they get different child FRs while [zigzagging](zigzagging.md), and so different trees. Their designs are equivalent.

The paper describes the same situation. Different designers "may generate different design solutions for the same set of FRs", and this variability "does not extend to the essential FRs themselves" (page 8). See [designer invariance](designer-invariance.md).

Equivalent designs are the candidates among which the [Information Axiom](information-axiom.md) chooses. The paper says that the axiom picks the best "among candidate designs (i.e., sets of DPs)" (page 3).

## Links

- requires: [FR and DP hierarchy](fr-dp-hierarchy.md)
- supports: [designer invariance](designer-invariance.md)
