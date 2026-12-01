**Go with Vendor A.** The write-up is in `/tmp/claude-0/-home-user/71edb29e-c92d-5604-8c35-544a5e20d011/scratchpad/evalruns/iteration-1/picks-by-probability/with_skill/work/decision.md`.

On your numbers, A has about a 3 in 4 chance of meeting all three of Dana's requirements. B and C each have about 1 in 8.

| Chance of meeting | Vendor A | Vendor B | Vendor C |
|---|---|---|---|
| FR1, word error rate at most 12 % | 0.80 | 0.125 | 1.00 |
| FR2, transcript within 60 s | 0.93 | 1.00 | 0.50 |
| FR3, at most $0.90 per audio hour | 1.00 | 1.00 | 0.25 |
| All three | 0.75 | 0.125 | 0.125 |

- **Why not B:** it is the cheapest and the fastest, but A also passes on cost and on speed, and once a limit is met, extra margin adds nothing. On the same 300 calls, only the lowest eighth of B's word error range is within 12 %.
- **How sure that A is the best of the three:** fairly sure. B's shortfall is measured. C is the only vendor that could overtake A, because all of its numbers are the vendor's own. It would need a price tier within $0.90 at our volume, at least about three in four transcripts within 60 s, and its benchmark accuracy to hold on our accents.
- **How sure that A meets everything:** about 75 %. Most of the risk is accuracy: the top fifth of A's measured range is above 12 %.

Before Friday, in order of effort:

1. Count how many of your 300 results are at or under 12 % for A and for B. This replaces my assumption that each range is evenly spread between its ends.
2. Look up C's price tier at our forecast volume. A price above $0.90 rules C out.
3. If C is still in, run the same 300 calls through it. This is the only measurement that can move the pick away from A. If it cannot finish in time, choose A.

Questions I could not ask you, with what I assumed:

1. How were "8 to 13" and "11 to 19" obtained: the spread across calls, the spread across accent groups, or an interval around one average? I assumed an even spread between the ends.
2. Are the 300 calls Dana's accent test set? I assumed yes.
3. What monthly volume do we forecast? It fixes A's price and C's price. A is within budget at every volume. C is within budget only in its cheapest tiers.
4. Are the quotes from A and B for the model and mode you tested? I assumed yes.
5. For Dana: must "within 60 s" hold for every call or for a stated share of calls? A delivers 93 %. And is 12 % a limit on the average over the test set or on every accent group?
