---
id: sw-related-lenses
type: bridge
title: How Axiomatic Design works with the other review skills
summary: Our reading. The design matrix shows where requirements disturb each other. Ousterhout's information hiding and Grokking Simplicity's actions and calculations explain how an X got there and how to remove it.
sources: bridge
skills: axiomatic-review axiomatic-design
---

This node is our reading. It says how the axiomatic skills hand work to the other skills in this repository. Neither source mentions those books.

**Ousterhout: deep modules and information hiding** (`ousterhout-review`). Axiomatic Design says which requirements must stay independent and shows the cells where they do not. It does not say how to shape a module. Ousterhout's lens does. A module that hides a decision behind a small interface turns marks into zeros: its callers depend on the interface, so a change inside cannot disturb their FRs. Three of his terms map onto the matrix.

| Ousterhout | In the matrix |
|------------|---------------|
| Information leakage | An X that a better interface would have hidden. |
| Pass-through method, shallow layer | A [DP that no FR needs](mistake-excess-dps.md). |
| A change that stays local | A column with one mark. |

Hand over to `ousterhout-review` when the review finds an X that travels through an interface, or when a proposed fix adds a module boundary.

**Grokking Simplicity: actions, calculations and data** (`simplicity-review`). Some coupling travels through time and not through a call. Two features disturb each other when they write the same mutable state or depend on which one runs first, although no interface connects them. A calculation cannot couple this way, because its result depends only on its inputs. An action that two FRs both depend on is a shared DP. The [DP sequence](dp-sequence.md) of a decoupled design is an order that the actions must keep.

Hand over to `simplicity-review` when an X exists because of shared state, effect ordering, retries or timing.

**stop-slop.** Each of these skills ends in a report that a person reads. Write it with `stop-slop`.

The order of work that follows from this: state the FRs ([problem formulation](problem-formulation.md)), fill in and classify the matrix ([reading a design matrix for software](sw-design-matrix.md)), and only then ask the two lenses how to remove a mark. Starting with the lenses improves modules without knowing which requirements they must keep apart.

## Links

- interprets: [design matrix](design-matrix.md), [Independence Axiom](independence-axiom.md), [coupled design](coupled-design.md)
- requires: [signs of coupling in code](sw-coupling-signals.md)
