---
id: fig-ranges
type: figure
title: Figure: design range, system range and common range
summary: One FR on the horizontal axis. A band marks the values that are accepted, a density curve shows what the design delivers, and the curve's area inside the band is the common range.
sources: suh-ch10 s17-s19 s73-s75
skills: axiomatic-select
---

![A density curve of the system range, a band for the design range, and the shaded common range where they overlap](../../visuals/ranges.svg)

The horizontal axis is the value of one FR. The vertical axis is probability density.

- The blue band is the [design range](design-range.md): the values of the FR that the designer accepts. The target sits in the middle of the band.
- The orange curve is the [system range](system-range.md): how often the chosen design delivers each value.
- The hatched area under the curve and inside the band is the [common range](common-range.md). Its share of the whole area under the curve is the probability that the design satisfies the FR.

Two arrows name the two ways in which a design misses. The bias is the distance from the target to the peak of the curve. The variation is the spread of the curve around its peak; the deck takes it as the square root of the variance. A design gains common range when its bias gets smaller or its variation gets smaller. See [bias and variance](bias-and-variance.md).

The box on the right gives the formulas that turn the picture into a number. P is the area of the common range divided by the area of the system range, and the [information content](information-content.md) is log2(1 / P) in bits. The area under a density curve is 1, so P is the area of the common range itself.

**What is redrawn.** The deck builds this picture in three slides: the design range alone (slide 17), the system range added (slide 18), and the full figure with target, bias, common range and variation (slide 19, shown again on slide 74). This drawing is the full figure. The brackets under the axis are added so that the two ranges can be told apart without colour. The formulas in the box are from slides 73 and 75. The deck's caption says that the design range is treated as a uniform distribution when the common range is determined.

## Links

- depicts: [design range](design-range.md), [system range](system-range.md), [common range](common-range.md), [bias and variance](bias-and-variance.md), [information content](information-content.md)
