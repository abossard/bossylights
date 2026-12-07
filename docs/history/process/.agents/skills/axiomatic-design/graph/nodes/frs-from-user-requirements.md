---
id: frs-from-user-requirements
type: pitfall
title: Pitfall: FRs taken from user requirements of the system
summary: The paper names one way to formulate badly: to write the FRs from user requirements of the system instead of from the business needs.
sources: homay-2026 p3 p4
skills: axiomatic-formulate
---

The paper says that problem formulation is often "executed inadequately (for example, formulating FRs from user requirements of the system rather than from business needs)" (page 4). It cites Pourabbas, Parretti, Rolli and Pecoraro (2021) for the point and says no more about it.

**What the paper says elsewhere that bears on it.**

- The design process starts in the first domain, where the needs are captured as [customer attributes](customer-attribute.md). The paper's Figure 1 labels this domain the business domain (page 3).
- [Problem formulation](problem-formulation.md) is the translation from that domain into the functional domain.
- The translation happens in a [solution-neutral](solution-neutral.md) environment.

**Our reading.** The clause contrasts two starting points. Business needs say what the customer wants to achieve. User requirements of "the system" already assume a system, so a solution is implied before the first FR is written. The paper gives the clause without this explanation.

## Links

- contrasts-with: [customer attribute](customer-attribute.md)
- violates: [solution-neutral](solution-neutral.md)
