---
id: system-range
type: concept
title: System range
summary: The spread of values that a chosen design actually delivers for an FR, drawn as a probability density. It belongs to the solution, not to the requirement.
sources: suh-ch10 s15 s18 s19 s74 s75 s77
skills: axiomatic-select
---

Slide 18 introduces the system range together with the DPs: "To satisfy the FR, we have to map FRs in the physical domain and identify DPs." Its plot adds a curve labelled "System range" next to the band of the [design range](design-range.md). Once the DPs are chosen, the design delivers the FR with some spread of values, and that spread is the system range.

Slide 75 describes it as the range "that the proposed design can provide to satisfy the FR". Slide 15 draws it as a probability density function f(FR) with the width |sr|.

The plots of slides 19 and 74 mark two properties of the curve:

- Its peak can lie away from the target. The distance is the bias.
- It has a spread, labelled "variation from the peak value". The caption of slide 74 adds that "the deviation from the mean is equal to the square root of the variance."

Both are treated in [bias and variance](bias-and-variance.md).

The area under the curve, Asr, is 1.0 "in most cases (since the total area of the probability distribution function is equal to the total probability, which is one)" (slide 75).

The part of the system range that lies inside the design range is the [common range](common-range.md). Its share of the whole is the probability that the design satisfies the FR, and that probability gives the [information content](information-content.md).

In [buying a house](ex-buying-a-house.md) each town has a system range for each FR, for example a commuting time of 20 to 40 minutes for town A (slide 77). The deck lets the reader assume a uniform distribution inside each of them.

The three ranges are drawn together in [the ranges figure](fig-ranges.md).

## Links

- contrasts-with: [design range](design-range.md)
- requires: [design parameter](design-parameter.md)
