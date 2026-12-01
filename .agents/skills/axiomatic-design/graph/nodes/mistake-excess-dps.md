---
id: mistake-excess-dps
type: pitfall
title: Mistake iii: more DPs than FRs
summary: The design carries more DPs than it has FRs. It is then a redundant design, which may or may not keep the FRs independent.
sources: suh-ch10 s55 s56 s71 s72 s81
skills: axiomatic-review
---

Slide 81 lists the mistake as "Having more DPs than the number of FRs". Slide 71 gives the name for such a design, the [redundant design](redundant-design.md), and its risk: it "may or may not violate the Independence Axiom."

The deck does not say in words why extra DPs are a mistake. Two of its slides show what they do.

The matrix of slide 72 has two FRs and five DPs. Two of the five, DP1 and DP4, affect both FRs. An extra DP of this kind is one more way in which a change made for one FR reaches the other.

The [van seat](ex-van-seat.md) has one FR, the span F, and ten linkages as DPs (slide 56). Slide 55 lists how strongly the error in F reacts to each link, from 1.48 mm per mm for link L24 to 12.06 mm per mm for link L56. Every one of the ten DPs adds its own variation to the single FR, as the sum in equation (f) of slide 56 shows. See [robust design](robust-design.md).

The opposite mistake is too few DPs, which always gives a coupled design ([Theorem 1](theorem-1-insufficient-dps.md)). Between the two lies the [ideal design](ideal-design.md), with one DP for each FR.

**Check.** Count the DPs and the FRs at each level. For every DP beyond the count of FRs, ask which FR needs it. A DP that no FR needs can be held fixed or removed.

## Links

- part-of: [common mistakes](common-mistakes.md)
- leads-to: [redundant design](redundant-design.md)
- contrasts-with: [ideal design](ideal-design.md)
