---
id: ex-beverage-can
type: example
title: Example: beverage can
summary: The deck asks how many FRs, parts and DPs an aluminum beverage can has and gives no answer. The book's answer is that a can of three pieces carries about twelve FRs and DPs.
sources: suh-ch10 s9; suh-2001 ex1.3
---

Slide 9 asks the reader to consider an aluminum beverage can that contains a carbonated drink. It puts three questions:

1. How many functional requirements must the can satisfy?
2. How many physical parts does it have?
3. What are the design parameters, and how many are there?

The deck gives no answer. It points to Example 1.3 of Suh 2001. The slide comes directly after the two axioms and before the design matrix, so the reader meets it with only the definitions of [functional requirement](functional-requirement.md) and [design parameter](design-parameter.md).

## From the book (not in the deck)

This part is written from memory of Suh 2001, Example 1.3. Check the book before relying on it.

The can has to satisfy about twelve FRs. Among them: contain the pressure of the drink, withstand a moderate impact when the can is dropped, allow cans to be stacked, give easy access to the drink, use little aluminum, and take printing on its surface.

The can consists of only three physical pieces: the body, the lid and the opening tab. A design needs at least as many DPs as FRs ([Theorem 1](theorem-1-insufficient-dps.md)), so the twelve or so DPs cannot be the three pieces. They are features of the pieces, such as the thickness of the body wall and the shape of the bottom.

The point of the example is that a DP is not the same thing as a part. Several DPs can sit in one part while the FRs stay independent.

## Links

- illustrates: [functional requirement](functional-requirement.md), [design parameter](design-parameter.md)
