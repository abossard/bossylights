---
id: independence-axiom
type: axiom
title: Independence Axiom (Axiom 1)
summary: Maintain the independence of the functional requirements. A design is acceptable when each FR can be met by adjusting its own DP without pushing another FR out of range.
sources: suh-ch10 s8 s14 s15 s22 s23; homay-2026 p3 p4
skills: axiomatic-decompose axiomatic-review
---

The first axiom reads: "Maintain the independence of the functional requirements (FRs)." (deck, slide 8)

The FRs are independent by definition when the designer writes them down. The axiom asks that the chosen [design parameters](design-parameter.md) keep them independent. After the mapping, a designer must still be able to change one FR, by changing its DP, without disturbing the others.

The [design matrix](design-matrix.md) shows whether a design keeps this independence. A diagonal matrix ([uncoupled](uncoupled-design.md)) and a triangular matrix ([decoupled](decoupled-design.md)) satisfy the axiom. Every other matrix ([coupled](coupled-design.md)) violates it. The paper says the same: the axiom "ensures that the design is either uncoupled or decoupled" (page 3).

The axiom must hold at every level of the [FR and DP hierarchy](fr-dp-hierarchy.md), so the designer writes the design equation at each level while [zigzagging](zigzagging.md). The paper adds that the axiom is a way to evaluate a design and gives no help with writing the first FRs. That step is [problem formulation](problem-formulation.md).

The axiom is applied before the [Information Axiom](information-axiom.md): the second axiom chooses among the designs that pass the first.

## Links

- judged-by: [design matrix](design-matrix.md)
- requires: [functional requirement](functional-requirement.md), [design parameter](design-parameter.md)
- contrasts-with: [Information Axiom](information-axiom.md)
- part-of: [Axiomatic Design](axiomatic-design.md)
