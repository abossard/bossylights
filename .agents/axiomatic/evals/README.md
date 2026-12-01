# Eval record

Each skill keeps its eval cases in `skills/<skill>/evals/<case>/`: `prompt.md`, `case.yaml`, one statement per file in `graders/`, and input files in `files/`. That is the layout that skill-creator describes for `claude plugin eval`. So far the cases were run by subagents, as skill-creator's own loop does, and not by that command.

`triggers/` holds ten queries per skill for tuning the skill descriptions. That tuning has not run yet.

## Iteration 1, 2026-11-28

Five cases, one per skill. Each ran once with its skill and once without, on the same model. One fresh subagent per case graded both runs against the case's statements. Outputs, grades and timings are in [`iteration-1/`](iteration-1/), with the numbers in [`benchmark.md`](iteration-1/benchmark.md). Open `iteration-1/review.html` in a browser to read the two answers of each case side by side.

| Case | Skill | With skill | Without | Tokens, with and without | Seconds, with and without |
|------|-------|------------|---------|--------------------------|---------------------------|
| parks-the-named-technology | axiomatic-formulate | 7 of 7 | 5 of 7 | 139k, 88k | 399, 206 |
| finds-the-hidden-order | axiomatic-decompose | 6 of 6 | 6 of 6 | 135k, 85k | 325, 163 |
| picks-by-probability | axiomatic-select | 7 of 7 | 7 of 7 | 155k, 95k | 491, 272 |
| one-setting-two-requirements | axiomatic-review | 8 of 8 | 7 of 8 | 174k, 106k | 753, 351 |
| explains-with-citations | axiomatic-design | 6 of 6 | 6 of 6 | 210k, 146k | 453, 431 |
| All | | 34 of 34 | 31 of 34 | mean 163k, 104k | mean 484, 285 |

### What it shows

- Three of the five cases do not separate the two arms. Without any skill the model found the hidden order in a six by six table, computed the same probabilities, and explained the terms correctly with sources that it found on the web.
- The requirements case separates them. With the skill the answer has 3 requirements and stops to ask for confirmation. Without it the answer has 21 requirements, several of them design decisions, and asks nobody.
- The review case differs in one statement, and only by a word: both runs show the matrix after the repair, and only the skill run names its class.
- A skill costs about 57 % more tokens and 70 % more time.
- Answers written with a skill were up to twice as long. The graders noted in all five cases that those answers carry the method's terms, tool output or slide citations that the reader did not ask for.

### What the grades do not capture

In favour of the skill runs: every figure from the tool reproduced when a grader ran the tool again, a break-even value that the baseline got wrong was right (18.5 % against 17 %), and the explanation kept the sources apart from our own reading.

In favour of the baseline: its answers were shorter and more direct, it resolved a race condition that the skill run left as an open cell, and it noticed that a proposed technology might not meet the stated range.

### Limits of this run

- One run per case and arm. No difference here carries a variance.
- The baseline had web access. That is why the citation statements did not separate the arms.
- The skill runs could list the `evals/` folder of their skill. Three of them reported that they saw it and did not open it.
- The graders knew which arm was which.
- Several statements are weak. Four of the six statements of the ordering case measure one fact, and "cites a slide or page" passes for any slide of any deck. Each `grading.json` holds the grader's notes on its statements.

### Changed after this run, not measured again

- `axiomatic/CORE.md` has a section "Answering a person": lead with the answer in the person's words, keep the method's terms out unless they are needed, cite a slide only when the person asked about the theory, and leave no extra file behind.
- `adx frlint` no longer reads "each" or "continuously" as a range, flags "reliably", and asks about product names inside a requirement. A skill run found the first two gaps.

### Next

[Issue 8](https://github.com/abossard/bossycode/issues/8) lists harder cases for each skill, three runs per arm, web tools denied, and graders that are tried on a reference answer and a near miss before they are trusted.
