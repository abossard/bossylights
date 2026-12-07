---
id: fig-coupling-shrinks-range
type: figure
title: Figure: one change moves two system ranges
summary: Two density plots. When a change moves the system range of FR1 into its design range, it also moves the system range of FR2 out of its own.
sources: suh-ch10 s21 s22
skills: axiomatic-review
---

![Two plots: the system range of FR1 moves into its design range while the system range of FR2 moves out of its design range](../../visuals/coupling-range.svg)

Each plot is one FR, drawn as in [the ranges figure](fig-ranges.md): a band for the design range and a curve for the system range. A dashed curve is the system range before the change and a solid curve is the system range after it.

In the left plot the designer changes a DP to repair FR1. The system range moves left into the design range, and FR1 gains a common range. In the right plot the same DP also acts on FR2. Its system range was partly inside the design range, and the change pushes it out. FR2 loses its common range.

This is what a [coupled design](coupled-design.md) does: one DP acts on two FRs, so an adjustment that helps one FR harms the other. The designer is left with less room to satisfy both, which is the deck's claim that [coupling shrinks the design range](coupling-shrinks-design-range.md).

**What is redrawn.** Slide 21 of the deck shows the two plots under the heading "If FRs are not independent from each other, the following situation may exist." It marks the movement with one arrow on each curve: a black arrow toward the design range for FR1 and a red arrow away from it for FR2. The deck does not explain the arrows in words; the reading above is ours and agrees with the heading of slide 22. This drawing shows each curve before and after the change, so that the movement can be seen without the arrows, and adds the two lines of result under the plots.

## Links

- depicts: [coupling shrinks the design range](coupling-shrinks-design-range.md), [coupled design](coupled-design.md)
