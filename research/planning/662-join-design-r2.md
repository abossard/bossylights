| Stop while A has an unread reply: revision 2 | Boundary |
|---|---|
| Test the private wait that the server actually uses. Do not infer that wait from a closed listener or an unfinished task. | **Paper for review.** No build, run or merge. Keep `315977ab` frozen and card `t352` blocked. |
| Required fault | With only the observed await removed, the real server returns an engine while A is still present. The original assertion must fail **before** the test requests tick failure. |

Predecessor: `crew/reports/662-join-design-efa83997.md`. Reviews: `662-design-review-efa83997.md` (Gemini, D1–D4) and `662-maintainer-dev-codex-3-efa83997.md`, in the same directory. Lead requested this revision in mail 1729. Queue order is separate: [#147 records one slot for #634](https://github.com/abossard/bossylights/issues/147#issuecomment-7410776005).

## One fixture, two test targets (D1)

Paths below are relative to `crates/engine-server` at `315977ab`. Cargo builds `tests/api.rs` against the external library. Its `test-support` feature does not expose the library's `cfg(test)` items. The library also has a self dev-dependency: the unit starter must call **`crate::run`**, not `engine_server::serve_waiting`.

| Proposed file or target | One responsibility |
|---|---|
| `tests/support/stop_fail.rs` (one source, not a new Cargo target) | Extract the actual Fail row: stepped engine, opener and its guards, large show, two connections, Stop and listener checks, wait-for-A assertion, tick failure, error type and cut-reply check. Keep the original inputs, wait limits and resource lifetimes. Share `ObservedListener`, listener binding, the sample Query, A's unread reply and B's Stop helper with the other rows that use them. |
| `tests/api.rs`, `tests/api/stop_send.rs` | Declare the fixture as a private module at the root of the test crate. Keep the four-row loop in order: `HeldOpen, Read, Fail, Close`. Dispatch Fail to the shared body **instead of** running the old setup a second time. The external starter converts the show path to `engine_server::show::Source`, then calls `serve_waiting`. At the checkpoint it adds no wait. Keep the existing checks in the other rows, including Close. |
| `src/lib.rs`, `src/stop_probe.rs` (private unit driver) | Under `cfg(test)` only, include the same fixture at the library root by path and alias the existing `tests/common/mod.rs` as `crate::common`. The driver converts the show path to `crate::show::Source` and starts private `run` with this run's recorder. Select Fail alone. No call to `common::serve`, external server or second engine. |
| `tests/common/mod.rs` | **No edit.** Both roots supply the same socket, send, answer, unread, peek, cut, close and large-show helpers. The shared fixture takes these from `crate::common`, not from `super` in `tests/api.rs`. Keep non-Fail helpers such as `attach_held` in the integration target. |

The two inputs to the shared body are the **starter** and the **before-assertion checkpoint**. Neither supplies the outcome of the assertion. Pass the actual handle by mutable reference to the checkpoint. The unit driver can inspect final facts after the body returns. Use only target-private visibility. In `lib.rs`, keep optional recorder plumbing and the unit-only `Place` fields behind `cfg(test)`; existing constructors, including the test literal at `:2547`, default to no recorder. One join site in `run`, one actual `closed()` future. No public API, feature, dependency, wire message, change on the tick or new output byte.

## Who owns the receiver? (D2, D4)

| Fact | How to establish it without holding the server open |
|---|---|
| Exactly B and A | Give each successful `take_place` on this `Api` a monotonic ID, tied to the actual subscription at `lib.rs:1560–1569`. Store only IDs and state, never a cloned receiver. B completes the sample Query before the fixture even opens A; A then starts its reply (`stop_send.rs:93–108`). Latch the corresponding admissions. Reject a third admission, failed upgrade, or unexplained ID. A stays unread until the cut check. |
| Actual release | For each ID record `Live → Dropping → Released`. Mark `Dropping` on entry to `Place::drop`, before the original decrement. A `cfg(test)` guard field **declared after** `_connection` records `Released`: Rust has dropped the real receiver first, also on unwind or task cancellation. The guard holds recorder data and the ID, not `Api`. A normal return from `talk` sets an exit marker immediately before `drop(place)` at `:637–640`; a missing marker invalidates the evidence. No panic or await in the recorder's drop path. |
| Qualified poll | Require listener drop, B `Released`, A `Live`, exactly two admissions and `api.connections.receiver_count() == 1` **before and after** the same child poll. The count alone is insufficient. Check IDs and states on both sides. No reopening an ID. A change during the poll discards that sample. The listener's existing signal follows `drop(listener)`; mark that same event for the recorder there. `end::served` finishes or drops the owned serve future before `lib.rs:239`. If that ordering cannot be established for this listener, do not credit a sample. |
| Actual release after failure | Keep A live through the checkpoint. Request failure once. At the start of A's drop check the real read-only `api.tick.failed()` and record the result; do not call the state-changing `Api::tick_failed()`. `Wakes::fail_tick` requests failure, not proof that it occurred (`engine/src/wake.rs:381`, `life.rs:96`). Require A's normal post-receiver release and a `Ready` poll on the same join with zero receivers. Either notification may arrive first. |

## One extra wake, never a substitute for a poll (D2)

`run` pins its one `api.connections.closed()` future at `lib.rs:239`. The observer polls that child with the **current server task's context**, records the result, and returns it unchanged. A child `Pending` suspends `run` at this await. No test task polls the child. Do not advance to the keeper while it is pending. Retain the sequence in `lib.rs:232–247`: end HTTP, signal the final save, await connections, await keeper, signal reader, await reader. The reader can still observe tick failure during the drain.

Tokio 1.54.1 `sync/watch.rs:1031–1038,1331–1348` wakes `closed()` on the **last** receiver drop, not on two becoming one. The proposed observer changes scheduling: it may request **one additional poll of the same spawned task**. It does not supply `Pending`, guarantee exactly one executor poll, or establish which internal Tokio instruction suspended. The lease matters because `closed()` cannot complete with A live; the observed `Ready` at zero is the other half of that check.

| Ordering | One-shot handoff in the private recorder |
|---|---|
| B released before the first poll | See the latched release before polling. If both boundary samples qualify, publish the real `Pending`. No extra wake. |
| First poll did not start with B released | Return its actual result. If `Pending`, register `cx.waker()` for this task in a slot for a single wake, publish `Armed`, then recheck B's release. Do not register before every poll. A release inside the poll cannot qualify that poll retroactively. |
| B releases during registration or afterward | The drop guard first publishes `Released`. Both it and the registering side check `Released` and `Armed`. Exactly one successful atomic transition `Armed → Spent` may take the registered waker and wake it. If release came before `Armed`, the register-then-recheck side sees it. If release came later, the drop side sees it. A natural poll may make this wake redundant. |
| Qualified, terminal or canceled | Disarm the slot; take and discard any unclaimed waker. The wrapper's drop also disarms it. A wake already claimed may schedule the task once, never a second time. With the whole await bypassed, no registration occurs. |

Use run-local monotonic records (sequentially consistent atomics suffice) and the existing test dependency's `AtomicWaker`. Publish the waker before `Armed`. Keep the slot single-writer for registration and single-claim for waking. Do not hold a lock across `poll`, wake, drop or await. Use latched one-shot facts for the first qualified `Pending` and the terminal `Ready`; do not queue every natural poll. Retain run and poll IDs. The test owns the notification sender's lifetime separately from `run`, with no receiver lease, task handle, engine or `Arc<Api>` stored in the recorder. No sleep, spin, yield loop, second subscription, or wait for the test to acknowledge a record.

## What decides the verdict? (D3)

After B's Stop reply, close and the actual listener drop, the unit driver waits for either a qualified poll or **the actual server handle by mutable reference**. Give completion priority if both are ready. The shared assertion still reads `!server.is_finished()`, with the original `Fail: serve must still wait for A` text. It does not read a boolean manufactured by the observer.

| Outcome | Verdict |
|---|---|
| Qualified `Pending`, server not finished, A still live | Evaluate the shared assertion. Only then request tick failure. The shared body still requires `engine::TickFailed` and `reply_cut < LARGE_REPLY`. The unit driver additionally requires the release and `Ready` facts above. No timeout or later failure can stand in for either. |
| Server completes before failure was requested | Inspect **both** result layers. Only a joined task returning `Ok(Engine)` with A still live and unread is eligible. Keep that engine in the checkpoint result through the shared assertion; do not drop it to produce failure or poll the completed handle again. The original assertion must fail here. |
| Invalid observation | A canceled signal, dropped task, panic, I/O error, missing or stale record, early A release, early `Ready`, or hang guard means **NO WITNESS**. A returned error must not route through the expected assertion. Do not treat a missing probe as a server result. If the assertion fails after the poll branch won, it lacks the recorded clean return and cannot count as the fault. |

**Matched control, only if later authorized:** Keep the same parent, row, driver, fixture, conditions and assertions in both copies. Remove only the entire observed await in `run` in the fault copy. Require the baseline to pass and the fault to fail the common assertion before `fail_tick`. Preserve the actual diffs, trees, complete logs and exit codes. No claim for Close from Fail. Reject a failure in Read. Reject a later panic about the tick.

| Requirement | DP1: actual receiver lifetimes | DP2: observation of one real await | DP3: shared checkpoint |
|---|---|---|---|
| Identify A | X | 0 | 0 |
| Show the real wait with A and completion after release | X | X | 0 |
| Detect bypass before requesting failure | X | X | X |

Check identities first, the poll second, and the race last. The poll needs the identities; the race needs both. Neither review nor this revision is functional evidence. The saved baseline `d7b34859` passed. Fault `311e74ab` passed the assertion at `:317` and failed at `:324` (`crew/reports/662-matched-e4127802.jUiFvy/report.md`). **NO WITNESS** remains the verdict. Request both paper reviews on this revision before any separate decision to build or run.

Repository lookup: `get_context` found no target for `crates/engine-server/tests/api/stop_send.rs` in index `4b9d8d5c`. Git at `315977ab` confirms the module declaration in `tests/api.rs`, the fixture at `tests/api/stop_send.rs:26–121,236–345`, and the real join and lease sites cited above. No compilation or execution was used to check this layout.
