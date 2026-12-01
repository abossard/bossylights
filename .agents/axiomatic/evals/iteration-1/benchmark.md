# Skill Benchmark: axiomatic

**Model**: the same model in both arms (not named in the repository)
**Date**: 2026-11-28T13:28:49Z
**Evals**: explains-with-citations, finds-the-hidden-order, one-setting-two-requirements, parks-the-named-technology, picks-by-probability (1 run each per configuration)

## Summary

| Metric | With Skill | Without Skill | Delta |
|--------|------------|---------------|-------|
| Pass Rate | 100% ± 0% | 92% ± 13% | +0.08 |
| Time | 484.1s ± 162.5s | 284.6s ± 108.6s | +199.5s |
| Tokens | 162900 ± 30594 | 103816 ± 24879 | +59083 |
## Notes

- One run per case and arm (n = 1), so no figure here carries a variance. Read every difference as a first look.
- Three of five cases do not separate the arms: finds-the-hidden-order, picks-by-probability and explains-with-citations pass in full without a skill.
- The two cases that differ: parks-the-named-technology (7/7 against 5/7: 3 requirements against 21, and only the skill run stopped for confirmation) and one-setting-two-requirements (8/8 against 7/8: only the skill run named the class of the repaired matrix, which is a difference in one word).
- The skill runs cost about 57 % more tokens and 70 % more time, and their answers were up to twice as long. Graders in all five cases noted method jargon, tool output or slide citations that the reader did not ask for.
- The baseline had web access. In explains-with-citations it found Homay's paper and Suh's texts by search, which is why the citation assertions did not separate the arms.
- The skill runs could list the evals folder of their skill. Three reports say that they saw it and did not open it. Iteration 2 should hide it.
- Graders were one subagent per case, fresh and without the author's context. They knew which arm was which.
- Ungraded quality that favoured the skill runs: every tool figure reproduced when a grader reran the tool; a break-even value that the baseline got wrong (17 % against 18.5 %) was right; sources and own reading were kept apart.
- Ungraded quality that favoured the baseline: shorter and more direct; it resolved a race condition that the skill run left as an open cell; it noticed that a parked technology might not meet the stated range.
