# Map: reading paths through the graph

For a person who wants to understand Axiomatic Design from the two sources. Each path is a list of notes to read in order. Every note cites the slide or page that it comes from. To browse instead of reading in order, open `explorer.html` in a browser.

## The principles in twelve sentences

1. Design is the interplay between what we want to achieve and how we achieve it ([design](nodes/design.md)).
2. The work passes through four domains: customer, functional, physical and process. Each is the "how" of the one before it ([four domains](nodes/four-domains.md)).
3. A functional requirement (FR) says what the design must do. The FRs of one level are a minimum set and independent of each other ([functional requirement](nodes/functional-requirement.md)).
4. A design parameter (DP) is the thing chosen so that one FR holds ([design parameter](nodes/design-parameter.md)).
5. Axiom 1: maintain the independence of the FRs ([Independence Axiom](nodes/independence-axiom.md)).
6. The design matrix shows which DP affects which FR. Diagonal is uncoupled, triangular is decoupled and needs a fixed order, anything else is coupled and violates Axiom 1 ([design matrix](nodes/design-matrix.md)).
7. Axiom 2: minimize the information content, which is log2 of one over the probability that the design meets its FRs ([Information Axiom](nodes/information-axiom.md), [information content](nodes/information-content.md)).
8. That probability is the share of the system range, what the design delivers, that lies inside the design range, what is acceptable ([common range](nodes/common-range.md)).
9. Lower-level FRs are written only after the DP above them is chosen, by zigzagging between the domains ([zigzagging](nodes/zigzagging.md)).
10. Constraints bound the acceptable solutions and need not be independent ([constraint](nodes/constraint.md)).
11. The first-level FRs, which the paper calls essential, come from the needs alone, before any solution. They are the hardest step, and an error there cannot be repaired below ([essential FR](nodes/essential-fr.md), [Theorem S3](nodes/theorem-s3.md)).
12. The axioms judge a design by deduction. Writing the essential FRs needs induction and abduction, which is where the paper sees the limit of language models ([inference modes](nodes/inference-modes.md), [limits of LLMs](nodes/llm-limits.md)).

## Path 1: the idea in ten minutes

1. [Axiomatic Design](nodes/axiomatic-design.md): what it is for.
2. [Design](nodes/design.md): what and how.
3. [The four domains](nodes/four-domains.md), with [its drawing](nodes/fig-four-domains.md).
4. [Functional requirement](nodes/functional-requirement.md) and [design parameter](nodes/design-parameter.md).
5. [Independence Axiom](nodes/independence-axiom.md).
6. [The three forms of the matrix](nodes/fig-matrix-forms.md).
7. [Information Axiom](nodes/information-axiom.md).
8. [Design range, system range, common range](nodes/fig-ranges.md).

Check yourself: why is a triangular matrix acceptable when a full one is not?

## Path 2: Axiom 1 in depth

1. [Design equation](nodes/design-equation.md) and [design matrix](nodes/design-matrix.md).
2. [Uncoupled](nodes/uncoupled-design.md), [decoupled](nodes/decoupled-design.md), [coupled](nodes/coupled-design.md).
3. [DP sequence](nodes/dp-sequence.md): the order that a triangle demands.
4. [Coupling shrinks the design range](nodes/coupling-shrinks-design-range.md), with [its drawing](nodes/fig-coupling-shrinks-range.md).
5. Counting: [Theorem 1](nodes/theorem-1-insufficient-dps.md), [redundant design](nodes/redundant-design.md), [ideal design](nodes/ideal-design.md).
6. Worked: [refrigerator](nodes/ex-refrigerator.md), [tube bending](nodes/ex-tube-bending.md), [electrical connector](nodes/ex-electrical-connector.md).
7. [The five common mistakes](nodes/common-mistakes.md).

Check yourself: reorder the freezer matrix of the refrigerator by hand, then compare with `python3 ../tools/adx.py matrix nodes/ex-refrigerator.md`.

## Path 3: Axiom 2 in depth

1. [Design range](nodes/design-range.md), [system range](nodes/system-range.md), [common range](nodes/common-range.md).
2. [Information content](nodes/information-content.md).
3. [Bias and variance](nodes/bias-and-variance.md) and [robust design](nodes/robust-design.md).
4. Worked: [buying a house](nodes/ex-buying-a-house.md) with [its drawing](nodes/fig-house-ranges.md), then [the van seat](nodes/ex-van-seat.md).

Check yourself: why is town A out, although it is the cheapest? Compute town C's 5.0 bits by hand.

## Path 4: decomposition and the wider process

1. [Mapping](nodes/mapping.md) and [zigzagging](nodes/zigzagging.md), with [its drawing](nodes/fig-zigzag.md).
2. [The FR and DP hierarchy](nodes/fr-dp-hierarchy.md).
3. [Input constraints](nodes/input-constraint.md) and [system constraints](nodes/system-constraint.md).
4. [Equivalent and identical designs](nodes/equivalent-and-identical-designs.md).
5. [The V-model](nodes/v-model.md).
6. Into the process domain: [process design equation](nodes/process-design-equation.md) and [the concurrent engineering matrix](nodes/concurrent-engineering-matrix.md).

## Path 5: problem formulation, the paper's subject

1. [Problem formulation](nodes/problem-formulation.md).
2. [Essential FR](nodes/essential-fr.md) against [derived FR](nodes/derived-fr.md), with [the drawing](nodes/fig-essential-fr-emergence.md).
3. The tests: [non-substitutability](nodes/non-substitutability-test.md), [solution-neutral](nodes/solution-neutral.md), [acceptance](nodes/fr-acceptance.md), [abstraction level](nodes/abstraction-level.md).
4. Worked: [flying object](nodes/ex-flying-object.md), [phone](nodes/ex-phone.md), [tank level](nodes/ex-tank-level.md), [road vehicle](nodes/ex-road-vehicle.md).
5. The pitfalls: [a means inside an FR](nodes/how-in-what.md), [two FRs in one](nodes/compound-fr.md), [the narrative restated](nodes/narrative-restatement.md), [FRs from user requirements](nodes/frs-from-user-requirements.md), [premature detail](nodes/premature-detail.md).
6. Why it matters: [Theorem S3](nodes/theorem-s3.md), [ontological asymmetry](nodes/ontological-asymmetry.md), [designer invariance](nodes/designer-invariance.md).
7. The theory behind it: [design knowledge](nodes/design-knowledge.md), [inference modes](nodes/inference-modes.md), [limits of LLMs](nodes/llm-limits.md).

Check yourself: why is "landing" not an essential FR of a flying object?

## Path 6: the reading for software

These notes are this repository's reading, not the sources'.

1. [The four domains in a software project](nodes/sw-domains.md).
2. [Constraints in a software project](nodes/sw-constraints.md).
3. [Reading a design matrix for software](nodes/sw-design-matrix.md).
4. [Signs of coupling in code](nodes/sw-coupling-signals.md).
5. [Information content for software choices](nodes/sw-information-content.md).
6. [How the lens works with the other review skills](nodes/sw-related-lenses.md).
7. [The human gate at the essential FRs](nodes/human-gate.md).

## Where the sources differ or stop

- The deck calls the first domain the customer domain. The paper calls it the business domain.
- The deck draws a decoupled matrix as a lower triangle, the paper as an upper triangle. Both are triangular.
- The deck asks for FRs "in a solution neutral environment" without limit. The paper argues that this is fully possible only for the essential FRs, because every derived FR depends on a chosen DP ([solution-neutral](nodes/solution-neutral.md)).
- The deck asks several questions and gives no answer: the beverage can, the knob on the shaft, the mayor of Boston. The notes say so and do not invent an answer.
- The paper's statement about language models is an argument with citations, not a measurement.
- The deck is a first chapter. Corollaries, most theorems, and complexity theory are named and not explained ([the deck as a source](nodes/suh-ch10.md)).
