---
id: design-parameter
type: concept
title: Design parameter (DP)
summary: How an FR is achieved. DPs are the key variables in the physical domain that characterize the design that satisfies the specified FRs.
sources: suh-ch10 s7 s14 s52 s59; homay-2026 p3
skills: axiomatic-decompose axiomatic-review
---

The deck defines the term on slide 7: "Design parameters (DPs) are the key physical (or other equivalent terms in the case of software design, etc.) variables in the physical domain that characterize the design that satisfies the specified FRs."

Slide 14 gives the short form. A DP is "how" the FRs will be achieved, and the DPs are the "key physical variables that characterize design solution."

DPs are chosen, and one set of [functional requirements](functional-requirement.md) can have several candidate sets of DPs. The paper calls each set a candidate design (page 3). The two axioms judge the choice: the [Independence Axiom](independence-axiom.md) by the [design matrix](design-matrix.md), which records which DP affects which FR, and the [Information Axiom](information-axiom.md) by the probability of success.

The number of DPs matters as well:

| DPs compared with FRs | Result |
|-----------------------|--------|
| fewer | always a coupled design, by [Theorem 1](theorem-1-insufficient-dps.md) |
| more | a [redundant design](redundant-design.md) |
| equal | an [ideal design](ideal-design.md), when independence holds |

The deck's examples show the form that a DP takes. In the [tube bending machine](ex-tube-bending.md), DP1 is the differential rotation of the bending rollers and DP2 is the profile of the grooves on the rollers (slide 52). In the [refrigerator](ex-refrigerator.md), DP1 is the freezer section and DP2 is the chiller section (slide 59).

A DP in turn becomes the what of the process domain, where [process variables](process-variable.md) produce it. The definition allows "other equivalent terms" for software; see [the software reading](sw-domains.md).

## Links

- part-of: [four domains](four-domains.md)
- maps-to: [process variable](process-variable.md)
- requires: [functional requirement](functional-requirement.md)
