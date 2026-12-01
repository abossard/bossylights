---
id: sw-constraints
type: bridge
title: Constraints in a software project
summary: Our reading for software. Budgets, deadlines, mandated platforms and compliance are input constraints. Each earlier design choice adds system constraints for the levels below it.
sources: bridge
skills: axiomatic-formulate axiomatic-decompose
---

This node is our reading of [constraints](constraint.md) for software.

An [input constraint](input-constraint.md) comes with the task. Typical ones are a budget, a deadline, a required language or platform, a regulation, an interface that must stay compatible, and the size of the team. The paper says that the first FRs absorb the input constraints, and its [tank level example](ex-tank-level.md) shows one written into the FR. In practice some input constraints attach to one FR ("continuously", "within 50 ms") and others bound the whole design ("under 500 dollars a month"). Write the first kind into the FR and list the second kind next to the FRs.

A [system constraint](system-constraint.md) comes from a choice. Once the design says "PostgreSQL holds the orders", every lower level has to live with transactions, a schema and a connection limit. Record each system constraint with the DP that produced it. When that DP is replaced, its constraints end, and the [derived FRs](derived-fr.md) below it have to be worked out again.

How to tell a constraint from an FR:

| Question | FR | Constraint |
|----------|----|-----------|
| Does it get a DP of its own? | Yes, one. | No. Every DP is checked against it. |
| Must it be independent of the others? | Yes. | No. The deck says that constraints need not be independent. |
| What happens in the matrix? | It is a row. | If written as a row, the row is nearly full. |

Total cost, memory footprint and delivery date fail the first question: no single part delivers them and every part adds to them. They are constraints. A requirement such as "respond within 200 ms" can be either. It is an FR when one DP is chosen to deliver it, and a constraint when it is a budget that all DPs share.

A mandated technology is an input constraint, not an FR. "Must run on the existing Kubernetes cluster" bounds the DPs. Keeping it out of the FRs keeps them [solution-neutral](solution-neutral.md).

## Links

- interprets: [constraint](constraint.md), [input constraint](input-constraint.md), [system constraint](system-constraint.md)
- requires: [the four domains in software](sw-domains.md)
- fixes: [how inside what](how-in-what.md)
