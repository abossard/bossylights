---
id: sw-domains
type: bridge
title: The four domains in a software project
summary: Our reading for software. A CA is a need in the customer's words, an FR is behaviour with a range, a DP is the thing we choose to build, a PV is what produces and runs it.
sources: bridge; suh-ch10 s4
skills: axiomatic-design axiomatic-formulate axiomatic-decompose axiomatic-review
---

This node is our reading. The deck gives software one row in its [table of domains](fig-domain-table.md): attributes desired in the software, the output specification of the program code, input variables or algorithms and modules, and subroutines, machine code and compilers. That row is too terse to work with, so we use the reading below.

| Domain | In a software project | Where to find it |
|--------|-----------------------|------------------|
| Customer ([CA](customer-attribute.md)) | What the customer or the business wants, in their own words. | Tickets, interviews, complaints, goals. |
| Functional ([FR](functional-requirement.md)) | What the software must do, seen from outside, with a range that says when it is done. | Acceptance criteria, service level objectives, contract tests. |
| Physical ([DP](design-parameter.md)) | The thing that we choose so that the FR holds: a module, an interface, a data structure, an algorithm, a parameter. | Code structure, schemas, configuration. |
| Process ([PV](process-variable.md)) | What produces and runs the DP: source files, the build and deploy pipeline, infrastructure, the team that owns it. | Repository layout, pipeline definitions, ownership files. |

Three tests tell the domains apart.

- An FR survives a rewrite. If the statement would still be true after the system is rebuilt in another language with another architecture, it is an FR. If the rewrite would delete it, it is a DP or a [derived FR](derived-fr.md).
- An FR starts with a verb and a DP is a noun. "Reject a request that carries no valid token" is an FR. "The token validator" is the DP.
- A DP can be swapped. If two candidate things could both satisfy the FR, each of them is a DP and the choice between them is a design decision.

A user story is usually a CA. It often carries a means inside it ("as a user I want a dropdown so that..."). The need is the part after "so that". The dropdown is a proposed DP, and [problem formulation](problem-formulation.md) sets it aside.

The mapping from DP to PV matters in software more often than people expect. A module that three teams must change together, or that ships only with another service, has a coupled [process matrix](process-design-equation.md) even when the code design is clean.

## Links

- interprets: [four domains](four-domains.md), [customer attribute](customer-attribute.md), [functional requirement](functional-requirement.md), [design parameter](design-parameter.md), [process variable](process-variable.md)
- requires: [solution-neutral FRs](solution-neutral.md)
