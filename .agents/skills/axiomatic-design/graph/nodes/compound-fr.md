---
id: compound-fr
type: pitfall
title: Pitfall: more than one FR in one statement
summary: A statement that holds two requirements at once cannot be independent of itself. The paper names it as one effect of writing a design choice into an FR.
sources: homay-2026 p10; suh-ch10 s6
skills: axiomatic-formulate
---

The paper mentions this pitfall in one clause. Statements such as "receive a call over electromagnetic waves" are "violating the independence of FRs by capturing more than one FR in a single FR statement" (page 10).

In that example the statement holds two things: the function (receive a call) and a requirement on the means (use electromagnetic waves). The paper does not discuss other forms of the pitfall.

**Why it breaks the definition.** The deck defines FRs as "a minimum set of independent requirements" and adds: "By definition, each FR is independent of every other FR at the time the FRs are established" (slide 6). A statement that holds two requirements does not fit a set in which each FR stands alone. In the [design matrix](design-matrix.md) each FR has one row, so two requirements in one statement cannot be given separate DPs. That last sentence is our reading.

**What the paper's own FRs look like.** Each of its essential FRs names a single function: "receive a call", "make a call", "go forward", "stop", "lift", "thrust". The FR for the tank level adds a constraint and a design range to one function and does not add a second function ([acceptance of essential FRs](fr-acceptance.md)).

The pitfall usually arrives together with a [design choice inside the FR](how-in-what.md).

## Links

- violates: [the definition of a functional requirement](functional-requirement.md)
- contrasts-with: [acceptance of essential FRs](fr-acceptance.md)
