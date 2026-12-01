---
id: bias-and-variance
type: concept
title: Bias and variance
summary: Two ways a system range misses its design range: its mean sits away from the target (bias), or it spreads too wide (variance). The deck's remedy is to eliminate the first and reduce the second.
sources: suh-ch10 s19 s21 s74 s81
skills: axiomatic-select
---

The plot of slides 19 and 74 marks both terms on the curve of the [system range](system-range.md).

- Bias. The plot has a line labelled "Target" inside the [design range](design-range.md) and a second line at the peak of the system range. The horizontal distance between the two lines is labelled "Bias".
- Variance. The spread of the curve is labelled "Variation from the peak value". The caption of slide 74 adds that "the deviation from the mean is equal to the square root of the variance."

Both make the [common range](common-range.md) smaller. Bias shifts the curve out of the band of the design range. Variance spreads the curve beyond the edges of the band. A smaller common range means a lower probability of success and a higher [information content](information-content.md).

The deck names the two remedies on slide 81, in the fourth of the [common mistakes](common-mistakes.md): a robust design minimizes the information content "through elimination of bias and reduction of variance". The wording differs for the two: bias is to be eliminated, and variance is to be reduced. See [robust design](robust-design.md) and [the mistake of not creating one](mistake-not-robust.md).

Removing a bias means moving the system range, and that is done by changing a DP. Slide 21 shows what can then happen when the FRs are not independent: when a change moves the system range of FR1 toward its design range, it also moves the system range of FR2 away from its own. See [coupling shrinks the design range](coupling-shrinks-design-range.md).

The three ranges, the target, the bias and the variation are drawn together in [the ranges figure](fig-ranges.md).

## Links

- part-of: [system range](system-range.md)
- leads-to: [information content](information-content.md)
- requires: [design range](design-range.md)
