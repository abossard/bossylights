# #662: Which connection keeps Stop waiting?

| Decision | Limit |
|---|---|
| **Propose a private observation of the wait that `run` actually polls.** A pending server task does not identify its cause. | Design only. No implementation, run, change to the Stop contract or merge approval. Keep `315977ab` frozen. |
| **#634 has a queue dependency, not a source dependency on #626.** Its original tests did not use #626. | Keep the recorded order. Lead retained the recorded order and asked the owner through artifacts about one exception (mail 1718). No slot changed. |

## What the saved runs distinguish

| Record | Positive observation | Does not prove |
|---|---|---|
| Both Ubuntu logs, `21acb335` | The fresh connect returned reset 104 in `Fail`, before the assertion about A. | Who caused the reset; whether the listener had closed; whether A held the wait. |
| First control, `662-control-315977ab.log` | `Read` failed: “the send was not cut”. | Anything about the later `Fail` or `Close` checkpoint. |
| Matched control, `662-matched-e4127802.jUiFvy/` in crew reports | Baseline `d7b34859` passed. Fault `311e74ab` passed the listener and pending-server checks. After `fail_tick`, it failed at `:324`, not `:317`. | A pending task is not a positive observation of the join. The later failure does not meet the accepted criterion. |

The two matched copies used the same `Fail` selector. Their sole difference was the removal of `api.connections.closed().await`. Do not repeat this comparison at the old checkpoint.

## Private boundaries at `315977ab`

| Boundary | Owner and evidence | Why it is or is not sufficient |
|---|---|---|
| Listener | `tests/api/stop_send.rs:51–55,306–316` signals **after** dropping the real listener. | Preserve this witness. It cannot see the task of an upgraded socket. |
| Admission | `src/lib.rs:610–640,1560–1569` takes a `Place`. Its watch receiver comes from `Api::connections`. `talk` ends before the task drops the place. | The close frame on B is not proof that its receiver has dropped. `Place::drop` decrements `places` before Rust drops the receiver field. Do not use the count of places. |
| The join | `lib.rs:204,239`: the real server awaits `closed()` on the matching watch sender. Tokio 1.54.1 `sync/watch.rs:1331–1348` waits until there are no receivers. | Distinguish `Pending` and `Ready` from **this awaited future**. A marker before the await does not count. Neither does a second future on the same watch. |
| Other work | `lib.rs:229–247,459ff`: finish serving HTTP, start the final save, join upgraded sockets, join the keeper, tell the reader to finish, then join the reader. | The reader must remain able to see tick failure during the drain. There is no existing public checkpoint where all other work is complete while A still holds the join. Do not reorder these steps. |
| Existing test seams | `serve_waiting` uses the same `run`, with a supplied listener and wait limits. `end.rs` tests poll HTTP and write futures. | Neither observes the real connection join. Another subscription created by the test would itself keep the join pending. |

Paths in this table are in `crates/engine-server`. Repowise `get_context` for `Api::take_place` at index `4b9d8d5c` returned no resolved callers. Git at `315977ab` confirms the call at `lib.rs:628`; the index does not establish the absence of a caller.

## Smallest separate design proposed for review

**Keep one join and one owner.** Place a private poll observer around the existing `closed()` future in `run`. It must poll that same pinned future with the caller's context and return its result unchanged. A child `Pending` must suspend this invocation of `run` at that await; it must not fall through to the keeper. A separate task driving an identical future cannot prove that. The normal build needs no event stream. The test build may observe the result; it must not substitute a join, send an artificial `Pending`, block the server or retain a watch receiver.

Keep the probe private to an in-crate test instance. Share the existing `Fail` row body and its setup rather than writing a second version that models `serve`. If this requires a shared test fixture, specify the move separately. No WebSocket message, public Rust lifecycle signal, flag, process-wide hook, or new dependency. No change to the tick. The integration test still runs all four rows in order.

| Step | Positive observation and required ordering |
|---|---|
| 1. Identify the participants | Bind the two actual admissions to B then A through their completed requests in the existing fixture. Record the source of each real receiver and its release **after** `drop(place)` returns. No other admissions or retained observers. A has started the oversized reply and remains unread. |
| 2. Qualify the wait | After listener closure, require the actual join to return `Pending` with B's real receiver released and A the sole live receiver on that sender. Tag the event with the run and poll. Admission records or receiver counts alone do not suffice. |
| 3. Handle either order | B can release before or after the first join poll. Latch B's release. If a poll saw both receivers, that sample does not qualify. B's release can request one fresh poll of the **same server task** on its registered waker. Register then recheck the latch so a release during registration is not lost. Do not wake on every poll. This one notification schedules work; it does not supply the poll result. No sleep, yield loop or second join future. |
| 4. Check A before release | The test waits for **either** the qualified poll **or the actual server result**, not just for the probe. A canceled probe is not completion. If the server returns cleanly first, evaluate the original “Fail: serve must still wait for A” assertion against that finished task, before `fail_tick`. A panic, timeout or lost record is not this fault. |
| 5. Observe release | Trigger tick failure only after the qualified poll and the pending-server assertion. Record A's real receiver release and `Ready` from the **same** join with no remaining receivers. Both records are required; their notifications can arrive in either order. Keep `TickFailed` and the cut-reply byte check. A prior release or a missing record is no witness. |

The observer records facts. The test decides what they mean. The observer must not keep `serve` alive while the test examines a result. Use a run-scoped, nonblocking recorder with no drop of required events. Reject stale events and counts without identity. Reject a helper polled by another task. Implementation review must establish these properties before requesting any execution.

| Later matched control, if separately approved | Required result |
|---|---|
| Real wiring | The same shared `Fail` body passes steps 1–5. Before release A is the sole remaining receiver and the actual join returned `Pending`. After release the join returns `Ready` and `serve` returns the tick failure. |
| Bypass the entire observed await in `run` | Keep the same input, observer, selector and assertions. Do not release A to manufacture a result. Only an actual normal return followed by the existing wait-for-A assertion failure **before** `fail_tick` meets the negative criterion. The step-4 race prevents waiting forever solely for a hook that the bypass removed. |
| Wrong wiring or observation | Polling another watch, recording before the poll, omitting A's real receiver or advancing the server past a pending poll cannot establish the required pair. Early `Ready`, a hang guard, a different panic, or a passing fault is **NO WITNESS**. A probe-only unit test is not evidence about `run`. |

Use one parent for the two future copies and record both diffs as in `e4127802`. No `Close` claim from `Fail`. Do not transfer a result to `315977ab`: the proposed observer is new. No design can make the old, unmodified comparison retrospectively pass.

| Requirement | DP1: real lease observations | DP2: same-future poll observation | DP3: completion-or-poll checkpoint |
|---|---|---|---|
| Identify the held connection | X | 0 | 0 |
| Identify what kept the join pending, then ready | X | X | 0 |
| Distinguish a bypass before releasing A | X | X | X |

Build in that order if authorized. The existing Stop contract needs no new product decision. Lead must authorize a separate private test-design scope and review it with the server maintainer. If it cannot be kept private, or if someone wants to change the Stop contract or accept a different fault, stop. Send that decision through lead to the owner. **Do not waive the gate.**

## Is #634 built on #626?

| Read-only check | Result |
|---|---|
| `git merge-base 5e5adc70 21acb335` | `cea75004`, the merged #583 grid change. #634 does not contain #626. |
| `git diff --name-only 90b6f72d 21acb335` | Only `crates/engine/tests/no_alloc.rs` and `plans/626.md`. Neither supplies a product interface to #634. |
| `git diff --name-only cea75004 5e5adc70` | Nine paths: engine snapshot and tick, snapshot tests, wire, a server example and scenarios, `docs/engine.md`, and its plan. No path common to the two ticket diffs. |
| `crew/reports/634-handover.md` | Eight selected suites passed on `5e5adc70` (`c196f2d6`). The independent witness compared nine 512-byte frames without #626. #634 does change tick work covered by the allocation suite: disjoint edits do not make verification unnecessary. |
| `git diff 90b6f72d 5e5adc70 -- crates/engine-server/tests/api/stop_send.rs` | Empty. The same Ubuntu test can block another PR. Neither old green evidence nor a disjoint diff predicts new CI. |

**Recorded order still governs:** #662 needs its own proven fix and approval; #626 then needs integration and fresh checks; #634 waits for a confirmed #626 merge and slot release. No automatic promotion. If lead and owner explicitly reconsider the order, first review the real base, integration tree, #616 verify reach, independent evidence, CI, exact approval and custody. This paper check neither merged trees nor approved an alternative slot.
