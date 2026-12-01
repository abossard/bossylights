---
id: functional-requirement
type: concept
title: Functional requirement (FR)
summary: What the design must achieve. The FRs are a minimum set of independent requirements that completely characterizes the functional needs of the design.
sources: suh-ch10 s6 s14 s17 s28 s48; homay-2026 p3
skills: axiomatic-formulate axiomatic-decompose axiomatic-review
---

The deck defines the term on slide 6: "Functional requirements (FRs) are a minimum set of independent requirements that completely characterizes the functional needs of the product (or software, organizations, systems, etc.) in the functional domain. By definition, each FR is independent of every other FR at the time the FRs are established."

Slide 14 gives the short form. An FR is "what we want to achieve", and the FRs are "a minimum set of requirements a system must satisfy."

The definition carries four conditions:

- Minimum. The set holds no requirement that the needs do not call for.
- Independent. Each FR is independent of every other FR when the set is written. The [Independence Axiom](independence-axiom.md) asks that the chosen design keep them so.
- Complete. Together the FRs characterize all the functional needs.
- Functional. An FR says what must be achieved and leaves the how to the [design parameters](design-parameter.md). Slide 28 says that FRs "must be defined in a solution neutral environment"; see [solution-neutral](solution-neutral.md).

An FR "must be satisfied within the design range" (slide 17), so a complete FR comes with its [design range](design-range.md).

FRs differ from [constraints](constraint.md). Constraints bound the acceptable solutions and "do not have to be independent" (slide 48).

FRs fill the second of the [four domains](four-domains.md) and form a hierarchy. The paper calls the top level the [essential FRs](essential-fr.md) and every lower level the [derived FRs](derived-fr.md). It treats the writing of the top level as a step of its own, [problem formulation](problem-formulation.md).

## Links

- part-of: [four domains](four-domains.md)
- maps-to: [design parameter](design-parameter.md)
- requires: [design range](design-range.md)
- contrasts-with: [constraint](constraint.md)
