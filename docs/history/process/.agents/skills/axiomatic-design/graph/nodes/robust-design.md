---
id: robust-design
type: concept
title: Robust design
summary: A design whose FRs stay in range although its DPs vary. The deck's route is to eliminate bias and reduce variance, and in the van seat case to make the variation of the FR zero.
sources: suh-ch10 s22 s55 s56 s81
skills: axiomatic-select
---

The deck uses the word in three places.

Slide 81 defines it by its opposite. The fourth common mistake is "not creating a robust design -- not minimizing the information content through elimination of bias and reduction of variance". A robust design is therefore one with a low [information content](information-content.md): its [system range](system-range.md) stays inside the [design range](design-range.md). The two means are named in the same line; see [bias and variance](bias-and-variance.md).

Slide 22 ties robustness to the design matrix: "Coupling decreases the design range and thus robustness!!" See [coupling shrinks the design range](coupling-shrinks-design-range.md).

Slides 55 and 56 set two approaches side by side in the [van seat example](ex-van-seat.md). The seat has one FR, the span F between the front leg and the rear latch, and ten linkages as DPs.

- The traditional approach by statistical process control starts with step (a): "Analyze the linkage to determine the sensitivity of the error." Slide 55 lists the sensitivity for each of the ten links. The deck shows no further step.
- Slide 56 presents robust design as a "New Manufacturing Paradigm". It writes the FR as a function of the ten DPs and then its variation:

```
F = f(DP1, DP2, … DP10)                                           (e)
δF = (∂f/∂DPx)·δDPx + Σ (∂f/∂DPi)·δDPi     for i = 1 to 10, i ≠ x    (f)
```

The slide ends: "What we want to do is to make δF=0".

Equation (f) takes one DP, DPx, out of the sum over the other nine. The deck stops there and does not say in words what DPx is for. The form of the equation suggests that DPx is the one parameter that is set so that its term cancels the summed variation of the others.

## Links

- fixes: [no robust design](mistake-not-robust.md)
- satisfies: [Information Axiom](information-axiom.md)
- requires: [bias and variance](bias-and-variance.md)
