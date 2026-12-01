# Transcription provider: decision

Prepared 28 November 2026 from the requirements and vendor figures in `transcription-options.md`. Decision due Friday.

## Recommendation

**Go with Vendor A.**

On the figures we have, A has about a 3 in 4 chance of meeting all three of Dana's requirements. B and C each have about a 1 in 8 chance.

Sales is right that B is the cheapest and the fastest. But it is cheaper and faster than the requirements ask for, and on accuracy it most likely fails: its word error rate on our own calls was 11 to 19 %, against a limit of 12 %.

One answer from Dana could weaken this. A returns about 93 % of transcripts within 60 s. If FR2 has to hold for 95 % of calls or more, A narrowly misses it, and none of the three vendors is likely to meet every requirement as written. See "How sure we can be".

## Chance of meeting each requirement

| Requirement | Vendor A | Vendor B | Vendor C |
|---|---|---|---|
| FR1: word error rate at most 12 % | 80 % | 12.5 % | 100 % (vendor's figure) |
| FR2: transcript ready within 60 s | 93 % | 100 % | 50 % (vendor's figure) |
| FR3: cost at most $0.90 per audio hour | 100 % | 100 % | 25 % |
| **All three** | **75 %** | **12.5 %** | **12.5 %** |

How the figures were worked out:

- **Ranges.** Where we have a range, every value in it is treated as equally likely, and the figure is the share of the range inside the limit. A's error rate of 8 to 13 % has 4 of its 5 points at or under 12 %, so 80 %.
- **Measured times.** A and B have a measured mean and standard deviation and look normal, so the figure is the share of calls under 60 s on a normal curve. For A (mean 45 s, standard deviation 10 s) that is 93 %.
- **All three.** The three figures are multiplied, which assumes accuracy, speed and cost do not move together.

## Why not Vendor B

B's error rate on our calls was 11 to 19 %. Only the bottom 1 point of that 8-point range is inside the 12 % limit. A and B were run on the same 300 calls, so the gap between them is a like-for-like result.

B's advantages are real but go beyond what was asked: 20 s against a 60 s limit, and $0.30 to $0.40 against a $0.90 cap. A is also inside the cost cap at every volume in our quote. Choosing A over B costs $0.30 to $0.55 more per audio hour.

B would be as safe a choice as A only if the error-rate limit were relaxed to about 17 %. Whether that is acceptable is Dana's call.

## Why not Vendor C

C may be the most accurate of the three, but we have measured nothing on it ourselves, and its own figures leave two of the three requirements in doubt.

- **Accuracy.** 6 to 10 % is C's published benchmark. FR1 is about our accent test set, which C has not been run on, so the 100 % in the table is generous.
- **Speed.** C's SLA page says "typically under 90 s". That does not promise the 60 s FR2 asks for.
- **Cost.** The list price is $0.80 to $1.20 depending on volume tier, and only the cheapest quarter of that range is under the cap. This is not really a matter of chance: our monthly volume decides the tier.

So C's low score comes largely from what we do not know. If our volume puts C above $0.90 per hour, it is out. If not, a run over the same 300 calls would show whether it is a real contender.

## How sure we can be

**That A is the best of the three: confident, on one condition.** A is about six times as likely as B or C to meet all three requirements. The condition is how FR2 is judged, because A returns about 93 % of calls within 60 s (average 45 s, 95th percentile about 61 s).

- If FR2 is judged on the average call, or on up to 90 % of calls, A passes it and the recommendation stands.
- If FR2 must hold for 95 % of calls or more, A misses by a second or two. Its chance of meeting all three as written then falls to a few percent, below B's 12.5 %, and no vendor is likely to pass. The choice would be between A's small miss on speed (93 % of calls in time against a 95 % bar) and B's larger likely miss on accuracy (an error rate centred on 15 % against a 12 % limit). A looks the easier shortfall to live with, but that would be Dana's call.

**That A will meet all three requirements: about 75 %.** There is a 1 in 4 chance it falls short, in one of two places:

- **Accuracy.** The top of A's range, 12 to 13 %, is over the limit: a 1 in 5 chance.
- **Speed.** About 1 call in 15 takes longer than 60 s.

The 75 % also shifts with how the other inputs are read. In each of these cases A stays well ahead:

| Reading | Vendor A | Vendor B | Vendor C |
|---|---|---|---|
| As in the table above | 75 % | 12.5 % | 12.5 % |
| Error-rate ranges are 95 % confidence intervals, not flat ranges | 82 % | 7 % | 12.5 % |
| FR2 is judged on the average call | 80 % | 12.5 % | 12.5 % |
| Both of the above | 88 % | 7 % | 12.5 % |

## To settle before Friday

In order of how much each could move the answer:

1. **Ask Dana how FR2 is judged:** on the average call, on a share of calls, or on every call. This decides whether A's slow 1 call in 15 matters.
2. **Confirm what "8 to 13 %" describes.** It could be a confidence interval on the overall error rate, or the spread across accent groups or batches. If it is the spread across accents, A is over the limit for some of them, and Dana needs to say whether 12 % applies to each accent or overall.
3. **Count A's slow calls.** How many of the 300 test calls took longer than 60 s? The normal curve predicts about 20. Processing times often have a longer slow tail than a normal curve, so the count is a better guide than the estimate.
4. **Look up C's price at our monthly volume.** Above $0.90 rules C out with no further testing.
5. **If C survives item 4, run it over the same 300 calls.** If that cannot happen before Friday, go with A and check how long its contract commits us, so C can be tested afterwards.
