---
id: information-content
type: equation
title: Information content
summary: I = log2(1/P), where P is the probability that the design satisfies an FR. It is counted in bits, adds up over the FRs of an uncoupled design, and is infinite when P is zero.
sources: suh-ch10 s15 s73 s75 s80
skills: axiomatic-select
---

Slide 73 defines the quantity: "Information content I is defined in terms of the probability of satisfying a given FR."

```
I = log2(1/P) = −log2 P
```

For several FRs the deck gives a sum, "in the general case of n FRs for an uncoupled design":

```
I = Σ log2(1/Pi) = −Σ log2 Pi        for i = 1 to n
```

Slide 75 says how P is found in a real system. The designer specifies the [design range](design-range.md) and determines the [system range](system-range.md) that the proposed design provides. With Asr for the area under the system range and Acr for the area of the [common range](common-range.md):

```
I = log2(Asr / Acr)                  (1.9)
I = Σ log2(1 / Acr)                  (1.10)
```

The second form holds because Asr is 1.0 in most cases, and it sums over the n FRs.

Some values:

| P | I in bits |
|---|-----------|
| 1 | 0 |
| 0.5 | 1 |
| 0.4 | 1.32 |
| 0.25 | 2 |
| 0 | infinite |

The unit is the bit; the table of results on slide 80 is headed "[bits]". A design that is certain to work needs no information. When the system range and the design range do not overlap at all, the information content is infinite, and the design cannot satisfy that FR (slide 80).

The [Information Axiom](information-axiom.md) asks for the design with the smallest total. The deck's worked case is [buying a house](ex-buying-a-house.md).

The tool computes the same numbers from a table of ranges: `python3 ../../tools/adx.py info <file>`.

**Deck erratum.** Slide 80 says that the values were "computed using Eq. (1.8)". Slide 75 numbers the two formulas 1.9 and 1.10.

## Links

- requires: [common range](common-range.md), [design range](design-range.md), [system range](system-range.md)
- part-of: [Information Axiom](information-axiom.md)
