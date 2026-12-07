---
id: derived-fr
type: concept
title: Derived FR
summary: Every FR below the first level. It exists because of the DP chosen above it, so it is shaped by the solution and by the system constraints that the solution brings.
sources: homay-2026 p3 p6 p7 p8 p9 p10
skills: axiomatic-decompose
---

A derived FR is any FR that is not an [essential FR](essential-fr.md). The paper gives the reason for the name: the existence of a derived FR depends on the chosen "how" by which the essential FRs are satisfied (page 3).

Derived FRs come from [zigzagging](zigzagging.md). The designer picks a [design parameter](design-parameter.md) for an FR and then goes back ("zags") to the functional domain to ask what that DP must do. The answers are the FRs of the next level. In the tree of the paper's Figure 2, FR1.1, FR1.2 and so on are derived from the pair FR1 and DP1.

Three things follow in the paper:

- **A derived FR is solution-contingent.** It is partly shaped by the solution space and not only by the needs. Its formulation depends on the chosen DPs.
- **It carries system constraints.** The chosen DPs bring [system constraints](system-constraint.md), and the derived FRs reflect them (pages 9 and 10).
- **It is written with more knowledge.** A derived FR has access to all the [design knowledge](design-knowledge.md) of its level. An essential FR has only the knowledge of what is wanted.

A change of a high-level DP changes the derived FRs below it and leaves the essential FRs as they are ([ontological asymmetry](ontological-asymmetry.md)).

The paper concludes that a derived FR can no longer be fully [solution-neutral](solution-neutral.md). It allows one exception: when the design stays effectively uncoupled across levels, or when the higher-level DPs do not constrain or alter the FRs that follow (page 9).

The paper also says where language models can help: with DPs and with derived FRs ([limits of LLMs](llm-limits.md)).

## Links

- is-a: [functional requirement](functional-requirement.md)
- contrasts-with: [essential FR](essential-fr.md)
- requires: [zigzagging](zigzagging.md), [design parameter](design-parameter.md), [system constraint](system-constraint.md)
