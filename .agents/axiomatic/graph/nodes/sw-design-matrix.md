---
id: sw-design-matrix
type: bridge
title: Reading a design matrix for software
summary: Our reading for software. An X at (FR, DP) means that a change to that DP can push that FR out of its range. Each X needs evidence from the code, a test or the history.
sources: bridge
skills: axiomatic-decompose axiomatic-review
---

This node is our reading. The deck defines an element of the [design matrix](design-matrix.md) as the change in an FR for a change in a DP. Software has no partial derivative to measure, so we read a mark as a question about change.

**An X at (FRi, DPj) means: when someone changes DPj, FRi can leave its [design range](design-range.md).** After a change to DPj, the FR has to be verified again. A 0 means that no change to DPj can disturb the FR.

A mark is a claim, so write down its evidence. From strongest to weakest:

| Evidence | What was done |
|----------|---------------|
| `ran` | A test of the FR failed when the DP was changed or removed. |
| `read` | The code path that serves the FR calls or reads the DP. Cite the file and line. |
| `history` | Changes for the FR have touched the DP in past commits. |
| `guess` | Nobody checked. Mark it `?` in the matrix. |

An import alone is not an X. If a DP sits behind an interface that hides its decisions, a change inside it cannot disturb the FRs of its callers, and the cell is 0. That is the link to [information hiding](sw-related-lenses.md).

What the three forms mean for the work:

- [Uncoupled](uncoupled-design.md). Each requirement has one owner. A change request touches one DP, and the other FRs need no new check.
- [Decoupled](decoupled-design.md). There is an order. Build, tune and migrate in the [DP sequence](dp-sequence.md). A change to an early DP means checking every FR below it again. A change to the last DP is local.
- [Coupled](coupled-design.md). Fixing one requirement disturbs another, and fixing that one disturbs the first. Teams notice this as tuning that never settles, or as a pair of bugs that take turns.

The shape of the marks also says something before the matrix is classified. A full row is an FR that depends on everything, which usually means that it is a [constraint](sw-constraints.md) or that it [holds several FRs](compound-fr.md). A full column is a DP that everything depends on, such as a shared configuration object or a base class.

`python3 ../../tools/adx.py matrix <file>` classifies a matrix written as a Markdown table, gives the sequence, and for a coupled design names the smallest set of marks that would have to go.

## Links

- interprets: [design matrix](design-matrix.md), [design equation](design-equation.md), [Independence Axiom](independence-axiom.md)
- requires: [the four domains in software](sw-domains.md)
- leads-to: [signs of coupling in code](sw-coupling-signals.md)
