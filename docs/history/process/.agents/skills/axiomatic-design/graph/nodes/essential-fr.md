---
id: essential-fr
type: concept
title: Essential FR
summary: The paper's name for a first-level FR: minimal, non-substitutable and solution-neutral. It comes from the needs alone and stays the same whatever design is chosen.
sources: homay-2026 p3 p7 p8 p12
skills: axiomatic-formulate
---

The paper renames the first-level FRs. It calls them essential FRs "because this term better conveys their foundational role" (page 3). Every other FR is a [derived FR](derived-fr.md).

An essential FR has four properties in the paper:

- **It comes from the needs.** It is obtained by translating customer needs and [input constraints](input-constraint.md) directly, before any design decision. In the paper's notation it emerges from KW, the knowledge of what is wanted ([design knowledge](design-knowledge.md)).
- **It is solution-neutral.** It states the functional intent "before any commitment to a physical embodiment" (page 8). See [solution-neutral](solution-neutral.md).
- **It cannot be substituted.** Take it away or replace it, and the system is a different kind of system ([non-substitutability test](non-substitutability-test.md)).
- **It belongs to a minimal set.** The essential FRs are the smallest set of independent requirements that covers the needs.

The essential FRs sit at the top of the [FR and DP hierarchy](fr-dp-hierarchy.md). They define the boundary of the design in the functional domain and anchor the [Independence Axiom](independence-axiom.md) at the highest level. They determine which DPs are admissible at the first level, and they stay unchanged across alternative designs as long as the customer needs are unchanged (page 12). The paper calls this their ontological priority; see [ontological asymmetry](ontological-asymmetry.md).

The paper holds that the essential FRs should be the same for every designer who starts from the same needs and constraints ([designer invariance](designer-invariance.md)).

![Essential FRs emerge from the business domain and are decomposed into derived FRs](../../visuals/essential-fr-emergence.svg)

## Links

- is-a: [functional requirement](functional-requirement.md)
- contrasts-with: [derived FR](derived-fr.md)
- judged-by: [non-substitutability test](non-substitutability-test.md), [solution-neutral](solution-neutral.md), [abstraction level](abstraction-level.md)
- requires: [customer attribute](customer-attribute.md), [acceptance of essential FRs](fr-acceptance.md)
