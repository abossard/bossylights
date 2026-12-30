The desk fits each rig, and the tests run with a variety of rigs. (one work item)

The owner said on 2026-12-26: "the goal of the two shows approach is to remove design and functional bias in the app from my personal rig", "Tests can be rig specific, but the engine should not", and "What we want is tests with a variety of rigs".

A search in the code and runs with different rigs in the real desk come first. The results are in `harness/out/rig-variety/`, and the brief is `harness/out/packages/RIG-VARIETY-brief.md`. The package repairs the faults that they prove. A new rig costs 1 entry and no change of a test.

The search is done (2026-12-26): 90 possible assumptions, 83 confirmed and 7 refuted. 23 of them give wrong light. All are in `harness/out/rig-variety/result.json`. The package has 3 steps: 6 rigs and the light of 1 fixture, many lights in 1 selection, Doctor and the views. The lines that it leaves out are in SMALL-REST, LARGE-RIG, VISUALIZER and LARGE-SHOWS.

Done, 2026-12-27: 6 rigs, the light of 1 fixture over all modes of the library, many lights in 1 selection, Doctor and the views. A cue still holds 64 different values: more is in LARGE-RIG. The open points are in SMALL-REST, `@RIG-REST`, `@OLD-PATCH` and `@LASER-BLACKOUT`.

Proof: `e2e/workflows/rig-variants.spec.ts`, `e2e/workflows/patch-and-program.spec.ts` and `crates/rig/tests/library.rs`.
