---
id: design-range
type: concept
title: Design range
summary: The band of values within which an FR counts as satisfied. It belongs to the requirement and is stated before any solution is chosen.
sources: suh-ch10 s15 s17 s19 s61 s74 s75; homay-2026 p4 p9 p10
skills: axiomatic-formulate axiomatic-select
---

Slide 17 states the rule: "FR must be satisfied within the design range." Its plot has the value of the FR on the horizontal axis and the probability density on the vertical axis. The design range is the band between two vertical lines. Slide 15 names the two bounds, a lower and an upper one, and the width |dr|.

The design range is the tolerance that the designer specifies. Slide 75 speaks of "specifying the Design Range (dr) for the FR". It is part of the requirement, and it does not depend on any solution.

The paper makes it a condition for a finished [problem formulation](problem-formulation.md): the step "is completed when the design range for the FRs, along with the relevant constraints, has been defined" (page 4). In its [tank level example](ex-tank-level.md) the design range is 10 ms to 50 ms (page 10). See [acceptance of essential FRs](fr-acceptance.md).

Two details from the deck's plots:

- A target lies inside the design range (slide 19). The distance from the target to the mean of the system range is the [bias](bias-and-variance.md).
- For computing the overlap, "the design range is assumed to have a uniform probability distribution" (slide 74). Every value inside the band counts as equally good.

The design range is compared with the [system range](system-range.md), which is what the chosen design delivers. Their overlap is the [common range](common-range.md), and from it follows the [information content](information-content.md). All three ranges are drawn together in [the ranges figure](fig-ranges.md).

Examples from the deck:

| FR | Design range |
|----|--------------|
| Freezer temperature (slide 61) | -18 C plus or minus 2 C |
| Commuting time in [buying a house](ex-buying-a-house.md) | 15 to 30 minutes |

For the reading in software see [information content in software](sw-information-content.md).

## Links

- part-of: [functional requirement](functional-requirement.md)
- contrasts-with: [system range](system-range.md)
