Run the workflow tests on a second, very different rig: a theatre rig. (test item)

The rig has moving heads, dimmers and other fixture types from the fixture library, with different addresses, universes and groups than the garage rig. Each workflow that does not test a special fixture of the garage rig runs on both rigs with the same actions. RIG-VARIANTS already runs one workflow on variants of the garage rig: use its way to pass a rig to a test. Take the expected DMX values from the rig and not from fixed garage addresses. Keep each existing check on the garage rig. A failure on the theatre rig only is a result: report it as a fault of the product or of the test, and do not weaken the check. (owner, 2026-12-22: "Theatre rig")

10 tests run on both rigs, not all workflows that fit. (owner, 2026-12-26)

Done, 2026-12-26: 10 tests run on both rigs. The open points are in SMALL-REST, `@THEATRE-REST`.

Proof: `e2e/workflows/rig-variants.spec.ts`.
