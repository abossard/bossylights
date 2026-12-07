# Worked example: choosing an invoice renderer

A made-up choice, taken through the steps of `axiomatic-select`. It shows a normal distribution as a system range, evidence labels, and a winner that is neither the fastest nor the cheapest candidate.

<!-- adx info best: A -->

## Steps 1 to 3: ranges and evidence

The billing team confirmed three FRs. The candidates are A, a headless browser that prints the existing HTML invoice; B, a PDF library with a layout written by hand; and C, a rendering service bought from a vendor. All three keep the FRs independent: the renderer is one DP, and nothing else in the design changes with it.

| FR | Design range | A | B | C | Evidence |
|----|--------------|---|---|---|----------|
| FR1 Render one invoice (s) | <= 3 | N(2.4, 0.5) | N(0.6, 0.1) | 0.8..4.0 | A and B measured on 500 invoices, C stated by the vendor |
| FR2 Golden invoices that match the approved layout (%) | >= 98 | 99..100 | 90..99 | 97..100 | A and B measured on 200 golden invoices, C estimated from a demo |
| FR3 Cost per 1,000 invoices ($) | <= 2 | 1.2..1.8 | 0.1..0.2 | 1.5..3.0 | A and B measured, C stated price tiers |

## Step 4: compute

```
$ python3 ../tools/adx.py info select-invoice-renderer.md

| FR                                                     | Design range | A             | B             | C             |
|--------------------------------------------------------|--------------|---------------|---------------|---------------|
| FR1 Render one invoice (s)                             | <= 3         | 0.18 (P 0.88) | 0 (P 1.00)    | 0.54 (P 0.69) |
| FR2 Golden invoices that match the approved layout (%) | >= 98        | 0 (P 1.00)    | 3.17 (P 0.11) | 0.58 (P 0.67) |
| FR3 Cost per 1,000 invoices ($)                        | <= 2         | 0 (P 1.00)    | 0 (P 1.00)    | 1.58 (P 0.33) |
| Total                                                  |              | 0.18          | 3.17          | 2.71          |

Best: A with 0.18 bits (probability of meeting every FR 0.88).
```

## Step 5: decide

Recommend A, the headless browser, with 0.18 bits.

- Runner-up: C with 2.71 bits. B is last with 3.17 bits, although it is four times faster and ten times cheaper than A. Its layout matches the approved one in only about one case out of nine, and no speed makes up for that. No weights were needed to see it.
- A's bits all come from FR1: 12 % of renders take longer than 3 seconds. Lower them by cutting the variation, for example by keeping a warm browser instance, since the mean of 2.4 s is already inside the range.
- Weakest input: C's layout range is an estimate from a demo. If C matched every golden invoice, its total would drop to 2.13 bits, still far above A. C's cost and speed are stated by the vendor; even with both at their best, C would not pass A. So no further measurement is needed before choosing A.
