---
id: premature-detail
type: pitfall
title: Pitfall: too much detail too early
summary: Detailed requirements at the start hide what is still uncertain, freeze design decisions before they are due, and give a false sense that the problem is understood.
sources: homay-2026 p1 p11
skills: axiomatic-formulate
---

The paper opens with a sentence that Jackson gives as a crisper version of a quote by John von Neumann: "There is no sense in being precise when you don't know what you are talking about."

The paper applies it to requirements. Being overly detailed at the start of the design process, during problem formulation, has three effects (page 1):

- It obscures uncertainty.
- It freezes premature design decisions.
- It creates an illusion of understanding what needs to be done.

Together these increase the risk of misalignment and of costly changes later in development.

**What the paper sets against it.** The process starts from highly abstract requirements in a [solution-neutral](solution-neutral.md) environment. It then proceeds by decomposition, moving between the problem space and the solution space, so that the sub-requirements emerge in response to design decisions that become clearer step by step ([zigzagging](zigzagging.md)).

The paper returns to the point in its section on abstract thinking. Details may become irrelevant once the design has progressed, and "jumping into design details too early can introduce what Suh calls imaginary complexity" (page 11). See [imaginary complexity](imaginary-complexity.md).

The opposite error is to stay too coarse: [narrative restatement](narrative-restatement.md). The measure for both is the [right level of abstraction](abstraction-level.md).

## Links

- leads-to: [imaginary complexity](imaginary-complexity.md)
- violates: [solution-neutral](solution-neutral.md)
- contrasts-with: [narrative restatement](narrative-restatement.md)
