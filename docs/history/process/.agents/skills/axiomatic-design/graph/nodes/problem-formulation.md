---
id: problem-formulation
type: method
title: Problem formulation
summary: Translate customer needs and input constraints into a minimum set of independent first-level FRs. It is done when each FR has its design range and its constraints.
sources: homay-2026 p1 p3 p4 p5
skills: axiomatic-formulate
---

Problem formulation is the first [mapping](mapping.md) of Axiomatic Design: from the customer domain, which the paper calls the business domain, to the functional domain. Its result is the set of [essential FRs](essential-fr.md).

The paper calls it "arguably the most critical step in every design framework" and says that it is often overlooked, misunderstood or done badly. A poorly formulated problem leads to a design that is unacceptable or more complex than it needs to be (page 4).

**Why it is hard.** The two axioms and the design equations can only be applied once the essential FRs exist. They evaluate a design; they do not tell the designer how to turn needs into FRs. Evaluation is deductive, and formulation depends on inductive and abductive inference ([inference modes](inference-modes.md)). The designer often has to state the problem from observations that are partly incomplete.

**What the designer does.** The paper gives no numbered procedure. Collected from its sections, the work is:

1. Capture the needs as [customer attributes](customer-attribute.md), together with the [input constraints](input-constraint.md).
2. Translate them, in a [solution-neutral](solution-neutral.md) environment, into FRs at the [level of abstraction](abstraction-level.md) where the functions are independent and none can be left out ([non-substitutability test](non-substitutability-test.md)).
3. Keep the set minimal. The FRs must be independent of each other.
4. Let each FR take up its input constraints and its [design range](design-range.md) ([acceptance](fr-acceptance.md)).

**When it is done.** Formulation "is completed when the design range for the FRs, along with the relevant constraints, has been defined" (page 4).

The paper adds a requirement on the result. Practitioners from different disciplines must be able to make consistent judgments from it about what the system must accomplish ([designer invariance](designer-invariance.md)).

## Links

- part-of: [design process](design-process.md)
- refines: [mapping](mapping.md)
- requires: [customer attribute](customer-attribute.md), [input constraint](input-constraint.md), [inference modes](inference-modes.md)
- leads-to: [essential FR](essential-fr.md)
