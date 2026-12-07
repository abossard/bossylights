---
id: sw-information-content
type: bridge
title: Information content for software choices
summary: Our reading for software. A service level objective is a design range and a measured distribution is a system range, so options can be compared by their bits.
sources: bridge
skills: axiomatic-select
---

This node is our reading. The [Information Axiom](information-axiom.md) needs two things for every FR: the [design range](design-range.md) that the customer accepts and the [system range](system-range.md) that a candidate delivers. Software teams already have both under other names.

| Axiomatic Design | In a software project |
|------------------|-----------------------|
| Design range | An acceptance bound: p95 latency at most 200 ms, error rate under 0.1 %, cold start under 2 s, a monthly cost under a budget. |
| System range | What the candidate delivers: percentiles from a load test, a benchmark run, an incident history, a vendor's stated limits. |
| [Common range](common-range.md) | The share of the delivered distribution that lies inside the bound. |
| [Information content](information-content.md) | log2 of one over that share, in bits. |

Write down where every system range comes from, because the result is only as good as the weakest range. Use `measured` for your own test under your own load, `stated` for a vendor's or an author's number, and `estimated` for a guess. A `stated` or `estimated` range for the FR that decides the choice is a reason to measure before choosing.

How to use the result:

- A candidate with no overlap on any one FR has infinite information content. It is out, whatever its other strengths. The [house example](ex-buying-a-house.md) shows this with town A.
- The deck's example uses no weights. Every FR counts through its own probability. If an FR seems to deserve a low weight, ask whether it belongs in the minimum set at all.
- To lower the bits of a chosen design, move the mean toward the target or cut the variation ([bias and variance](bias-and-variance.md)). Widening the design range also lowers them, and only the customer can agree to that.

Three limits:

- The bits of several FRs add only when the FRs are independent. For a [decoupled design](decoupled-design.md) the probability of a later FR depends on the earlier DPs. For a [coupled design](coupled-design.md) the sum understates the difficulty. Check the [Independence Axiom](independence-axiom.md) first.
- A range written as `a..b` is read as a uniform distribution, as the deck does. Real latency has a long tail. Give a normal distribution as `N(mean, sd)` or, better, state the measured share inside the bound.
- One number hides how sure it is. Keep the evidence labels next to the result.

`python3 ../../tools/adx.py info <file>` reads a table with a "Design range" column and one column per candidate and prints the bits per FR, the totals and the ranking.

## Links

- interprets: [Information Axiom](information-axiom.md), [information content](information-content.md), [design range](design-range.md), [system range](system-range.md)
- requires: [Independence Axiom](independence-axiom.md)
