---
id: how-in-what
type: pitfall
title: Pitfall: a design choice inside an FR
summary: An FR such as "receive a call over electromagnetic waves" carries a chosen means. It narrows the solution space too early and hides the general FR behind it.
sources: homay-2026 p8 p10
skills: axiomatic-formulate axiomatic-review
---

An essential FR should describe what the system must achieve and not how it will be realized. The paper states the cost of breaking this rule: it "introduces premature design decisions and undermines the axiomatic design process from the outset" (page 8).

**The paper's example.** A designer wants to design a mobile phone and rewrites the essential FRs of a phone:

| Written | Should be |
|---------|-----------|
| Receive a call over electromagnetic waves | Receive a call |
| Make a call over electromagnetic waves | Make a call |

The transmission medium is a contingent design choice. It belongs to the physical domain, as a [design parameter](design-parameter.md). The paper lists what goes wrong when the choice is written into the FR (page 10):

- The statement collapses a design choice into the functional domain.
- It constrains the solution space prematurely.
- It captures more than one FR in a single statement, which violates the independence of the FRs ([compound FR](compound-fr.md)).
- It obscures the more general essential FRs that define the phone and the mobile phone.

The paper adds that a language model can easily reproduce this kind of poor formulation ([limits of LLMs](llm-limits.md)).

**How to notice it.** Read the FR and look for a means: a medium, a technology, a component, a method. Then ask whether the need would still be met if that means were replaced by another. If it would, the means is a DP and goes out of the FR. This check is our wording of the paper's rule that FRs are [solution-neutral](solution-neutral.md).

See [phone](ex-phone.md) for the whole example.

## Links

- violates: [solution-neutral](solution-neutral.md)
- leads-to: [compound FR](compound-fr.md)
- contrasts-with: [design parameter](design-parameter.md)
