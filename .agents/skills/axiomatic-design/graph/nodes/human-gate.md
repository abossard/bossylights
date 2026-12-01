---
id: human-gate
type: bridge
title: The human gate at the essential FRs
summary: Our rule for agents. An agent proposes essential FRs and a person confirms them before any decomposition, because the paper argues that this step needs abduction and that its errors cannot be repaired below.
sources: bridge; homay-2026 p9 p10 p12
skills: axiomatic-formulate axiomatic-decompose axiomatic-design
---

This node is our rule. It follows from three things that the paper says.

- Writing the [essential FRs](essential-fr.md) is inference to the best explanation of what the customer needs. The paper argues that current language models are weak at this kind of inference and often fall short on essential FRs, while they help with DPs and derived FRs ([limits of LLMs](llm-limits.md)).
- If the first FRs are wrong, no decision on a lower level can correct the error ([Theorem S3](theorem-s3.md)).
- A change to an essential FR ripples through every level below it, and nothing below can change it back ([ontological asymmetry](ontological-asymmetry.md)).

The cost of a wrong essential FR is therefore the whole design, and the party least reliable at writing it is the agent. So the agent does not decide this step alone.

What the agent does:

1. Propose the essential FRs as candidates. For each one show the need that it answers, the tests that it passed, and what was guessed.
2. Put the questions that would change an FR first, before any design.
3. Ask the person to confirm or correct the list. Decompose only after that.

When no person can answer, as in an unattended run, mark every essential FR `unconfirmed`, keep the decomposition to one level, and open the report with the list and its open questions.

Below the first level the balance changes. [Derived FRs](derived-fr.md) follow from chosen DPs, and judging a matrix is deduction. The agent can work there on its own and show its evidence.

Two limits of this rule. The paper's claim about language models is an argument with citations, dated May 2026, and not a measurement of this skill. And a person can also write a poor FR, so the gate comes with the [tests for an FR](non-substitutability-test.md) and does not replace them.

## Links

- interprets: [limits of LLMs](llm-limits.md), [Theorem S3](theorem-s3.md), [ontological asymmetry](ontological-asymmetry.md), [inference modes](inference-modes.md)
- requires: [problem formulation](problem-formulation.md)
