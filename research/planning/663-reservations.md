| Area C: #663, the private Stop test | Reservation at 4 Dec, mail 1742 |
|---|---|
| **Now** | Only `plans/663.md` on `wip/663-plan`, card `t353`. The plan starts at main `90b6f72d`. Request both reviews on its exact commit and tree. |
| **Design input, not a branch to move** | `315977ab` contains the four-case test and the observed listener. Compared with `90b6f72d`, it changes `tests/api/stop_send.rs` and adds `plans/662.md`. The child plan must identify the needed test changes explicitly. Do not import the old plan as approval. |

| Proposed files for a later, separately authorized build | Boundary within `crates/engine-server` |
|---|---|
| `src/lib.rs`, new `src/stop_probe.rs` | Only private unit-test wiring, `Api`/`Place` lifetime records and observation of the single connection wait in `run`. No change to listener policy, public signatures, shutdown order, or production behavior. |
| `tests/api.rs`, `tests/api/stop_send.rs`, new `tests/support/stop_fail.rs` | Include the shared fixture at the two test roots. Keep the four integration cases, order, assertions and guards. Do not change unrelated API tests. |
| `tests/common/mod.rs` | Read and reuse only. Area A holds edits for #655/#658 (`lanes.md`, Area A reservation). No change to Cargo files, features, wire, tick or output adapters. |
| Other owners | #588 keeps listener wiring and admission policy; its owner decision is still open. Coordinate at the `run` call sites before either area edits there. Queued #523 changes `answer` in `src/lib.rs` (`a0fdeb7e..04b56616`), not the join. Preserve those hunks. |
| Separate queues | Neither #626 (`21acb335`) nor integrated #634 (`bea22c59`) changes these files relative to `90b6f72d`. No slot transfers to #663; no change to the #662 refs or its **NO WITNESS** verdict. |

Source: [child issue](https://github.com/abossard/bossylights/issues/663), `crew/t-663-private-proof.md`, [frozen design](662-join-design-r2.md) and both reviews of `08e7fa9c`. A file reservation does not authorize edits, compilation, a control run or a merge.

| Update after the exact plan review | Boundary |
|---|---|
| C: plan `8bbfd04f`, tree `318f9257` | Both readers passed the plan. Lead authorized A/B only (mail 1760): compile and check privacy, then test recorder cases offline. Keep the same five files. No real sockets, matched comparison, full verification, PR or merge. |
| Tools: available, not assigned (mail 1758) | #545 passed its offline check at `fdc90d16`. Its next dependency is an authorized environment for full unmodified verification away from the rig. No new runner work. |

**Wiring clearance (lead mails 1785–1786):** Area C may add the intact private wiring from `6c7eb3ae` / `5214e61c`. Use only the five reserved files, three compilation checks and the named offline table. Submit the exact commit, tree and compiler evidence for review. This does not authorize a real service, socket test, matched fault, full verification, push or merge. #634 stays parked without a PR; #661 stays blocked.
