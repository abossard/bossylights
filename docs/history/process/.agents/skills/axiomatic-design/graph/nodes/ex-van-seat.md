---
id: ex-van-seat
type: example
title: Example: van seat assembly
summary: One FR depends on ten linkage lengths: a 340 mm span between front leg and rear latch. The deck sets the usual sensitivity analysis against a robust design that makes the variation of the span zero.
sources: suh-ch10 s53-s56 s81
---

A van seat can be removed and installed with a pin and latch mechanism. The deck takes the case from Oh (1997) and points to Example 2.6 of Suh 2001. The drawing of the seat is not in the deck.

**The FR (slide 54).** When the seat engages the pins, the distance between the front leg and the rear latch must equal the distance between the pins, which is 340 mm. The linkages of the seat determine this distance, which the deck calls F.

**The traditional approach (slide 55).** Under the heading "Traditional SPC Approach to Reliability and Quality" the deck shows the first step of the usual method: analyze the linkage to find how sensitive the error in F is to each length.

| Link | Nominal length (mm) | Sensitivity (mm/mm) |
|------|---------------------|---------------------|
| L12 | 370.00 | 3.29 |
| L14 | 41.43 | 3.74 |
| L23 | 134.00 | 6.32 |
| L24 | 334.86 | 1.48 |
| L27 | 35.75 | 6.55 |
| L37 | 162.00 | 5.94 |
| L45 | 51.55 | 11.72 |
| L46 | 33.50 | 10.17 |
| L56 | 83.00 | 12.06 |
| L67 | 334.70 | 3.71 |

An error of 1 mm in L56 moves F by about 12 mm. The deck shows only this step (a) of the traditional approach.

**The robust design (slide 56).** The design has one FR and ten DPs, the ten linkages:

```
F  = f(DP1, DP2, ..., DP10)                                        (e)
δF = (∂f/∂DPx) δDPx + sum over the other nine i of (∂f/∂DPi) δDPi   (f)
```

"What we want to do is to make δF=0." Equation (f) sets one linkage, DPx, apart from the other nine. The deck stops there and does not say how DPx is chosen or used.

With more DPs than FRs this is a [redundant design](redundant-design.md) by the deck's own definition on slide 71. The deck later lists "Having more DPs than the number of FRs" among the common mistakes ([mistake iii](mistake-excess-dps.md)).

## Links

- illustrates: [robust design](robust-design.md), [redundant design](redundant-design.md)
