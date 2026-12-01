I'd go with Vendor A. On your numbers it has about a 75 % chance of meeting all three requirements, against about 12.5 % each for B and C. The write-up is in `/tmp/claude-0/-home-user/71edb29e-c92d-5604-8c35-544a5e20d011/scratchpad/evalruns/iteration-1/picks-by-probability/without_skill/outputs/decision.md`.

| Chance of meeting | Vendor A | Vendor B | Vendor C |
|---|---|---|---|
| FR1: word error rate at most 12 % | 80 % | 12.5 % | 100 % (vendor's figure) |
| FR2: transcript within 60 s | 93 % | 100 % | 50 % (vendor's figure) |
| FR3: cost at most $0.90 per hour | 100 % | 100 % | 25 % |
| **All three** | **75 %** | **12.5 %** | **12.5 %** |

- **Vendor B:** it is cheapest and fastest, but both are beyond what Dana asked for. Its error rate on your calls (11 to 19 %) sits almost entirely over the 12 % limit, on the same 300 calls as A. Choosing A costs $0.30 to $0.55 more per audio hour.
- **Vendor C:** it may be the most accurate, but nothing on it was measured by you. Its own SLA wording ("typically under 90 s") does not promise 60 s, and only the cheapest quarter of its price range is under the cap.

## How sure

I'm confident A is the best of the three, on one condition: how FR2 is judged. A returns about 93 % of calls within 60 s (average 45 s, 95th percentile about 61 s).

- **Average call, or up to 90 % of calls:** A passes and the recommendation stands.
- **95 % of calls or more:** A misses by a second or two, and no vendor is likely to meet all three as written. I would still lean to A, because its miss on speed would be small and B's on accuracy is likely to be large, but that would be Dana's call.

Even with FR2 settled in A's favour, A is not a certainty: there is a 1 in 5 chance its error rate on the accent set comes out at 12 to 13 %.

## Questions I could not ask

1. **For Dana: how is FR2 judged?** On the average call, on a share of calls, or on every call.
2. **For you: what does "8 to 13 %" describe?** I treated each range as flat, with any value equally likely.
   - If it is a 95 % confidence interval, A rises to 82 % and B falls to 7 %.
   - If it is the spread across accent groups, A is over the limit for some accents, and Dana needs to say whether 12 % applies per accent or overall.
3. **What is your monthly volume?** It fixes C's price tier, and anything above $0.90 rules C out without further testing.

One check you can do from data you already have: count how many of A's 300 calls took longer than 60 s. The normal curve predicts about 20, and a real count is a better guide than the estimate.
