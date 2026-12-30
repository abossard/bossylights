# Decisions: Work limit and large shows

These decisions are for features that open items build or name. The standing rules are in `DECISIONS.md`.

- The fixed reserve of the programmer, a palette store and Record comes out of the work limit of 65,536 for each frame. It is sized to the patched rig, with a cap on very large test rigs, so the cue stacks that play still fit. The work limit does not grow. WORK-RESERVE may change the locked tests `cue_stack_admission.rs`, `plays.rs`, `benchmark.rs` and `loop_budget.rs`, because they expect one shared budget. (owner, 2026-12-13; `loop_budget.rs`, owner, 2026-12-14)
- The plays of Record get their own part of the work limit. A Record never takes room from the fixed reserve of the programmer and a palette store, so the reserve stays fixed. (owner, 2026-12-15; review panel finding 2)
- After version 1, the work limit grows for large shows, for example large LED walls and thousands of fixtures. (owner, 2026-12-15)
