# Worked example: buying a house

The deck's example for the Information Axiom (slides 76 to 80), written as the table that `adx info` reads. The node [buying a house](../graph/nodes/ex-buying-a-house.md) explains it.

<!-- adx info best: B -->

| FR | Design range | A | B | C |
|----|--------------|---|---|---|
| FR1 Commuting time (min) | 15..30 | 20..40 | 20..30 | 25..45 |
| FR2 Graduates who go to reputable colleges (%) | more than 65 | 50..70 | 50..75 | 50..80 |
| FR3 Days of good air in a year | more than 340 | 300..320 | 340..350 | 350 and up |
| FR4 Price of the house ($) | less than 650k | 450k..550k | 450k..650k | 600k..800k |

```
$ python3 ../tools/adx.py info select-house.md

| FR                                             | Design range   | A                 | B             | C             |
|------------------------------------------------|----------------|-------------------|---------------|---------------|
| FR1 Commuting time (min)                       | 15..30         | 1.00 (P 0.50)     | 0 (P 1.00)    | 2.00 (P 0.25) |
| FR2 Graduates who go to reputable colleges (%) | more than 65   | 2.00 (P 0.25)     | 1.32 (P 0.40) | 1.00 (P 0.50) |
| FR3 Days of good air in a year                 | more than 340  | infinite (P 0.00) | 0 (P 1.00)    | 0 (P 1.00)    |
| FR4 Price of the house ($)                     | less than 650k | 0 (P 1.00)        | 0 (P 1.00)    | 2.00 (P 0.25) |
| Total                                          |                | infinite          | 1.32          | 5.00          |

Best: B with 1.32 bits (probability of meeting every FR 0.40).
A cannot meet FR3 Days of good air in a year: its system range and the design range do not overlap.
```

The totals are the ones on slide 80 of the deck: infinite for A, 1.32 bits for B and 5.0 bits for C.
