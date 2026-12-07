---
id: mistake-not-robust
type: pitfall
title: Mistake iv: no robust design
summary: The designer accepts a design without minimizing its information content. The deck's remedy is to eliminate bias and reduce variance.
sources: suh-ch10 s19 s56 s81
skills: axiomatic-review axiomatic-select
---

Slide 81 lists the mistake as "Not creating a robust design -- not minimizing the information content through elimination of bias and reduction of variance".

This is the mistake against the [Information Axiom](information-axiom.md). The line names the goal, a low [information content](information-content.md), and the two means.

- Eliminate bias. The mean of the [system range](system-range.md) should sit on the target inside the [design range](design-range.md) (slide 19).
- Reduce variance. The system range should be narrow enough to fit inside the design range (slide 19).

Both are explained in [bias and variance](bias-and-variance.md).

A design with this mistake has FRs that are met only some of the time. Its [common range](common-range.md) is small, so its probability of success is low.

The deck's [van seat example](ex-van-seat.md) puts the alternative in one line. The span F of the seat varies with ten linkages, and slide 56 says: "What we want to do is to make δF=0". See [robust design](robust-design.md).

**Check.** For each FR, state the design range, estimate the system range of the chosen design, and compare the two. Where they do not match, ask first whether the mean is off target and then whether the spread is too wide.

## Links

- part-of: [common mistakes](common-mistakes.md)
- violates: [Information Axiom](information-axiom.md)
- requires: [bias and variance](bias-and-variance.md)
