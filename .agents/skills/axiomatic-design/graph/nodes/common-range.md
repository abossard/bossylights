---
id: common-range
type: concept
title: Common range
summary: The part of the system range that lies inside the design range. Its share of the system range is the probability that the design satisfies the FR.
sources: suh-ch10 s15 s19 s74 s75 s80
skills: axiomatic-select
---

Slides 19 and 74 hatch the region where the curve of the [system range](system-range.md) lies inside the band of the [design range](design-range.md), and label it "Area of Common Range (Ac)". Slide 75 writes the same area as Acr.

The common range is the probability of success. With Asr for the area under the whole system range:

```
P = Acr / Asr
I = log2(Asr / Acr)        (1.9)
```

The second line is the [information content](information-content.md) as slide 75 gives it. Since Asr is 1.0 in most cases, P is simply Acr.

Three cases cover every design:

| System range | Common range | P | I |
|--------------|--------------|---|---|
| lies entirely inside the design range | all of it | 1 | 0 |
| lies partly inside | a part | between 0 and 1 | above 0 |
| lies entirely outside | none | 0 | infinite |

The last case is town A in [buying a house](ex-buying-a-house.md): "the design range and the system range do not overlap at all" (slide 80).

When the system range is uniform, the areas become widths. In the same example, town A offers a commuting time of 20 to 40 minutes against a design range of 15 to 30 minutes. The overlap is 10 minutes of 20, so P is 0.5.

The deck states one assumption: "The design range is assumed to have a uniform probability distribution in determining the common range." (slide 74)

A designer enlarges the common range by moving the system range toward the target or by narrowing it. See [bias and variance](bias-and-variance.md).

![Design range, system range and common range on one density plot](../../visuals/ranges.svg)

## Links

- requires: [design range](design-range.md), [system range](system-range.md)
- leads-to: [information content](information-content.md)
