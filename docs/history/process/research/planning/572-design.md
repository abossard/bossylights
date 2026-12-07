# #572 floor: an output that opens does not refuse the output beside it

Planner, 3 Dec. **Version 3 is at the end: the review of the plan at `d6e0c9e5`, 9 gaps, rows S21 to S24.** Read on `main` at `efa9b317` (a research agent mapped the code, 11 questions; I checked the lines that this page names for the opener and the reserved place). The floor for the plan of `dev-codex-3`. **Version 2: an Opus check tried to break option A. Verdict: floor ok after changes. Its 10 findings are in** (the table at the end). The check read the code; it ran no test.

```mermaid
flowchart LR
  subgraph T["Today"]
    A1["output 1 opens:<br/>it takes the one opener"] --> B1["SetOutput of output 2:<br/>refused Opening"]
  end
  subgraph N["After #572"]
    A2["output 1 opens:<br/>its own lease"] --> B2["SetOutput of output 2:<br/>admitted, its own lease"]
    B2 --> C2["its device call waits<br/>for the call of output 1,<br/>then it is answered"]
  end
```

## The rule and the code

| What | Where | Says |
|---|---|---|
| The rule | `docs/engine.md:45` | a pending open or device handoff refuses another `SetOutput` or `RemoveOutput` **on that output** with `Opening` |
| The same rule in the project | `crates/engine-core/src/project.rs:556-561` (`idle`), called at `:258`, `:416` | an output in `Switching` refuses its own next edit. The state is for each output (`slots`, `:37-47`). Nothing in the project refuses across outputs |
| The same rule in the server | `crates/engine-server/src/lib.rs:1032-1049` | an edit of the same output waits up to 10 s for a pending cutover (T12), then `Opening` |
| **The defect** | `crates/engine/src/front.rs:32-33`, `1036-1038`, `1083` | the `Sender` has one `open: Option<Opener>`. `admit_as` refuses each `Change::Open` while it is `None`, for each output |
| The token is not the lock | `crates/engine/src/front/opening.rs:16-31` | `Opener` is an `Arc<Mutex<Open>>`. Each device call (`Opener::device`) holds that lock. Copies of the `Arc` exist already: the lease (`:142`, `:150`), the reopen worker (`:297`, `:367`, `front.rs:1758`) |
| A second single thing | `front.rs:99-108`, `119-123`, `1064-1067`, `1077`, `1675`, `1714`, `1418-1431` | `commands.reserved` is one `bool`: one queue place and one retirement for the `Attach` of a replacement. It is set only when the output exists already |
| The test that holds the defect | `crates/engine-server/tests/api.rs:942`, `:963-975` | while output 1 opens, the `SetOutput` of output 2 by another client expects `Refused Opening` |

So the token `Sender.open` adds nothing for the same output: the project refuses that already. It only refuses the other outputs.

## A scene

The owner has a DMX USB Pro on output 1 and a WLED strip on output 2. The owner changes output 1 to another adapter. In the moment that it opens, the owner adds output 2. Today the window says "Opening" for output 2, and the owner must do it again. On CI the same thing happens between two test files that use one engine (`e2e/trace.spec.ts` sets output 13, `e2e/live-press.spec.ts` sets output 14).

## Options

| | Option | Output 2 while output 1 opens | Cost | |
|---|---|---|---|---|
| **A** | No token. Each opening has its own lease and its own reserved place. The device calls stay one after the other, at the lock of the `Opener` | admitted. Its device call waits for the call of output 1. Then it is answered | `front.rs`, `front/opening.rs`, two tests change their expected reply | **recommended** |
| B | A, and the device calls run at the same time (`Open` becomes `Fn + Sync`, no lock) | admitted, opens at once | each test hook that counts its calls changes (`api.rs:1013-1020`, `held_open`). Each kind must be safe to open beside another | not now: see below |
| C | The server holds the second edit until the token is back, as T12 does | answered after output 1, or `Opening` after 10 s | the hot file `engine-server/src/lib.rs`. After 10 s the rule is broken again | no |
| D | The doc changes to "each output" | refused | a client cannot know when another client opens an output | no |

Why A and not B now: the open of each kind of today returns at once (`DmxUsbPro::open` is one `find()`, `dmx_usb_pro.rs:339-374`; DDP binds a socket, `udp.rs:281-290`; only these two are an `OutputKind`, `kinds.rs:12-22`). So a device call that waits for another one waits a short time. The reopen worker shares the lock in the same way today (`opening.rs:16-17`). B is its own ticket when a kind gets an open that can take long. The doc says the limit of A in one sentence (below).

## Decisions

| # | Decision | Why |
|---|---|---|
| 1 | `Sender.open` is an `Opener`, not an `Option`. `admit_as` has no check of it. Each lease gets a copy | the same output is refused by `Project::idle` and by `check_handoff` (`front.rs:873-884`). A dropped lease has no opener to give back, so the "lost opener" of #146 cannot occur |
| 2 | The reserved place belongs to the opening that asked for it. The queue counts the reserved places (16 at most, `MAX_OUTPUTS`). The lease knows if it holds one, and gives back only its own: at the commit (`front.rs:1714`, also on the T14 path after a `Stop`, `:1715-1730`) and when it is abandoned (`:1675`). At T13 (`:1077`) the admission undoes its own place: no lease exists yet (`:1081-1083`) | with one `bool`, the first opening that ends clears the place of the other. The commit of the other can then get `QueueFull` |
| 3 | The device calls keep the lock of the `Opener`. No order is promised between two calls that wait. `Opener::device` reads the life of the engine again after it has the lock: after a `Stop` it makes no device call | option A. `std::sync::Mutex` has no fixed order. Today the life is read before the lock (`opening.rs:263`, then `:269` and `:27`), so an opening that waits at the lock would open a port after `Stop` |
| 4 | `docs/engine.md:45` stays, and gets one sentence: "An output that opens beside another one is not refused. Its device opens after the device of the first." | the rule is right, the code was wrong |
| 6 | Output B asks for the adapter that output A gives up in the same moment: B is accepted. It starts as `NotFound` and runs with no command when the old device is freed (the adapter looks again each 500 ms, `LOOK_EVERY`) | opening B takes its count of sent-away devices at its admission (`front.rs:1097`), before A counts its old device (`:2045`, `:2103-2105`). So B does not wait for the port of A. The machine of the adapter covers it: no new wait |
| 5 | An abandoned opening gives back its reserved place and its project slot at the next edit of the front, as today (T4). It changes nothing of another opening | `take_back_abandoned` (`front.rs:1666-1686`) handles each item by its output already. Only `open` and `reserved` are for the whole `Sender` |

## State rows to write before code

Output A opens. The rows say what a command for another output B gets, and what the two openings do to each other. Each cell is a case.

| # | A is | Event | Expected | Today |
|---|---|---|---|---|
| S1 | in its device call (held) | `SetOutput` of B, a new output | admitted. B is `Switching`. The reply of B comes when its device is open | `Refused Opening` |
| S2 | in its device call | `SetOutput` of B, a replacement (B exists) | admitted. B has its own reserved place | `Refused Opening` |
| S3 | in its device call | `SetOutput` of B that keeps its lane (same kind and run, another rate) | accepted at once: no device call | as expected |
| S4 | in its device call | `RemoveOutput` of B | accepted | as expected |
| S5 | in its device call | `SetOutput` or `RemoveOutput` of A | A replaces an output: the T12 wait, then `Opening`. A is new (no lane, `front.rs:1947-1952`): `Opening` at once | as expected |
| S6 | in its device call, B is admitted | a press of any client | in the very next frame, on the old lane of A, and of B when B replaces | as expected for A |
| S7 | open, its handoff waits | `SetOutput` of B | admitted | as expected: the token is back at the commit |
| S8 | both A and B are admitted | A commits first | B commits with its own place: no `QueueFull` that A caused | cannot occur |
| S9 | both are admitted | B commits first (B reuses its lane, so it has no device call) | A commits with its own place | cannot occur |
| S10 | both are admitted | the opening of A is dropped (abandoned) | A goes back to its state before (T4). The reserved place of B stays. B commits | cannot occur |
| S11 | both are admitted | the open of A fails (`CannotOpen`) | A keeps its old lane. B is not changed | cannot occur |
| S12 | B is admitted | the admission of A finds its lane stopped (T13, `front.rs:1077`) | A is refused. Only the place of A goes back. B keeps its place | cannot occur |
| S13 | A is in its device call, B waits at the lock | `Stop` | B makes no device call and gets `Stopping` (decision 3). A gets `Stopping` when its call returns | B opens a device after `Stop` (today only behind the reopen worker) |
| S14 | 15 replacements are admitted | the 16th replacement, and the queue has no place left for it | refused `QueueFull` at the admission. Nothing changes | cannot occur |
| S19 | both are admitted, then `Stop` | A commits after the `Stop` (T14, `front.rs:1713-1730`) | A gets `Stopping` and gives back only its own place. B keeps its place | cannot occur |
| S20 | in its device call (held) | B and C are admitted and wait at the lock | each gets its own reply and its own place. The order of B and C is not promised | cannot occur |
| S15 | a reopen of A runs (the reopen worker holds the lock) | `SetOutput` of B | admitted. Its device call waits for the reopen | as expected |

The plan of the builder (`plans/572.md` at `c80147f0`) has three more rows with its own numbers S16 to S18: the same adapter for A and B (decision 6), B does not wait for the old device of A, two handoffs at the same time. This page uses S19 and S20 for its new rows, so no number has two meanings.

## Expected answers, from outside the code

| Claim | Source |
|---|---|
| Only the same output is refused | `docs/engine.md:45`; the output machine table `docs/engine.md:443-454` is for one output |
| A press is in the very next frame while an output opens | `docs/engine.md:39` (step 1b), `AGENTS.md` |
| An abandoned opening is undone as a failed open | `docs/design/output-cutover.md:49` (T4) |
| The same output waits, then `Opening` | `docs/design/output-cutover.md:58` (T12) |
| The bytes of S1 | the scenario sets output 2 to DDP while the open of output 1 is held. After the release, the DDP packet of output 2 carries a channel that the test set. A hand table in the test |

## Slices

| # | Pull request | Dark or on | Proves |
|---|---|---|---|
| 1 | An output that opens does not refuse the output beside it (closes #572) | on | rows S1 to S15. The experiment of the builder (`crew/reports/572-experiment.patch`, step 3) is the red test: it expects `Accepted` |

One slice: the reserved place cannot be tested alone, because two openings cannot be in progress while the token is there.

## Files

| File | Change |
|---|---|
| `crates/engine/src/front.rs` | `open: Opener` (`:33`, `:830`); no check at `:1036-1038`; the lease gets a copy at `:1083`; no give-back at `:1674` and `:1713`; `CommandQueue.reserved` is a count (`:99-123`, `:1418-1431`), set at `:1064-1067`, given back by its lease at `:1077`, `:1675`, `:1714` |
| `crates/engine/src/front/opening.rs` | `Lease` and `Unfinished` say if they hold a reserved place. The doc texts "the one opener" (`:35`, `:93`, `:105`) |
| `crates/engine/src/front/tests.rs` | rows S8 to S12 and S14 with two leases, with no engine thread |
| `crates/engine-server/tests/api.rs:942-981` | more than a new reply. The hook sends on a channel whose receiver is dropped after the first call (`:943-951`, `:958-961`): a second device call panics there, and B fails with `CannotOpen`. So the hook answers more than one call and is released for each. `add_2` goes on its own connection and is read after the release (`Accepted`): the loop of today reads each answer before the release (`:973-981`, `:985`). `remove_1` stays `Refused Opening` |
| `crates/engine-server/tests/scenarios/reroute/stop_during_switches.rs:194` | `abandoning_an_opening_does_not_hold_the_only_opener_forever` gets a name and a check for what it proves now: the place and the slot come back |
| a scenario test in `crates/engine-server/tests/scenarios/` (new, with the open hook of `tests/routes/cutover.rs:415-469`) | rows S1, S2, S6, S13, with the DDP bytes of output 2 |
| `docs/engine.md:45`, `docs/design/output-cutover.md:49` and `:60` | decision 4; T4 and T14 no longer say that the opener goes back to the front |
| the other texts "one opener" | `front.rs:32`, `:34`, `:1664`; `opening.rs:108`; `stop_during_switches.rs:219`, `:260` |

No new crate or dependency. `scripts/layers.mjs` does not change. The tick has no diff: the front admits, the blocking pool opens.

## Lanes

| With | Shares | Order |
|---|---|---|
| #546 part 2 (area F) | `opening.rs:236-258` (the loop and `reuse`), `front.rs:1741-1745`, the types `Opened` and `Handoff` | the code of #546 part 2 first. #572 merges `main` after it |
| #507 slice 2 (area C) | nothing: it opens one output at a time before a client is served (its D5) | #572 first, it makes `main` CI red by chance |
| #146 | the "lost opener" finding | the plan says which box of #146 closes |
| #530 part 2 (area B) | nothing in `engine` | none |

## Risks

| Risk | What the plan does |
|---|---|
| `Opening::open` waits for the devices that were sent away before it (`devices`, `open_action`, `opening.rs:236-257`) | checked: nothing waits for B. The wait ends at `FREE_WITHIN` (1 s), and the free thread does not depend on an opening. B does not wait for the old device of A: decision 6 |
| Two handoffs in progress use one wake fence (`Shared::published`, `finish_wake`) | checked: this occurs today too (`front.rs:1713`, then `handoff.wait()` outside the front lock, `engine-server/src/lib.rs:961-966`). Each handoff keeps its own wake value. The plan has a row with two handoffs (its S18) |
| A held test hook blocks each device call, so S1 cannot be answered while A is held | the reply of B comes after the release. The picture shows nothing for an output that opens (`api.rs:981-983`, found by the builder). So the admission is proved in `front/tests.rs` with `Sender::begin`, and at the socket by `Accepted` after the release |
| A blocking thread for each opening and for each handoff that waits | 32 at most: T12 admits a second opening of an output while the handoff of the first still waits (`front.rs:1022-1031`). Say it in the plan |
| `no_alloc` | the lease copy is an `Arc` clone in the front, off the tick. `crates/engine/tests/no_alloc.rs:803-812` stays green |

## The Opus check of version 1 (3 Dec, 11:25 UTC)

| # | Finding | Where it is now |
|---|---|---|
| 1 | T13 runs in the admission, before a lease exists. A `Stop` after the admission takes the T14 path | decision 2, rows S12 and S19 |
| 2 | The `api.rs` test needs a hook for more than one call, and its own connection for `add_2` | the Files table |
| 3 | B does not wait for the port that A gives up | decision 6; the rows S16 and S17 of the plan |
| 4 | An opening that waits at the lock opens a device after `Stop` | decision 3, row S13 |
| 5 | S5 was wrong for a new output | row S5 |
| 6 | Six more texts say "one opener" | the Files table |
| 7 | No row had a third opening | row S20 |
| 8 | 32 blocking threads, not 16 | Risks |
| 9, 10 | "the old lane of B" for a new B; "a UDP kind" | row S6, the text on option B |

Checked and true: the same output is still refused in each order with the token gone (`Stale` for a second admission from one base, then `Project::idle`); nothing counts on one `Probe` or `Reroute` in the queue; the queue has 256 places and the return budget already adds the reserved places, so 16 hold; no test beside the two in the Files table holds the old rule; the `Recovery` at `front.rs:1758` can take any copy of the opener.

## Not checked

- Nobody ran two openings: the check read the code, and it planted no break.
- If a test reads `presses_at_handoff` (test only, one value for the engine) while two handoffs run.
- The mutants of `front.rs` for the count.

## Version 3: the review of the plan at `d6e0c9e5` (3 Dec, 11:30 UTC)

The 7 points of version 2 are in the plan. The review read the code on `main` at `3510582b`. It found 9 gaps. Gaps 1, 4 and 6 are also gaps of this floor: rows S8 to S12 gave each opening a place, and the Files table named a hook and a fake that the scenario cannot use.

```mermaid
flowchart LR
  P["plan d6e0c9e5"] --> G["9 gaps:<br/>4 new rows S21 to S24,<br/>5 tests that do not prove their row"]
  G --> N["next plan revision,<br/>then the planner's word,<br/>then code"]
```

### New rows

| # | State | Event | Expected | Why the row is needed |
|---|---|---|---|---|
| S21 | A is a new output: it holds no place (`front.rs:1064`). B replaces an output: it holds one. The queue is full | A commits first, then B | A is refused `QueueFull`, as today for a new output. The count stays 1. B commits | a give-back that does not read `Lease.reserved` passes S8 to S12: there A and B each hold a place. Here it gives the place of B to A, and B gets `QueueFull` |
| S22 | as S21 | B commits first, then A | B commits. A is refused `QueueFull` | the other order |
| S23 | as S21 | the opening of A is dropped, then an edit, then B commits | the count stays 1. B commits | T4 for an opening with no place |
| S24 | the engine no longer sends (`Stop`) | a call of `Opener::device`, by an opening or by the reopen worker (`opening.rs:367`) | no device call. The hook counts 0 calls | the fixed-order proof of decision 3. It also says what the reopen worker does after a `Stop` |

### Gaps

| # | Part, row | A case that breaks it | What the plan needs |
|---|---|---|---|
| 1 | 2 and 7, S8 to S12 | A new, B a replacement, the queue full. A give-back at each commit, with no read of `Lease.reserved`, is green in S8 to S12 | rows S21 to S23 in `front/tests.rs` |
| 2 | 2 and 7, S14 | the row says "1 free place" and "refused". By `front.rs:119-123` and `:1418-1420` the 16th is admitted when one place is free beside the 15 reserved places | two cases. 15 admitted and the queue has 15 free places, all reserved: the 16th gets `QueueFull`, the count stays 15. 16 admitted, then the queue is filled: each of the 16 commits |
| 3 | 2 and 7, S13; decision D4 | the job of B reads the life at `opening.rs:263` after the `Stop`, before it is at the lock. B answers from the old check. The test is green when the new read is deleted. A test cannot see that a thread waits at a `std::sync::Mutex` | row S24 as a test at `Opener::device`. S13 says what it reads: the hook counted 1 call, both replies are `Stopping`. D4 says where the read is: in `Opener::device` it changes the reopen worker too |
| 4 | 4 and 6, the hook | `tests/routes/cutover.rs:415-430` is private to the test binary `routes`. `scenarios.rs` is another binary. That hook has one gate for one kind and counts nothing | the scenario has its own hook: a gate for each kind, and a count of the calls (S13, S20). Part 4 says where it is |
| 5 | 2 and 7, S18 | "both held at the opener" cannot occur: B waits at the lock, not in the hook. The old device of A returns within 1 ms, so the handoff of A ends before B publishes: the test is green and no two handoffs ran together | hold the return of the old device of A (the gate of `scenarios/reroute/cutover.rs:19-36`), let B publish and end, then release A. Then the other order. The Today cell: two handoffs can occur today (Risks, row 2) |
| 6 | 7, S17 | `Fake` of `outputs/tests/common/mod.rs:49-62` gives each `find()` a new pair of pseudo terminals. B gets a port while the old device of A holds X: B runs at once | `exclusive_adapter()` of `scenarios/wire/dmx_usb_pro.rs:187` (private there: share it). The case reads the DMX frame at the test's end of the port after X is free |
| 7 | 2 and 3, S16 | "B gets what the system answers" is no expected answer: each result is green | the kind is `DmxUsbPro`, adapter 1, with the exclusive fake. A is `Accepted` and gets to `Running`. B is `Accepted` and stays `NotFound` while A holds X. Source: `docs/engine.md:483-494`. No refusal exists for two outputs on one adapter (`failure.rs`); that rule is not #572 |
| 8 | 2 and 7, S5a and S5b | four cells (two events, A new or a replacement), two tests. `SetOutput` of a new A has no test. S5a at the socket waits 10 s by the wall clock (`CUTOVER_WAIT`, `lib.rs:839`, `:1045`); no test of today waits for that limit. Nothing proves D1 where the token was: at the front | the four cells in `front/tests.rs` with `Sender::begin`: each is `Refused Opening` at once (`project.rs:557-561`). One cell stays at the socket. Say if the S5a case holds the hook for 10 s |
| 9 | 3, decision D5 | D4 is new behaviour after a `Stop`. No row of `output-cutover.md` says it (T13, `:59`; T14, `:60`). Part 3 has no source for S13, S16, S17 | one sentence in T13 or T14: an opening that waits for its device call opens no device after the stop. Part 3 names the source of S13, S16 and S17 (`docs/engine.md:483-489` for the states of an adapter) |

### Small corrections, no gap

| Where | Correction |
|---|---|
| Facts table, 32 threads | one reopen worker exists (`recover`, `opening.rs:348`). The 32 are 16 openings and 16 handoffs that still wait (T12) |
| #146 | it has one box for four rows. The pull request comments on #146 with the two rows and their tests. It does not close #146 |
| Part 6, step 5 | correct: `Accepted` needs no wake (`output-cutover.md`, R6) |

Closed from "Not checked": only `crates/engine/src/tick/tests.rs:591-595` reads `presses_at_handoff`, a test of the tick with one handoff.

### The next revision (3 Dec, 11:42 UTC)

**Plan ok at `ced2212b`** (mail 150 to `dev-codex-3`). The 9 gaps are closed: rows S5a to S5e, S14a, S14b, S18a, S18b, S21 to S24, the scenario has its own hook with a gate for each kind and a count, S16 and S17 use `exclusive_adapter()`, T13 gets the sentence. One text is left to correct with the code: row S17 of part 7 still names the fake of `outputs/tests/common`. The code starts on `main` now; it merges `main` after #546 part 2 lands.

For the go: the diff against part 4 of the plan; the mutants of `front.rs` for the count (S14a, S14b, S21 to S23 must kill them); the land message.
