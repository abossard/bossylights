# Test review: do the tests prove the requirements?

Date: 2026-12-13. The owner asked for this review.

## Method

- The requirements are the 11 FRs of the axiomatic decomposition (`harness/out/axiomatic/DECOMPOSE.md`), checked against `PRODUCT.md`, `DECISIONS.md`, `GLOSSARY.md` and the done items of `PLAN.md`.
- 4 reviewers followed the flow of the skill `axiomatic-review` (bossycode skills). Each one made a matrix of its FRs and the tests, and listed gaps, conflicts, orphans, coupled checks and weak checks.
- The reviewers only read. They ran no test. A test counts for an FR only when it checks a result: DMX values at the output, the UI or the show file.
- Each statement in the reports has its level of the Value and Trust principles and the path of its proof. The reports are the statements of the reviewers. The orchestrator checked only the statements marked "checked by the orchestrator".

| Report | Requirements |
|---|---|
| [R1](R1.md) | FR1 DMX output, FR2 rig, FR11 show file |
| [R2](R2.md) | FR3 masters, FR4 mixer, FR6 programmer |
| [R3](R3.md) | FR7 palettes, FR8 cues, cue stacks and FX |
| [R4](R4.md) | FR5 tempo and audio, FR9 playback and control surface, FR10 monitoring |

## Results across the groups

1. Checks of the full universe (R1, R3 K1, R4 K1 and K2). Most checks of FR1, FR2, FR9 and FR10 compare all of universe 1 of the garage rig, often through the debug mode of the engine. A change of the rig, of the Grand Master or of the debug mode then breaks or hides a check of an unrelated FR. `DECISIONS.md:13` asks for the delta from the state before the action, not a fixed state (checked by the orchestrator, level 3). The owner decides if this rule applies to the workflow specs (R3 repair 4).
2. Tests that expect values that the decisions do not allow (R2). Rust tests set the mixer setting `brightness: "Latest"` or `other_end: "Stay"`. Checked by the orchestrator (level 3): 9 test files in `crates/*/tests` use `Latest`, and 7 use `Stay`. `DECISIONS.md:172-173` (Q24) fixes HTP for intensity. The open item MIX-RULES (`PLAN.md:156`) removes the setting and repairs these tests.
3. Gaps in features that are done (R2, R3):
   - The limit of 6 group masters (A 38) has no test.
   - A level change of a running cue stack (A 27) has no test.
   - A new colour on a palette that 2 running cue stacks use has no test (R3 G1).
   - Go after the last cue, Back on Cue 1 and Back on a stopped cue stack have no test (R3 G2, G3).
4. Gaps in features that are open items: PATCH-CUES, SHOW-FILE, TEMPO, BEAT-AUDIO, APC-MINI, WHY-CUE, VISUALIZER and NO-DIMMER. The harness writes the test of a normal item before its code, so these items get their tests when they are built.
5. Weak checks (R2 W1, R3, R1):
   - The end-to-end check "HTP is the default rule of the desk" cannot fail when the engine default changes, because the garage rig sets the rule in its show file.
   - Some expected values are in constants and tables, not in the `expect` line.

## Decisions for the owner

- R1 repair 3: 2 values of FR1 that no decision gives (Gap 6, Orphan 12).
- R3 repair 4: does the delta rule of `DECISIONS.md:13` apply to the workflow specs?
- R3 repair 8: does a cue store the gobo by name (M5) or by slot?
- R3 repair 9: the UI of a colour palette with one value for each head (A 24), and a store from 2 fixtures with different colours.
- R3 repair 11: the order of the palette buttons, or no check of it.
- R4 repair 3: the model of the tempo source, before TEMPO.

## Repairs, most important first

1. Do MIX-RULES and NO-DIMMER with their tests (R2 repairs 1 and 2).
2. Write the end-to-end tests of PATCH-CUES and SHOW-FILE before their build (R1 repairs 1 and 2). The harness does this for a normal item.
3. Add the missing checks of done features: 6 group masters, the level change, the palette on 2 cue stacks, Go and Back at the ends (R2 repairs 3 and 4, R3 repairs 1 to 3).
4. After the owner's answer on `DECISIONS.md:13`: change the checks of the full universe to deltas of the channels of the action (R1 repair 4, R4 repair 1).
