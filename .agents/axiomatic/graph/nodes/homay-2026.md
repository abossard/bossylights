---
id: homay-2026
type: source
title: Source: Homay, "A Deep Dive into Axiomatic Design, Part I: Problem Formulation" (2026)
summary: A 14-page paper on the first step of Axiomatic Design. It names the first-level FRs essential FRs and argues that they are solution-neutral, the same for every designer, and hard for LLMs to find.
sources: homay-2026 p1-p14
---

Aydin Homay, Technische Universität Dresden. arXiv:2605.25735v1 [cs.AI], 25 May 2026. 14 pages with 22 references. Locators in this graph are page numbers, written `p1` to `p14`.

**The argument in five sentences.**

1. [Problem formulation](problem-formulation.md), the step from customer needs to first-level FRs, is the most critical step of the method and the one that the axioms do not help with, because the axioms evaluate and formulation has to infer ([inference modes](inference-modes.md)).
2. The first-level FRs deserve their own name, [essential FRs](essential-fr.md); all others are [derived FRs](derived-fr.md).
3. Essential FRs come from the needs alone, are solution-neutral and cannot be substituted, so every designer should arrive at the same ones ([designer invariance](designer-invariance.md)).
4. Dependence runs one way: essential FRs shape the DPs and everything below, never the reverse, so an error or a coupling at the top cannot be repaired below ([ontological asymmetry](ontological-asymmetry.md), [Theorem S3](theorem-s3.md)).
5. Finding essential FRs takes abstract thinking at the [right level](abstraction-level.md) and abductive inference, which current language models do poorly ([limits of LLMs](llm-limits.md)).

| Pages | Section | Start at |
|-------|---------|----------|
| 1 to 3 | 1 Introduction | [premature detail](premature-detail.md), [treat cancer](ex-treat-cancer.md) |
| 3, 4 | 2 Background: domains, constraints, zigzagging | [four domains](four-domains.md), [constraint](constraint.md), [zigzagging](zigzagging.md) |
| 4 to 6 | 3 Intrinsic difficulty of problem formulation | [inference modes](inference-modes.md), [bidirectional design](bidirectional-design.md), [design knowledge](design-knowledge.md) |
| 7 to 10 | 4 Essential functional requirements | [essential FR](essential-fr.md), [non-substitutability test](non-substitutability-test.md), [solution-neutral](solution-neutral.md), [acceptance](fr-acceptance.md), [creativity](creativity.md) |
| 10 to 12 | 5 Abstract thinking | [abstraction level](abstraction-level.md), [how in the what](how-in-what.md), [flying object](ex-flying-object.md) |
| 12 | 6 What LLMs can and cannot | [limits of LLMs](llm-limits.md) |
| 12, 13 | 7 Conclusion | [ontological asymmetry](ontological-asymmetry.md) |

The paper has two figures: the mapping between the domains ([four domains](fig-four-domains.md)) and the emergence of essential FRs ([figure](fig-essential-fr-emergence.md)).

**Limits.**

- It is a position paper. It argues from Suh's three books (1990, 2001, 2005) and from examples, and it reports no experiment and no study with designers.
- Its claim about language models rests on cited work, not on a test of its own.
- It covers only the first level. Decomposition and the influence of essential FRs on modular design are left to future work.
- Its examples are short. Most give a list of FRs without ranges or a design matrix.
- It differs from the deck in wording: "business domain" for the customer domain, and an upper triangle for the decoupled matrix.
