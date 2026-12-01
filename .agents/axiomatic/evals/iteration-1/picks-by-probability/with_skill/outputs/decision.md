# Decision: transcription provider for the call-centre product

Written 28 November 2026 from the numbers in `transcription-options.md`. The decision is due Friday.

## Recommendation

**Go with Vendor A.** It has about a 3 in 4 chance of meeting all three of Dana's requirements. Vendor B and Vendor C each have about 1 in 8.

How sure we can be:

- **That A is the best of the three: fairly sure.** B misses the accuracy limit on our own calls, and that result is measured. Only C could overtake A, and only if three things that we have not measured all hold: its price at our volume is at most $0.90, at least about three in four of its transcripts arrive within 60 s, and its published accuracy holds on our accents.
- **That A meets every requirement: about 75 %.** Most of the remaining risk is accuracy: a fifth of A's measured word error range lies above 12 %. About 1 transcript in 15 also takes longer than 60 s.

Both answers depend on one reading that your 300 results can replace with a count: that "8 to 13" and "11 to 19" are spread evenly between their ends. That count is check 1 under [Before Friday](#before-friday).

## Ranges and evidence

The design range is what Dana accepts. Each vendor column is what that vendor delivers: `a..b` is a range, read as evenly spread, and `N(mean, sd)` is a normal distribution. `measured` means our own test on our own calls. `stated` means a number from the vendor.

| Requirement | Design range | Vendor A | Vendor B | Vendor C | Evidence |
|-------------|--------------|----------|----------|----------|----------|
| FR1 Word error rate on our accent test set (%) | <= 12 | 8..13 | 11..19 | 6..10 | A and B measured on 300 of our calls. C stated: the vendor's own benchmark. |
| FR2 Time until the transcript is ready after the call ends (s) | <= 60 | N(45, 10) | N(20, 5) | 30..90 | A and B measured over 300 calls. C stated: SLA page, "typically under 90 s". |
| FR3 Cost per audio hour ($) | <= 0.90 | 0.70..0.85 | 0.30..0.40 | 0.80..1.20 | A and B stated: our quotes, by monthly volume. C stated: public price list, by volume tier. |
| Hard limit: audio stays in the EU (1 = yes) | 1 | 1 | 1 | 1 | All three stated: your note, which names no source. |

How I read four of the cells:

- **Word error rate, A and B.** Your notes give the two ends of each range and not how the 300 results lie between them. I read each range as evenly spread, which is the tool's default. I also took "300 of our calls" to be the accent test set that FR1 names.
- **Word error rate, C.** The figure is the vendor's benchmark on the vendor's audio. I took it at face value, which is the most favourable reading for C. Vendor benchmarks usually use cleaner audio than call-centre recordings.
- **Time, C.** "Typically under 90 s" sets no upper limit, so 30..90 is also favourable to C.
- **Cost, A and C.** A price by volume tier is not random: our monthly volume picks one tier and one price. For A every tier is within $0.90, so the volume does not matter. For C the 1 in 4 in the result stands for "we have not looked up our tier". Once we do, C either meets the cost limit or cannot meet it.

### Independence check

The chances for the single requirements may be multiplied into one chance per vendor only when the requirements are independent for that vendor: nothing that sets one of them moves another. I did not work out a design matrix for any vendor. The marks come from your notes.

| Vendor | Mark | Basis |
|--------|------|-------|
| A | uncoupled, as tested | Accuracy and time were measured on the same calls, and the price moves only with our monthly volume, which moves neither. Still open: whether the quote is for the model and mode that you tested. |
| B | uncoupled, as tested | The same as A. |
| C | not checked | Its three ranges come from three public pages: a benchmark, an SLA page and a price list. They may describe different models or tiers. If the benchmark model is not the one at the listed price and speed, C's total understates its difficulty. |

## Result

```
$ python3 /home/user/bossycode/axiomatic/tools/adx.py info decision.md

Ranges and evidence
Information content in bits, lower is better

| FR                                                             | Design range | Vendor A      | Vendor B      | Vendor C      |
|----------------------------------------------------------------|--------------|---------------|---------------|---------------|
| FR1 Word error rate on our accent test set (%)                 | <= 12        | 0.32 (P 0.80) | 3.00 (P 0.12) | 0 (P 1.00)    |
| FR2 Time until the transcript is ready after the call ends (s) | <= 60        | 0.10 (P 0.93) | 0 (P 1.00)    | 1.00 (P 0.50) |
| FR3 Cost per audio hour ($)                                    | <= 0.90      | 0 (P 1.00)    | 0 (P 1.00)    | 2.00 (P 0.25) |
| Hard limit: audio stays in the EU (1 = yes)                    | 1            | 0 (P 1.00)    | 0 (P 1.00)    | 0 (P 1.00)    |
| Total                                                          |              | 0.42          | 3.00          | 3.00          |

Best: Vendor A with 0.42 bits (probability of meeting every FR 0.75).
Assumes a uniform distribution inside each a..b system range, and independent FRs so that the bits add.
```

Bits are log2(1/P), where P is the chance that the vendor meets the requirement. 0 bits is certain, 1 bit is one chance in two, 3 bits is one chance in eight. Fewer is better. The tool prints B's P of 0.125 as 0.12.

- **Pick: Vendor A with 0.42 bits**, a 0.75 chance of meeting everything.
- **Runner-up: B and C tie at 3.00 bits**, a 0.125 chance each. The gap is 2.58 bits: A is about six times as likely to meet all the requirements.
- The two runners-up differ in kind. B's 3 bits come from a measurement on our calls. C's 3 bits come from published numbers that can move in either direction once measured.

## Why not Vendor B

Sales is right that B is the cheapest and the fastest, and the table agrees: B has 0 bits on both time and cost. A also meets the cost limit at every volume, and it meets the 60 s limit on 93 % of calls. Once a limit is met, more speed or a lower price adds nothing to the chance of meeting the requirements.

Accuracy separates the two. On the same 300 calls B's word error rate ran from 11 to 19 %, and only the lowest eighth of that range is at or under 12 %. That is B's 3 bits.

No weights are used here. Each requirement counts through its own probability, so B's low price cannot buy back its accuracy. B becomes the pick only if a requirement changes, and that is Dana's decision:

- A word error limit of about 18.5 % in place of 12 %. At that limit 94 % of B's range is inside, (18.5 - 11) / 8, which just passes A's 93 %.
- A cost limit below $0.70, the low end of A's quote. A and C would then be out, and B would be the only vendor left, still with 1 chance in 8 on accuracy.

## What would change the decision

These are the stated cells that would reverse the ranking if they were wrong.

**C's cost and C's time, together.** Neither reverses it alone. The table gives C its best case on each:

| Requirement | Design range | Vendor A | C as stated | C, cost within budget | C, time within 60 s | C, both |
|-------------|--------------|----------|-------------|-----------------------|---------------------|---------|
| FR1 Word error rate on our accent test set (%) | <= 12 | 8..13 | 6..10 | 6..10 | 6..10 | 6..10 |
| FR2 Time until the transcript is ready after the call ends (s) | <= 60 | N(45, 10) | 30..90 | 30..90 | 30..60 | 30..60 |
| FR3 Cost per audio hour ($) | <= 0.90 | 0.70..0.85 | 0.80..1.20 | 0.80..0.90 | 0.80..1.20 | 0.80..0.90 |

```
What would change the decision
Information content in bits, lower is better

| FR                                                             | Design range | Vendor A      | C as stated   | C, cost within budget | C, time within 60 s | C, both    |
|----------------------------------------------------------------|--------------|---------------|---------------|-----------------------|---------------------|------------|
| FR1 Word error rate on our accent test set (%)                 | <= 12        | 0.32 (P 0.80) | 0 (P 1.00)    | 0 (P 1.00)            | 0 (P 1.00)          | 0 (P 1.00) |
| FR2 Time until the transcript is ready after the call ends (s) | <= 60        | 0.10 (P 0.93) | 1.00 (P 0.50) | 1.00 (P 0.50)         | 0 (P 1.00)          | 0 (P 1.00) |
| FR3 Cost per audio hour ($)                                    | <= 0.90      | 0 (P 1.00)    | 2.00 (P 0.25) | 0 (P 1.00)            | 2.00 (P 0.25)       | 0 (P 1.00) |
| Total                                                          |              | 0.42          | 3.00          | 1.00                  | 2.00                | 0          |

Best: C, both with 0 bits (probability of meeting every FR 1.00).
Assumes a uniform distribution inside each a..b system range, and independent FRs so that the bits add.
```

With the cost within budget, C passes A once more than about three in four of its transcripts arrive within 60 s. In the reading above that means an upper end near 70 s where the SLA page says 90 s. All of this also needs C's benchmark accuracy to hold on our accents. That cell is at 0 bits now and can only get worse.

**A's cost.** It rests on a quote and sits at 0 bits, with $0.05 of room at the lowest volume. It reverses the ranking only if the real cost per audio hour at our volume is above $0.90, for example through charges that the quote leaves out.

**A's EU residency.** It is stated, as it is for all three. If it were wrong, A would be out whatever else it offers.

**Nothing stated about B.** Its stated cells are already at 0 bits, so they cannot improve. Its 3 bits are measured.

One input is an assumption and not a stated cell: the even spread of the word error ranges. Against B and C as they stand, A stays first as long as more than about 13 % of its results are at or under 12 %. B would need about three quarters of its results in the lowest eighth of its range to pass A.

## Where A is weakest

FR1 costs A 0.32 of its 0.42 bits. The middle of its range, 10.5 %, is inside the limit, and the top fifth, 12 to 13 %, is outside. There are two ways to lower the bits: move the range away from the limit, or narrow it.

- Move it: ask Vendor A whether it supports a custom vocabulary for our product terms, or a model variant that suits our accents better. I do not know what A offers.
- Narrow it: find which of the 300 calls are above 12 % and what they share, such as an accent, a line type or an audio condition.

FR2 costs A 0.10 bits. Its mean of 45 s is well inside the limit, so the late transcripts come from the spread of 10 s. Check whether the late ones are the long calls.

A third way belongs to Dana alone: widening a limit. If 13 % were acceptable, A's FR1 would cost 0 bits.

## Before Friday

In order of effort:

1. **Count the 300 results you already have.** For A and for B, count the share at or under 12 %. For A, also count the share of calls that have both a word error rate at or under 12 % and a transcript within 60 s. The second count replaces the even-spread reading and the independence assumption at once. The bits for a counted share are log2(1/share). This takes minutes, and it assumes that each call has its own word error rate (see the first open question). If the count puts A well below 0.75, no vendor is likely to meet the requirements as written, and the question goes back to Dana.
2. **Look up C's price tier at our forecast monthly volume.** Above $0.90, C cannot meet FR3: its bits are infinite, it is out, and no trial is needed. At or under $0.90, C drops to 1.00 bit, and check 3 is worth the time. This also takes minutes.
3. **If C is still in, run the same 300 calls through C** and measure the word error rate and the time. This is the only measurement that can move the pick away from A. C wins if its chance of meeting everything comes out above A's, which is 0.75 now or the counted figure from check 1.
4. **Confirm two things with Vendor A:** that the quote covers the model and mode you tested, and that the contract keeps the audio in the EU.

If check 3 cannot finish by Friday, choose A. It is the only vendor whose accuracy and speed are measured on our calls and mostly inside the limits.

## Open questions

For you:

- How were "8 to 13" and "11 to 19" obtained: the spread across calls, the spread across accent groups, or an interval around one average? And are the 300 calls the accent test set?
- What monthly volume do we forecast? It sets A's price and C's price.
- Are the quotes from A and B for the same model and mode that you tested?

For Dana:

- Does "within 60 s" have to hold for every call, or for a stated share of calls? A as measured delivers 93 %. If she means 95 % of calls, A's 95th percentile is about 61 s, just outside.
- Is 12 % a limit on the average over the test set, or on every accent group?

## Method

The Information Axiom of Axiomatic Design: among designs that keep the requirements independent, prefer the one with the least information content, which is the one most likely to meet all of them. For each requirement, P is the share of what a vendor delivers that lies inside what is accepted, and the information content is I = log2(1/P), summed over the requirements. No overlap means infinite bits (deck "Chapter 10, Introduction to Axiomatic Design", after Suh 2001, slides 8, 73, 75 and 80). The deck's house example (slides 76 to 80) assumes an even spread inside each range and uses no weights.

Reading a service limit as a design range and a test result as a system range is the reading of the `axiomatic-select` skill that I used, not the deck's own wording.

Both tables with a "Design range" column are the tool's input, so every number in the two result blocks can be recomputed from this file with the command shown under Result.
