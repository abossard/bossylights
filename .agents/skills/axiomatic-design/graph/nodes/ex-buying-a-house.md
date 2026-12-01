---
id: ex-buying-a-house
type: example
title: Example: buying a house
summary: A family compares three towns against four FRs with ranges. Town B wins with 1.32 bits, town C needs 5.0 bits, and town A cannot satisfy one FR at all.
sources: suh-ch10 s76-s80
skills: axiomatic-select
---

The deck uses this case to show the [Information Axiom](information-axiom.md) with numbers. The Wade family has four FRs, each with a [design range](design-range.md):

| FR | Design range |
|----|--------------|
| FR1 Commuting time | 15 to 30 minutes |
| FR2 Quality of the high school | more than 65 % of graduates go to reputable colleges |
| FR3 Quality of air | good on more than 340 days a year |
| FR4 Price of a four bedroom house with 3,000 square feet | less than $650,000 |

Each town offers a [system range](system-range.md) for each FR:

| Town | Commute (min) | School (%) | Air (days) | Price ($) |
|------|---------------|------------|------------|-----------|
| A | 20 to 40 | 50 to 70 | 300 to 320 | 450k to 550k |
| B | 20 to 30 | 50 to 75 | 340 to 350 | 450k to 650k |
| C | 25 to 45 | 50 to 80 | 350 and up | 600k to 800k |

The deck assumes a uniform distribution inside every system range. The probability of meeting an FR is then the [common range](common-range.md) divided by the system range, and the [information content](information-content.md) is log2 of one over that probability.

Town A, commute: the system range is 20 minutes wide and 10 of them (20 to 30) lie inside the design range. P = 0.5, so I = 1.0 bit. Town B, school: 10 of 25 points lie above 65 %. P = 0.4, so I = 1.32 bits.

| Town | I1 | I2 | I3 | I4 | Total (bits) |
|------|----|----|----|----|--------------|
| A | 1.0 | 2.0 | infinite | 0 | infinite |
| B | 0 | 1.32 | 0 | 0 | 1.32 |
| C | 2.0 | 1.0 | 0 | 2.0 | 5.0 |

Town A's air is never good enough. Its system range and the design range do not overlap, so the probability is zero and the information content is infinite. No strength on the other FRs can make up for that. Town B has the least information content and is the best choice.

The same table is the input for the tool: `python3 ../../tools/adx.py info ../../examples/select-house.md`.

![Ranges of the three towns against the four design ranges](../../visuals/house-ranges.svg)

## Links

- illustrates: [Information Axiom](information-axiom.md), [information content](information-content.md), [common range](common-range.md)
- requires: [design range](design-range.md), [system range](system-range.md)
