---
id: inference-modes
type: concept
title: Deductive, inductive and abductive inference
summary: Evaluating a design with the axioms is deduction. Formulating the first FRs from needs is induction and abduction, which give far less certainty.
sources: homay-2026 p4 p5 p12
---

The paper explains the difficulty of [problem formulation](problem-formulation.md) with three kinds of inference.

| Kind | What it does | Where it appears in design |
|------|--------------|----------------------------|
| Deductive | The conclusion is necessarily true when the premises are true. | Judging a design with the axioms and the design equations. |
| Inductive | A conclusion that is not necessary. It relies on statistical information, such as how often a trait was observed. The paper also describes it as relying on past experience. | Proposing FRs from earlier, similar cases. |
| Abductive | A conclusion that is not necessary. It starts from an incomplete set of observations and goes to the likeliest explanation. | Proposing the FRs that best explain what the customer needs. |

**Deduction in Axiomatic Design.** The paper's example is the [design matrix](design-matrix.md). If the matrix is diagonal, the design is [uncoupled](uncoupled-design.md). If it is triangular, the design is [decoupled](decoupled-design.md). Otherwise it is [coupled](coupled-design.md). The axioms and the design equations give the designer such deductive means to evaluate a design layer by layer.

**No such comfort at the start.** Nothing in the axioms tells the designer how to get from needs to [essential FRs](essential-fr.md). The designer has to state the problem from a mix of complete and incomplete observations in the business domain. The paper calls formulation "an abductive/inductive process" (page 12): the designer infers the most plausible essential FRs from the needs that were observed.

**After the first mapping.** Once the design has moved from the functional domain to the physical domain, the task becomes "more of a deductive matter" (page 5), and the design can go on in both directions ([bidirectional design](bidirectional-design.md)).

The paper builds its view of language models on this distinction ([limits of LLMs](llm-limits.md)).

## Links

- supports: [limits of LLMs](llm-limits.md)
- part-of: [problem formulation](problem-formulation.md)
