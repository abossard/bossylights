---
id: fig-house-ranges
type: figure
title: Figure: three towns against four design ranges
summary: For each of the four FRs of the house example, the design range as a band and the system ranges of towns A, B and C as bars, with the information content of each in bits.
sources: suh-ch10 s76-s80
skills: axiomatic-select
---

![Four rows, one per FR, each with a design range band and three bars for towns A, B and C](../../visuals/house-ranges.svg)

The figure shows the whole of the [house example](ex-buying-a-house.md) at once. There is one row for each FR, and each row has its own scale.

- The blue band is the [design range](design-range.md) of that FR. Where the range has no upper or lower end, the band runs to the edge of the scale and a small arrow says "and above" or "and below".
- Each bar is the [system range](system-range.md) of one town. The deck assumes a uniform distribution inside a system range, so a bar is enough and no curve is needed.
- The green part of a bar lies inside the band. It is the [common range](common-range.md). The orange part lies outside.
- The number on the right is the [information content](information-content.md) for that town and that FR: log2 of the length of the whole bar divided by the length of its green part.

Three bars are worth a look. Town B's commute lies wholly inside the band, so it costs 0 bits. Town B's school bar is 25 points long with 10 points inside, which gives log2(25 / 10) = 1.32 bits. Town A's air bar does not touch the band at all: the probability is zero and the information content is infinite.

The last line adds the rows up. Town A is out, because one infinite term makes the sum infinite. Town B needs 1.32 bits and town C needs 5.0 bits, so town B is the best choice.

**What is redrawn.** The deck draws two of the twelve cases as density plots: the commuting time on slide 78 and the quality of schools on slide 79. This drawing uses the same idea for all twelve, with the data of slides 76 and 77 and the results of slide 80. It replaces the flat density curves by bars. Town C's air quality is "350 and up" in the deck; the bar ends at 365, because a year has no more days.

## Links

- depicts: [buying a house](ex-buying-a-house.md), [information content](information-content.md), [common range](common-range.md), [design range](design-range.md), [system range](system-range.md)
