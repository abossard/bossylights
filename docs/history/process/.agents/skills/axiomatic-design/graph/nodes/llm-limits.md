---
id: llm-limits
type: claim
title: What language models can and cannot do in problem formulation
summary: The paper claims that LLMs do induction well and deduction increasingly well but struggle with abduction. They can help with DPs and derived FRs and often fail at essential FRs.
sources: homay-2026 p1 p10 p12
skills: axiomatic-formulate
---

The paper closes with a short assessment of large language models (LLMs). It is a claim of May 2026 and a reader may dispute it.

**The claim.**

- Formulating [essential FRs](essential-fr.md) is an abductive and inductive process ([inference modes](inference-modes.md)). It also needs abstract thinking at the [right level](abstraction-level.md).
- LLMs "perform well in induction and are increasingly capable of deductive reasoning", and "they still struggle with abduction" (page 12).
- So a chatbot "can assist designers in identifying design parameters and even formulating derived FRs", yet such tools "often fall short when it comes to deriving the essential FRs" (page 12).

| Task | The paper's view |
|------|------------------|
| Propose [design parameters](design-parameter.md) | LLMs can assist. |
| Formulate [derived FRs](derived-fr.md) | LLMs can assist. |
| Derive essential FRs | LLMs often fall short. |

**The failure that the paper expects.** A model can easily reproduce poor formulation of the kind "receive a call over electromagnetic waves", where a design choice sits inside the FR ([how in the what](how-in-what.md)). The paper's stated reason is strong: abductive reasoning and abstract thinking are "complex judgments that are fundamentally beyond the capabilities of current LLMs" (page 10).

**The evidence.** The paper points to the Abstraction and Reasoning Corpus, on which even the most advanced LLMs fall short of human performance, and cites three works for the weakness in abduction. It reports no experiment of its own in which a model formulated essential FRs. The claim rests on the cited studies and on the paper's account of what formulation requires.

**The two wordings.** Section 5 says "fundamentally beyond the capabilities". Section 6 is more careful: it "remains unlikely" that state-of-the-art LLMs identify the essential FRs correctly, and they "often fall short".

This repository answers the claim with a rule for agents: the [human gate](human-gate.md).

## Links

- requires: [inference modes](inference-modes.md), [abstraction level](abstraction-level.md)
- leads-to: [human gate](human-gate.md)
