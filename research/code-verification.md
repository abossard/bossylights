# How to verify code at the lowest cost

Question: which methods find real defects for the least human and machine effort before a release? Six research agents collected 44 claims from primary sources. One more agent opened each source and checked the number: 38 claims hold as stated, 6 hold after a correction. 4 more sources fill gaps and are not checked (marked "not checked").

## Result

| # | Finding | Evidence |
|---|---|---|
| 1 | Human review finds few functional defects. It finds mostly maintainability problems | At Microsoft, 78 of 570 review comments (14%) were defects (Bacchelli and Bird, ICSE 2013). About 75% of defects found in review do not change the behaviour (Mäntylä and Lassenius, TSE 2009) |
| 2 | An LLM that only reads code is a weak reviewer | Precision 16.65%, recall 23.18% on real review tasks; 48% of false positives come from missing context (SWR-Bench, 2025). LLM-as-judge for code agrees with people at kappa 0.21 (Java) and 0.10 (Python) (Crupi et al., 2025) |
| 3 | An LLM that must make a test pass or fail is useful | Meta TestGen-LLM: 75% of tests built, 57% passed reliably, 73% of the offered tests were accepted (FSE 2024). Meta ACH: 9,095 mutants, 571 tests that kill them, 73% of the reviewed tests accepted (2025). LIBRO reproduced 251 of 750 bug reports (33%) as failing tests (ICSE 2023) |
| 4 | Mutants stand for real faults. Coverage does not | 73% of 357 real faults couple to mutants (Just et al., FSE 2014). Coverage has a low to moderate correlation with fault detection over 31,000 test suites (Inozemtseva and Holmes, ICSE 2014) |
| 5 | Mutation testing scales when it runs on the change only | Google: 82% of the mutants shown to developers were useful; filters bring the median from 820 to 7 mutants for each change (Petrović et al., TSE 2021) |
| 6 | Generated inputs against a reference find bugs cheaply | Csmith: more than 325 compiler bugs in 3 years, under $1,000 each (Yang et al., PLDI 2011). QuickCheck: more than 200 issues in AUTOSAR software from 3,000 pages of specification (Arts, Hughes et al.). 10 of 30 users of property-based testing found bugs that other methods missed (Goldstein et al., ICSE 2024) |
| 7 | A formal model finds design bugs that tests do not reach | AWS: DynamoDB replication, 939 lines of TLA+, 3 bugs; the shortest error trace had 35 steps (Newcombe et al., CACM 2015). CompCert's proved part had no wrong-code bug in about 6 CPU-years of Csmith; the unproved front end had 6 (Yang et al., PLDI 2011) |
| 8 | A light formal model costs much less than a proof | Amazon S3 ShardStore: reference models and harnesses are 20% of the code size, against 3 to 10 times for full proof; 16 issues stopped before production. The first models took 2 experts 9 months (Bornholt et al., SOSP 2021) |
| 9 | Simulation with injected faults finds bugs that the other methods miss, at high machine cost | etcd under Antithesis: 830 hours, 4.5 simulated years, all 6 known bugs reproduced and new ones found (etcd blog, 2025). FoundationDB runs tens of thousands of simulations each night (FoundationDB docs) |
| 10 | Every method has blind spots. Use more than one oracle | Only 4 of about 20 TigerBeetle fuzzers ran queries, and Jepsen found a query bug that they missed (TigerBeetle blog and Jepsen, 2025). Static types find about 15% of JavaScript bugs (Gao, Bird, Barr, ICSE 2017, not checked) |

Inspection data of Capers Jones (formal code inspection 85% on average, informal review 50%, unit test 40%) is an author compilation without peer review. Use it for orders of size only.

## What this means

```mermaid
flowchart LR
  T["Types and lints<br/>always on"] --> O["An oracle that runs<br/>reference model, two engines,<br/>property tests"]
  O --> M["Mutation testing<br/>on the change only"]
  M --> A["An agent drives the running app<br/>a finding is a failing script"]
  A --> F["A formal model<br/>for queues and concurrency"]
  F --> H["Human review<br/>design and names"]
```

1. An oracle that runs is the base. A reference model with generated inputs (findings 6 and 10) is the cheapest way to find functional defects.
2. Mutation testing grades the tests, not the code (findings 4 and 5). Run it on the changed functions, and give each surviving mutant to an agent that writes the test that kills it (finding 3, ACH).
3. An agent verifies by running the app. A finding without a failing test does not count (findings 2 and 3).
4. A formal model is for the parts where order and concurrency matter (findings 7 and 8).
5. Human review is for design, names and maintainability (finding 1). It is not the bug filter.

## In BossyLights

| Step | Here | Status after #673 Phase 3 |
|---|---|---|
| Types and lints | rustc, clippy rules, oxlint, `scripts/layers.mjs` | in `npm test` |
| Oracle | the slice model, the contract over two engines, fast-check and proptest | in `npm test`, for the slice only. Each new feature needs its model |
| Mutation on the change | `cargo mutants` on the changed functions | by hand. Next: `cargo mutants --in-diff`, and each survivor to an agent that writes the killing test |
| Agent on the running app | Gemini 4 Neon drives the API, the wire, the UI and the in-browser engine. A finding is a failing script in `target/gemini-verify/` | first run in Phase 3 |
| Formal model | `model/Slice.tla`, `npm run model` | the command queue and the slice |
| Human review | the owner | design and words |

## Sources

| Source | URL | Checked |
|---|---|---|
| Bacchelli, Bird. Expectations, Outcomes, and Challenges of Modern Code Review. ICSE 2013 | https://web.eecs.umich.edu/~weimerw/2018-481/readings/codereview.pdf | yes |
| Mäntylä, Lassenius. What Types of Defects Are Really Discovered in Code Reviews? TSE 2009 (author summary) | https://mmantyla.github.io/wiki/What+Types+of+Defects+Are+Really+Discovered+in+Code+Reviews%253F.html | yes |
| Sadowski et al. Modern Code Review: A Case Study at Google. ICSE-SEIP 2018 | https://sback.it/publications/icse2018seip.pdf | yes |
| McIntosh et al. The Impact of Code Review Coverage and Participation on Software Quality. MSR 2014 | https://rebels.cs.uwaterloo.ca/papers/msr2014_mcintosh.pdf | yes |
| Jones. Software Defect Removal Efficiency, 2011 | https://www.ppi-int.com/wp-content/uploads/2021/01/Software-Defect-Removal-Efficiency.pdf | yes |
| Just et al. Are Mutants a Valid Substitute for Real Faults? FSE 2014 | https://homes.cs.washington.edu/~mernst/pubs/mutation-effectiveness-fse2014.pdf | yes |
| Inozemtseva, Holmes. Coverage Is Not Strongly Correlated with Test Suite Effectiveness. ICSE 2014 | https://cs.ubc.ca/~rtholmes/papers/icse_2014_inozemtseva.pdf | yes |
| Petrović, Ivanković, Fraser, Just. Practical Mutation Testing at Scale. TSE 2021 | https://arxiv.org/abs/2102.11378 | yes |
| Foster et al. Mutation-Guided LLM-based Test Generation at Meta. 2025 | https://arxiv.org/abs/2501.12862 | yes, corrected |
| Alshahwan et al. Automated Unit Test Improvement using Large Language Models at Meta. FSE 2024 | https://arxiv.org/abs/2402.09171 | yes |
| Kang, Yoon, Yoo. Large Language Models are Few-shot Testers (LIBRO). ICSE 2023 | https://arxiv.org/abs/2209.11515 | yes |
| Zeng et al. SWR-Bench. 2025 | https://arxiv.org/html/2509.01494 | yes |
| Crupi et al. On the Effectiveness of LLM-as-a-judge for Code. 2025 | https://arxiv.org/html/2507.16587v1 | yes |
| OpenAI. Introducing SWE-bench Verified | https://openai.com/index/introducing-swe-bench-verified/ | yes |
| Google Project Zero. From Naptime to Big Sleep | https://projectzero.google/2024/10/from-naptime-to-big-sleep.html | yes |
| Yang, Chen, Eide, Regehr. Finding and Understanding Bugs in C Compilers. PLDI 2011 | https://users.cs.utah.edu/~regehr/papers/pldi11-preprint.pdf | yes |
| Goldstein et al. Property-Based Testing in Practice. ICSE 2024 | https://www.cis.upenn.edu/~bcpierce/papers/icse24-pbt-in-practice.pdf | yes |
| Arts, Hughes et al. Testing AUTOSAR Software with QuickCheck | https://research.chalmers.se/en/publication/219899 | yes |
| Google OSS-Fuzz | https://github.com/google/oss-fuzz | yes |
| Klees et al. Evaluating Fuzz Testing. CCS 2018 | https://arxiv.org/abs/1808.09700 | yes |
| Newcombe et al. How Amazon Web Services Uses Formal Methods. CACM 2015 | https://lamport.azurewebsites.net/tla/formal-methods-amazon.pdf | yes |
| Bornholt et al. Using Lightweight Formal Methods to Validate a Key-Value Storage Node in Amazon S3. SOSP 2021 | https://jamesbornholt.com/papers/shardstore-sosp21.pdf | yes, corrected |
| FoundationDB. Simulation and Testing | https://apple.github.io/foundationdb/testing.html | yes |
| TigerBeetle. Safety | https://docs.tigerbeetle.com/concepts/safety/ | yes, corrected |
| Jepsen. TigerBeetle 0.16.11 | https://jepsen.io/analyses/tigerbeetle-0.16.11 | yes |
| TigerBeetle. Fuzzer Blind Spots (Meet Jepsen!) | https://tigerbeetle.com/blog/2025-06-06-fuzzer-blind-spots-meet-jepsen/ | yes |
| etcd. Autonomous Testing of etcd's Robustness | https://etcd.io/blog/2025/autonomus_testing_with_antithesis/ | yes, corrected |
| Gao, Bird, Barr. To Type or Not to Type. ICSE 2017 (summary) | https://blog.acolyer.org/2017/09/19/to-type-or-not-to-type-quantifying-detectable-bugs-in-javascript | not checked |
| Winters, Manshreck, Wright. Software Engineering at Google, chapter 20 | https://abseil.io/resources/swe-book/html/ch20.html | not checked |
| Basili, Selby. Comparing the Effectiveness of Software Testing Strategies. TSE 1987 | https://ntrs.nasa.gov/citations/19880033653 | not checked |
