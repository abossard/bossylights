---
id: complexity
type: concept
title: Complexity
summary: How hard it is to satisfy the FRs with the desired certainty. The deck ties it to the relationship between the FRs. The paper adds that coupling at the top level raises it for the whole design.
sources: suh-ch10 s20 s37; homay-2026 p4 p8 p11 p13
---

The deck speaks of complexity on slide 20: "The relationship between the FRs determines how difficult it will be to satisfy the FRs within the desired certainty and thus complexity."

The sentence ties complexity to two things. The first is certainty: complexity is about how hard it is to satisfy the FRs with the certainty that is wanted. The second is the relationship between the FRs: when the FRs are not independent, the difficulty rises. The slides that follow show how; see [coupling shrinks the design range](coupling-shrinks-design-range.md).

Slide 37 lists complexity as one of the parts of [Axiomatic Design](axiomatic-design.md). The deck says no more about it.

The paper refers to Suh's later book, "Complexity: Theory and Applications" (2005), and uses the term in three places:

- A poorly formulated problem leads to a design that is "unacceptable or unnecessarily complex" (page 4).
- Coupling among the [essential FRs](essential-fr.md) "propagates irreversibly through the decomposition, increasing information content and system complexity in the sense defined by axiomatic design and Suh's complexity theory" (page 8, and again on page 13). See [ontological asymmetry](ontological-asymmetry.md).
- Going into detail too early can create [imaginary complexity](imaginary-complexity.md), which is uncertainty that comes from the designer's lack of understanding and not from the design (page 11).

In both sources complexity moves together with the [information content](information-content.md). The deck speaks of the certainty of satisfying the FRs, and the paper names the two side by side.

## Links

- part-of: [Axiomatic Design](axiomatic-design.md)
- contrasts-with: [imaginary complexity](imaginary-complexity.md)
- requires: [functional requirement](functional-requirement.md)
