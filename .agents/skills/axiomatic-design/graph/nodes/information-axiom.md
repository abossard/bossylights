---
id: information-axiom
type: axiom
title: Information Axiom (Axiom 2)
summary: Minimize the information content of the design. Among the designs that satisfy the Independence Axiom, the best one has the highest probability of meeting its FRs.
sources: suh-ch10 s8 s15 s73 s81; homay-2026 p3
skills: axiomatic-select
---

The second axiom reads: "Minimize the information content of the design." (slide 8)

[Information content](information-content.md) is defined through the probability P of satisfying an FR (slide 73):

```
I = log2(1/P) = −log2 P
```

A design that always meets its FR has P = 1 and an information content of zero. The less likely the design is to meet the FR, the more information it needs. Minimizing the information content is therefore the same as maximizing the probability of success. The paper says it in those words: the axiom "chooses the best design (i.e., the design with the highest probability of success) among candidate designs (i.e., sets of DPs)" (page 3).

The probability comes from two ranges for each FR. The [design range](design-range.md) is the band that the requirement allows. The [system range](system-range.md) is the spread that the chosen design delivers. Their overlap is the [common range](common-range.md), and its share of the system range is P.

The deck names two ways to lower the information content: "elimination of bias and reduction of variance" (slide 81). See [bias and variance](bias-and-variance.md) and [robust design](robust-design.md).

The axiom is applied after the [Independence Axiom](independence-axiom.md). The first axiom decides which designs are acceptable, and the second axiom ranks the acceptable ones.

The deck's worked case is [buying a house](ex-buying-a-house.md): three towns, four FRs, and a total in bits for each town. For the reading in software see [information content in software](sw-information-content.md).

## Links

- is-a: [axiom](axiom-corollary-theorem.md)
- judged-by: [information content](information-content.md)
- requires: [design range](design-range.md), [system range](system-range.md)
- contrasts-with: [Independence Axiom](independence-axiom.md)
- part-of: [Axiomatic Design](axiomatic-design.md)
