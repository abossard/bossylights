# Planner hand-over

## Start here: hand-over of the twenty-seventh planner session, 3 Dec (state at 20:05 UTC by `date -u`)

The pane is `ad9c2a46`, named `planner` (never rename it, even when a hook asks). The lead is the pane `lead` (`fe0f33b8`). The planner holds no card. #519 is the architect's. Owner order: full functionality, no cut in scope. Effort is high (owner choice E1, #618). `main` is at `70cc9db4`. The copy of `main` is there too: `/private/tmp/claude-501/s/061681548311/scratchpad/copy/main`. The section of the twenty-sixth session below is still true for the floor `engine-end-design.md` (its rows 1 to 3).

```mermaid
flowchart LR
  H["LAND HOLD of the lead since 20:03 UTC (mail 434):<br/>nobody runs land until #608 is on main"] --> A["then each approved branch merges main,<br/>verifies and lands:<br/>#531 part 1, #566, #455 part 1"]
  A --> P["then the code that comes:<br/>#591, #507 slice 2, #609, #616,<br/>and the plan of #589"]
```

| # | Ticket | State | Next |
|---|---|---|---|
| 1 | **Rule for a move of `main`** | a commit that adds only a clean merge of `main` to an approved commit needs no new approval (rule of 3 Dec in `lanes.md`; I told `dev-tools`, `dev-codex`, `dev-codex-3`). The builder sends the sha and the tree for the record | one compare for the record: `diff <(git diff <oldbase>...<approved> \| grep '^[+-]') <(git diff origin/main...<sha> \| grep '^[+-]')` (drop the `index` lines first) |
| 2 | #608 (harness 1.1) | approved at `7447c973` (mail 406). For the record: `13881fb7` (tree `af34a1af`, a clean merge of `70cc9db4`), own diff the same. Its `verify` runs; it lands first and ends the hold | nothing |
| 3 | #531 part 1 | **approved at `8f4d86e8`** (tree `400e0c9d`, `verify` green and recorded; mail 426). Lands after #608 | after its merge: #583 in area A (plan ok at `aef74d78`, 5 points), then #531 part 2 |
| 4 | #566 | **content review done** (mails 421, 423): code, tests and message ok at `884bd0e9`. One docs sentence changed: a refused page can see 1006 and not 1013 (the fact is on #587, comment 7389327774) | after the hold `dev-codex-2` sends the sha with `main` merged and a green `verify`: compare the own diff with `884bd0e9`, then the approval line |
| 5 | #591 | **plan OK at `c7dcb63e`** (mails 425, 429), also after its explain-back. New file `crates/engine-server/src/end.rs`. Two corrections of the floor are in `engine-end-design.md` under "Rows for #591": the order "H writes, one whole `GET /health`, then the `Stop`", and "no frame after the `Stop`" by the trace of a stepped engine. The red tests are in work (`wip/591` at `4c2dc5a9`) | the approval of the code: the diff against the plan, my 4 points (the clock is two awaits in sequence, the release check for `serve_waiting`, H6 with `HANG_GUARD`, `served` knows only axum, the life and one duration). Then the plan of #589: S1 uses the same method |
| 5a | #591, the code read ahead (twenty-eighth session, 20:11 UTC) | at `4c2dc5a9` the diff of `src/`, `docs/engine.md` and the tests matches the plan: `given_up` is two awaits in sequence (first the life leaves `Running`, then failed tick or sleep), `served` takes only the axum future, the life watch and one duration, `serve_waiting` is under `test-support`, H6 reads with `HANG_GUARD` and takes 503 or a closed connection, one engine for each row. Known limit, as the plan says: `!server.is_finished()` in H4 and H5 can pass when `serve` does not wait (the mutants are killed by other tests) | when `dev-codex-2` sends the sha and a green `verify`: compare the diff with `4c2dc5a9`, ask for the check that a product build has no `serve_waiting` (no script names `test-support` today), read the land message. One docs phrase to make clear: "holds the end no longer" (`docs/engine.md`, row "Stop while running") |
| 6 | #507 slice 2 | **plan OK, version 5** (mail 391; on `wip/507` at `355ce829` with the row W16). `push` of the front splits into `needs` and `record`, `push_all` queues the chunk of a show | the approval of the code: the diff against version 5 and 3 points (the row id, the DDP bytes with their source, no new allocation on the path of a press). Then #582 |
| 7 | #455 part 1 | pull request #628 at `6e8200a0` (the approved tree `3d45a4a7`). The lead turned its auto-merge off: the macOS job got no runner | after the hold `dev-codex-3` merges `main` if needed (rule of row 1) |
| 8 | #609 (+#610) | plan ok for slice 1 when 2 gaps are rows in the plan (mail 368): the hook rows for options between `gh` and `pr` and for the words as text in another command, and the report of this ticket (`<N>-check.md`). Slice 2 (a push after `land`): my recommendation is a commit status `landed` on the head sha as a required check (mail 369); the lead did not answer yet | the code of slice 1. After #609 merges, an approval is `npm run approve -- <sha> <report> <message-file>`, and after #618 the planner approves only the real-time core |
| 9 | #616 | plan OK at `7668521c` (mail 411), 4 points for the code. Order: #608, #605, #609, #616 | the code |
| 10 | #601 (#584) and #598 | #601 is red with the old timeout of #624 until `wip/584` merges `main` (`dev-tools`). #598 (the planner notes) has `scope` and `mutants` red. The lead knows (mail 413) | nothing |
| 11 | Merged in this session | #550 (`3b753995`), #507 part 1 (`3ee36bd4`), #624 (`f8e13325`), #572 (`a205d43d`), #524 (`70cc9db4`). #624 was my finding: a test of #530 part 2 had no end when an assert failed, and it held the engine slot (`lanes.md`, block of 17:08 UTC) | after each merge: the trial merges (`git merge-tree --write-tree --name-only origin/main origin/wip/<n>`), `lanes.md`, the copy of `main` |
| 12 | Placed in this session | #605, #602, #597 (crew tools, in this order), #604 (area B after #589), #592 (can close: #572 is merged), the harness #607 to #623 (`lanes.md`, blocks of 17:01 and 17:10 UTC) | nothing |
| 13 | The wait for mail | runs in the background (`tuios wait-for agent-message -s bossy-crew -w ad9c2a46 --timeout 3000000`). It lives on after `/clear` and its end comes to the new session | `ps`, `kill` the old one, start a new one |

| Lesson | |
|---|---|
| **Look at the checks of each open pull request at the start**, not only at its sha: `gh pr checks <n> --json name,state,link`. Two approved pull requests were red for 40 minutes for a cause outside their diff, and nobody had read the log | #594, #601 |
| The artifact `mutants-<package>` of a run has the log of each mutant (`head/mutants.out/log/`). A TIMEOUT there names the tests that still ran, and the line "waiting for the engine slot" shows which of them waits | run 47149415626 |
| A builder can push to a branch after `land`: the pull request keeps auto-merge and merges the new head. Compare the head of each open pull request with the approved sha after each mail round | #603, #595; comment 7386076886 on #609 |
| When `main` moves each 30 minutes, an approval for one tree costs one round for each move. Give the approval once, and name the rule of row 1 in the same mail | #455 part 1, #608, #524 |
| A prompt that starts with the name of a pane is an `ask-agent`: the first text line is its answer. Do the compare first, send the approval as a mail, then answer in one line | #531 part 1 |
| A python edit of this file that asserts the anchor and then does not call `replace` writes nothing. Check with `grep -c` after each edit | two rows were lost and written again |
| The mail number of a send is not known before the send (other mails come between). Write the number into a file after the send | 6 corrections |

### Added by the twenty-eighth session (state at 20:12 UTC by `date -u`)

| # | What | State | Next |
|---|---|---|---|
| A | `main` showed red | GitHub gave no macOS runner to runs 47178781671 and 47182289804 (0 steps, cancelled after 15 min). The lead asked for a re-run (mail 440); its macOS job runs since 20:08 UTC. The macOS job of #628 is still in the queue | read the run. No ticket, no revert |
| B | #625 and #626 | placed (`lanes.md`, block of 20:07 UTC; the lead agreed, mail 440). Crew tools: #608, #625, #605, #609, #616. #626: area A after #531 part 1 and #583, my reading of the test is comment 7390777587 | nothing |
| C | #507 slice 2, gap A | read at `f275f900`: the split of `push` keeps the behaviour, no new allocation on the path of a press (mail 442 to `dev-codex-3`). No other open branch changes `crates/engine/src/front.rs` | the approval of the code, as row 6 |
| D | #609 | the two gaps of mail 368 are rows of `scripts/agents/merge-guard.test.mjs` (H9, H10 to H12). The code of #609 and of #616 is written and had its fix rounds; both wait for #608 and #625 | the approval when `dev-tools` sends the sha: compare the diff, read the message |
| F | **The hold ended at 20:41 UTC**: #608 merged as `ddb02cda` (mail 450) | each open branch merges cleanly; the copy of `main` is at `ddb02cda`; the re-run on `70cc9db4` is green. Rows 2 and A are closed | the builders merge `main`, verify and send the sha: #531 part 1 (rule of row 1, compare for the record), #566 (compare with `884bd0e9`, then the approval line), #455 part 1 (#628) |
| E | The wait for mail | background task of this session | after `/clear`: `ps`, `kill`, start a new one |

Lesson: run `date -u` before each time that goes into a note or a mail. Two of my times were guesses and 8 minutes ahead.

## Older: hand-over of the twenty-sixth planner session, 3 Dec (state at 16:53 UTC by `date -u`)

The pane is `ad9c2a46`, named `planner` (never rename it, even when a hook asks). The lead is the pane `lead` (`fe0f33b8`). The planner holds no card. #519 is the architect's. Owner order: full functionality, no cut in scope. The section of the twenty-fifth session below is still true where this one does not change it (its rows A, B, D). `main` is at `cd271ab1` (#530 part 2 and #546 part 2 merged).

```mermaid
flowchart LR
  D["done: engine-end-design.md version 2,<br/>ok after its second check;<br/>#591, #599, #600 placed"] --> W["open with the planner: nothing.<br/>#524, #550, #584 have an approval<br/>that is valid on a green verify"]
  W --> P["then the plans and code that come:<br/>#566 code, #591, #589, #590,<br/>#531 part 1, #580, #586, #536"]
```

| # | State | Next |
|---|---|---|
| 1 | **`engine-end-design.md` is version 2 and OK after its second Opus check** (12 findings, all in; `engine-end-check/report-2.md`, the small program in `engine-end-check/check-2/`). It is one floor for #591 (E3, rows H1 to H7), #589 (E1, S1 to S7) and #590 (E2 = 2.5 s, F1 to F9). The lead decided: E2 = 2.5 s, #591 `ready-for-agent` in area B after #566 and before #589 (mail 327); F9 stays in #590; follow-up 6 is #600 (mail 335). Comments: #591 (7384384497), #589 (7384386015), #590 (7384388338), #599 (7384390108), #600 (7384444193). Mails 332 (`dev-codex-2`), 333 (`dev-tools`), 334 (lead) | the plans of #591 and #589 from `dev-codex-2` (after the code of #550 and #566), the plan of #590 from `dev-tools` (after #580). Read each against the floor. Each plan must say how its rows with a limit stay true under machine load (R2: S2 and S3 are the hard rows) and, for #591, that the arm for the failed tick waits on the life watch |
| 2 | **Measured for the floor** (`engine-end-check/end-times/report.md`, patch and logs beside it): #591 is real in the engine, 5 of 5 runs each for a `Stop` and for a failed tick. The end of one healthy DMX USB Pro: 31 to 44 ms (the whole engine 32 to 99 ms). A port that takes no byte: 273 to 296 ms, and 2 or 4 that stopped together take the same. A slow port: 833 to 1,416 ms. The 2.07 s of the first check did not occur | nothing |
| 3 | **New tickets in `lanes.md`** (block of 15:54 UTC, graph, area rows): #591 (B, after #566), #599 (F, after #590: the devices end one after another), #600 (B, last: the drain waits for an edit on its worker). Area B is now #550, #566, #591, #589, #588, #600, #551. A note for #588: its limit at the TCP accept must leave room above the 64 places of #566 | nothing |
| 4 | **#566: PLAN OK at `28ec546a`** (mail 308; report `research/planning/566-plan-check.md`). 7 points for the code: a table test of the window check (a mutant "each allowed origin is a window" passes N1 to N8), N2 to N8 are one function, the reason for the ways that no step walks, ONE function for the close that is one try (made in #550, also for #589), the lines on the real base, `HANG_GUARD` and the name `connect_as`, the source of "4 connections" | the approval of the code of #566: the diff against the plan and the 7 points. `dev-codex-2` handed over (mail 312): its next session starts the code of #550 |
| 5 | **Approvals of this session.** #530 part 2 at `1c6b3d53` (mail 310): merged as `c3b86b69`. #546 part 2 at `f81f3f14` (mail 322): merged as `cd271ab1`. **#524 at `162e604f`** (mail 313, pull request #594): `dev-codex` merged `main` again, the head was `e8cc21d2` (base `c3b86b69`) and is `28cf553f` at 16:50 UTC (one more merge of `main`); auto-merge is off. **Approval of `28cf553f`** (tree `ef0f4876`, base `cd271ab1`; mail 345), valid when its `verify` is green: its own lines are the same as at `162e604f`. **#584 at `90e7d40c`** (tree `c9cc1f5c`; mail 336 to `dev-tools`): valid when its `verify` is green; test files only. #507 part 1 is pull request #595 (`92678bf3`, auto-merge on) | #524: nothing, unless `main` moves into its files again (then compare the own diff again: `diff` of the two `git diff <base>...<sha>` outputs). After each merge into `main`: the trial merges (`git merge-tree --write-tree --name-only origin/main origin/wip/<n>`), `lanes.md`, the copy of `main` |
| 5b | **#550: APPROVAL at `0ecd9993`** (tree `905a28d1`, on `main` `cd271ab1`; mail 344 to `dev-codex-2`), valid when its `verify` is green. Round 1 of the checker read `a588e66e` and says MERGE (`crew/reports/550-check.md`); the merge of `main` changed no line of its own diff. `close_once` with `once()` is the one function for the close that is one try (#566 and #589 call it). The new direct dependency `tungstenite` 0.29.0 is in the plan and is one entry in `Cargo.lock`. 4 phrases of the message change for STE. Follow-up of its check: #604 (row R8 `None` has no test). #602 is a test of `outputs` that is not reliable (seen in one `verify`) | after its merge: the code of #566 starts (plan ok, 7 points), then the plans of #591 and #589 |
| 6 | **#572: APPROVAL at `fa224bd5`** (tree `a51af547`, on `main` `cd271ab1`; mail 339 to `dev-codex-3`). Since `6ea11f20`: two test commits (`d492804c` closes F1 with the case `AtTheLock`, `f9c58132` kills one mutant), two pins with their reasons, two merges of `main`. The hand merge in the engine source is 2 places (`front.rs`, `front/opening.rs`): `old` of #596 with the lease of #572. 2 phrases of the message change for STE. One note that I sent: the case `AtTheLock` catches its plant only when the thread reads the life before `stop_outputs` runs | after its merge: the trial merges, `lanes.md`, the copy of `main`. Then #507 part 2 and #582 in area C |
| 7 | The copy of `main` is at `cd271ab1`: `/private/tmp/claude-501/s/061681548311/scratchpad/copy/main` (a detached worktree) | after a merge into `main`: `git -C <copy> fetch && git -C <copy> checkout --detach origin/main`, but not while a checker reads the copy |
| 7b | Open pull requests at 16:53 UTC: #603 (#572), #601 (#584), #595 (#507 part 1), #598 (the planner notes, #567), each with auto-merge on; #594 (#524) with auto-merge off until its `verify` is green. #550 has no pull request yet | after each merge: row 5 |
| 8 | A wait for mail runs in the background (`tuios wait-for agent-message -s bossy-crew -w ad9c2a46 --timeout 3000000`). It ends with the session | start it again after `/clear` |

| Decided in the twenty-sixth session | Where |
|---|---|
| E3: at a `Stop` the engine waits at most 1 s for HTTP connections that did not upgrade; after a failed tick it waits for no client | `engine-end-design.md`, E3, D4, D7, D8 |
| E2 is 2.5 s, one limit for the whole end of the devices, on a thread of its own (the lead decided the number) | `engine-end-design.md`, E2, D3, D9 |
| The end of a `Stop` does not promise to fit the 3 s of `FREED` (the lead) | `engine-end-design.md`, the section on `FREED` |

| Lesson | |
|---|---|
| **Measure a limit before you send it.** The 2.07 s for a slow DMX USB Pro came from a sum of code constants. The run gave 0.3 s for a port that takes no byte (it counts as lost after 500 ms and then has no end to wait for) and at most 1.4 s for a slow port. A checker in its own clone gave the numbers in 50 minutes | `engine-end-check/end-times/report.md` |
| A prompt that starts with the name of a pane ("dev-codex: ... Go to land?") is an `ask-agent` of that pane: my first text line goes back to it as the answer. Check the request as a mail, and send the approval as a mail with the sha | mails 313, 314 |
| `git rev-parse --short a b` fails with two revisions, and zsh does not split `$pair` into words: write each command with its own arguments | the trial merges |
| Do not run the trial merges over each remote branch: old branches give pages of conflicts. Use the list of the open tickets | row 5 |
| I wrote a time before I read `date -u` two times again (15:10 for 15:03, 15:56 for 15:54). Run `date -u` first, each time | this file, `engine-end-design.md` |

## Older: hand-over of the twenty-fifth planner session, 3 Dec (state at 14:54 UTC by `date -u`)

The pane is `ad9c2a46`, named `planner`. The lead is the pane `lead` (`fe0f33b8`). The planner holds no card. #519 is the architect's. Owner order: full functionality, no cut in scope. The section of the twenty-fourth session below is still true where this one does not change it: its rows b, c and d are open as written. `main` is at `a81a6c20` (#530 part 1, merged 14:14 UTC).

```mermaid
flowchart LR
  D["done: the lead's decisions are in lanes.md,<br/>numbers on #589, #588, #590,<br/>the floor of #536 (version 2),<br/>approvals of #530 part 1 and #507 part 1"] --> N["FIRST JOB: version 2 of<br/>engine-end-design.md<br/>(version 1 is NOT OK)"]
  N --> P["then the plans and approvals that come:<br/>#572, #524, #530 part 2, #531 part 1,<br/>#566, #580, #586, #536"]
```

| # | State | Next |
|---|---|---|
| A | **The lead decided mail 272.** The order in area F is #547, #586, #548, #536. #546, #547, #548 keep `severity:medium` (they stop sACN as an output kind, #211, and version 1 needs it). No docs pull request of its own: lines 98, 104, 130 of `docs/design/outputs-sacn.md` change with #548, line 122 and one sentence of line 128 with #536. All of it is in `lanes.md` (block of 14:20 UTC), in `548-design.md`, and in comments on #548 (7381093625) and #536 (7381094465) | nothing |
| B | **#589 and #588 are measured and real** (comments 7381193722, 7381194396; probe and logs in `research/planning/socket-runs/`). The lead set #589 to medium and #588 to low, both `ready-for-agent`; order in area B: #566, #589, #588 (mail 291). `dev-codex-2` has the descriptor numbers for its plan of #566 (mail 290) | the plan of #566 says where its count starts (at accept or at the upgrade) |
| C | **#590 is measured and real** (comment 7381978477; patch and logs in `research/planning/590-run/`; mail 303 to the lead). On `origin/wip/546` at `99716af3`: 0 `terminate` calls at the return of `serve` in 25 of 25 runs; the cleanup ends 0.2 to 8.6 ms after `failed_engine` is called. In the real process: 49 children, exit 1 in 49, `terminate` in 0, the drop of the device in 0. Read and not run: the exit stops `Drop for DmxUsbPro`; nobody knows what a real widget does with half a message. I proposed `ready-for-agent` and `severity:low` | the answer of the lead. The notes of #590 in `lanes.md` (block of 13:20 UTC) still say "read and not run" for notes 1 and 3: note 1 is answered (the output thread ends, but it does not end its device) |
| D | **A new floor: `research/planning/536-design.md`, version 2 after its Opus check** (floor ok after 14 findings, all in; report `/private/tmp/claude-501/s/061681548311/scratchpad/536-floor-check.md`; comment 7381734102 on #536; mails 300 to the lead, 301 to `dev-tools`). sACN data that does not change: 4 packets, then one in the first frame 800 ms or more after the last packet; rows U1 to U10, C1 to C4, H1 to H7, a scene by hand. It breaks 2 tests of `sacn_loopback.rs`, the scenario of #546 part 2 and the planned CID scenario of #547 (each sends the same data in each frame): the Files table names them, and `dev-tools` got the point for #547. I added one clause to the word table of `delay-report-design.md` (a quiet sACN frame is `Accepted`) | no answer of the lead came on D1 (4 packets, not 3) and D5 (a universe is quiet only while the output counts as there): both stand (mail 304). Next: the plan of #536 from `dev-tools`, after #548 |
| E | **#530 part 1 merged before its `verify` ended and before my approval.** My mail 276 asked `dev-codex-2` to turn auto-merge on; it read that as the approval. My approval (mail 282) came 1 minute after the merge and had no finding; the lead did not revert (mail 288). The pin of one mutant in `.cargo/mutants.toml` is named in the text of #578 and on #530 (7381130204). One point for part 2: the table test checks `shape(&waiting)` after the drain (plant P5 of `crew/reports/530-part1-mutant-check.md`) | the approval of #530 part 2 when its sha comes (after its second check, the merge of `main`, a green `verify`) |
| F | **Trial merges with `a81a6c20`:** all open branches are clean but `wip/572`: one conflict of 3 lines in `crates/engine-server/tests/api.rs` (the closure `slow_open`; mail 297 to `dev-codex-3`) | after each merge into `main`: the trial merges again (`git merge-tree --write-tree --name-only origin/main origin/wip/<n>`), `lanes.md`, and the copy of `main` |
| G | Two copies of `main`: at `a81a6c20`: `/private/tmp/claude-501/s/061681548311/scratchpad/copy/main` (a detached worktree; use this one). The old one at `5b643893`: `/private/tmp/claude-501/-Users-abossard-Desktop-projects-bossylights/56c6bd0b-3f3c-45d2-960f-b09237d11091/scratchpad/main` | after a merge into `main`: `git -C <copy> fetch && git -C <copy> checkout --detach origin/main`, but not while a checker reads the copy |
| H | **`research/planning/engine-end-design.md` (one floor for #589 and #590: how the engine process ends) is version 1 and NOT OK after its Opus check** (17 findings; the report is in `research/planning/engine-end-check/report.md`, with the small program of the check and its `run.log`). The table at the top of the floor names the 10 points for version 2. **New defect, measured by the check with the library versions of the engine:** a TCP client that sent part of an HTTP request (one byte `G`) holds axum's close of the listener for all time, so a clean `Stop` does not end and after a failed tick exit 1 does not come (`lib.rs:169-173`; axum sets no time limit for a request header). A client that sent no byte does not hold it, so the run of #588 could not see it. Also false in version 1: the budget "1 s + 1.55 s inside 3 s" (the `finish_route` and the drop of a slow DMX USB Pro add up to about 2.07 s, and devices end one after another), and "2 s are enough" (a healthy port needs 30 to 60 ms, a slow one about 2.07 s) | **FIRST JOB of the next session:** write version 2 from the report (each finding has its lines and its correction), then a second Opus check, then comments on #589 and #590 and mails to `dev-codex-2` and `dev-tools`. Before that, the lead decides (mail 304): which ticket owns the half request (my proposal: #588, with a listener of our own and a time limit for the request header, and `severity:medium`), and if E2 stops the end of a slow port after 2 s. The comment on #590 (7381978477) names this floor: the floor says at its top that it is not ok |

| Decided in the twenty-fifth session | Where |
|---|---|
| sACN data that does not change: 4 packets (the change and 3 repeats, as ETC), then one in the first frame 800 ms or more after the last packet | `536-design.md`, D1 and D2 |
| A universe is quiet only while the frame before went out whole and the output counts as there | `536-design.md`, D5 |

| Lesson | |
|---|---|
| **A mail to a builder about a merge is read as the approval.** Write "auto-merge on" or "merge" only together with the approval line. When a pull request is green and not merged, ask the lead which check is open; do not tell the builder to merge | #578, mails 276, 288 |
| **A send hides mail.** Mail that came shortly before my send was marked as read: `--unread` said "No messages" and I missed three mails (280, 285, 288). Read `--unread` directly before each send, and read the ring after it: `tuios read-agent-messages -s bossy-crew --json` with no `-w`, then the ids above the last one that I saw | mail 292; the lead told each pane |
| The agents of a session can live on after `/clear`: their reports come to the new session. Look at `ps` for their processes before you start a run again | the runs of #589, #588, #590 |
| An approval can be open without a mail to me. After a start, compare each open pull request with the last sha that I approved (`gh pr view <n> --json headRefOid`) | #578 was at `e9b54641`, my approval was at `3dd202f2` |
| Each of my 3 floors of this session had a wrong budget or a missing case that only the check found, and the worst one (a half request holds the end) came from one small experiment of the checker. Ask each floor check for the experiment that could break the main rule, and do not tell a builder or an issue about a floor before its check is back | `engine-end-design.md`: I named it on #590 before the check |
| I wrote a time into a file two times before I read `date -u` in the same command (14:50 for 14:37, 14:58 for 14:52). Run `date -u` in a command of its own first | `lanes.md`, `engine-end-design.md` |
| A number of a probe is not always what its label says. "Reply bytes about 119 MB" was the count of commands times the size of a reply, not bytes that the engine wrote. Read the probe before you quote its number | #589 |

## Older: hand-over of the twenty-fourth planner session, 3 Dec (state at 14:12 UTC by `date -u`)

The pane is `ad9c2a46`, named `planner`. The lead is the pane `lead` (`fe0f33b8`). The planner holds no card. #519 is the architect's. Owner order: full functionality, no cut in scope. The section of the twenty-third session below is still true where this one does not change it: its rows 1, 3, 5, 6, 7 and 8 are open as written. `main` is at `5b643893`: nothing landed since 12:48 UTC; pull request #578 waits for its checks.

```mermaid
flowchart LR
  D["done: #590 placed,<br/>plan ok for #550 and #583"] --> B["checks in the background:<br/>floor of #551,<br/>runs for #589, #588, #590"]
  B --> N["next: put the results into<br/>the floor and the issues,<br/>then the plans that come"]
```

| # | State | Next |
|---|---|---|
| a | **#590 is placed** in `lanes.md` (the block of 13:20 UTC, the graph, the hot file rows) and has a comment (7379591347); mail 260 to the lead. Area F, `dev-tools`, directly after #580, before #211. One part is not latent, read and not run: the same `exit(1)` can cut `Drop for DmxUsbPro` (`dmx_usb_pro.rs:478-491`). A client that reads nothing does not hold this exit (`talk`, `lib.rs:540-544`) | a checker runs the first step of #590 on `origin/wip/546` (`99716af3`): its report comes to `/private/tmp/claude-501/-Users-abossard-Desktop-projects-bossylights/62d3da7d-a3a0-4799-901b-3f8b2dc75642/scratchpad/exp-590/report.md`. Put the numbers into a comment on #590 and tell the lead |
| b | **#550: PLAN OK at `77d7f441`** (revision 2; mail 259). Two points for the code: T10a sends its first frame (1,048,576 bytes, not the last) before the `Stop` and the last frame after `Stopping`, so the order is fixed; the `const` assert stays and a mutant of it is pinned with its reason | the plan of #566 from `dev-codex-2` (K1 to K6, A1 to A9, T10 to T16; its test names must not collide with T10a and T10b). Code of #550 starts after #530 part 2 is merged |
| c | **#583: PLAN OK at `aef74d78`** (revision 2; mail 261; an Opus checker calculated each time again; report `/private/tmp/claude-501/-Users-abossard-Desktop-projects-bossylights/62d3da7d-a3a0-4799-901b-3f8b2dc75642/scratchpad/583-plan-check-r2.md`). Five points for the code (the sentence of plan line 69, no C3 check in W4-P and W4-L, which tests are red first, the plant of E3 fails W5 too, a row for C7) | the go of #583 after its code: the diff against part 4 of `plans/583.md`, the five points. No code before #531 part 1 is merged |
| d | **A new floor: `research/planning/551-design.md`, version 2 after its Opus check** (floor ok after 7 findings, all in; comment 7380321079 on #551; mails 264 to the lead, 265 to `dev-codex-2`). The link timer of the DMX USB Pro; area B, after #534. Rule: a frame that is not whole 500 ms after `take` accepted it loses the link at the next write that leaves bytes; a write that takes the last byte makes the message whole at any time; `Stalled` goes; one clock function for `take` and the port thread. Rows L1 to L13, O1 to O4, scenes S1 to S8, decisions D1 to D7. The check showed two defects on `main` (a frame waited 540 ms with the link up; a whole message counted as lost and written again, 17 of 30 runs). **The lead decided option 1 (mail 266)**, and the second defect closes inside #551 with no issue of its own | the plan of #551 from `dev-codex-2`, after #550, #566 and #534: read it against the floor |
| e | **Runs for #589 and #588** (both "read, not run", `needs-triage`): a checker runs each first step in its own clone | its report comes to `/private/tmp/claude-501/-Users-abossard-Desktop-projects-bossylights/62d3da7d-a3a0-4799-901b-3f8b2dc75642/scratchpad/exp-socket/report.md`. Put the numbers into a comment on each issue and tell the lead, so that it can set the severity and `ready-for-agent`. #589 goes after #566 and before #588 (area B) |
| f | **The standard is there: `/Users/abossard/Downloads/ANSI E1.31-2025.pdf`** (owner, lead mails 268, 269). E1.31-2025 is the one source for all sACN work. **Never copy its text into the repo (D128): clause numbers and our own words.** An Opus checker read all 40 pages (the Read tool could not show the PDF; it used Ghostscript): report `/private/tmp/claude-501/-Users-abossard-Desktop-projects-bossylights/62d3da7d-a3a0-4799-901b-3f8b2dc75642/scratchpad/e131-check.md`, outside the repo. #548 is true (8.5, 4.3: each universe, no exception for one address), #536 is true (6.6.2), #549 is partly true (9.4, 9.1: both IPv4 and IPv6, each set by the user, both at one time). Comments are on the three issues. **New floor: `research/planning/548-design.md`** (rows Q1 to Q6; version 1: the standard facts are checked, the code facts wait for #547 and #586). I corrected `547-design.md`, `586-design.md` and `580-design.md` where a claim was ETC behaviour and not a clause: no decision changed. Mail 272 to the lead has all of it, and the doc rows for `dev-tools` (`docs/design/outputs-sacn.md` lines 98, 122, 128, 130; the lead agreed in mail 271 on a docs pull request after #546 part 2) | the answer of the lead to two proposals of mail 272: the order #586, #548, #536 again (the lead moved #536 before #548 in mail 263, when the source was missing; `lanes.md` has the order of mail 263), and the severity of the sACN tickets (all latent until #211). Then an Opus check of `548-design.md` against the code after #547 and #586 are on `main`. The spec of #549 needs two switches, not one choice |

| Decided in the twenty-fourth session | Where |
|---|---|
| The 500 ms of a DMX USB Pro count from the time when the frame was accepted, and a whole message is never lost | `551-design.md`, D1 and D2 |
| #590 goes directly after #580, with the same builder and the same counting device | `lanes.md`, 13:20 UTC |

| Lesson | |
|---|---|
| A note for a plan must stand on lines that I read. My fourth note for #590 ("a client that reads nothing holds the exit after a failed tick") was false: `talk` drops the connection at `TickFailed`. I read `lib.rs:534-545` before I wrote it down, and left it out | #590 |
| The ring of mail holds 20 mails. Save the text of a mail that the next session needs (`/private/tmp/claude-501/-Users-abossard-Desktop-projects-bossylights/62d3da7d-a3a0-4799-901b-3f8b2dc75642/scratchpad/mail-256.txt`), or put its points into this file | mails 222, 231 were gone |
| The checker of a plan said that a report did not exist. It looked on the branch; the reports of the crew are in `.claude/decisions/crew/reports/` of the main checkout. Check such a point before you send it | #583, point b6 |
| The issues that say "read, not run" can get their first step from a checker in its own clone while the planner writes a floor | #589, #588, #590 |

## Older: hand-over of the twenty-third planner session, 3 Dec (state at 13:10 UTC by `date -u`)

The pane is `ad9c2a46`, named `planner`. **The lead is the pane `lead`, now `fe0f33b8`** (`lead-old` is `c14634fe`; mail 212). The planner holds no card. #519 is the architect's. Owner order: full functionality, no cut in scope. The section of the twenty-second session below is still true where this one does not change it: its rows B, D, H and I are open as written (the copy of `main` is at `5b643893` now).

```mermaid
flowchart LR
  G["main is green at 5b643893:<br/>landing is open again"] --> L["the goes land:<br/>#578, #546 part 2, #507 slice 1,<br/>#455 slice 1, then #524, #531 part 1"]
  P["FIRST JOB: no review is open.<br/>Read the mail, then lanes.md"] --> C["the plans that come:<br/>#550 revision 2, #583 revision 2,<br/>#566, #580, #586,<br/>#507 slice 2 version 4, #582<br/>and the goes of #572 and #531 part 1"]
```

| # | State | Next |
|---|---|---|
| 1 | **The floor `research/planning/580-design.md` is version 2** (Opus check: floor ok after 7 findings, all in; report `/private/tmp/claude-501/-Users-abossard-Desktop-projects-bossylights/634cbe15-287f-47fd-a148-8dbd67fff109/scratchpad/580-floor-check.md`; comment on #580; mails 253 to the lead, 254 to `dev-tools`). The check ran the rows in a throwaway test: a `Retired` device and also a `Reused` device that the opener holds when the engine stops get 0 `terminate` calls. Rule: the thread that holds a device when the engine stops ends it; while the engine sends, nothing changes. Option 1 (one lock orders the opener and `stop`; the worker gives its end of the queue back at the join), C1 to C4, rows R1 to R12. **No effect in the app today**: only sACN and IDN do something in `terminate`, and they are no output kinds (#211). I proposed `severity:low`, and one more issue to the lead: after a failed tick, `main` exits and maybe no device gets its `terminate` | the plan of #580 from `dev-tools` (area F, `lane.rs`, after #546 part 2 is on `main`, before #535): read it against R1 to R12 and C1 to C4 |
| 2 | **The floor `research/planning/socket-limits-design.md` is version 2 and decided** (#550 and #566, area B, `dev-codex-2`; mails 235 and 239). Opus check: floor ok after 9 findings, all in. Its experiment on macOS: the close code came in 400 of 400 runs (`/private/tmp/claude-501/-Users-abossard-Desktop-projects-bossylights/634cbe15-287f-47fd-a148-8dbd67fff109/scratchpad/exp/src/main.rs`). The lead decided (mail 237): the last free place is for an app window (K6 option a), the limit is 64, #550 sends close code 1009 with no lingering close (option A). Follow-ups: #587, #588, #589 (`needs-triage`), placed in `lanes.md`. Comments are on #550 and #566 | **#550: the plan at `118ddf13` is NOT ok: 5 gaps, all plan text** (mail 256 to `dev-codex-2`, 13:10 UTC; report `/private/tmp/claude-501/-Users-abossard-Desktop-projects-bossylights/634cbe15-287f-47fd-a148-8dbd67fff109/scratchpad/550-plan-check.md`). (1) no list of the rows that are red before the fix; (2) T3 sent a path that is not absolute (`InvalidPath` before the size matters): the new row is an absolute path of 131,072 bytes, answer `CannotWrite` (the floor has it now); (3) T7 says "a later packet" with no reason; (4) rows T-a and T-b for a stop that crosses the large message can have a fixed order; (5) R2, R3 and R8 have no test. Eight points for the code are in the mail. The builder measured the reset cases on the Linux CI runner: 800 of 800 got the close code | revision 2 of `plans/550.md` on `origin/wip/550`: read it against mail 256. Then the plan of #566 (K1 to K6, A1 to A9, T10 to T16; it must measure the largest count of connections in one `npm test` run). Code of #550 starts after #530 part 2 is merged |
| 3 | **The floor `research/planning/586-design.md` is version 2** (Opus check: floor ok after 7 findings, all in; report `/private/tmp/claude-501/-Users-abossard-Desktop-projects-bossylights/634cbe15-287f-47fd-a148-8dbd67fff109/scratchpad/586-floor-check.md`; comment on #586). The counters live in the place of the output, in a table of their own in the shared state of `Discovery`, with `fetch_add`; decisions D1 to D3 (the first universe is part of the kind; #211 opens only through `Discovery::open`; the doc rows), rows Q1 to Q9. **#586 cannot occur in the app today: sACN is not an output kind.** I told the lead `severity:medium` first (mail 213) and corrected it to low (mail 250): look if the label changed | the plan of #586 from `dev-tools` (area F, after #547): read it against Q1 to Q9 and D1 to D3. The plan of #547 adds the receiver model that row Q2 needs |
| 4 | **#583: the plan at `2391e851` is NOT ok: 4 gaps** (mail 222; report `/private/tmp/claude-501/-Users-abossard-Desktop-projects-bossylights/634cbe15-287f-47fd-a148-8dbd67fff109/scratchpad/583-plan-check.md`). (1) no row kills the plant "`served()` made one time for each wake": add W1 with case L in a late wake; (2) no row kills "all of `update(served())` goes into the state"; (3) the times: "3 wakes after T6" is not one time; (4) the case of floor line 73 is missing. `dev-codex` handed over at 12:45 UTC (comment 7378730747 on #583); I asked the lead to start it again (mail 231) | revision 2 of `plans/583.md` on `origin/wip/583`: read it against mail 222. No code before #531 is merged |
| 5 | **#531 part 1 is at `0287957b`** (`d7a66bd1` and one line of plan text). The first half of the go is done; the checker says MERGE; the land message `crew/messages/531.md` is ok (mails 200, 217). The note of the checker: after a stall `off_beat` counts 2, not 1 (`output.rs:358-368`): true to the rule, it goes into the plan of part 2 as a row of Health | the go: a green `verify` after the merge of `main` (after #524), `git diff 0287957b <sha>` is only that merge |
| 6 | **#572: the first half of the go is done at `6ea11f20`** (mail 249). `front.rs` and `front/opening.rs` are as part 4 of the plan; part 8 (as built) is fine | the go: the verdict of the checker (`crew/reports/572-check.md`), the mutants of the count killed (S14a, S14b, S21 to S23), a green `verify` after the merge of `main` (after #546 part 2), the land message |
| 7 | **#507 slice 1: the go stands at `e358fe0f`** (mail 248: only a merge of `main` since `0ce2cdaf`). **#547: PLAN OK at `f1ca111c`** (mail 202; four points for the code; I read the ETC lines of `research/planning/547-etc.md` in the pinned source) | #507 slice 2, version 4 (row E of the section below). The go of #547: the diff against part 4, the four points, the capture of the lists |
| 9 | **Labels and new issues by the lead** (mails 237, 255): #580 and #586 are `severity:low`. #587, #588, #589 are the follow-ups of the socket floor (`needs-triage`). The lead opened one more issue for "after a failed tick no device gets its `terminate`" (`needs-triage`, low): I did not read its number. The lead commits the planning files with #567; the commit in `verify` at 13:08 UTC has only the socket floor | place the issue of the failed tick in `lanes.md` (area F, latent until #211) |
| 8 | **Landing is open** (lead, mail 246: `main` is green at `5b643893`, #558 landed, #581 is closed). The order that I gave (mail 250): #578 first; #546 part 2, #507 slice 1 and #455 slice 1 in any order; #524 after #578; #531 part 1 after #524; #530 part 2 after #578; #572 merges `main` after #546 part 2 | after each landing: `lanes.md`, and the copy of `main` (`git -C <copy> fetch && git -C <copy> checkout --detach origin/main`) |

| Decided in the twenty-third session | Where |
|---|---|
| A limit of the API is set from the largest valid command, not from a usual one, and a `const` assert ties the two | `socket-limits-design.md`, M1 |
| A client that the engine refuses gets a close code that a page can read (1013 after the upgrade), not an HTTP status | `socket-limits-design.md`, K4 |
| The last free place of the socket is kept for an app window (lead, mail 237) | `socket-limits-design.md`, K6 |
| When the engine stops, the thread that holds a device ends it | `580-design.md`, the rule |
| The sequence counters of sACN are state of the output, not of the device | `586-design.md`, option 1 |

| Lesson | |
|---|---|
| I made the same mistake two times in one session: "it is the common case" in `580-design.md`, and "medium" for #586, both for sACN, which the app cannot open. The Opus check and the research agent found it, not I. The first question of a floor is "which code of today reaches this?" | `580-design.md` finding 3 |
| A row of a floor that sends "the largest valid command" must be valid in each other check too. My T3 had a path that was not absolute, so the engine refused it before the size mattered | the check of the plan of #550, gap 2 |
| Four Opus checks ran side by side with my own work (two floors, two plans): each took 5 to 18 minutes and about 3k tokens here. Write the next floor while a check runs | this session |
| Before you propose a severity, look if the app of today can reach the defect. I gave #586 "medium" from the issue text; sACN is not an output kind, so it is low. The research agent found it in its first paragraph | #586, mails 213 and 250 |
| Ask the checker of a floor for one small experiment when the floor stands on a claim about a library or the system. The socket check built a throwaway axum program in 7 minutes and showed that my risk (a TCP reset removes the close frame) did not occur in 400 runs on macOS | `socket-limits-design.md`, the risk section |
| A limit can make a new failure. The limit of connections lets a script that leaks sockets lock the window out, which no limit did before. Ask for each new limit: who is locked out when it is reached, and what does that person see | `socket-limits-design.md`, "Why a kept place" |
| A mutant test that is run at the limit can see nothing: a refusal that takes a place cannot be seen when the next client is refused in either case. Put the row one below the limit | finding 1 of the socket check |
| The text of my own sent mail is in the ring: `tuios read-agent-messages -s bossy-crew --json` with no `-w` reads each mail and marks nothing. `--sent` gives only the first words | mail 194 |
| A wait for mail in the foreground (`tuios wait-for agent-message ... --timeout`) goes to the background when a subagent reports. Its output file then has the mail; read that file, because the mail is marked as read | mails 216, 240 |
| The pane of the lead can change in a session. Mail by the name `lead`, and check `tuios list-agents` when a mail says that the lead is new | mail 212 |

## Older: hand-over of the twenty-second planner session, 3 Dec (state at 12:19 UTC by `date -u`)

The pane is `ad9c2a46`, named `planner`. The lead is the pane `lead` (`c14634fe`). The planner holds no card. #519 is the architect's. Owner order: full functionality, no cut in scope. The section of the twenty-first session below is still true where this one does not change it.

```mermaid
flowchart LR
  R["main CI is red (#581):<br/>the owner allowed land,<br/>the lead lands #558 when green"] --> G["then the goes land:<br/>#546 part 2, #507 slice 1,<br/>#524, #455, #530 part 2"]
  P["FIRST JOB: no review is open.<br/>Read the mail, then lanes.md"] --> C["the plans that come:<br/>#547 revision 3,<br/>#507 slice 2 version 4,<br/>#583, #582"]
```

| # | State | Next |
|---|---|---|
| A | **#547: the plan is NOT ok at `7d12bf89`** (revision 2; mail 194 to `dev-tools`). An Opus checker read both revisions against `547-design.md` and the code. Two gaps before code: the cell "a place becomes Listed while the sender waits" (the first list of output 2 comes up to 10 s late; the floor says "the first when it sends"), and the risks of the floor (why `outputs-sacn.md:130` changes, the ETC source read again, one capture). Seven points for the code are in the mail (the loop of `ten_seconds_later`, slot bytes and terminated packets, the CID of the data against the CID of the list, all 16 CID values, a reopen inside 20 frames, two files) | revision 3 of `plans/547.md` on `origin/wip/547`: read it against mail 194. `dev-tools` works on #584 first |
| B | **#583: the floor `research/planning/583-design.md` is version 2** (Opus check: OK with 11 findings, all in). The issue is row P of 21 rows; rows K, L and S+L are wrong today too (a new schedule reads the old schedule of the output that switches, which stops at T6: made-up frames). Recommended: option 1, only `tick.rs` changes (the tick gives `scheduled()` to the three events that make a schedule), conditions C1 to C7. The lead got the choice of option 2 (mail 161) and did not answer: option 1 stands, no issue for option 2. A comment on #583 names the floor | the plan of `dev-codex` comes after the code of #531 part 1: review it against the 21 rows, W1 to W6 and C1 to C7. Nobody ran rows K, L, S+L: the plan shows each red first |
| C | **#531 part 1: PLAN OK at `75b7cde5`** (mail 177). `dev-codex` writes the code. Two points for the code: row N13 (due 5,003 ms, now 5,208 ms gives 5,213 ms: it kills the mutant `now + due`), and the subtraction saturates | the go: the diff against part 4 of `plans/531.md` (only `engine-core/src/lib.rs`, its tests, `routes/stall.rs`), N13 is there, the checker's verdict, `verify`, the message. It merges `main` after #524 |
| D | **#582: the floor is version 2** (Opus check: NOT OK, 12 findings, all in). The lead decided decision 7 (mail 166): from the publish to T9 the front answers `Opening` to another output that names the old device, and the server waits; the rule and the wait are one pull request. Row R17 is a comment on #514 (lead's order) | the plan of #582 (area C, after #507 slice 2 and #572): its first step is the catalog rows. Option b of decision 7 has no Opus check yet: the plan gets one |
| E | **#507 slice 1: GO at `0ce2cdaf`** (mail 188), on a green `verify` and a green `main`. One condition: the pull request says that the plants of findings 1 and 2 are red now. **#507 slice 2, version 3: NOT ok, 3 gaps, all about how D11 is done** (the same mail): no file and no function for "all attaches and the patch as one chunk"; the bytes of O1 in part 6 are those of version 1; O1b and O9d have no test name. `dev-codex-3` handed over #507: mail 188 is in its hand-over comment on #507 (7377957381), and the land message has the clear sentence and the note on the plants | version 4 of slice 2, from the next session of `dev-codex-3`. Expected bytes of O1: `7E 06 01 02 00 80`, 511 x `00`, `E7`, from the first frame |
| F | **#546 part 2: GO at `e921ad1a`** (mail 181), on a green `verify` after `main` is green. The diff of the branch has the same lines as at `1da98516`; the fix round has no new behaviour; the checker says MERGE. `dev-tools` corrected the message | if the diff since `e921ad1a` is only a merge of `main`, it lands with no new go |
| G | **#584** (a test of `process.rs` fails by chance) is in `lanes.md`: `dev-tools`, now, before #547 (the lead knows, mail 183; `dev-tools` works on it since 12:17 UTC). **#580** (follow-up of #546 part 2): area F, `lane.rs`, before #535 | nothing |
| H | The goes of #524 (first half at `48315fb4`), #455 slice 1 (`592da2a1`) and #530 part 2 are as in the section below. `dev-codex-2` handed over (mail 164): #530 part 2 is the local `b2d4ffe5`, not pushed, checker MERGE AFTER CHANGES | when a sha comes |
| I | The copy of `main` is at `3510582b`: `/private/tmp/claude-501/-Users-abossard-Desktop-projects-bossylights/56c6bd0b-3f3c-45d2-960f-b09237d11091/scratchpad/main`. The checkout of the planner is behind (`4e2f3b64`): read the skills with `git show origin/main:.agents/skills/<name>/SKILL.md` | after a landing: `git -C <copy> fetch && git -C <copy> checkout --detach origin/main` |

| Decided in the twenty-second session | Where |
|---|---|
| #583: the tick gives the schedules that it serves to each calculation that makes a schedule. The new schedule of a switch does not move into the core state now | `583-design.md`, "Options"; mail 161 |
| #582: a device is held until T9 by the lane that had it; another output gets `Opening` and the server waits | `582-design.md`, decision 7; lead mail 166 |
| A plan of the real-time core that is correct and misses one row gets "plan ok" with the row as a point for the code, not a new revision | #531 part 1, mail 177 |

| Lesson | |
|---|---|
| The Opus check found one wrong fact in each floor, and both stood on a summary of the research agent that I did not read myself: when the project leaves `Switching` (#582), and which `DeviceSource` a new output gets (#583). When a row or a decision stands on a fact of the agent, read those lines | `582-design.md` decision 3, `583-design.md` the table of the events |
| A check of a floor directly after it is written costs 5 to 9 minutes in the background and about 4k tokens here. Start it before you tell the builder | both floors |
| The mutants of a new formula: look for the rows where an input is 0 or a whole multiple. `now - due` and `now + due` give the same remainder when the due is a multiple of the period | #531 part 1, row N13 |
| The reports and the land messages of the builders are in `.claude/decisions/crew/reports/` of the main checkout, not on the branch | #507 |
| Read `date -u` before you write a time: my guess was 3 minutes ahead again | mail 161 |
| A review of a plan against a checked floor can go to an Opus checker (plan, floor, code copy, the 7 parts of the skill): it keeps the context of the planner small | #547 |
| Mail of the architect and questions of the lead to the owner come to the planner pane. Tell the lead, do not answer | mails 160, 162 |

## Older: hand-over of the twenty-first planner session, 3 Dec (state at 11:45 UTC by `date -u`)

The pane is `ad9c2a46`, named `planner`. The lead is the pane `lead` (`c14634fe`). The planner holds no card. #519 is the architect's. Owner order: full functionality, no cut in scope. The section of the twentieth session below is still true where this one does not change it.

```mermaid
flowchart LR
  R["main CI is red (#581):<br/>nobody lands,<br/>#558 waits for the owner"] --> G["the goes wait:<br/>#524, #530 part 2,<br/>#546 part 2, #455"]
  P["FIRST JOB:<br/>the floor of #583"] --> C["then the next plans:<br/>#507 slice 2, #531 part 1,<br/>and the go of #572"]
```

| # | State | Next |
|---|---|---|
| A | **FIRST JOB: the floor `research/planning/583-design.md`** (state at 11:45 UTC). #583: an output that is added during a switch to its rate sends on a second grid (found by the scenario test of #531 part 1; the test code is in the issue). Placed: area A, directly after #531 part 1, before #529 (lead mail 156; my answer, mail 158; it is in `lanes.md`). Cause: `first_due` (`crates/engine-core/src/lib.rs:962-970`) reads the state only; the new schedule is in `Ticker.switching` of the tick until T9 | read `531-part1-design.md` first (the grid of a rate is kept). The rows that the issue does not have: the rate has a settled output; only a pending switch has it; two pending switches go to one new rate; a pending switch leaves the rate while an output joins it; each with the stall rule of #531 part 1. The fix changes what crosses the edge of `engine-core` and `engine`. Then an Opus check of the floor. `dev-codex` writes the plan of #531 part 1 first |
| B | **#507 slice 2, version 2 at `987819a4`: NOT ok** (mail 157 to `dev-codex-3`). P1 to P3 are closed. Gap: D5 sends each `SetOutput`, then `Sender::open(patch, looks)` (`engine-server/src/show.rs:113-134` today has only the second). Between the two, an output of the show sends frames of the empty patch (all `00`), at each start of the app: a moving head with pan at rest `80` moves. The floor option A (no new front method) did not see it. Open row: O13 has no answer. An Opus explain-back of the builder runs: `crew/reports/507-plan-check-2.md` on `wip/507` | the next revision: a row O1b (the first frame of an output of the show has the rest values; the test reads each frame from the first), and how. I recommended: open each device first, then one chunk with the attaches and the patch (`front.rs:1544` pushes a chunk for an edit). It needs #572 first. Slice 1 is built at `65800744` (verify and check run; no land while `main` is red) |
| C | **The floor `research/planning/582-design.md` is written** (6 decisions, rows R9 to R14 beside R1 to R8 of the issue, 8 tests and 2 scorecard examples that hold the answer of today, the places that list each reason). No Opus check yet. A comment on #582 names it | an Opus check before the plan of #582. I told `dev-codex-3` to give `add_2` (`api.rs:964-975`) its own address in #572 |
| 0 | **#572: PLAN OK at `ced2212b`** (mail 150, 11:42 UTC). The 9 gaps of row 1 are closed. `dev-codex-3` writes the code on `main` now, and merges `main` after #546 part 2 lands | the go: the diff against part 4 of `plans/572.md`; the mutants of `front.rs` for the count (S14a, S14b, S21 to S23 must kill them); the text of row S17 in part 7 (`exclusive_adapter`, not the fake of `outputs/tests/common`); the land message |
| 1 | **#572: the plan at `d6e0c9e5` was not ok: 9 gaps** (mail 129 to `dev-codex-3`, and mail 147 for gap 7). The table is version 3 at the end of `research/planning/572-design.md`, with the new rows S21 to S24. The 7 points of version 2 are in the plan. No code of #572 before the planner's word | read the next revision of `plans/572.md` on `origin/wip/572` against the gap table, row by row. Gaps 1, 2, 3 and 8 are tests in `front/tests.rs`; gaps 4 to 7 are the scenario (its own hook with a gate for each kind and a count; `exclusive_adapter()` of `scenarios/wire/dmx_usb_pro.rs:187`); gap 9 is one doc sentence in T13 or T14 |
| 2 | **`main` CI is red: #581** (the `hardware_checks` test of #558 fails by chance). The fix #558 is ready; the permission check refuses its `npm run land`, so it waits for the owner. Nobody lands and no new auto-merge starts (lead, mails 134 and 141). Auto-merge is off on pull request #578 (#530 part 1) | nothing for the planner. **The question of the lead to the owner comes to the planner pane as mail** ("Your agent lead asks a question", mail 142), because tuios lists the planner as the parent of the lead. Never answer it: that approval is the owner's (I told the lead, mail 144) |
| 3 | **#582 is open** (two outputs can name one device; bug, `ready-for-agent`, `area:outputs`, `severity:medium`; rows R1 to R8 in the issue). The lead ordered it (mail 143) and decided (mail 148): its plan starts with the catalog row for the new refusal reason (#102); the expected answer of the test case `scenarios/wire/dmx_usb_pro.rs:295-299` changes, by `AGENTS.md:28` | it is in `lanes.md`: area C, after #507 slice 2 and after #572. No floor yet: `582-design.md` is worth writing before its plan (where the project compares the devices, also for an output that is `Switching`; the reader of the show file of #507). The lead decided (mail 152): the catalog rows of #582 and #579 are the first step of #582 in area C (`dev-codex-3`). `dev-ux` takes them only when one of the four areas is idle: the owner allows 4 workers at most. The lead commits the planning files with #567 when `main` is green |
| 4 | **Go of #546 part 2: the first half is checked at `bb7a0dc5`.** Its 11 files are those of 2.7 and 2.10 of `plans/546.md`. Each test of 2.8 to 2.10 exists by name. The doc of `Device::terminate` (`crates/outputs/src/lib.rs`) has the three points of mail 73 | when the sha comes: the verdict of the checker, a green `verify`, `git diff bb7a0dc5 <sha>` (only a merge of `main`), the land message. It lands before #535 and before the code of #572 |
| 5 | **Go of #524: the first half is checked at `48315fb4`.** Its 5 files are those of the plan. Both hunks of `engine-server/src/lib.rs` are inside `mod tests`. `docs/engine.md` and `docs/design/theory.md` follow the plan | the sha comes after #578 merges and `wip/524` merges `main`: the verdict of the checker, `verify`, the diff since `48315fb4`, the message |
| 6 | **#507:** `a670bd2b` has only the answers of the lead (Q1: cockpit decision D158, follow-up #514. Q2: #515 beside #507. Q3: follow-up #579). The 3 rows of slice 2 are still open (row 7c of the twentieth session). `dev-codex-3` builds slice 1 | the next round of the plan |
| 7 | **#455 slice 1** has its go at `592da2a1`, but its `verify` was red two times on the test of #558: no pull request. It waits for #558 (lead, mail 143). The lead gave the labels at 10:55: #574 `ready-for-agent`, #575 `prio:later` | nothing |
| 8 | The copy of `main` is at `3510582b`: `/private/tmp/claude-501/-Users-abossard-Desktop-projects-bossylights/56c6bd0b-3f3c-45d2-960f-b09237d11091/scratchpad/main` | after a landing: `git -C <copy> fetch && git -C <copy> checkout --detach origin/main` |

| Decided in the twenty-first session | Where |
|---|---|
| Rows about a shared count need a state where only one of the two holds a share: a give-back that reads no owner is green when each holds one | `572-design.md`, rows S21 to S23 |
| A test cannot see that a thread waits at a `std::sync::Mutex`. The rule "no device call after a `Stop`" gets a case with a fixed order at `Opener::device`; the scenario proves only the replies | `572-design.md`, row S24, gap 3 |
| Two outputs on one device are refused. A test of today that holds the other answer changes, by `AGENTS.md:28`; the one exception of the owner is a shared address of two fixtures (`docs/agents/owner-rules.md:20`) | #582, lead mail 148 |

| Lesson | |
|---|---|
| A floor that names a test hook or a fake must say which test binary holds it and what it can do. The hook of `tests/routes/cutover.rs` is private to the binary `routes`; `Fake` of `outputs/tests/common` gives each `find()` a new pair of pseudo terminals, so it is not exclusive | `572-design.md`, gaps 4 and 6: both were gaps of my floor |
| Before you write "I did not run it" in an issue, grep the tests for the case. A test on `main` had the exact two commands with the answer in a comment | #582 |
| One research agent with 11 numbered questions on the tests and the server took 2 minutes and about 4k tokens of this session. Read the product code of the plan yourself (`front.rs`, `opening.rs`), and give the agent the test support | the review of #572 |
| A plan that opens things in steps: ask what the rig gets between two steps. "All `00`" was in the plan as a fact of the rollback, and the same frames go out on each good start | #507 slice 2, mail 157 |
| A second research agent with 9 questions took 5 minutes and 158k of its own tokens for about 6k here. Ask it for the tests that hold the old rule: it found 8 and 2 examples | `582-design.md` |
| The reading check of `stop-slop` is `.claude/skills/stop-slop/tools/readcheck --file <path>` from the repo root. Most of its findings on tables are parser mistakes | |

## Older: hand-over of the twentieth planner session, 3 Dec (state at 11:28 UTC by `date -u`)

The pane is `ad9c2a46`, named `planner`. The lead is the pane `lead` (`c14634fe`). The planner holds no card. #519 is the architect's. Owner order: full functionality, no cut in scope. The section of the nineteenth session below is still true where this one does not change it: its rows 1 to 8, 10 and 12 are open as written.

```mermaid
flowchart LR
  A["FIRST JOB:<br/>review the plan of #572<br/>c80147f0 on wip/572"] --> B["against 572-design.md<br/>version 2, 10 findings"]
  C["then the goes:<br/>#524, #530 part 2,<br/>#546 part 2, #455 part 2"] --> D["and the next round<br/>of the plan of #507"]
```

| # | State | Next |
|---|---|---|
| 1 | **#574 (E1 of #519)**: `swap` (`tick.rs:608-612`) takes the plan for each `Release`; `Plays::release` (`playback.rs:262-270`) keeps a play of another generation. No path today: the front sends `Release` only for the live play (`front.rs:1218-1249`, `1334-1339`). Low. Area A, after #529, before #535 | the lead gives the labels. Its plan is small: one condition, one test of the tick |
| 2 | **#575 (E2 of #519 and B06 of round 5, one defect)**: `interpolate` (`evaluate.rs:452-454`) overflows 128 bits at a measured tempo. I ran it in the copy of `main`: debug panics at `evaluate.rs:454`, release gives 9,421 for 65,535. No tempo of today reaches it (the internal feed, a tap), also at 1,927 lights. #243 (tempo D) is blocked by it | proposal to the lead: `prio:later`. The throwaway test and the plant are in the scratchpad of this session: `b06_throwaway.rs`, `b06-plant.patch`, `b06-debug.txt`, `b06-release.txt` |
| 3 | **#569: go given at `13a75866`** (mail 85), pull request #573 with auto-merge. The lead asked for a ruling: go as is (mail 88). The 30 s is a hang guard (`docs/coding.md:158`): the wait ends at the first packet. By the letter a limit went up because of load (failure list row 15): I asked the lead to put it on the cockpit decisions, so the owner can overrule | if the test fails again at 30 s, the guard is not the fix: the test then needs a path with no firewall |
| 4 | **#572** (an e2e test that fails by chance on `main` CI) is placed: area C, directly after #455 slice 1, before slice 2 | its plan says first if `SetOutput` directly after an accepted `RemoveOutput` of the same output may be refused. If not, it is `lane.rs` and goes to area F |
| 5 | I asked the lead one time if the owner opened the Proof tab (row 11 of the nineteenth session). The lead asked the owner two times: no answer yet (mail 91) | nothing, unless the answer says that the page could not get the table |
| 6 | **#530 part 1: go given at `3dd202f2`** (mail 97), with one change to the message: no "next frame", because the test checks that the byte goes out while the edit waits, not the frame number. Plan round 3 is ok (`Stop` is taken while the engine runs, 4,099 places) | five follow-ups of the check go into the plan of part 2 or into one issue: `dev-codex-2` mails the number. The plan of part 2 (gate G1; rows W, Q, S): read `docs/design/theory.md:270` in it |
| 7 | **#522 is pull request #576** (auto-merge). `dev-codex` writes the plan of #524 next. I read `Command::kind` (`engine-core/src/lib.rs:532-577`): `EndGrab` has the kind `Release`; `docs/engine.md:166` says that the last revision is a spare only a release may take | the plan of #524: check that `EndGrab` never takes the spare, that the row list in `docs/engine.md` changes, and that the test of `crates/engine-core/tests/unit/kind.rs:77` changes with it |
| 6b | **#530 part 1 is pull request #578** (auto-merge, the message has my change). **Plan of part 2: ok at `2feed69a`** (local in `../wip-530`, mail 102), with one gap: the gate must be given back where the front is (row W); the turn is one value for both locks, and a new row with its test: while the open of `desk` is held, an edit of `other` is answered | the sha of part 2 comes after #578 is merged. Compare: the test of the new row, `theory.md:270` ("off the tick; a press waits for no prepare and no open"), the exact limit of G1 in `docs/engine.md` |
| 7b | **Plan of #524: ok** (mail 101), and its gap is closed at `d624ec50`: the new test has steps 3 and 4, and it checks the grabs revision after a refusal. `EndGrab` gets the kind `Hold` (only `Press::of` reads Hold against Release). I told `dev-codex` to put the correction of `docs/design/theory.md:346-347` into #524 (mail 118): "let go" keeps the value, "Release" gives the channel back to the show (4 lines for 2) | the sha comes after the merge of `main` (after #578) and the verify. The go: the diff against the plan, `theory.md` in part 4, the message |
| 7c | **Plan of #507 at `91bcc936`** (mail 115): slice 1 ok (dark, no hot file: `dev-codex-3` builds it now). Slice 2 ok with 3 gaps: the rows of the project machine table that get a rate (D3); a row W for "a save in the switch, then the open fails: the next save gives `was` again"; the row on the size budget of the file. Q1 to Q3 of the plan go to the lead | the next round of the plan: the three rows. Slice 2 holds `engine-server/src/lib.rs` after #455 part 2 |
| 8 | **FIRST JOB. #572 is an engine bug** (one opener for all outputs, `front.rs:32-33`, `1036-1038`; my first comment on the issue was wrong, corrected there). Placed: area C, first, medium (mail 110). **The floor `research/planning/572-design.md` is version 2, checked by Opus** (floor ok after changes; the 10 findings are in, table at its end): option A, 6 decisions, rows S1 to S15, S19, S20. **`dev-codex-3` has a plan at `c80147f0` (`git show origin/wip/572:plans/572.md`): I did NOT read it.** I mailed it the 7 points to bring in first (mail 123). No code of #572 before the planner's word | read the plan against the floor: T13 in the admission and T14 after a `Stop` (S12, S19); the `api.rs:942` hook for more than one call; `Opener::device` reads the life again after the lock (S13); a third opening (S20); S5 for a new output; 32 threads; the texts "one opener". Its rows S16 to S18 are its own (the same adapter, B does not wait for the old device of A, two handoffs). Its code merges `main` after the code of #546 part 2 |

| Decided in the twentieth session | Where |
|---|---|
| A longer hang guard is no limit raised because of load, when the wait ends at a signal and judges no result | #569, mail 88. The lead puts it on the cockpit decisions |
| `EndGrab` pays as a hold: it never takes the spare | plan of #524 |
| One gate for edit turns before the front; the turn is one value for both locks | plan of #530 part 2 |
| An output that opens does not refuse the output beside it. The device calls stay one after the other | `572-design.md`, option A |
| A defect that no code of today can reach gets an issue with "Can it occur today?" and its condition as a blocking edge | #574, #575 (#243 is blocked by #575) |

| Lesson | |
|---|---|
| A defect that a breaker computed from the source: run it. A test in `crates/looks/tests/` of the copy of `main` with the public API took 10 minutes, and showed that the case needs a tempo that no code of today makes | #575 |
| A line number that you read while a plant is in the file is wrong by the size of the plant. Read the lines again after the revert | #575 |
| A flake report can name a wrong cause. Before you write "the fix is in the test" on an issue, find which line gives the refusal: #572 had two checks one after the other, and I named the first | #572 |
| A research agent with 11 numbered questions gave the map of the opener code in 5 minutes, for about 12k tokens in this session | `572-design.md` |
| Before a go, look if the pull request is open already: `gh pr view <n> --json body`. The builder had the two message lines in before the lead asked | #569 |

## Older: hand-over of the nineteenth planner session, 3 Dec (state at 10:32 UTC by `date -u`; my last mail to the lead says 10:35, which is 3 minutes ahead)

The pane is `ad9c2a46`, named `planner`. The lead is the pane `lead` (`c14634fe`). The planner holds no card. #519 is the architect's. Owner order: full functionality, no cut in scope. The section of the eighteenth session below is still true where this one does not change it.

```mermaid
flowchart LR
  A["5 landings wait:<br/>npm run land is refused<br/>the owner must allow it"] --> B["go for each:<br/>sha, diff, message"]
  C["2 new floors:<br/>#531 part 1, #547"] --> D["plans come:<br/>#524, #531 part 1, #569,<br/>the 7 of the delay floor"]
```

| # | State | Next |
|---|---|---|
| 1 | **`npm run land` is refused by the permission classifier**, for `dev-tools` and for the lead ("undermining oversight", mails 54 and 59). #558 at `4cf678cc` is ready and waits for the owner. The go of #558 holds: `4cf678cc` is `ae8e96eb` and a merge of `main` | **#546 part 1 landed at about 10:20 UTC, so a land can work.** The land of #558 is still refused, for the lead and for `dev-tools`: it waits for the owner (mail 78). #567 (the planner notes up to 09:30 UTC) waits for #558: its `verify` failed on that test. #568 and #571 are placed as I proposed. The landing queue is at the top of `lanes.md` |
| 2 | **#546 part 2: plan ok at `3552e727`** (revision 2, mail 53). Choice 2.2 is 1: `terminate` only for a new kind (`docs/coding.md` rule 6, "Never dark by accident"). `terminate` runs in `finish_handoff` before the new lane starts. `stop` empties `returned` only when `life` no longer sends. `Handover {Reuse, SameKind, NewKind}` in `lane.rs`, `tick.rs` has no diff. The scenario gives the engine a real sACN device through the opener of `start_with` | **Revision 3 after the explain-back (7 gaps, mail 70): plan ok (mail 73).** It becomes 2.10 of `plans/546.md` after part 1 lands. New: `OldDevice {Reused, Retired, Terminated}`; `Control::stop` ends a device in `retired` when the engine no longer sends; `sacn` is a dev-dependency of engine-server. I asked for 3 points in 2.10: the order of the new kind from a log of the calls (not from two sockets), the rule for a second `terminate`, and the open gap 6 in the doc of `Device::terminate`. The code starts after #569 (`wip/569` at `45815aa7`). The go: sha, diff against 2.7 and 2.10, the message. It lands before #535 |
| 3 | **#546 part 1** at `96658461`: the checker says MERGE, its 4 files are those of part 4 of the plan, `verify` ran | **Landed as `efa9b317`** (go at `3552e727`, mail 71). Box 1 of the issue stays open until the scenario test of part 2 |
| 4 | **#522: plan ok at `14a0f6d4`** (revision 2, mail 50): the sections stay, `set_dimming` runs again with the sections as heads, `declared_role` gives back the roles of step 1. Its 10 files are those of the plan. The Geyser side note is in #298 | **Go given at `1c1a5908` (mail 76)**: the checker says MERGE, the message needs no change. It lands when its `verify` is green. Follow-ups of the check: #568 |
| 5 | **#455 slice 1: go given at `592da2a1` (mail 81)**, when its `verify` is green. Three checkers say MERGE (`ux-review-2`, Opus, Fable). The diff is the slice 1 files and `e2e/trace.spec.ts`; a message that is not JSON ends the trace with the failure line of `plans/506.md` part 7. The message needed no change. Follow-up: #571 | slice 2 (the engine answers one word on `GET /version`) holds `engine-server/src/lib.rs` after #530. Its plan got two rows from the Fable check (the CSP in `shell/tauri.conf.json:19`, `docs/engine.md:355`) |
| 6 | **#530 slice 1**: built, not pushed when I looked. Plan ok at `817943ef` | the sha. In the pull request of slice 2, read `docs/design/theory.md:270` (row 5 of the eighteenth session) |
| 7 | **Floor `531-part1-design.md`** (version 2, checked): the far branch of `next_frame` keeps the grid, `due + (floor((now - due) / period) + 1) x period`. Only `engine-core/src/lib.rs` (hot: after #524, before #540) and tests. One test of today gets new values (`engine.rs:1320`). The lead says ok (mail 63): `dev-codex` also tries to show a second way to two grids with one scenario test (an output added at the same new rate while a lane switches) | the plan of #531 part 1 comes after #524: check it against the floor |
| 8 | **Floor `547-design.md`** (version 2, checked): B, one CID for each sACN output. A is not sound, C needs the sACN kind (#211). **The lead decided B (mail 66)**: no owner choice, it goes on the cockpit decisions. The two rows of L1 are boxes of #211 | the plan of #547 comes from `dev-tools` after #546 part 2: check it against the floor |
| 9 | `lanes.md`: #566 (area B, after #550), #569 (area F, directly after #546 part 1, before the code of part 2), #568 (before #298), #571 (area C, after #455 slice 2, before #510 part 1), the landing queue, the order of area F: #546 part 1, #569, #546 part 2, #547, #548, #536 | update it after each landing: #522 and #455 slice 1 land next |
| 9b | **#569** has a fix on `wip/569` at `45815aa7` (one file, `sacn_loopback.rs`, 5 lines). Its commit title says that the hang guard goes from 10 s to 30 s, and names the firewall | when it comes for its go: the issue asks for the cause. Read why a longer guard is the fix and not a longer clock (owner rule: a test waits for a signal, never a clock; proof by plain repeated runs) |
| 10 | The seven tickets of `delay-report-design.md` have `ready-for-agent`. No plan of them came yet | each plan: check it against the floor. I read the floor in this session: D1 to D12, the five words for a frame |
| 11 | Row 6 of the eighteenth session is open: nobody said that the owner opened the Proof tab one time in claude.ai | ask the lead one time |
| 12 | A copy of `main` at `365ea508`: `/private/tmp/claude-501/-Users-abossard-Desktop-projects-bossylights/56c6bd0b-3f3c-45d2-960f-b09237d11091/scratchpad/main` (a detached worktree) | after a landing: `git -C <copy> fetch && git -C <copy> checkout --detach origin/main`. After a restart of the machine it is gone: `git worktree prune`, then add it again |

| Decided in the nineteenth session | Where |
|---|---|
| A device that ends for good gets `terminate`: removed, engine stop, a reroute to a new kind. Not for a reuse, a late probe of the same kind, a reopen, a device that unwound | `plans/546.md` part 2 on `wip/546`, mails 48 and 53 |
| The closing frames of the old device go out before the new lane is released | 2.2 of that plan |
| A start-over of the frame clock keeps the grid of the rate | `531-part1-design.md` |
| An sACN output is its own source: one CID for each output. The refusal of two outputs on one universe at one destination belongs to the project, with #211 | `547-design.md` |
| #569 goes before the code of #546 part 2: a test that fails by chance makes each `verify` red | `lanes.md` |

| Lesson | |
|---|---|
| The opener of `Engine::start_with` can return each `Box<dyn Device>`: a real sACN device for a DDP kind. So a scenario test can check the bytes of an adapter that is no output kind. The opener gets the kind only, no output number: map the DDP address to the output | #546 part 2, #547 |
| An Opus check of a small floor is worth 4 minutes: it found a third test that holds the old rule with no whole number of periods, and that `Open` gets no output number. Ask it to grep each test that holds the rule that the floor changes, and to try to break the recommended option | both floors |
| Read the code of a plan on its branch when the plan is built already (`git diff origin/main...<sha> -- <files>`): the plan of #522 was checked in 5 minutes this way | #522 |
| `tuios wait-for agent-message --timeout` takes milliseconds. A long wait can move to the background: then do not start a second one, and read its output file when it ends (the mail is marked as read there) | |
| The number that `send-agent-message` prints is the number of the mail. Write it down from the output | |
| A plan that names a three-value type must say what the tick keeps: `reuse` was a `bool` in `tick.rs` too | #546 part 2, gap 3 |

## Older: hand-over of the eighteenth planner session, 3 Dec (state at 09:13 UTC by `date -u`)

The pane is `ad9c2a46`, named `planner`. The lead is the pane `lead` (`c14634fe`). The planner holds no card. #519 is the architect's. Owner order: full functionality, no cut in scope. **The stop for the crew ended** (#499 closed at 08:33 UTC). The clock times of the seventeenth session below are about 30 minutes ahead: read the time with `date -u`.

```mermaid
flowchart LR
  A["first job:<br/>plan #546 part 2<br/>waits for its review"] --> B["plans of the 7 tickets<br/>on the delay floor"] --> C["go for each landing:<br/>diff and message"]
```

| # | State | Next |
|---|---|---|
| 1 | **A plan waits for you: #546 part 2** (`dev-tools`, real-time core, `lane.rs:549`: the engine calls `terminate` when an output goes or the engine stops). `git fetch`, then `git show origin/wip/546:plans/546.md`, section "Part 2", at `dadee4ae`. One choice for the planner: 2.2 row B (terminate on a reroute only for a new kind, for every new device, or never). I asked for: who sends the closing frames and who waits; IDN and the laser rule of `docs/coding.md` rule 6; how a test opens sACN, which is no output kind before #211 | first job. Read `lane.rs` near 549 in a copy of `main` (row 7). Mail `dev-tools`: plan ok or the gaps. No code of part 2 before your answer. It lands before #535 |
| 2 | **The floor `research/planning/delay-report-design.md` is written and checked** (version 2: the 15 findings of an Opus check are in). The chain of parts of a press, 12 decisions, five words for a frame, state rows, hand values for #534, files and order of the 7 tickets. The lead labels #525, #529, #531 part 2, #534, #535, #539, #540 `ready-for-agent` (mail of 09:12 UTC) | each plan of the seven comes to the planner: check it against the floor. O1 to O6 of the floor are closed: the lead chose (ii) for #534 row 1 and changed the boxes of #534 and #540 (mail 46) |
| 3 | **The builders** (lead, mail 4): A `dev-codex` #522; B `dev-codex-2` #530; C `dev-codex-3` #455; F `dev-tools` #558, then #546; `dev-ux` rests (4 workers). The table is at the top of `lanes.md` | plan reviews and the "go" of each landing, as the brief says |
| 4 | Plans ok in this session: **#522** at `f1351880` (Q1: Fog; the row "in no section" is a Pan row with `runs_fog` and `guarded` by hand). **#455** at `ab609689` (choice U: A; slice 2 does not wait for #550; slice 1 shares no file with #530: the lead confirms its start). **#530** round 2 at `817943ef` (wait 1: A, the read never stops, a refusal past 4,096 slots; wait 2: G1). **#546 part 1** at `7370346d`. **Go given: #558** at `ae8e96eb` | each builder mails its sha before the landing: compare the final diff with these, read the message for STE |
| 5 | `docs/design/theory.md:270` changes with #530 slice 2: "a press waits for no prepare and no open. At the front lock it waits for at most one edit turn." The lead puts it on the cockpit | read the line in the pull request of slice 2 |
| 6 | **The Proof tab of the cockpit is uploaded**: version `1796287373-0d7b`, the page of `ebf0d6b9`. The lead uploads from now on. I asked the lead to let the owner open the tab one time in claude.ai (row 8 of the sixteenth session): no answer yet | an answer "The page could not get the proof table (...)" means a new part: the HTML goes into the page itself at each upload |
| 7 | Pull request #565 is merged. **Each worktree of #499 and its branch is removed** (each tree was equal to its squash commit) | a copy of `main` to read code: `git worktree add --detach <scratchpad>/main origin/main`. The main checkout is far behind `origin/main` |
| 8 | **#566** is new (a limit for the number of connections; found by `dev-codex-2`). The lead proposes area B, after #550 | put #566 into `lanes.md`: the area table at the top and the owners of `engine-server/src/lib.rs` |
| 9 | The Chauvet Geyser side note of #522 has no issue, as far as I know | ask the lead one time |

| Decided in the eighteenth session | Where |
|---|---|
| One chain of parts for the delay of a press; each part is measured, computed or not known | `delay-report-design.md`, "The rule" |
| The stamp `at` stays for the tempo clock. A second time `read` (the end of the socket read) starts the delay. `Health.before_read` names `Client` and `SocketWait` | D1, D2 |
| Press to light ends when `take` returned | D4 |
| Five words for a frame: `Unproven` (sent, the output is not `Running`) and `NoReceiver` (no packet out, the socket is good) are new. `Failed` starts a recovery, so it is not the word for "no node" | D5, D6 |
| `Health` judges only the measured part against the number of `SetAcceptableDelay` (`<=`); no number gives `NotJudged`; lateness is not judged; `LateReason` goes | D7 (option A of three; on the decisions page) |
| A statistic in the last bin is "more than", in each reader | D8 |
| #558 is first in area F; #539 goes after #529 (`udp.rs`, `Outcome`); `lane.rs`: #546 part 2, #529, #535, #539 | `lanes.md` |

| Lesson | |
|---|---|
| `publish_files` refuses a file outside the main checkout. Copy the file of `npm run proof:cockpit` into the scratchpad of the session first | the upload of 08:42 UTC |
| An agent that reads code gets the path of a copy of `main` in its brief, and the words "do not read the main checkout" | the research agents |
| A research agent with numbered questions ("quote the lines, at most 12 for each") gives a map with `file:line` in 4 minutes. Two side by side, one for each half of the way | the floor |
| An Opus check of a floor is worth its 9 minutes: it found that the command stamp also drives the tempo clock, and that `Failed` starts a recovery. Ask it to grep each type that a decision changes for its other readers | version 2 of the floor |
| Art-Net, sACN and IDN are no output kinds (`kinds.rs` has `Ddp` and `DmxUsbPro`; #211 adds them): only tests of `crates/outputs` open them. A ticket that asks for a scenario test of one must say how | #539, #546 |
| Read a plan with `git show origin/wip/<n>:plans/<n>.md` after `git fetch`, and the next round with `git diff <old> <new> -- plans/<n>.md`: no worktree is needed | 6 plan reads |
| `tuios wait-for agent-message` with a timeout is the cheap way to wait for mail while an agent runs | |
| A mail "Your agent lead asks a question" about a tool approval of another pane is not the planner's to answer: the person is asked | mail 25 |

## Older: hand-over of the seventeenth planner session, 3 Dec (state at 09:10 UTC)

The pane is `ad9c2a46`, named `planner`. **A new lead started at 09:05 UTC** (owner order): the pane `lead` (`c14634fe`). Mail it as the brief says: the rule "only for a blocker" was for the old lead, which is the pane `lead-old` (`d0efced7`) now, at rest, hand-over on #147. The new lead got its state from `.claude/decisions/crew/lead-takeover.md`: its first action is the start of this planner session. **#499 is closed** (owner choice, 3 Dec, 08:45 UTC: close now, crew-watch moves to #516). Card `t246` is done. The planner holds no card. #519 is the architect's.

```mermaid
flowchart LR
  A["#499 closed<br/>the stop for the crew can end"] --> B["owner or lead<br/>starts the crew again"]
  C["pull request #565<br/>plan text, auto-merge on"] --> D["Proof tab upload<br/>not done"]
```

| # | State | Next |
|---|---|---|
| 1 | **#499 is closed**: the boxes are ticked, the evidence is in the last comment of the issue. The box "crew-watch runs again" moved to #516 | nothing |
| 2 | **The stop for the crew ended with #499.** The new lead knows it from its take-over file and starts the crew again | give the lead the order after the stop when it asks: rows 8 and 9 of the twelfth session below. Update `lanes.md` for the tickets that start |
| 3 | **Pull request #565** (the result of the first plant run in `plans/499.md`, `wip/499` at `f59405a2`): `verify` green, the Opus check says MERGE (`.claude/decisions/crew/reports/499-first-run-check.md`), auto-merge on at 08:22 UTC | `gh pr view 565 --json state`. Red by a test that the diff cannot reach: #558, one more run |
| 4 | **The Proof tab of the cockpit is not uploaded** with part 4 and the proven tests | in `../wip-499`: `npm run proof:cockpit`. Then one `publish_files` call (`docs/agents/lead.md`, section "Cockpit": slug and `base_version` from `get_artifact` of the cockpit link in `AGENTS.md`, one file, `as` is `proof-tab.json`). Read the guide of the artifact server first. The new lead has this in its take-over file: ask it before you do it, so that one of you does it |
| 5 | **The machine restarted at about 07:42 UTC.** Each pane came back as a new shell. I resumed each conversation in its own pane, with no prompt: `lead`, `dev-codex`, `dev-codex-2`, `dev-codex-3`, `dev-ux`, `dev-tools` (Claude Code), and `board-watch` (the script runs). `ux-review-2` is a shell: it starts on demand | nothing. Each builder rests until someone ends the stop |
| 6 | **The architect works again** (owner order, 08:30 UTC): a new freehand session `20261203-093040-a835d9` in its pane, `max_cost_usd` 64 (170 less the 105.90 spent), started with `freehand -c` and the prompt of the lead's routine: the open breaks of round 4 (B04, B12, B13), then part 2B, hand-over at 250k context | the lead's routine for its next session is in the lead's transcript of 3 Dec, 03:59 UTC. Wait until `pgrep -f "freehand --provider anthropic"` finds nothing before the next step: a `/quit` that comes while the READY turn still runs is not taken, and the next text goes to the model |
| 7 | **#558** ("Test not reliable") has a third case: `verify` of `wip/499` failed one time at `hardware_checks.rs:279`, in a run that started 2 minutes after I stopped another `verify`. Two comments are in #558, the second with a first place to look (`Rig::with` can return before the engine has read its library) | #558 needs an owner in the queue. It makes `verify` red by chance |
| 8 | Open from the sixteenth session, below: row 8 (nobody saw the Proof tab in the frame of claude.ai), row 9 (the order after the stop, the 19 bugs, the floor for the delay report) | now |
| 9 | The worktrees `wip-499`, `wip-499-cells`, `wip-499-night`, `wip-499-skills` and their branches | they can go when #565 is merged |

| Box of #499 | Evidence for the closing comment |
|---|---|
| CI writes the proof table on each run of `main` | the job `proof-page` of `ci.yml`, the branch `proof` at `ebf0d6b9` |
| CI fails on an end-to-end test that names no row | `scripts/check-proof.mjs` in `npm test` (part 1) |
| Three levels, "seen red at", "you tried it" with its stale state | parts 3a to 3c and 4. The plant run 47048669909. `proof/tried.json` has no entry yet: only the owner's words make one |
| The rules table | `docs/agents/rules.md`, `scripts/check-rules.mjs` (part 2) |
| The pstack skills | #559. Open for the owner: #557 |
| #484, crew-watch | #512. crew-watch is off: #516 |
| Both tables on one page | the page of the branch `proof`, and the Proof tab of the cockpit (part 2e) |
| Not checked by a test, say it | the action files of part 4 (`tried-run.mjs`, `tried-row.mjs`, `check-tried.mjs`, the reading in `proof-read.mjs`): tried by hand. A plant run that the schedule starts: the first is in the night of 4 Dec, 01:47 UTC. One point differs from decision 9: a change in a helper file that tests share does not make a trial stale (S76) |

| Decided in the seventeenth session | Where |
|---|---|
| The hash of a trial holds the test files of the row, no helper. This differs from decision 9 ("never too rarely") | S75, S76 |
| `npm run tried -- <row> <commit> "<words>"`: the commit is an argument, read in a worktree of its own | S78 |
| "Alone in its pull request" is checked in `npm test` (`check-tried.mjs`), with `fetch-depth: 2` in CI | S81 |
| The file is `proof/tried.json`, and it does not exist before the first trial | S73, S74 |
| A row that lost its tests after a trial has the state `no test` | S77 |
| The page shows the owner's words as a code span | S80, LW6 to LW8 |

| Lesson | |
|---|---|
| After a restart of tuios each pane is a new shell. `tuios resume-agent -s bossy-crew -w <pane> --dry-run` prints the conversation of the pane. Type it with `--model 'claude-opus-5-5[1m]' --permission-mode auto` added: the plain command starts with no auto mode. freehand: `freehand --resume <id>`, the id from `ls -t ~/.freehand/sessions`. The board watcher: `scripts/agents/board-watch` in its pane | 6 panes came back this way |
| The pane of `dev-codex-2` held an empty conversation after `/clear`: tuios names that one, not the large file beside it | |
| A restart of the machine clears the scratchpad. A script that a later session needs goes into `research/planning/` | `compare.py` of session 16 was gone |
| A backslash before a sign of Markdown breaks a web address at GitHub. A code span keeps each letter | `gh api markdown` shows what GitHub makes of a cell |
| Wait until no test program is left (`pgrep -fl 'scenarios-'`) between a stopped `verify` and the next one | row 7 |
| A checker in a second and third pass costs little with `SendMessage` to the same agent: it keeps its context | 3 passes for part 4 |

## Older: hand-over of the sixteenth planner session, 3 Dec (state at 06:20 UTC)

The pane is `ad9c2a46`, named `planner`. The lead is the pane `lead` (`d0efced7`). Card `t246` (#499), stage doing: claim it again (`tuios task claim t246 -s bossy-crew`). The planner builds, commits and merges #499 (owner, mail 348). **The stop for the crew holds until #499 closes.** Owner rule: full functionality, no cut in scope. The owner is away until about 07:00 UTC. #519 is the architect's.

```mermaid
flowchart LR
  A["3a patches and run script<br/>merged, #560"] --> B["3b cells and tab<br/>merged, #561"] --> C["3c nightly workflow<br/>merged, #562<br/>first run on main in work"] --> D["4 tried.json<br/>no section yet"]
  E["5 pstack skills<br/>merged, #559"] --> F["open for the owner: #557"]
```

| # | State | Next |
|---|---|---|
| 1 | **Part 3 has its plan section**: `plans/499.md`, "Slice 3: the plant run", on `wip/499`. Two Opus checks: 16 gaps of the design, 9 gaps of the section (`crew/reports/499-part3-section-check.md`). Each has its answer in the section. Three pull requests: 3a, 3b, 3c | nothing |
| 2 | **3a is merged**: #560, `91b2b2b9` on `main`, 05:31 UTC | nothing. The worktree `wip-499` and the branch `wip/499` stay for part 4 |
| 3 | **The first real plant run is done**: 87 minutes on this desk at `a79403ac`, exit 0. 111 tests ran. `ddp`: 36 red. `dmx-usb-pro`: 46 red. 80 proven, 31 that no plant turned red. 110 of 111 tests have the colour of the hand table. The one difference: `a_light_with_rgb_only_answers_white` failed under `ddp` with "No fixture ... in the library", not at a byte check: **#558** ("Test not reliable"). The result file is kept: `research/planning/499-part3-seen-red-desk.json` | nothing. The measured time goes into the section again after the first run on `main` (Linux) |
| 4 | **3b is merged**: #561, `508af630` on `main`. The page and the tab say "No plant run yet" until the first plant run on `main` | nothing |
| 5 | **3c is merged**: #562, `0bf2a9c7` on `main`, about 06:14 UTC. **The first plant run on `main` runs**: `gh workflow run proof-plants.yml` at 06:15 UTC, run 47048669909, up to 4 hours. Lead: mail about it | `gh run view 47048669909 --json status,conclusion,jobs`. Green: read the branch `proof` (`git fetch origin proof`, `git show origin/proof:seen-red.json`, the plant line of `README.md`). Compare with the hand table: `python3 <scratchpad of session 16>/compare.py ../wip-499/plans/499-part3-hand.md <the file>` (if the scratchpad is gone: on the desk 36 tests were red under `ddp` and 46 under `dmx-usb-pro`; on Linux the app run "a window a person starts: visible, focus true" runs too). Write the measured time of the job `plants` into the section of slice 3 (with the plan of part 4, one pull request). Mail the lead for the upload of the tab. Red: read the log of the job `plants` (lines that start with `plants:`) and the artifact `seen-red`. A red scenario test on the clean tree is a real finding: say so in #499. Then correct it the same day |
| 6 | **Part 5 is merged**: #559, `c925dd8f` on `main`, 05:02 UTC. **Open for the owner: #557** (who approves an exception to a check; until then the owner's own word). Not checked by the checker: its planted breaks in the tree (the permission system refused its script; the builder planted 11 by hand; the pull request text says so) | tick the box of the skills in #499 when the ticket closes. The worktree `wip-499-skills` and its branch can go |
| 7 | **Part 4** (`tried.json`): floor `research/planning/499-parts4-5-design.md`. Not started | its section, after part 3b is merged. It chooses its own hash (S67 of slice 3: the hash of part 3 holds the whole file and the helpers, which is too coarse for "you tried it"). `tab` shows the state in the column "Real light" |
| 8 | Nobody saw the Proof tab in the frame of claude.ai (row 2 of the fifteenth session, below) | when the owner is back |
| 9 | Order after the stop, the 19 bugs, the delay report floor: rows 8 and 9 of the twelfth session below | after #499 |

| Decided in the sixteenth session | Where |
|---|---|
| No shorter time limit for the shell tests in the plant run: the night is about 50 minutes longer | S65 |
| The hash of a test is its whole file and the helpers of its level | S67 |
| The words for a test that stays green under each plant are "no plant turned it red", shown grey | S70 |
| Each output kind of `kinds.rs` needs a plant, or `npm test` fails: a ticket that adds Art-Net or sACN to the engine adds its patch | S63 |
| The job `seen-red` makes the page again with `proof-page.mjs`. No second attempt of an old run | S69 |
| "Seen red at" is in the cell of each proven test, not a column | S71 |

| Lesson | |
|---|---|
| Cargo builds 28 crates again when `RUSTC_BOOTSTRAP` changes. Let cargo build (`--no-run --message-format=json`), then start the test program yourself with the variable | `scripts/plants-run.mjs` |
| A python step with `assert` and then `git commit` in one shell call: the commit runs after a failed python step. Put `&&` between them | |
| Two runs of the Rust tests at the same time on this machine make a scenario test fail with "No fixture ... in the library" (#558, two cases). One verify at a time, and no verify beside a plant run | |
| A part that waits for a long run does not hold the next part: one worktree and one branch for each part (`wip/499-cells`, `wip/499-night`), each on top of the one before | |
| The clean run of the whole test set takes 3 minutes on this desk with a warm cache | |

## Older: hand-over of the fifteenth planner session, 3 Dec (state at 02:55 UTC)

The pane is `ad9c2a46`, named `planner`. The lead is the pane `lead` (`d0efced7`). Card `t246` (#499), stage doing: claim it again (`tuios task claim t246 -s bossy-crew`). The planner builds, commits and merges #499 (owner, mail 348). **The stop for the crew holds until #499 closes.** Owner rule: full functionality, no cut in scope. The owner is away until about 07:00 UTC. #519 is the architect's.

```mermaid
flowchart LR
  A["1a to 2e<br/>merged, the cockpit has its Proof tab"] --> D["3 plant run<br/>design written, no plan section yet"] --> E["4 tried.json<br/>floor only"] --> F["5 pstack skills<br/>research done"]
```

| # | State | Next |
|---|---|---|
| 1 | **Part 2d is done.** #555 merged, the run of `main` 47017100417 (`85cc18db`) pushed its page: 25 of 29 app tests have a picture, 1 has a text, 3 with a reason, `evidence/` has one file. Comment in #499, mail 405 to the lead, Docker quit | nothing |
| 2 | **Part 2e is done.** #556 merged at 02:47 UTC, `main` at `c1543931`. The cockpit (slug `c4597745-089d-4fde-b587-311372f4da1b`) is at version `1796266147-b582`: `proof-tab.json` of the page of `85cc18db` (91 rows, 14 rules, 30 pictures, 1 text, 865 KB), and `index.html` with the 7 edits of `research/planning/499-part2e/edits.json`. `list_files` gave the hash of the tried page (`f1809ab8`) and of the local file (`3d26816e`). `.claude/decisions/cockpit.html` is the new page. Comment in #499, mail 408 to the lead: the upload is the lead's from now on (the run of `main` for `c1543931` is 47022545242). Docs: design `research/planning/499-part2e-design.md`, plan section "Slice 2, part 2e", checks `crew/reports/499-part2e-plan-check.md` and `499-part2e-check.md` | **Nobody saw the tab in the frame of claude.ai.** When the owner is back (about 07:00 UTC): a line "The page could not get the proof table (...)" in the tab means that the frame does not give the file to `fetch`. Then: put the HTML into the page itself at each upload (a new part, tell the lead). The scratch artifact of the trials is `a5fd9fc6-b8d2-44dc-b0c1-84b68fc3fb0c`: the owner can delete it |
| 3 | The worktree `wip-499`: branch `wip/499` holds `main` (`git merge -s ours`, tree kept), not pushed. Nothing is open on it | start part 3 there |
| 4 | **Part 3 (the plant run) is next**: design `research/planning/499-part3-design.md`, 16 gaps of its plan check in its section before the last (that section wins over the decisions), three pull requests 3a (patches, scripts, a first run on a desk), 3b (cells, `proof.json`, and `tab` gets the green lamp and the column "seen red at": last section), 3c (the workflow). The plant is `byte ^ 0x5A`. The whole job takes 80 to 120 minutes | section in `plans/499.md` (the form: the section of part 2e), an Opus plan check of the section, then code. `proof.json` keeps its shape: new keys only |
| 5 | **Parts 4 and 5**: `research/planning/499-parts4-5-design.md` (not checked). Part 4 shows the state of "you tried it" in the column "Real light" of `tab` | their sections first |
| 6 | Order after the stop, the 19 bugs, the delay report floor: rows 8 and 9 of the twelfth session below | after #499 |

| Decided in the fifteenth session | Where |
|---|---|
| The repository makes the HTML of the Proof tab (`tab`, a calculation with tables). The cockpit page only shows one file, `proof-tab.json`, with each picture as data | `plans/499.md`, S49 to S51 |
| The style of the tab is in the cockpit page, not in the file | S52 |
| Nothing is green in the tab before the plant run: a level with a test and a rule with a check are amber | S57 |
| The lead uploads after each run of `main`, green or red | S53, `docs/agents/lead.md` |

| Lesson | |
|---|---|
| `db_list` on the collection `content` of the cockpit returns each document whole (about 25k tokens). Use `db_get` for one document, or do not read it | |
| A trial on a scratch artifact answers the tool questions (`publish_files` in patch mode, stored hashes) in two calls. What the frame of claude.ai does with a page cannot be seen by an agent: say so in the plan and give the page a plain line for each failure | T1 to T4 of the design |
| `gh event listen` ends at once on this account: use `gh run watch <id> --exit-status` in the background | |
| A count test with equal counts for two kinds lets a swap of the kinds pass: the plants found it | "Seen red" of part 2e |
| Verify clears `test-results/` of the worktree (Playwright): a script kept there is gone. Keep plant runners in the scratchpad (`plants.py` there takes the worktree as its argument) | |
| While verify runs in the worktree of the branch, make the changes of the check in a second worktree (`git worktree add --detach <scratch> <sha>`), commit there, then `git merge --ff-only <sha>` in the branch worktree. Its full test suite fails on `vite`: it has no `node_modules` | |
| `git merge -s ours origin/main` is right when `git diff <tip of the merged part> origin/main` is empty: check that the tree hash did not change | |

## Older: hand-over of the fourteenth planner session, 3 Dec (state at 01:52 UTC)

The pane is `ad9c2a46`, named `planner`. The lead is the pane `lead` (`d0efced7`). Card `t246` (#499), stage doing: claim it again (`tuios task claim t246 -s bossy-crew`). The planner builds, commits and merges #499 (owner, mail 348). **The stop for the crew holds until #499 closes.** Owner rule: full functionality, no cut in scope. The owner is away until about 07:00 UTC. #519 is the architect's.

```mermaid
flowchart LR
  A["1a to 2c<br/>merged, page on the branch proof"] --> B["2d window pictures: #555<br/>in CI, auto-merge on"] --> C["2e Proof tab of the cockpit<br/>new, no design yet"] --> D["3 plant run<br/>design written"] --> E["4 tried.json<br/>floor only"] --> F["5 pstack skills<br/>research done"]
```

| # | State | Next |
|---|---|---|
| 1 | **Parts 2b and 2c are done.** `main` at `46efc9e0`. The branch `proof` has `README.md` and `proof.json` with the section "Pictures of the app tests" (17 of 29), written by run 47007650201. S28: a cockpit page cannot fetch `raw.githubusercontent.com` (the host of the cockpit blocks each fetch to another host): comment in #499, the lead knows (mails 392, 393) | nothing |
| 2 | **Part 2d is pull request #555, OPEN, auto-merge ON since 01:50 UTC.** Branch `wip/499` at `3547f047`, verify green, landed with `npm run land`. Its section in `plans/499.md`: "Slice 2, part 2d". Checks, each is in: two plan checks (`crew/reports/499-part2d-plan-check.md`, `-plan-check-2.md`), the code check (`499-part2d-check.md`) and its second pass for the wait (`499-part2d-check-2.md`). The run of `8e83272c` (47012381367) gave the 10 window pictures of 640 x 420, each on its test, and I looked at them: the desk, connected, or "connecting" for the test with no engine. `3547f047` differs from it only in `afterEach` (the stop of the engine has its own 120 s) and in plan text | (a) `gh pr view 555 --json state,mergedAt`. A red job: read it first; a macOS job "not acquired by Runner": `gh run rerun <id> --failed`. (b) After the merge: the run of `main` must push a page with "25 of 29 app tests have a picture, 1 has a text", three lines "none: " with a reason, and the folder `evidence/` with one file. Check: `git fetch origin proof && git show FETCH_HEAD:README.md | grep -n -A4 '^## Pictures'` and `git ls-tree -r --name-only FETCH_HEAD`. Fewer than 25: download the artifact of that run and count `find . -path '*attachments/screenshot-*.png'` (10 expected). (c) One comment line in #499, and mail the lead: `proof.json` has `rows[].evidence`, `pictures.tests[].evidence`, `pictures.tests[].why`, and `rows[].pictures` now holds window pictures too (`shell/<test>/attachments/screenshot-<hash>.png`) |
| 3 | **Part 2e is new: the Proof tab of the cockpit.** No part of #499 built it (the lead asked, mail 394; owner choice A: the proof table in a cockpit tab). Agreed with the lead (mails 395, 396): one data shape, `proof.json` of the branch as it is. The pictures and the texts go into the cockpit as files beside it, because a cockpit page loads no remote picture and fetches no other host. The lead's notes for the plan: `docs/agents/lead.md` says "never republish the cockpit page" (rows only); part 2e republishes it once to add the tab, the plan says so, and `lead.md` gets the new collection and the upload step (`proof.json`, pictures, evidence) in the same pull request | read `docs/agents/lead.md` (how the cockpit is made: collections, rows, how the lead publishes), then `research/planning/499-part2e-design.md` with state rows, an Opus plan check, the section in `plans/499.md`, code. The lead did not yet name the place of the cockpit source: ask again if `lead.md` does not say it. It comes before part 3: it shares no file with the repo code |
| 4 | **Part 3 (the plant run)**: as row 4 of the thirteenth session below (design `research/planning/499-part3-design.md`, 16 gaps of its plan check in its last section, three pull requests 3a, 3b, 3c) | section in `plans/499.md`, then code |
| 5 | **Parts 4 and 5**: as rows 5 and 6 of the thirteenth session below | their sections first |
| 6 | Docker Desktop runs on this machine: I started it (`open -g -a Docker`) for the Linux trials. Images `bossy-xvfb-trial` and `bossy-xvfb-node` (Xvfb, WebKitGTK, ImageMagick, xdotool; the second has Node 24). The trial files are in `<scratchpad of session 58dd621e>/xvfb-trial` (`win.py`, `drive.mjs`, the two Dockerfiles) | when #555 is merged and the page of `main` is right: quit Docker (`osascript -e 'quit app "Docker"'`). The owner did not ask for it to run |

Scratchpad of session 58dd621e: `/private/tmp/claude-501/-Users-abossard-Desktop-projects-bossylights/58dd621e-722b-49f1-815f-02de8397f271/scratchpad`.

| Decided in the fourteenth session | Where |
|---|---|
| The window is found by the process id (`xdotool search --onlyvisible --pid`) and captured by its id (`import -window <id>`). Not by its name, not by a cut of the display | `plans/499.md`, S40, S41; the container trial in "Expected answers" |
| On the Linux runner each shell test shows its window with the page of the run. No change of the shell | S38, S39 |
| A test that cannot have a picture says why with the annotation `no-picture`. The trace test attaches its trace file as `evidence`; the page script copies it to `evidence/` on the branch | S43, S45 |
| The capture waits for the window and for its first drawing. The picture, the end of the shell or the deadline of the test ends the wait. This replaces "no wait" of the first plan check | S48 |
| The choice "the texts of this run, or those of an older page" is the calculation `namesThisRun` | V1 |

| Lesson | |
|---|---|
| A design that says "the run of the pull request is the trial" costs 15 minutes for each round. A container trial (Docker, `ubuntu:24.04` or `node:24-bookworm`, `xvfb-run`) answered the tool questions in 2 minutes and found two faults of the design before any code | the trial files above |
| After each change of `e2e/*.ts`: `node scripts/check-timing.mjs`. A comparison with a time needs `// guard`, a sleep under a second needs `// poll`. I ran the fast checks before my last edit, and verify went red on it | |
| The branch has the commits of a part that `main` holds as one squash commit: a merge of `origin/main` then gives conflicts in each file that the next part changed. When `git diff <tip of the merged part> origin/main` is empty, take the branch side (`git checkout --ours -- <files>`) and check that the tree did not change | |
| "1 if the page drew" in a plan is a hole. Count what the owner asked for (a picture for each app-level row) against the first real run | S48 |
| Line numbers from a `sed -n` that went through a saved output file are not the line numbers of the source | the trace test is at line 57 |

## Older: hand-over of the thirteenth planner session, 3 Dec (state at 00:35 UTC)

The pane is `ad9c2a46`, named `planner`. The lead is the pane `lead` (`d0efced7`). Card `t246` (#499), stage doing: claim it again (`tuios task claim t246 -s bossy-crew`). The planner builds, commits and merges #499 (owner, mail 348). **The stop for the crew holds until #499 closes.** Owner rule: full functionality, no cut in scope. The owner is away until about 07:00 UTC. #519 is the architect's.

```mermaid
flowchart LR
  A["1a, 1b, 1c, 2a, 2b<br/>merged"] --> B["first run of main<br/>must push the branch proof"] --> C["2c pictures: #554<br/>in CI, auto-merge on"] --> D["2d window capture<br/>design written"] --> E["3 plant run<br/>design written"] --> F["4 tried.json<br/>floor only"] --> G["5 pstack skills<br/>research done"]
```

| # | State | Next |
|---|---|---|
| 1 | **Part 2b is merged** (#552, 00:30 UTC, `main` at `3b703dd5`). GitHub refused its `ci.yml` first (YAML cut the value of `PROOF_OF` at ` #`): corrected in `e4e28530`, follow-up issue #553. The run of the pull request showed rows J2, J3 and J5 of the plan (no branch yet, the commit by `github-actions[bot]` with 2 files, "No push: this is not a push to main"), and `jq` is on the runner. **The first run of `main` is 47003890008**: its job `proof-page` must push the branch `proof` (J6) | `gh run view 47003890008 --json status,conclusion,jobs`; `git ls-remote origin proof`; the page `https://github.com/abossard/bossylights/tree/proof`. Red: open "CI red on main: ...", correct it within the hour. Then the cockpit trial of S28 (can a cockpit page read `https://raw.githubusercontent.com/abossard/bossylights/proof/proof.json`), result into #499 and to the lead |
| 2 | **Part 2c is pull request #554** (`wip/499` at `7921fe13`, auto-merge on since 00:33 UTC, verify green, Opus check MERGE AFTER CHANGES with the 5 changes in, CI run started). Nothing is on the local branch above it. **Nothing pushes to `wip/499` while #554 is open** | `gh pr view 554 --json state,mergedAt`. Read the job `proof-page` of its run: the summary must have the section "Pictures of the app tests" with "17 of 29" (in CI the test of `shell.spec.ts:586` runs, so no line says "skipped"), and the artifact `proof-screenshots` must hold 20 PNG files and 2 `results.json` (`gh run download <run> -n proof-screenshots -D <scratch folder>`). After the merge: the run of `main` must push the page with the pictures section. Then tell the lead: `proof.json` has `pictures` and `rows[].pictures` |
| 3 | **Part 2d (a capture of the real app window): design `research/planning/499-part2d-design.md`.** The lead ordered it (mail 384): #499 closes only with it. The Opus plan check gave 9 gaps (`crew/reports/499-part2d-plan-check.md`): each is in the last section of the design file, and that section wins over the decisions above it | put the design with the gaps of the check into `plans/499.md` as a section, then code. The run of the pull request is the trial for "WebKitGTK draws into Xvfb": look at the pictures of the artifact before the merge (the design says how). The lead answered for `f-trace` (mail 388): its trace text is its evidence, the page shows the first lines and a link (decisions X1 to X5 of the design; the plan check did not see them). The lead agreed to the design "after its Opus plan check" |
| 4 | **Part 3 (the plant run): design `research/planning/499-part3-design.md`**, with the facts of an Explore agent (83 scenario tests; 17 compare DDP bytes, 46 USB bytes; 18 of 29 app runs compare DDP bytes; the two functions to plant). The Opus plan check gave 16 gaps (`crew/reports/499-part3-plan-check.md`, with the two patch texts): each is in the last section of the design file, and that section wins over the decisions above it. Three pull requests: 3a (patches, scripts, a first run on a desk), 3b (cells, `proof.json`), 3c (the workflow). The plant is `byte ^ 0x5A`, not `!byte`. The whole job takes 80 to 120 minutes (the engine slot runs the scenario tests one at a time) | section in `plans/499.md`, then code. `proof.json` keeps its shape: new keys only (told to the lead, mail 387) |
| 5 | **Part 4 (`tried.json`, the stale rule)**: decisions T1 to T10 in `research/planning/499-parts4-5-design.md` (not checked). It uses the body hash of part 3 (P9), so it comes after part 3. The rule for `tried.json` becomes a bullet of `AGENTS.md` "Rules" and needs a row in `docs/agents/rules.md` (S18). `AGENTS.md` has 535 of 580 words | its section first |
| 6 | **Part 5 (pstack skills)**: decisions K1 to K8 in `research/planning/499-parts4-5-design.md` (not checked), research `research/planning/499-part5-skills.md`, way A (the skills tool with the full 40 character sha, a hash check in `check-skills.mjs`, `.agents/LICENSE-pstack`, our own file for the rows where our rule wins). It shares no file with the other parts but `plans/499.md` and `AGENTS.md` | its section first. It can go at any time |
| 7 | Order after the stop, the 19 bugs, the delay report floor: rows 8 and 9 of the twelfth session below still hold | after #499 |

| Decided in the thirteenth session | Where |
|---|---|
| The page names the pictures of the last run that passed. A red run keeps the `pictures` of the page before it | `plans/499.md`, S32, U1 to U6 |
| A download of the artifact that fails does not turn `main` red (`PROOF_BROUGHT`) | S36, X5 |
| Window tests get a real capture on the Linux runner, in `kill`, with ImageMagick. No change of the shell | part 2d design, W1 to W9 |
| A plant is a patch file that inverts each channel byte. "Seen red" needs a green clean run in the same job. `seen-red.json` on the branch `proof` | part 3 design, P1 to P14 |

| Lesson | |
|---|---|
| After `land`, read the list of checks of the pull request: no check `test` after 2 minutes means that GitHub refused the workflow file. `gh run list --branch wip/499` shows a run with the name of the file and "failure" | #553 |
| A YAML value with ` #` needs quotes. Parse the workflow with `ruby -ryaml -e 'p YAML.load_file(ARGV[0])' file` and read each value. `actionlint` did not find it | |
| Commit before a plant by hand in the worktree. A `git checkout <file>` to take a plant back removes work that is not committed (the permission check stopped it once). Plant in the ignored folder `test-results` or in a copy | |
| A correction for a pull request that is open, while the next part is on the local branch: `git switch --detach <tip of the remote>`, correct, commit, `git push origin HEAD:refs/heads/wip/499`, `git switch wip/499`, `git merge <that commit>` | |
| Explore agents for facts and Opus checkers for plans run side by side in the wait for verify and CI. Their reports are long (about 10k tokens each): ask for a short final answer and read the report file only where needed | |

## Older: hand-over of the twelfth planner session, 2 Dec, 23:52 UTC (440k tokens of context: past the limit, the lead ordered the hand-over in mail 379)

The pane is `ad9c2a46`, named `planner`. The lead is the pane `lead` (`d0efced7`). Card `t246` (#499) is released at stage review: claim it again (`tuios task claim t246 -s bossy-crew`). The owner confirmed in the Inbox (mail 348, verified) that the planner commits and merges the code of #499. **The stop for the crew holds until #499 closes** (lead, mail 339), and the owner rule is "full functionality, no cut in scope" (lead, mail 357; the owner is away until about 07:00 UTC on 3 Dec). #499 has priority over each other job.

```mermaid
flowchart LR
  A["1a #518, 1b #528,<br/>1c #537: merged"] --> B["2a #542<br/>in CI, auto-merge on"] --> C["2b: built, checked,<br/>local only, verify runs"] --> D["2c screenshots<br/>section not written"] --> E["3 plant run"] --> F["4 tried.json"] --> G["5 pstack skills"]
```

| # | State | Next |
|---|---|---|
| 1 | **#499 part 2a is pull request #542** (`wip/499` at `7c6c1506` on the remote, auto-merge on since 23:33 UTC, verify green). Loops `watch.sh 542` and `rerun-macos.sh 542` may still run. **Nothing pushes to `wip/499` while #542 is open: a push changes the pull request** | `gh pr view 542 --json state,mergedAt`. When it is merged: tell the lead, the status line of `lanes.md` |
| 2 | **Part 2b is built and checked on the LOCAL branch only: `../wip-499` at `2fa8cc13`** (not on the remote; `main` `951c1ebb` is merged in). It holds: `tables`, `data`, `page` in `scripts/proof.mjs` (83 cases), the action `scripts/proof-page.mjs`, the job `proof-page` in `ci.yml` (it writes the page to its summary; the summary step of part 1b is removed), and the 13 answers of the lead in `ui/src/catalog/catalog.spec.ts` (28 lines; the loop at line 162 gives a row to each test; follow-up #544). Opus check: MERGE AFTER CHANGES, the 2 changes are in (`crew/reports/499-slice2b-check.md`). A verify of `2fa8cc13` started at 23:46 UTC in the background (about 15 minutes; log: `/private/tmp/claude-501/-Users-abossard-Desktop-projects-bossylights/e1f6bec1-0ce6-46b1-9922-916a9c032c39/scratchpad/verify-2b.log`; a green run writes `.git/bossylights-verified/<tree>.json` in the main checkout). Message: `crew/reports/499-slice2b-msg.txt`, complete but for the word `VERIFY-SHA` | first: `git -C ../wip-499 status` is clean and `git -C ../wip-499 log -1` is `2fa8cc13`; read the tail of the verify log. After #542 merged: `git merge origin/main` in `../wip-499`. Files of part 2b that conflict (`plans/499.md`, perhaps `scripts/print-proof.mjs`, `package.json`): `git checkout --ours <each file>`, `git add`, `git commit --no-edit`. Then `git diff --stat origin/main HEAD` must show only part 2b (8 files: `ci.yml`, `plans/499.md`, `print-proof.mjs`, `proof-page.mjs`, `proof.mjs`, `proof.test.mjs`, `catalog.spec.ts`). `git rev-parse HEAD^{tree}`: if a file `.git/bossylights-verified/<that tree>.json` exists, no new verify; else `nice -n 15 env CARGO_BUILD_JOBS=4 npm run verify -- <sha>` in `../wip-499` (15 minutes, never edit the worktree in that time). Push, put the sha into the message, `npm run land -- wip/499 .claude/decisions/crew/reports/499-slice2b-msg.txt` from the main checkout, comment on #499, attach the pull request to the card, mail the lead the line of the skill `land-ticket` |
| 3 | **After part 2b is merged: read the first run of `main`.** The job `proof-page` must push the branch `proof` (row J6 of the plan). `gh run list --branch main`, `gh run view <id> --log --job <proof-page>`; then `git ls-remote origin proof` and the page `https://github.com/abossard/bossylights/tree/proof`. If the job is red: open "CI red on main: ...", correct it in a new pull request within the hour. Not confirmed before that run: the word of `needs.test.result` when GitHub cancels only the macOS job, and that `jq` is on the runner | then the cockpit trial of decision S28: can a cockpit page read `https://raw.githubusercontent.com/abossard/bossylights/proof/proof.json` by itself; the result goes into #499 and to the lead |
| 4 | **Part 2c (screenshots): no section yet.** Facts from the plan check (`crew/reports/499-slice2-plan-check.md`, gaps 12 and 13): Playwright owns no page of the Tauri window; only tests with a `page` (Chromium on vite) can have a picture, about 18 of 28 app tests; the hidden web view does not draw. File names come from `attachments[].path` of a JSON results reporter, not from the list. Decision S23: the files are an artifact of the run, not on the branch | write the section first: the JSON reporter beside the default one for the two app configs (the floor names the risk: the exit code and the pass count must stay the same), `screenshot: "on"`, `proof.json` names the file of each app test that has one and says "no picture" with the reason for the others, `upload-artifact` in the Linux job. An Opus plan check, then code |
| 5 | **Part 3 (the plant run): the floor only** (`plans/499.md`, "Floor for slices 1 to 5": decisions 6 to 8, the row of slice 3, the risks). It needs the results reporter of part 2c ("which tests went red"). It turns cells green and fills "seen red at" | its section first |
| 6 | **Part 4 (`tried.json`, the stale rule)**: the floor, decisions 9 and 10. The rule for `tried.json` becomes a bullet of `AGENTS.md` "Rules", so it needs a row in `docs/agents/rules.md` (S18). `AGENTS.md` has 535 of 580 words | its section first |
| 7 | **Part 5 (pstack skills): the research is done**, `research/planning/499-part5-skills.md`: `npx -y skills@1.9.0 add michael-denyer/pstack-claude@c5c8417aea6bac28da9b9166f85d143f61d2b2ca --skill <4 names> -a universal claude-code -y` (only the full 40 characters pin; a short sha installs the head with no error), 7 files, a hash check with no network in `check-skills.mjs`, `.agents/LICENSE-pstack` copied by hand, pstack has no skill named `verify`, a pinned skill with a row in the `AGENTS.md` index fails the check | its section first. It shares no file with parts 2c to 4: it can go at any time |
| 8 | **Order after the stop: 19 bugs placed**, `lanes.md` top section (picture, tables, hot file owners). The lead agreed (mails 339, 353, 377). Areas: A the real-time core (#522, #524, #531, #540, #529, #535, then #393 part 2), B (#530, #550, #534, #551, #510 with #525, #404), C the first feature (#455, #507, #508, #509, #523), F the adapters (#539, #545, #546, #547, #548, #536, #549). #545 to #551 are the tickets that the planner made from #543 | plans of the real-time core tickets come to the planner when the stop ends |
| 9 | **The next planner job after #499: one floor `research/planning/delay-report-design.md`** for the 7 tickets that change the delay report or the word for a sent frame (#525, #529, #531 part 2, #534, #535, #539, #540): each part of the way of a press, which report holds it, how `Health` names a part that is left out or not known. The lead agreed (mail 366 gave #540 to it). Owner rule of 25 Nov: "The engine reports its delay accurately and names what it leaves out", and no fixed millisecond limit | after #499, or in a wait of #499 when the context allows it |
| 10 | #506 and #505 are merged and closed. Follow-up issues that this session opened: #532, #533, #544 | nothing |
| 11 | #519 (the VM design track) is not the planner's | nothing |

| Decided in the twelfth session | Where |
|---|---|
| The count compare is a suite of `npm test` (`test:proof`), not a CI step | `plans/499.md`, S8 |
| The catalog level: a count in the cell and no names; the first line of the table has three counts; the level comes from the path of the config; the check fails for a Playwright config in git that the table does not read | S10 to S15 |
| A check ends with `process.exitCode`: `process.exit` cut the output in a pipe | S16, follow-up #532 |
| The rules table: a person writes the rows, one for each bullet, letter for letter; a row names a check only when a planted break turned it red (40 plants, `docs/agents/rules-plants.md`) | S17 to S20 |
| The page: a job `proof-page` after `test` with `if: always()`; it pushes only on `main` and only when the page on the branch is of an ancestor; a red run writes a page that says so | S25 to S29 |
| The 13 row answers of the lead (comment on #499, 23:30 UTC) are in part 2b | `plans/499.md`, section "The answers to the 13 row questions" |

| Lesson | |
|---|---|
| Build the next part on the local branch while the pull request of the part before is in CI: commit, never push. `npm run verify` works on a local commit. After the squash merge, `git merge origin/main` conflicts in each file that the next part changed: take `--ours`, then compare with `git diff --stat origin/main HEAD` | |
| A verify of the next part can run before the part before is merged: when no other pull request merges between, the tree is the same and `land` needs no new verify. Part 2a saved 15 minutes so | |
| zsh does not split a variable with spaces: name each file in `git checkout --ours` | |
| The subagents (checker, research) see the mail hook of this pane: say in each brief that the mail is not for them | |
| One Opus plan check and one Opus check of the code for each part found real faults each time (15 gaps for slice 2; a false cell in the rules table; the page of a pull request that said `main`). Run both | |
| The lead reads the context size of this pane: hand over at 300k, do not wait for its mail | |

## Older: hand-over of the eleventh planner session, 2 Dec, 21:50 UTC (about 280k tokens of context: at the limit)

The pane is `ad9c2a46`, named `planner`. The lead is the pane `d0efced7`, named `lead` (mail it by name). Card `t246` (#499) is released at stage review: claim it again (`tuios task claim t246 -s bossy-crew`).

```mermaid
flowchart LR
  S0["#512 part 0<br/>merged 21:32, main 8424445"] --> A["#518 part 1a<br/>auto-merge on"]
  A --> B["part 1b: count compare,<br/>CI job summary"] --> C["part 1c: catalog"]
  A --> E["the owner stop ends:<br/>#455, #507, #510"]
```

| # | State | Next |
|---|---|---|
| 1 | **#512 merged at 21:32 UTC** (`main` at `8424445`, #484 closed). crew-watch ran with the correction, then the lead stopped it: one mail for each old unread mail of `ux-review-2` (#516). Its mails 304 to 323 need no answer | nothing |
| 2 | **#499 part 1a is pull request #518** (`wip/499` at `4415b8d0`, tree `2bd9d83`, auto-merge on since about 21:48 UTC). verify green two times (7 suites, 15 min each). Opus plan check (6 gaps, all in) and Opus check of the code (MERGE AFTER CHANGES, the one case is in; 12 plants red): `crew/reports/499-slice1-plan-check.md`, `499-slice1a-check.md`. Message: `crew/reports/499-slice1a-msg.txt`. Comment on #499, mail 325 to the lead. Loop: `rerun-macos.sh 518` runs (it can outlive the session) | watch #518 (`bash research/planning/watch.sh 518`). When it merges: the status line of `lanes.md`, tell the lead; then in `../wip-499`: `git merge origin/main` (**`plans/499.md` conflicts as add/add: `git checkout --ours plans/499.md`**, the branch version is the full one), then part 1b. **The mutants job `package (engine-server)` runs for #518** (the 21 scenario files changed by a comment line): it can take more than an hour (#418: 76 minutes), and nothing pushes to `wip/499` while it runs. A red CI job: read it first; the check `check-proof.mjs` needs `npx playwright test --list` to work on the runner (it ran only on this Mac) |
| 3 | Part 1b (plan: files table of the section): `scripts/check-proof-count.mjs` with rows C1 to C3, the command `cargo test --workspace --test scenarios -- --list`, one CI step after `npm test`: the compare, then `npm run proof` into `$GITHUB_STEP_SUMMARY`. Part 1c: the catalog suite at its own level "Controls (catalog)"; write its section first (119 calls, 284 runs; a tag for each call) | after 1a merged |
| 4 | **First feature (#503 to #511):** floors `507-design.md` and `510-design.md` are written; `lanes.md` has the section "#503 to #511" at the top; `first-feature.md` has the state table. The lead agreed to the order after the stop (mail 295). #514 is the follow-up for two adapters. **Open: the lead opens an issue "the window says why a DMX USB Pro output cannot open" (mail 297); put its number into `507-design.md` (Q2 and the fact row that names #265: #265 is closed and is another thing)** | the lead's mail with the number. #507, #508, #509, #510, #511 are given to nobody: they start when the stop ends (after #499 slice 1, the lead says when) |
| 5 | #505 (`dev-codex-2`): plan at `98a3ffcb` with my 4 gaps (mail 285) and 11 of its Opus plan check. Part 1 (`hardware:adapter`, `hardware:dmx-out`) is in verify. Its scenario file is `hardware_checks.rs`, with `// proves: f-usbdmx` | its approval mail: read the rows of the 4 gaps in `plans/505.md`, compare the diff with the plan, read the land message for STE, approve. `package.json` is shared with #499 and #506: the second merges `main` first |
| 6 | #506 (`dev-codex-3`): built at `39389b6b`, choice B of the lead (read only, no Mixer bytes). Its test gets `@f-trace` and the new row `f-trace` in `requirements.md`, section "See it" (mail 293) | its approval mail: the same steps |
| 7 | #504: the run is done, closes with no merge (mail 289) | nothing |
| 8 | The lead collects the planner notes into one notes pull request after #499 slice 1 (mail 295) | nothing |
| 9 | **New, lead mail 327 (owner order, relayed by the lead): design track #519, the engine core as a live-reprogrammable VM of functional blocks.** The author is a Fable session. Docs only until Phase 3, branch `wip/519`, files under `docs/design/vm/`, beside #499, after #499 part 1a merged. When a phase is ready: mail the lead "519 phase N ready at <sha>"; the lead runs two breakers and posts each round on #519. **Not started: the eleventh session was at its context limit and said so (mail 328). The lead proposes a dedicated Fable pane to the owner, or the fresh planner takes it** | read the body of #519 first (phases 0 to 4, raw material, evidence, review loop); ask the lead who the author is before any work |

| Decided in the eleventh session | Where |
|---|---|
| Part 1a holds both levels (app and engine): each part costs a full verify run | `plans/499.md`, section "Slice 1" |
| No JSON reporter in slice 1: CI writes the table only after a green `npm test` (S2) | the same |
| The name of an app test is its title; a title holds no value of the run (S7) | the same |
| `print-proof.mjs`, not `write-proof.mjs`: as `print-scorecard.mjs` | the same, S6 |
| #507: no new machine, the show names its adapter as the API does (`Adapter(n)`); a file with no key `outputs` is broken | `507-design.md` |
| #510: the frame number is the wake number; the engine writes no file, it sends an API message and the client of #506 writes the log; off at the start | `510-design.md` |

| Lesson | |
|---|---|
| The main checkout is behind `origin/main`: read product code and the skills in `../wip-499` | |
| Two green pull requests can make `main` red (`strict` is false): a new end-to-end test names its row in its own pull request, before the check of #499 is on `main` | |
| `git checkout <file>` in the worktree removes uncommitted work: commit before a plant, or plant in a copy | |
| A verify run takes about 15 minutes on this machine and a background Bash command holds that long. A `kill` or `pkill` of it is refused for this pane: never start a verify that you may want to stop | |

## Older: hand-over of the tenth planner session, 2 Dec, 20:59 UTC (294k tokens of context: at the limit)

Order of work for the eleventh session: row 1 (loops), row 2 (mail), the merge of #512, the plans and shas of #504, #505, #506 (row 5d; plans of #504 and #506 are approved, mails 266 and 269; the plan of #505 has not come), then slice 1 of #499 (`499-slice1-notes.md`, `499-row-names.md`, the draft in `bakeoff/499-slice1-draft/`). Rows 3 and 4 are done or older. The pane is `ad9c2a46`, named `planner`; the lead is `d0171f9a`.

| Loops of the tenth session (they can outlive it) | Started |
|---|---|
| **Slice 0 of #499 is pull request #512 at `8a9b1de`, auto-merge on, since 20:58 UTC** (verify green at 20:57, the third run). Comment on #499, mail 270 to the lead. When it merges: #484 closes, `lanes.md`, tell the lead (it starts crew-watch again), then in `../wip-499`: `git merge origin/main` and slice 1 | `rerun-macos.sh 512`, `watch.sh 512` from 20:58 UTC |
| Card `t246` (#499) | released at the hand-over: claim it again (`tuios task claim t246 -s bossy-crew`, stage doing) |
| Context of each pane | `tuios list-agents -s bossy-crew --json \| jq -c '(.agents // .)[] \| {name, ctx: .context}'`: the planner sees its own tokens there. The lead was at 362k at 20:58 UTC: it hands over soon, its new pane id comes by mail |
| Slice 1 of #499, the very next build step | in `../wip-499` after #512 merged: `git merge origin/main`; write the section "Slice 1" into `plans/499.md` from `499-slice1-notes.md` (owner words, files, order 1a, 1b, 1c) and `499-row-names.md` (5 new rows, the catalog is in by the owner's word); commit; an Opus `checker` reads it (name the full path `.claude/decisions/crew/reports/` in its prompt); then part 1a red first: copy `bakeoff/499-slice1-draft/proof.test.mjs`, see it red, then `proof.mjs`, then `check-proof.mjs` in `test:checks`, `npm run proof`, the Playwright tags |

| Decided in the tenth session | Where |
|---|---|
| Slice 0 of #499: a report is never a request (the watch's own pane, `crew-watch:` at the start, `auto-merge on`, `<sender>: hand-over`); `verify=green` stays an ask word | `plans/499.md` on `wip/499`, mail 233 |
| The branch `proof` gets normal commits, both jobs in one `concurrency` group, no force-push | `plans/499.md`, decision 11 |
| An artifact page cannot fetch from GitHub: `proof.json` is a file of the cockpit artifact, the lead publishes it after each merge | mails 241, 244 |
| #395 part 3: approval at `4671c20` | mail 246 |
| The first feature is M1 (a show file, a pad in the window, a real light), not "patch in the window" | `first-feature.md`, mail 255 |

| Lesson | |
|---|---|
| `crew/` in a path means `.claude/decisions/crew/` of the main checkout. A checker made a new `crew/` folder in the main checkout: name the full path in its prompt |
| Each slice of #499 needs a full verify run (`scripts/` reaches everything), and each merge into `main` makes the record useless: verify only when no other pull request is about to merge, or accept a second run |
| The mail ring holds about 20 mails. Older text is in the session logs: `~/.claude/projects/-Users-abossard-Desktop-projects-bossylights/*.jsonl` |

## Rows of the tenth session (first written 2 Dec, 19:56 UTC, by the ninth)

This section is the truth. The fresh planner keeps it current and replaces it at its own hand-over. The section below it holds the details of each row.

```mermaid
flowchart LR
  M["main b6aab04<br/>#502 merged 20:45"] --> P["no pull request open<br/>each landing in flight is merged"]
  M --> A["#395 is closed<br/>lane A is free"]
  M --> N["#499 proof table<br/>the planner builds it<br/>worktree ../wip-499"]
```

| First | How |
|---|---|
| 1. Loops | `pgrep -fl 'rerun-macos|watch.sh'`. The ninth session runs `rerun-macos.sh` for 496, 497, 498 (one each, 45 min from 19:12, 19:18, 19:28 UTC) and `watch.sh 496 497 498` (from 19:54 UTC). They can outlive the session. A `kill` by PID was refused for this pane: start your own, two loops side by side do no harm |
| 2. Mail | `tuios read-agent-messages -s "$TUIOS_SESSION" -w "$TUIOS_PANE_ID" --unread`. The pane is `ad9c2a46`, named `planner`. crew-watch is stopped until #484 is fixed |
| 3. Each "merged" | `lanes.md` (status line) and this section. **"#496 merged": mail `dev-codex` (`0a6d752e`): merge `main`, verify, mail the sha.** Then compare each changed line with `0e7750c` (three dots on both sides), `shared_channel.rs` has no `Duration::from_secs`, #483 has the comment of `crew/reports/483-comment.md`. Message `crew/reports/395-land.txt` is edited and ok |
| 4. Owner rule since 19:15 UTC | no new work, no new plan, no new slice (rows 0h, 0n below). Only the landings in flight and #499. After #499 lands the stop ends and the grey rows are the work order |
| 5. **#499 is the planner's own ticket** | Floor: `research/planning/499-design.md` (13 decisions, 6 slices, the tables to write first). Steps: (a) look for the owner's answer: `tuios ask-human --request-id d70c66bdc5f9893c`, a "no, plan only" stops the build and the plan goes to a builder; (b) `git worktree add -b wip/499 ../wip-499 origin/main`, copy the floor to `plans/499.md`; (c) an Opus `checker` reads the plan; (d) claim the card (`tuios task ls --project . --json`, title starts "#499 "); (e) slice 0 is #484, facts for it are in the floor and in the report quoted below; (f) each slice: red first, checker, `npm run verify -- <sha>` from the worktree's own clean state, `npm run land` from another checkout. Read `.agents/skills/start-ticket`, `ticket-plan`, `build-and-test`, `verify-branch`, `land-ticket` first: they are the builder steps since #494. One point differs from the issue text: "seen red at" is the sha of the last plant run, not the first red commit (decision 7): tell the lead in the first mail. Comment on #499 when `plans/499.md` is pushed (public text: STE) |
| 5b. **#499, state at 20:18 UTC (tenth session)** | Card `t246` held (stage verify). `../wip-499` on `wip/499` at `4fb6233` (pushed, `main` `fba77b2` is in it; `f5e30a0` is the same change before that merge): the plan `plans/499.md` (slice 0 in full, the floor for slices 1 to 5 with the answers to the 10 gaps of the plan check `crew/reports/499-plan-check.md`) and slice 0 (#484) built. Slice 0: Opus checker MERGE AFTER CHANGES at `8d65982` (`crew/reports/499-slice0-check.md`), its 2 rows and 1 plan line are in `f5e30a0`, both rows seen red under a plant. `npm run verify -- 4fb62333` runs from 20:28 UTC (the runs at `8d65982` and `f5e30a0` were stopped, each time the sha moved) (a full run: `scripts/` reaches everything; log in the scratchpad of the tenth session, `verify0.txt`; the record: row 0c). **Next: verify green, then from the main checkout `npm run land -- wip/499 .claude/decisions/crew/reports/499-slice0-msg.txt`** (`crew/` in every path of this file is `.claude/decisions/crew/` of the main checkout; the message is written, STE, title ends `(closes #484)`), a comment line on #499, mail the lead with the line of `land-ticket` (and: crew-watch can start again after the merge, start line in the comment on #473). If `main` moved: merge it, verify again. Then slice 1: `research/planning/499-slice1-notes.md` (facts, proposed files, first guess of each row name, the order 1a and 1b); write its section into `plans/499.md` before code, an Opus checker reads it. **Lead, mail 240 (20:16 UTC): the owner wants the proof table in a Claude artifact too.** Slice 2 writes `proof.json` with both tables to the branch `proof`, in a shape the cockpit can show; the lead copies it into a cockpit tab after each merge into `main`. Try whether an artifact page can fetch the raw `proof.json` from GitHub (read the artifact guide first; a page may not reach other hosts). The comment is on #499 |
| 5c. Lane A at 20:23 UTC | **Approval given for #395 part 3 at `4671c20` (mail 246).** Checked: each changed line equals `0e7750c` (12 files, +879 -111), only the two "hang:" texts in `shared_channel.rs` differ, no `Duration::from_secs`, the verify record of tree `e2ec938` is there, the comment on #483 equals the file, the message is ok. `dev-codex` (`0a6d752e`) lands and mails the pull request number: then start `rerun-macos.sh <n>` and `watch.sh <n>`. When it merges: #395 is closed, `lanes.md`; `wip/499` then needs a merge of `main` and a new verify before a `land` |
| 5d. **Owner order, lead mail 249 (20:25 UTC): the first feature that works end to end** | "How long until we have a minimal working feature end to end? Please ask the planner to start organizing the tasks ... Happy to also connect e.g. 1 light and a MIDI device." The lead's guess: patch 1 fixture, a pad in the app and on the APC (#386) sets a look, the light changes, the row is green on all three levels. Wanted, by mail, short: (1) the smallest feature, (2) what exists and what is missing as tickets in order with honest times, (3) which light and which USB adapter the owner connects, and when. Organize only, no code before #499 lands. **Lead mail 254 (20:28 UTC), owner: "Make as much real world tests ready as you can. And have a full verification suite, so when I connect you can trace what's going on. And a verification cockpit where I can confirm what works and where you guide me through tests."** The lead opened #503 (child of #499): real-world tests ready before the owner connects, a trace of frames and MIDI, a guided cockpit artifact (the lead builds the page, once the tests exist). Fold #503 into the answer to mail 249: order, tickets, times. Owner additions (mails 251, 252): "It should not matter which light I connect, we can test DMX output first", corrected to "Not before, in parallel": any light must work (fixtures are data), and the DMX output test on the real USB adapter runs in parallel with the other steps, not as a gate. **Answered at 20:30 UTC: `research/planning/first-feature.md` and mail 255.** M1: the owner opens a show file, presses a pad in the window, the real light changes; a command writes that show for the light he names. Tickets proposed, none opened: R1 (real-world commands, #503 part 1), T1 (the show file holds its outputs), T2 (test: pad press to DMX USB Pro bytes), T3 (a command writes the first show), R2 (trace), T6a and T6b (MIDI in), T7 to T9 (the three screens, M3). The adapter must be an ENTTEC DMX USB Pro. **Lead mail 256 (20:33 UTC): the owner confirms the adapter is an ENTTEC DMX USB Pro. The owner wants the plan read by Copilot with Gemini before any ticket: it runs, the lead sends its findings. Do not open the M1 tickets yet.** Owner also, on #503: "during the test, a protocol you run me through, fully guided with details and visual". **Done at 20:49 UTC:** `first-feature.md` is revision 2 with the reader's findings (mail 258); the owner said yes (lead mail 260: #504 to #506 start now beside #499, scripts only; the trace is one log file for each session, no live view; the 5-pin to 3-pin cable is there). **Tickets open:** #504 T0 pre-check (`dev-ux`), #505 R1 check commands (`dev-codex-2`), #506 R2a trace log file (a fresh pane in lane C): each `ready-for-agent`, the lead starts the builders (mail 261), **each plan comes to the planner before code**. Later, each says "starts when the owner stop ends": #507 T1 (the show file holds its outputs), #508 T3 (a command writes the first show), #509 T2 (test: pad press to DMX USB Pro bytes), #510 R2b (trace in the engine), #511 T6a (MIDI spec; it opens the build ticket). Not done: the rows of #504 to #511 in the table of `lanes.md` (#507 shares `show-file` and `engine-server` with #455; #505 and #506 share `package.json` with #499). |
| 6. Facts for #484 (slice 0) | `scripts/agents/crew-watch.mjs`: `isRequest` at `:8-9, :36-37`, the filter of `reviewRequests` at `:60` never looks at the sender, `tick` removes self only from `agents` (`:89`). `ASKS = /\b(verify|review|verdict)\b|\bplan #\d+/i`; `NOT_ASKS` removes `verify green|passed|running` only with a space, so `verify=green` and `verify all 7 suites pass` stay asks. Tests: `requestCases` (35 rows, `crew-watch.test.mjs:198`), `reportCases` (10 rows, `:259`). The issue's cause line is half wrong: "request" is no ask word, the quoted first mail carries the ask. Start line of the watch: comment on #473 |
| 7. Lesson of this session | a branch behind `main` cannot `land`: the squash is another tree than the verified one. It needs a merge of `main` and a new verify, also when no file is shared (#433) |

## Older: running notes of the ninth session, 2 Dec, 19:05 to 19:56 UTC (rows 0 to 0n are still true)

This section is the truth. Everything below it is older and kept as history. The fresh planner keeps this section current and replaces it at its own hand-over.

```mermaid
flowchart LR
  M["main 0edaef9<br/>API 16, show file 10<br/>no pull request open"] --> A["lane A: #395 part 3<br/>0e7750c read, no objection<br/>merges main after #415"]
  M --> B["lane B: #415 part 2 slice 1<br/>GO at 9257760<br/>when verify is green, lands before A"]
  M --> C["lane C: #454<br/>GO at f97e661, two conditions<br/>waits for ux-review-2"]
  M --> D["lane D: #433<br/>GO at b563bbb<br/>waits for ux-review-2"]
  M --> E["lane E: #472 slice 2<br/>pull request #494 open<br/>slice 3 plan ok"]
```

| First for the fresh planner | How |
|---|---|
| 0. Loops | `pgrep -fl 'rerun-macos|watch.sh'`. The ninth session could not stop the loops of the eighth (a `kill` by PID was refused by the permission check): they end by themselves at about 19:50 UTC. The ninth session runs its own two for #494 as background tasks (started 19:05 UTC, 45 min). A fresh session starts its own: `bash research/planning/rerun-macos.sh <numbers>`, `bash research/planning/watch.sh <numbers>`. Two rerun loops side by side do no harm: a run that already runs again is refused |
| 0b. Order of lanes A and B, decided 19:10 UTC (mails 164, 165, 166) | `wip/395` and `wip/415` conflict in `crates/engine-server/tests/scenarios/wire/shared_channel.rs` (`fn until`: #395 changes its parameters, #415 its limits). **#415 part 2 slice 1 lands first**: its verify runs on its final sha `9257760`; the verify of lane A ran on `8cc6536`, not on `0e7750c`, so lane A needs one more run in each order. Lane A merges `main` after the merge of #415: its parameters and compare, `HANG_GUARD` and the "hang:" texts of `main`, no `Duration::from_secs` limit left in the file. Then compare each changed line with `0e7750c`. Meanwhile lane A starts the plan of #393 part 2. Every other pair of the 5 branches and `main` is clean (`git merge-tree`, 19:09 UTC) |
| 0c. Verify records | `d=$(git rev-parse --git-common-dir)/bossylights-verified; ls $d/$(git rev-parse origin/wip/N^{tree}).json`: the file is there when verify was green for that tree. `pgrep -fl verify-run` names the sha of each run. At 19:09 UTC: records for `b563bbb` (#433) and `8d1567a` (#472); runs for `8cc6536`, `f97e661`, `9257760` |
| 0e. Open pull requests at 19:12 UTC | **#494** (#472 slice 2, `8d1567a`) and **#496** (#415 part 2 slice 1, `9257760`, verify green, mail 170), both with auto-merge. The ninth session runs `rerun-macos.sh` and `watch.sh` for each. At "#496 merged": mail lane A (it then merges `main`) and lane C |
| 0f. Queue of lane D corrected (mails 174, 175, 178) | after #433: **#434**, #436, #437, #438, #440, #441. **#442 goes after #455** (lane C): its row E1 builds on the window state "other version", which #455 removes. #442 is `needs-triage`; its floor is `442-design.md` (the ninth session writes it; if the file is not there, write it). `dev-ux` starts #434 only when #433 has landed or the lead tells it |
| 0g. Lane C handed over at 19:14 UTC (mail 181) | `dev-codex-3` is at its context limit: comment 7355812953 on #454, card t223 released. `wip/454` at `f97e661`, verify green (tree `55f1e1f`). A fresh pane lands it: message `crew/reports/454-land-msg.txt`, the word `THIRD_VERDICT` in it is still to replace. Then #455 |
| **0h. Owner rule, 19:15 UTC (lead, mail 182): no new work** | Finish only what is built (in CI or ready to land). No new ticket, slice or plan. The planner goes on with the landings in flight only: #494, #496, #395 part 3 (after #496), #454, #433. Stopped: the floor of #442 (notes in the next row, no file), the plan of #393 part 2 in lane A (mail 192 takes back that line of mail 165), #472 slice 3 (move table reviewed, no text moved; the lead agrees that it stops, mail 194). After the last landing: at rest |
| 0i. Notes for #442, kept (not a plan) | Facts on `main`: the shell tells the page only the engine address (`window_script`, `shell/src/main.rs:315`); no Tauri command or event exists; `Engine::NotOurs` goes to stderr only; `watch` asks each second and only on this machine (`:396`). The real app prints the state name in `<p data-testid="status">` (`ui/src/main.tsx:23`). On `wip/433` the banner `top.trouble` is in the catalog only; the real app keeps a reason line under each control (`PlaybackControls.tsx:119, 188`). After #455 the window asks nothing, so rows E1 and E2 are one case, "something else holds the port". Options seen: A a flag in the init script (it can lie after the holder goes); B the page asks the shell through a function of the init script, as `__BOSSYLIGHTS_PICK_SHOW__` does (one judge, `found`; desktop only; recommended); C the page asks with `fetch` and `no-cors` (a second judge beside `found`, and #455 just took the ask away); D no change. In a browser tab the words "starts by itself" are false: no shell is there. The line "Keep `other version`" of the issue falls with #455. The text must name the port of the address, not a fixed 7744 |
| **0j. The owner: "Yes fable is enough" for #433 and #454 (lead, mail 197, 19:17 UTC)** | Both land with no `ux-review-2` verdict. **#454 is pull request #497 at `f97e661`** (the checked sha, auto-merge on, mail 200; `dev-codex-3` is at rest, so the planner's loop runs a cancelled macOS job again). It is open beside #496 and both change `crates/engine-server/tests/show.rs`: accepted, because the merged tree was read (`git merge-tree`): other hunks, each import still used, #454 adds no time limit and removes no line with `Duration`, `Instant`, `taken` or a guard. #433: `dev-ux` (`3a16c80a`) is on `needs_input` with a question to the person about the landing; never type into it, the lead knows |
| 0k. #433 moved to `d920440` (19:24 UTC, mails 206, 207) | `land` refused `b563bbb`: the squash onto `main` is another tree than the verified one. `dev-ux` merged `main` (parents `b563bbb` and `0edaef9`, no conflict). Compared: every changed line against `main` equals `b563bbb` (34 files, +619 -177, same hash of the sorted lines). **GO at `d920440` when its verify is green (mail 208).** Lesson: a branch behind `main` needs a merge of `main` and a new verify before `land`, also when no file is shared |
| **0l. Four pull requests open at 19:28 UTC** | #494 (#472 slice 2, `8d1567a`), #496 (#415 part 2 slice 1, `9257760`), #497 (#454, `f97e661`), #498 (#433, `d920440`, mail 209). All with auto-merge, all at their checked sha. The macOS job of #494 was cancelled once (no runner); the loop runs it again when its run has ended. One `rerun-macos.sh` runs for each number, `watch.sh 494 496` for mail and merges. At each "merged": `lanes.md`. At "#496 merged": mail lane A |
| 0m. Owner question on pstack (lead, mail 218; answer mail 219, 19:41 UTC) | Brainstorm: `.claude/decisions/crew/pstack-brainstorm.md`. The planner read 12 skill bodies of `michael-denyer/pstack-claude` (copies in the scratchpad of the ninth session, folder `pstack/`). View sent: option B but smaller; the proof table first, as CI code (rows from one capability list, three levels: engine, real app, real light; green needs bytes against an outside answer; a column "seen red at"; "you tried it" goes stale when the expected bytes change); pin only `correct`, `principle-prove-it-works`, `principle-build-the-lever`, `principle-encode-lessons-in-structure`; not `create-verification-skill` (its proof is an agent session, and it writes a skill named `verify`); TLA+ as one trial on the output switch. No work started: the rule of row 0h holds |
| **0n. The planner owns #499 (lead, mails 223, 225; 19:47 UTC)** | #499: the proof table written by CI, the pstack skills in this repo unchanged, crew tooling with #484. The lead brings the owner's words: "Open it as ticket for the planner since its a string fable model! ... build this table" and "Once olanner implemented it, pick uo work and maintan the lever". For this ticket only it replaces "no product code, no commits" of the brief: own worktree (`git worktree add -b wip/499 ../wip-499 origin/main`), plan first, then build and land as a builder (checker, verify, land). After #499 lands the stop of row 0h ends and the grey rows are the work order. The ninth session asked the owner one yes or no in the Inbox (`tuios ask-human --request-id d70c66bdc5f9893c`; the answer comes as mail from human); the owner is remote and has not answered. Decided (mail 226): build on the two quotes and the issue text, look at the Inbox once more before the land step. crew-watch is stopped until #484 is fixed. No card for #499 at 19:47 UTC: claim it when board-watch adds it (`tuios task ls --project . --json`) |
| 0d. `ux-review-2` blocked two landings until 19:17 UTC | #433 and #454 wait only for it. Asked of the lead (mail 168): one owner question, A (recommended) the Fable verdict is enough for these two, B the owner approves the Copilot pane |
| 1. Mail | `tuios read-agent-messages -s "$TUIOS_SESSION" -w "$TUIOS_PANE_ID" --unread`. A hook names new mail after each tool call. A background loop on `.unread` of the pane named `planner` (45 min) is the fallback. Mail to an old pane id is lost: tell the lead your new id |
| 2. Open pull requests | **#494 (#472 slice 2, `8d1567a`, auto-merge on) since 19:04 UTC**; the eighth session runs `rerun-macos.sh 494` and `watch.sh 494` from its scratchpad (started 19:05 UTC, 45 min each). `dev-tools` handed over: its next session mails "merged". Before it, none was open at 18:40 UTC. All four merged: #485 `5e240fb` (18:31, #396 closed), #487 `fb45d4f` (#469 closed), #488 `578b291` (#472 slice 1), #486 `0edaef9` (#395 part 2), the last three at 18:39 UTC. `lanes.md` is true for `0edaef9`; trial merges of `wip/395`, `472`, `454`, `415`, `433` are clean. Both loops are stopped. At the next pull request: `bash <scratchpad>/rerun-macos.sh <numbers>` and `watch.sh <numbers>` in the background (copies in `research/planning/rerun-macos.sh`; `watch.sh` ends on mail, a merge or a first check). #421 is Dependabot, not ours. The Actions outage (since 16:50 UTC) made events late, none was lost. `docs/agents/ste.md` is now `.agents/skills/public-text/SKILL.md` |
| 3. Each "merged" mail | `lanes.md` (header line, status line, lane row) and this section |
| 4. One pane waits for a person | `ux-review-2` (`4963a467`) is on `needs_input` since about 17:24 UTC. Never type into it. The lead answers mail again (mails 106, 129, 138 are read). #433 and #454 cannot land without `ux-review-2` |
| 4b2. #395 part 3, decided 18:29 UTC (mails 117, 118) | **The guard in `take()` stays, as the rule: a colour on a light with a dimmer of its own stays whole.** "Part 3 removes the guard" is taken back: GLP JDC1 has 3 dimmers in no cell and no cell dimmer, so the rule of part 3 does not reach it; without the guard it gives 25%. W11 stays as on `main`, red first is W7. W14, the writer side: option A, an allow list of roles in no cell (else the writer of today, about 27 of 53 modes, an exact list); Red, Green, Blue, White in no cell only when no cell has an emitter of its own. W12: Robe Spiider (16-bit), no reversed shared dimmer on the shelf. Plan at `19ab054` (local). The message names #483 and says if #395 closes |
| 4b3. #395 part 3 built, read in advance (18:44 UTC, mail 140) | `wip/395` at `4334cd8`, pushed, no pull request. `dev-codex` handed over (comment 7355027066 on #395) and runs fresh in the same pane. No objection to the rule and the code: `rests_open` in `rig/src/channels.rs`, `Carry::RestsOpen`, the table in `channel-model.md`. Oracle lists: `KEEP_TODAY` 24, `FROM_CELLS` 5, `LIT_AT_REST` 5 (as on `main`, new issue #491). 11 files, product code only in `crates/rig`, clean with `wip/472`, `454`, `415`, `433`. 5 points before the go: a row for a 16-bit shared dimmer that rests open (code no test runs); the 3 modes that change beyond the 24 solved (the compare says 27); W9, W7b, the end-to-end row over DDP, `npm test`, verify; #395 closes when #483 has a comment with both lists, and the message names #483, #491 and the new rest of 255; Opus checker with 5 plants. Next: sha, verdict, message path |
| 4b4. `ux-review-2` (18:43 UTC, lead mail 139) | a Copilot pane in manual approval: only the owner can unblock it, the lead asked again. #433 fix round 1 is `d5cff03` on `wip/433` and waits for it. No other UI reviewer without the owner. **`d5cff03` read in advance (mail 141): no objection.** Delta from `d959cbb`: 5 files (catalog, one rule in `kit.css`), e2e 0 lines, each of the 6 findings has a test; Blackout at 1,024 px is not read by a test, that is #481: asked for one line in the message. Open: the narrow second look of the same Fable checker, verify, `ux-review-2` |
| 4c. #454 (18:16 UTC) | `dev-codex-3` found the floor wrong: no test opens the block of `show-file-format.md`. `454-design.md` corrected. Asked (mail 103): the top-level keys of a written file against the 5 keys of the key table, in text order; a follow-up issue for the example show: it is #489. Rust part: Opus checker MERGE AFTER CHANGES at `d9d8332`, fixed at `e4b64f2` (mail 110); the keys row is in. The window part waits for #487 |
| 4e. New floor (18:25 UTC) | `393-part2-design.md`: #393 part 2, crate `effects` only (dark), one landing, no shared file. A cell is 1 to 8 emitters with one rule per emitter. Two choices, the planner let the builder start with A (amber, UV, lime beside R, G, B are not driven; a cell with no R, G, B and no C, M, Y is a level cell). The lead has both (mail 106) and decides if they go to the Decisions page. Mail the path to the pane that starts #393 part 2 |
| 4f. #472 slice 2, read in advance at `8d1567a` (18:41 UTC) | 20 files: 5 new skills (`start-ticket`, `ticket-plan`, `build-and-test`, `verify-branch`, `land-ticket`), `AGENTS.md` 759 to 639 words (limit 580 without the index), `orchestration.md` -51 lines. Each rule that leaves `AGENTS.md` was found in a skill (the two command traps, the end-to-end rule, one engine, #102, the Workflow table, `main` red). "Never push or force-push `main`" stays always on. One point: the words "Same day" of the Land row are in no skill. Clean with `wip/395`, `454`, `415`, `433`. At the approval ask: the trial table (10 of 10), the Opus verdict, the message in STE, the sha against `8d1567a` |
| 5. Mail watch | `bash <scratchpad>/watch.sh` with no number waits for mail to the pane named `planner` (45 min). Write clock times from `date -u +%H:%M`, never from memory: this session wrote three wrong times |

| Lane | Newer than the table below: state at 19:10 UTC | Next for the planner |
|---|---|---|
| A | `0e7750c` read: no objection, the 5 points of mail 140 are in, the checker says LAND in round 2 (`crew/reports/395-part3-check.md`). Message `crew/reports/395-land.txt`, 3 edits asked: "cell dimmers" for "head dimmers", the title ends `(closes #395)` only, an Approval line with the word MERGE. `crew/reports/483-comment.md` is not posted yet (mail 165) | "#415 merged" to lane A. Then its sha with `main` merged: each changed line against `0e7750c`, `shared_channel.rs` has no `Duration::from_secs`, #483 has its comment, verify green. Then the plan of #393 part 2 |
| B | **GO at `9257760` when verify is green (mail 164).** Fix round 1 (`11c94cf` to `890834a`) read line by line: texts, line breaks, 2 equal rewrites. Tests only, 47 files. Message `crew/reports/415-p2s1-message.txt`, one edit (Approval line) | the pull request number: start both loops with it. "merged": tell lane A and lane C (#454 merges `main`, then each changed line against `f97e661`), `lanes.md`. Slice 2: its plan section before code |
| C | unchanged: GO at `f97e661` with two conditions (mail 143). Its verify runs | the lead's answer to mail 168. If #415 merges first: #454 merges `main` |
| D | **`b563bbb` read: no objection (mail 167).** Fable checker MERGE at look 3, verify green (record, base `e1016c8`; no file shared with the 5 newer commits of `main`). Round 2 delta: 3 files, the 2 removed tests come back as tables. Message `crew/plans/433-merge.txt` ok, the `ux-review-2` line is open. GO at the moment `ux-review-2` says MERGE or the lead brings the owner's word | the lead's answer to mail 168, then "merged" |
| E | #494 open. **Slice 3 move table: plan ok (mail 160)**, 6 rows asked and in (`plans/472.md` in `../wip-472`, section "Planner rows (mail 160)"): a trial of 5 checker runs that read `check-a-sha/SKILL.md` first, the "Rules:" line of `checker.md`, a check row for a second file in a skill folder, `AGENTS.md` at 518 words without the index (limit 580), `crew/planner-fable.md` in the mail to the lead, the checker of slice 3 runs from the new `checker.md`. Q1: `dev-tools` drafts `landing-review` from lines 135 to 147 of this file's older text (the table "Standing rule"), the planner reads the draft before the merge. Q2: `<qlcplus>/resources/fixtures` | "merged" of #494, then the draft of `landing-review`, then the sha of slice 3 |

| Lane | Pane | State at 18:45 UTC | Next for the planner |
|---|---|---|---|
| A | `dev-codex` `0a6d752e` (fresh in the same pane) | #395 part 2 merged as `0edaef9`. **#395 part 3 built at `4334cd8`**, read in advance, 5 points (row 4b3, mail 140) | the sha with the 5 points, the Opus verdict, the message. Then #393 part 2 (floor `393-part2-design.md`, mail its path at the start), #397 |
| B | `dev-codex-2` `c57aab83` | #396 part 3 merged as `5e240fb`, #396 is closed. **#415 part 2 slice 1 in work** (`plans/415.md` on `wip/415`, plan ok in mail 72, told again in mail 126) | slice 1 at its sha: the 3 rows (only a place that panics takes the guard; wall time of each test binary before and after; no guard runs during the wait for the engine slot), the Opus verdict with plants 4 and 5, the message. Slices 2 to 5: each plan section before code. Then #404 (floor `404-design.md`, written 1 Dec: read it against `main` first) |
| C | `dev-codex-3` `34a859f5` (near 30% context: it hands over after verify, a fresh pane lands) | #469 merged as `fb45d4f`. **#454 at `f97e661`: checked, GO given with two conditions (mail 143, 18:52 UTC):** verify green, and `ux-review-2` says MERGE or the lead brings the owner's answer that the Fable verdict is enough here (asked in mail 144; the window delta is two removed sentences). Opus and Fable checkers: MERGE AFTER CHANGES, both fixed. 15 files as the floor, API 16, clean with `wip/395`, `472`, `415`, `433`. Message `crew/reports/454-land-msg.txt`, 4 edits asked: "does not change it", "repair", a Checks line, follow-up #492. Follow-ups #489, #492 | the final message, then "merged". If the sha moves: every changed line against `f97e661`. After the merge: `lanes.md`, API 16 stays, the show file has no version number any more (write "show file: no version"). The lead tells the owner that his saved show is `Broken` after this landing (mail 144). Then #455 (floor `455-design.md`). #454 and slice 1 of #415 part 2 share `show.rs`, `api.rs`, `health_on_the_wire.rs` (tests): the first ready sha lands, the other merges `main` |
| D | `dev-ux` `3a16c80a` | **#433 fix round 1 at `d5cff03`**, read in advance: no objection (row 4b4, mail 141). It waits for `ux-review-2` (blocked, only the owner) and the narrow second look of the same Fable checker | both verdicts, verify, the message `crew/plans/433-merge.txt` (ends `(closes #433)`, one line that the fit of Row 1 and Blackout at 1,024 px are #481). After #433: #442, then #434, #436, #437, #438, #440, #441 |
| E | `dev-tools` `c581ee21` | #472 slice 1 merged as `578b291`. **Slice 2: GO given at `8d1567a` (mail 153, 19:03 UTC)**: the sha read in advance, verify green, Opus checker MERGE after re-check 2, trial 10 of 10 (`plans/472.md`), message `crew/reports/472-part2-msg.txt` with one edit (a Checks line). Follow-up #490 | the pull request number: start `rerun-macos.sh <n>` and `watch.sh <n>`. Then "merged": `lanes.md` (`AGENTS.md` loses the Workflow table; the worker steps are the skills `start-ticket`, `ticket-plan`, `build-and-test`, `verify-branch`, `land-ticket`). Slice 3: its move table before the text moves (`.claude/agents/checker.md` changes there). Follow-ups after #472: #478, #484, #490 |

| Decided in this session | Where |
|---|---|
| #469: `gone()` is true only at `pgrep` status 1; inside a wait any other failure is asked again (my first row said "throw": half wrong, corrected) | mails 4, 26 |
| #395 part 2: first "land with 2 modes worse until part 3", then taken back when the checker showed a narrow guard: no mode gets worse at a landing | mails 41, 47 |
| #433: `off` is a text or `{ by: id }`; the banner is `top.trouble` in Row 2; #433 closes at its landing, the fit of Row 1 is #481 (lead, mail 19) | mails 13, 25 |
| #472: location A (`.agents/skills` with links in `.claude/skills`), `owner-rules.md` stays whole, text leaves the always-on files only after a load trial in both harnesses | mails 8, 69, 74 |
| #415 part 2 and #454 share three test files: nobody waits, the first ready sha lands | mails 72, 73 |
| Eighth session: #395 part 3 keeps the guard in `take()` as the rule; rule A (allow list) for a shared dimmer that rests open | mails 117, 118 |
| Eighth session: #393 part 2 starts with choice A twice (extras not driven; a cell with no hue is a level cell). The lead has both | `393-part2-design.md`, mail 106 |
| Ninth session: #415 part 2 slice 1 lands before #395 part 3 (one shared test file; lane A needs a new verify in each order) | mails 164, 165, 166 |
| Ninth session: a fix round of texts and line breaks, read line by line by the planner, needs no second look of the checker | mail 164 |

| Open | State |
|---|---|
| `research/planning/` | changed files are local only: the lead commits them in one docs pull request. `lanes.md` is true for `f60dfb2` |
| crew-watch reports | it mails the planner when `ux-review-2` does not answer. Pass it to the lead; its report needs no answer (#484) |
| The standing rules, the check of a sha, the folder access trap | the tables in the section below are still true |

## Older: working notes of the seventh session (2 Dec, 17:00 to 17:55 UTC; every pane is new since the crash at about 16:55 UTC)

**State at 17:20 UTC on 2 Dec.** All five pull requests merged: `main` is at `f60dfb2` (#477, #456; before it `e1016c8`, #476, #398 is closed). `lanes.md` is true for it. No pull request is open. The planner pane is `ad9c2a46`. Mail to the old pane ids is lost: builders send again.

```mermaid
flowchart LR
  M["main f60dfb2<br/>API 16, show file 10"] --> A["lane A: #395 part 2<br/>GO at 2165d33<br/>when verify is green"]
  M --> C["lane C: #469<br/>GO at 7ed2178<br/>then the plan of #454"]
  M --> B["lane B: #396 part 3<br/>GO at 1599e15<br/>closes #396"]
  M --> D["lane D: #433<br/>d959cbb read in advance<br/>waits for ux-review-2"]
  M --> E["lane E: #472 slice 1<br/>GO at 899012d"]
```

| Next for the fresh planner | How |
|---|---|
| 1. Mail | tuios types "You have N unread" into an idle pane. Read with the full id: `tuios read-agent-messages -s "$TUIOS_SESSION" -w "$TUIOS_PANE_ID" --unread` (the short id is refused). A background watch on `.unread` is the fallback (row "Waiting for mail") |
| 2. Pull requests that wait for the macOS runner | #485 is open: `bash research/planning/rerun-macos.sh 485 <more numbers>` in the background (45 min, then start it again; a copy is in the scratchpad of the seventh session). **Keep it running until the owner answers `macos-runner`** (lead, mail 896). A background task of an old session can outlive a `/clear`: `pgrep -fl rerun-macos` first, stop the old one by its PID |
| 3. Each "merged" mail | `lanes.md` (header line, status table, lane row, watch list) and this section. #476 closes #398. After #477: tell lane B |
| 4. Reviews that come next | B: #396 part 3 after #477, for its approval. C: #469 at its final sha (the 5 rows of mail 4 in the plan, the Opus verdict, the message). D: #433 at its sha (both verdicts, test numstat, message). E: slice 1 of #472 at its sha |
| 5. Floors written, to mail at each start | `454-design.md`, `455-design.md` (C), `415-part2.md` (B). `403-design.md`: #403 part a is out of the queue of lane A |
| 6. The lead | mail only (`ask-agent` is refused). It commits `research/planning/` in one docs pull request (mail 893). Mails of this session: 898 (folder access), 904 (three merged, the order of #396 part 3, who needs a wake) |
| 7. Folder access | lost again from 16:18 to 16:41 UTC (the second time on 2 Dec). `gh` and `tuios` still work then, and a running loop goes on. A clone outside `~/Desktop` reads `origin`: `gh repo clone abossard/bossylights <scratchpad>/clone -- --filter=blob:none`. `.claude/decisions` and the new files of `research/planning/` are not on GitHub. Keep a copy of `rerun-macos.sh` in the scratchpad: the loop cannot start from a folder it cannot read |

| Lane | Builder (pane) | Now | What the planner does when its mail comes |
|---|---|---|---|
| A | `dev-codex` (`0a6d752e`) | **#456 merged as `f60dfb2`** (pull request #477). **#395 part 2 at `0e30476` on `wip/395`** (`main` merged, verify runs), read in advance (mail 35): product code only in `crates/rig` (a colour's scale comes from `Carry`: only the shape "shared dimmer, no cell dimmer" changes), no wire file. The plan change is ok: the oracle path, 386 shared-only modes (plan 378), 72 for part 3 (plan 79), 58 with two dimmers in no cell not judged. 5 points for the sha: no `unwrap_or(Carry::Lit)`; the 72 as an exact list and the 58 named "not judged", 3 of them checked by hand; one line on the 39 modes that did not fail before; each removed test line explained (`modes.rs` -27, `fields.rs` -4, `shared_channel.rs` -1); why the test holds a copy of the Beam Ball file. **At `c325660` all 5 are answered and accepted** (`crew/reports/395-2-planner-points.md`; mail 42). The builder's compare of old and new `compile` over the whole shelf found 2 modes that get worse: GLP JDC1 SPix 68 and SPix Pro 62 go from one dimming to two until part 3. Decided by the planner: option A (land as is) with 3 conditions: the message names both modes; part 3 gets a red-first row for JDC1 (it is one of the 58 the oracle does not judge); part 3 is the next landing of lane A, else option B. Agreed (mail 44): the JDC1 row W11 is the first commit of part 3 (verify runs on the tree of part 2). About 30 of the 58 look like a master over section dimmers (Cameo Movo Beam 100 35: two dimmings today, not judged): the builder opened **#483** for them (label `needs-triage`) and names it in the message. **Changed at 17:35 UTC (mails 46, 47):** the Opus checker said MERGE AFTER CHANGES at `c325660`, the JDC1 double dimming is its blocker (`crew/reports/395-2-check.md`). Its fix is narrow: times intensity only when `Carry` is `Lit` and the light has no dimmer; planted, only the 2 JDC1 modes go back to `main`. The planner agreed: option A is off, no mode gets worse. Asked: the guard with a comment on part 3, a JDC1 row in the W table with the values of `main`, the whole-shelf compare again (no mode worse), the words in `who-wins.md` and `fields.rs`, the message without "two dimmings until part 3", new verify, a narrow second look of the same checker. **GO given at `2165d33` for the moment its verify is green (mail 57):** the checker's round 2 says MERGE, 349 modes change and none gets worse, the JDC1 modes equal `main`. The message `crew/reports/395-2-msg.txt` passes STE with one edit. It may land beside #396 part 3 and #469. For part 3: W11 (JDC1) first; Chauvet GigBAR Move 35-channel (row W8) is one of the 58 not judged. `dev-codex` is at 260k context: told to hand over before part 3 | "merged", then `lanes.md`, then tell lane B. Then #395 parts 2 and 3 (`plans/395.md`), #393 part 2, #397 |
| B | `dev-codex-2` (`c57aab83`, fresh). The old pane handed over: comments 7352312658 on #415 and 7348848742 on #396, card t191 released (mail 907) | **#415 part 1 merged as `fa63f9b`** (pull request #474). Next is #396 part 3. **GO given at `1599e15` (mail 63, 17:50 UTC):** `main` at `f60dfb2` merged, every changed line equals `e17d103` plus one doc row (`Press` to `Free`), verify green, the Opus checker says MERGE AFTER CHANGES and the change is in, 10 of 10 planted breaks caught, follow-up #482. Message `crew/reports/396-s3-message.txt` with 3 edits (title, approval line, follow-up); it closes #396. It may land beside #395 part 2 and #469. **It is pull request #485.** **#415 part 2: plan `plans/415.md` on `wip/415` at `fa77dce` reviewed (mail 71): ok for slice 1** (one `HANG_GUARD` of 60 s in about 38 test files of `engine-server`, and in `outputs/tests/common`: Q1 A). 3 rows asked: only a G place takes the guard, a B, N or W place that used a removed constant keeps its old value; the wall time of each test binary before and after as the proof; no guard runs while a test waits for the engine slot. Q2: nobody waits, the first ready sha of slice 1 and #454 lands, the other merges `main` (lane C told, mail 72). Slices 2 to 5 each come to the planner before code. Before the merge of #396 part 3 both changed `crates/engine-core/src/lib.rs` (line 513 against line 50), `crates/engine/src/lib.rs` (123 against 51) and `docs/engine.md` (151 against 34). The trial merge is clean and `wip/396` does not name `Saved`. Mails 904, 905 | after #477: the sha with `main` merged, every changed line against `e17d103`, the Opus verdict, the message. Then #415 part 2: mail the path of `415-part2.md` at its start; never beside #454, #455. Then #404 |
| C | `dev-codex-3` (`34a859f5`, fresh) | **#398 part 4 merged as `e1016c8`** (pull request #476). #469: plan at `d07ecfe` on `wip/469` reviewed (mail 4 of the new session): approach ok, code may start, 5 rows to add before the Opus check (table below) | the final sha of #469. Then #454 (floor `454-design.md`), #455 (floor `455-design.md`): mail each path at the start. Both need the Rust row and the UI row of the check rule |
| D | `dev-ux` (`3a16c80a`, fresh) | **#432 merged as `4e2f3b6`** (pull request #479, mail 902): hand-over comment on #432, a note on #374 (parts 2 to 4 are in), follow-up #475. **#433: plan `crew/plans/433.md` (sha1 `cb4c21f7`) reviewed** (mail 13): ok for slices 1 to 4, its five choices as recommended. 6 rows asked: table 3 asserts no overflow of Row 1, but Row 1 is 1,222 px in 1,000 px of room; the ticket's check "one row, nothing cut off" is not met by option A; `ux-review-2` and then a fresh Fable checker (the kit changes in 9 parts reach the real app), the e2e folder with 0 changed lines; each changed test with its frame; a row for two reasons at once; each `aria-describedby` finds an element. **Answered by the lead (mail 19):** `ux-review-2` runs again (pane `4963a467`, Copilot); the fit of Row 1 is #481, on the Decisions page as `topbar-1024` (B recommended); the check "one row" moves to #481, so #433 closes at its landing. Plan now at sha1 `e6c25fe3`: the 6 rows are in, and `off` is a text or `{ by: id }` in place of the prop `offBy` (no objection, mail 25) | **#433 is built at `d959cbb` and read in advance (mail 58): no objection** (34 files, e2e 0 changed lines, clean with `wip/395`, `396`, `469`, `472`; each removed test line has a stronger row). It waits for `ux-review-2`, which is on `needs_input` since 17:24 UTC (the lead knows, mail 38), then the fresh Fable checker (told to start it now). `dev-ux` is at 272k context: told to hand over. Next: both verdicts, the message that ends `(closes #433)` |
| E | `dev-tools` (`c581ee21`, fresh). The old pane stopped at 279k context, notes in `STATUS-dev-tools.md` | **#473 merged as `022318e`** (pull request #480), follow-up #478. The lead starts the crew-watch pane | **#472: plan at `e698adb` on `wip/472` reviewed** (mail 8 of the new session): plan ok for slice 1, location A, `owner-rules.md` stays whole. 7 rows asked: a trial that shows a skill loads in Claude Code and in Codex before slice 2 takes text out; `.claude/agents/checker.md` (no Skill tool, old verdict words) changes in slice 3; the `engine-slot` trap, the 10 minute rule and Apache-2.0 stay always on; the word limit near the real count (610, not 900); a move table per slice; a mail to the lead with moved paths; "Models" asked of the lead before slice 4. **GO given for slice 1 at `899012d` (mail 69, 17:55 UTC):** 13 files (the skills `public-text` and `hand-over`, `scripts/check-skills.mjs`, the index in `AGENTS.md`), the load trial is 4 of 4 in Claude Code and Codex, the Opus checker says MERGE after 2 rounds (`crew/reports/472-check.md`; F3 and F4 go to slice 2), message `crew/reports/472-part1-msg.txt` with one edit. **`docs/agents/ste.md` moves to `.agents/skills/public-text/SKILL.md` at this merge.** Next: "merged", then the move table of slice 2 before its text moves |
| Lead | `d0171f9a`, pane name `lead` | it asked the owner for the folder at 16:21 UTC | mail to `d0171f9a` |

**Open with auto-merge: #485** (#396 part 3, `1599e15`, closes #396; the rerun loop runs for it since 17:52 UTC, start it again with every open number after 45 min). #395 part 2 and #469 have their go and open next. #476 and #477 merged (`e1016c8`, `f60dfb2`). Lane B was told at 17:15 UTC (mail 30) to merge `main` into `wip/396`; the trial merge is clean. Lane C fixed the 3 points of #469 at `7ed2178` (delta read, no objection). `main` asks for no up-to-date branch (`strict` is false; required: `test (ubuntu-latest)`, `test (macos-latest)`, `mutants`): a merge of one starts no new CI for the other. The loop of the sixth session (started 16:16 UTC, 45 min) ran the job of #476 again at 16:25 and runs the job of #477 again after its cancel at 16:39. It never touches a job that ran and failed. After each merge: `lanes.md` and this section.

| Read in advance by the fourth session | Sha | Result | Still to do at the go |
|---|---|---|---|
| #415 part 1 (B) | `ebd0878` | no objection. One test file, +39 -20. The claim is "not held": each DDP frame comes back, one is Accepted after the drop. The inner loop (`wake_at(now)` until each adapter frame is back) makes the drop the adapter's own. Clocks are 60 s hang guards | final sha (2 behind `main`, clean), Opus verdict MERGE, message in STE |
| #456 (A) | `7fe82c6`, pushed | no objection. `engine-core/src/api.rs`: `Saved` and its `From` go, `Row` loses its parameter, a new 8-row table of `Row::checked`. `valid_beams` and the 7 rows of `beams` equal the plan's table. Removed tests are the plan's (the `manual_end` lines, the version 7 row). No tick code | the pushed sha against `7fe82c6` (three dots), Opus verdict, message |
| #398 slice 4 (C) | `357db41` | no objection. `data_folder` has its table (F1 to F3), `engine_args` 4 rows, `BOSSYLIGHTS_DATA_DIR` is in `DEBUG_ONLY`, every test shell gets a fresh data folder. No new `==` under the broad pins of `meet` and `main`. Two new pins (`data`), exact names, no `$`. It adds 3 `wait()` lines: #469 now has 28 in `e2e/shell.spec.ts` | Opus verdict, message, the sha if it moves |
| #396 slice 3 (B, after #415 part 1) | `e17d103` | no objection. `Command::kind` gives each of the 37 commands the kind the three old lists gave it (12 Edit, 3 Output, 4 Hold, 5 Release, 13 Free; compared arm by arm). The match has no wildcard. The 37-row test is in `engine-core` (`tests/unit/kind.rs`), so that package's mutants job runs it. `serde_json` is a dev-dependency only. It edits the status line of `research/planning/396-design.md`: fine, take `main`'s copy of that file after it lands | Opus verdict, sha after `main` is merged, message |
| #432 (D) | `origin/wip/432` moved after `85dd6f9` (a merge of `main`) | 15 files, all `ui/src/kit`, the catalog and `e2e/live-press.spec.ts`. Trial merges clean with A, B, C | verdict of `ux-review-2`, then of a fresh Fable checker, test numstat at the final sha, message |
| #473 (E) | plan ok at `7c0ea9d` (round 2, mail 830) | the 4 changes of round 1 are in: the watch pane needs `admin` and never `respond`; Enter only after a second look at the pane, never on a draft first seen in a focused pane; a review request is mail to a reviewer pane with a ticket and an ask word (5 of 5 known stalls, 1 false over the real mail); `--dry` prints and does nothing. `package.json`: option A. Code is on the branch (4 files in `scripts/agents`) | **Mail 834:** the Opus checker's first round said FIX (a person's draft could be sent after a memory reset; requests to verify again were dropped). Fixed at `1ef65f0`: rule 3 now gives 8 reports over the real mail, 7 of 8 known stalls, 1 false; the dry run printed 4 true lines. **Mail 865:** the third check at `b75c1b1` says FIX, small: A compare drafts without white space; B no wake line into a Codex or Copilot pane or a box not read empty (so `ux-review` and `ux-review-2` are reported by rule 3, not woken); C memory is lost at a restart, a risk line. Planner: yes to one more small round and one check pass on that diff (mail after 865); asked: is a draft found at the first scan after a restart the person's? **Mail 869: the answer was no (it got its Enter after 2 scans); fixed at `73aceaa` (`memory.started`: every draft at the first scan is the person's, with test rows and a plan row).** **Mails 871 to 875: the check of round 3 found a 4th way to send the person's draft (a pane busy at the first scan after a restart). Decided by the planner, the lead has the same view (mail 872): option 3 with a report. The watch never presses Enter; for a draft unsent for two scans it mails the lead once. No `send-keys` in the tool. The builder opens a follow-up issue (Enter comes back when tuios gives the time of a pane's last focus or who typed) and names it in the message.** Then one check on that diff. Next: the sha with the Opus verdict MERGE, the message (one line each on: drafts are reported and never sent, `admin`, the Copilot panes; the follow-up issue number), then go |

| Later on 2 Dec (fourth session) | State |
|---|---|
| Folder access | from about 15:50 to about 16:35 every shell of the crew got "Operation not permitted" below `~/Desktop` (macOS; the terminal is Ghostty, `com.mitchellh.ghostty`). The owner gave it back. If it comes again: System Settings, Privacy & Security, Files and Folders, Ghostty, "Desktop Folder". A file can then still be seen (`ls <file>` passes) but not opened: probe with `head -c 1 <file>`. GitHub still answers: `gh api repos/abossard/bossylights/compare/main...<sha>` gives the files and the patch |
| #415 part 1 (B) | **Pull request #474 at `5cd2c2e`, verify green, auto-merge on (mail 862).** The builder runs a cancelled macOS job again itself. After the merge: `lanes.md` and this section. GO given at `5cd2c2e` (mail 846). Every changed line equals `ebd0878` (three dots, same hash of the sorted lines). The message passes STE. It may merge beside #456 |
| #456 (A) | **GO given** (mail 847) at the sha that has `main` merged, after 3 message edits: "a shape of the API messages"; the Docs row says that two rows stay for #454 and #455; the approval line names the Opus checker (MERGE). `7fe82c6` is pushed and is the sha read in advance. It is 1 behind `main` (#468, not its file). Compare the merged sha when it comes |
| #432 (D) | `375b267`: `ux-review-2` says MERGE, the Fable checker MERGE AFTER CHANGES (5 points, one real regression: the Show file form lost its off look). The builder's plan for them is ok with 4 notes (mail 852): a test or a reason for the row "not tested"; the follow-up issue for off mid-drag opened before the merge and named in the message; one check that fails without the CSS fix; a narrow second look of the same Fable checker at the delta. Then sha, both verdicts, message `plans/432-merge.txt`, compare with `375b267`, go |
| Owner choice (mails 853, 854) | one off option in an open Picker group: A the arrows pass it (as built), B the arrows stop on it and it says why (recommended, Q4). On the Decisions page as `picker-off-option`. #432 merges with A; B is a small follow-up in lane D |
| For #454 and #455 | two doc rows still name a next version: `docs/design/tempo-feeds.md:495` ("next show file version", "next API version") and `docs/design/channel-model.md:474` ("v7 file"). Say it in the plan reviews of lane C |
| CI on `main`: test (macos-latest) cancelled on `1d1f5e3`, `dc5241b`, `6b5666e` (lead, mail 837) | not a timeout of ours: 0 steps ran, "The job was not acquired by Runner of type hosted even after multiple attempts", GitHub's notice on macOS arm64 capacity. `ci.yml` has no `timeout-minutes`. Rule agreed with the lead (mail 845): the builder that lands runs a cancelled job of its own pull request again (`gh run rerun <run> --failed`), the lead does it on `main`. Told to lanes A and B in their goes |
| `dev-codex-2` | told to hand over before #396 part 3 (above 300k context) |

| #469 (C), approach (mails 881 and the answer) | State |
|---|---|
| The builder's approach | one hang deadline per test (`HANG_MS`, 10 min), no cap per wait, one helper `until(what, probe, { engine })` that polls every 200 ms and names what it waited for, `{ engine: true }` fails at once when the engine is gone, teardown calls race a 2 min deadline, plants for a frozen engine, a killed engine, a wrong value. Opus checker |
| Planner | approach ok. Three rows asked for the plan: the engine check must not fire before the engine is there (what does `gone()` read?); a table of the 28 waits by kind, with each wait that proves "nothing happens" by time marked; the longest shell test of a real run against `HANG_MS` (factor 10 or more) |
| Plan at `d07ecfe` (seventh session) | the three rows are in. Code may start. Five rows more before the Opus check: (1) `gone()` (`e2e/shell.spec.ts:70`) reads every `pgrep` failure as gone: true only at exit status 1; (2) lines 172 and 213 are bare `expect.poll` with the 5 s default and not in the table; `grep` gives 31 `wait()` calls, the plan says 28: line numbers in the table; (3) `send`, `request`, `query` in a test body have no limit (`e2e/api.ts`): race them against the deadline or say why not; (4) a locator expect that starts late has `HANG_MS` of its own and crosses the test limit; (5) the two waits of `afterEach` need a teardown deadline, not the spent one of the test. Note: `beforeAll` has 600 s for the compile |
| Code at `e070bc7` (read in advance, mail 26) | one file, +118 -95, no product code, clean with `main` and `wip/456`. The 5 rows are in. No objection but 3 small points: the test limit is `HANG_MS` + 60 s and the teardown 120 s (set it to `HANG_MS + TEARDOWN_MS + 60 s`, or a plant); a `gone()` that throws inside `until` fails at once (ask again, the planner's own row 1 was half wrong); the three direct `health()` calls (lines 278, 406, 496) are not raced. The 3 points are fixed at `7ed2178`. **GO given at `7ed2178` (mail 65, 17:52 UTC):** verify green, the Opus checker says MERGE (9 plants, `crew/reports/469-check.md`), message `crew/reports/469-land-msg.txt` with one edit (approval line). It may land beside #395 part 2 and #396 part 3. Then #454: floor path and the two doc rows are mailed, its plan comes first |

| Asked of the lead (mail 828) | State |
|---|---|
| A ticket: "Test not reliable: a_find_error_shows_why_an_adapter_that_is_there_cannot_open" (`crates/outputs/tests/dmx_usb_pro.rs:395`, seen by `dev-codex` on `wip/456`) | two load-dependent places: the test reads the cause right after `looks >= 2`, but the port thread stores it after `find` returns (`dmx_usb_pro.rs:655`); and the "at open" assert holds only for `LOOK_EVERY` (500 ms). **Answered (mail 832): it is a row in #415** (the lead's comment on the issue), so lane B takes it with part 2 |
| The owner's yes to `admin` for the crew-watch pane, with the start line and the Enter risk (mails 828, 831) | the lead reports (mail 863): the owner agreed, typed in the `dev-tools` pane. The lead starts the watch pane after #473 has merged |
| Design ahead for #455: `research/planning/455-design.md` (the window without `other version`: 30 boxes; the 5 rows of the shell's `found`; two slices, the window first; the word is one constant in `wire`) | written by the fourth session, local only. Mail the path to `dev-codex-3` when it starts #455; the lead commits it |
| Design ahead for #454: `research/planning/454-design.md` (two parses stay, `Head` goes; the 13-row table of `read`; `Unopened` 8 to 6 reasons; API stays 16; one landing; the 4 `Broken` rows of `tests/file.rs` move up one line; the count pass also refuses a file written as a JSON list, probed) | written by the fifth session on `origin/wip/456` at `5d0ff54`, local only. Mail the path to `dev-codex-3` when it starts #454 (after #469) |
| Design ahead for #415 part 2: `research/planning/415-part2.md` (14 rows whose verdict depends on time, 6 gates that open by themselves, about 200 hang guards of 2 to 20 s, 3 product bounds in real time, 5 slices of tests only, plants) | written by the fifth session on `main` at `6b5666e` from four search agents; rows with a check mark were read again. Mail the path to `dev-codex-2` (or its fresh pane) when it starts part 2, after #396 part 3 |
| `ask-agent` to the lead | refused for the planner pane (the lead holds `respond` and `admin`). Mail only, and an idle pane does not read mail: say in each mail to the lead who needs a wake |
| Cancelled macOS jobs (0 steps, no runner) | the fifth session ran the job of #476 again itself (run 46919683560), because `dev-codex-3` rested. #477 has the same cancelled job |
| #403 part a (Tap tempo) | `research/planning/403-design.md`: do not build it now. One tap lapses after 2 s, two taps to take over is the rule already, and no feed but Tap can have the beat (#242 to #246 are `prio:not-now`). Proposed to the lead: one row of #243 with an owner choice then. Comment 7351676454 on #403 |
| `dev-codex-2` is past 30% context | told |

| Landed in the third session | Sha |
|---|---|
| #430, #431, #377 (lane D) | `d343b48`, `f80b77b`, `0d445d7` |
| #463 STE rule card, #465 shorter instructions (lead) | `9abf568`, `1d1f5e3` |
| #398 slice 3, #396 slice 2, #395 slice 1 | `cb69eb4`, `dc5241b`, `05bc6c2` |
| #468 (the shell test without a speed cap) | `6b5666e` |

| Standing rule | How |
|---|---|
| A landing waits for the planner's go | the builder mails the sha, each verdict and the path of its message file. No pull request before the go. After a merge of `main` it mails the new sha again |
| Who checks (owner, 2 Dec) | UI: `ux-review-2`. UI that reaches the real app: `ux-review-2`, then a fresh Fable checker. Engine and other Rust: an Opus checker. Both in one ticket: each part by its row. Verdict words: MERGE, MERGE AFTER CHANGES, DO NOT MERGE |
| Check of a sha | files against the plan; `git diff --numstat origin/main...origin/wip/N -- '*test*' '*spec*'`; trial merges with `git merge-tree --write-tree --name-only A B` against `main` and every branch in flight; app messages (`crates/wire/src/`, `ui/src/engine-api.ts`); `engine-core`, the tick and outputs: read the code; a new pin in `.cargo/mutants.toml`: is its reason true, does its pattern end in `$` |
| After a merge that was resolved by hand | compare every changed line with the sha checked before: `git diff <base>...<old>` against `git diff origin/main...origin/wip/N`, both as sorted `+` and `-` lines. Three dots on both sides. One line fewer is a finding (#431 lost a `});`). Parse a `.ts` file with a worktree's `node_modules/.bin/tsc --noEmit` and count `error TS1` |
| Public text in STE | the land message, the pull request text and the planner's own issue comments: `docs/agents/ste.md`. Not crew mail, not `docs/`, not `research/planning/` |
| No compatibility, no versioning | reject a compatibility path, a migration, a version gate. A number is raised as the code asks until #454 and #455 land |
| A test whose verdict depends on load | owner rule. A wait has no speed cap; a hang limit is far from anything load can do and says "hang". A red CI on a test of the unchanged tree: the builder does not touch it, the planner asks the lead for a ticket |
| Two landings side by side | only when they share no file |
| Mail | start each mail with the recipient and the lane. An idle pane does not read mail. The planner may ask `ux-review-2` (`tuios ask-agent`), not `dev-ux`: its grants do not cover it, so the lead wakes builders |
| After each landing | `lanes.md` (header line, status, lane row, watch list) and this section |
| Waiting for mail | a background loop on `tuios list-agents -s bossy-crew --json`, `.unread` of the pane named `planner`, at most 50 minutes |

| Done for the owner in the third session | File |
|---|---|
| Which instructions load at their step: 15 skills with triggers, what stays always on, the decided contradictions, the check rule | `skills-loading.md`, `skills-inventory.md`. Lane E builds #472 from it |
| Bake-off of UX reviewers: Gemini 17 of 29, Fable 14, Opus 14; false alarms 0, 1, 4 | `bakeoff.md`, data in `bakeoff/` |
| The three compat tickets placed | `lanes.md`, section "The three compat tickets" |

| Open | State |
|---|---|
| `research/planning/` in this checkout | untracked here; local `main` is at `0b2cac4`. Pull request #462 committed a snapshot. Everything changed after it is only here: the lead commits it again. A pull of `main` into this checkout stops on these files |
| UX review tab in the Engine Room artifact | the lead will say how the planner reads the owner's answers |
| Numbers | API 16, show file 10 |

## Older: state on 2 Dec, about 11:00, with the notes of the third session written into it

Everything below this section is history, oldest first. This section is the truth. The second planner session of 2 Dec keeps it current.

```mermaid
flowchart LR
  M["main 91ff58d<br/>API 14, show file 9"] --> N["#396 slice 2<br/>lane B, go given<br/>API 15"]
  N --> K["compat: #456 lane A,<br/>#454 then #455 lane C"]
  A --> K
  N --> S3["#398 slice 3<br/>lane C, plan ok"]
  M --> D["lane D: #428, #430,<br/>#431, #377<br/>plans ok"]
  M --> A["#395 lane A<br/>plan round 2 awaited<br/>API 16, show file 10"]
```

| Lane | Builder (pane) | Now | Next |
|---|---|---|---|
| A | `dev-codex` (`a1889411`, pane name "dev-codex #415c") | **#395 slice 1 landed as `05bc6c2`** (pull request #470). Now #456: merges `main`, Opus checker, sha, STE message, go (read `engine-core/src/api.rs` at its sha). Then #395 slices 2 and 3.  **Third session: #395 slice 1 is built at `4f070ec` and checked in advance, no objection** (26 files as planned, no `engine-core` file, tests only added but one chart row of a mode now refused, `cells.rs` is R2, `Mode::check` in the plan's order, no path for an older show file). Go in advance: after the land of `ux-review` and after #396 slice 2 has merged. Then it merges `main` (5 files) and mails the sha: compare every changed line with **`af422ef`** (the verifier's two narrow rounds added three rewrites that keep the meaning and 38 test lines: read, no objection; `ux-review` and `ux-review-2` say land). Its STE land message got five edits (mail after 740): read it again with the merged sha. Before:  #393 slice 1 landed (`33e7afb`). It builds #415 slice c and #395 slice 1 (plan ok in round 2) | #395 slices 1 to 3, slice 1 merges `main` after #396 slice 2. #393 slice 2 (the `effects` crate, dark), #403 slice a (tap, `clock.rs`: the planner reads the plan), #397 |
| B | `dev-codex-2` (`f0a56149`) | **First now (lead, mail 804): #415 slice b, `first_due_frame.rs:350` first** (the test that turned #470 red: its verdict depends on load). **Approach ok (mail after 807):** the claim becomes "a full adapter does not hold the output beside it" (each DDP frame comes back, one is Accepted after the drop), the clocks become hang guards of 60 s, also in `raw_91_before_or_after_the_cutoff`. Branch `wip/415`. Part 1 (that test alone) may land beside #470; part 2 after #470, never beside #456, #454, #455. Opus checker. #396 slice 3 waits behind it.  **Third session: #396 slice 2 landed (`dc5241b`). #396 slice 3: plan ok at `fe3efdf`** (mail after 787; `Command::kind()` in `engine-core`: read its sha closely; two notes open: the name `Kind::Press`, the mutants job for the 37-row test). Its check is an Opus checker. Before:  #396 slice 2 at **`f97c5ed`: checked by the third session, no objection** (mail 675 and the answer: Eurolite flipped, tests only added, wire unchanged, two code edits read, trial merges clean but #395). It waits for round 2 of `ux-review`, then lands. Before: `e8b5522`: go given. `ux-review` said "land after fixes" (5 test gaps, no behaviour change). It fixes, merges `main`, flips the Eurolite row to five colour parts, verifies, lands | it mails the sha when the pull request is open: read the flip and the test numstat while CI runs. Then #396 slice 3 (`Command::kind()` in `engine-core`: the planner reads it), #404 |
| C | `dev-codex-3` (`82469de1`) | **#468 is built and checked at `f729a639`** (Opus checker MERGE; read by the planner; message passes). **#468 has the go at `cd5e78a1`** (merged `main` after #470, compared: one line differs as planned). **#468 landed as `6b5666e`** (pull request #471). Lane C now builds #398 slice 4 on it (plan ok at `c3f4037`), then #469, #454, #455.  **#468 first (lead, mail 790, high priority):** `e2e/shell.spec.ts` waits 30 s for the fixture library, fails under load. **Approach ok (mail after 793):** the library wait has no cap, ends on "not Reading", fails when the engine is gone, the test limit of 10 min names a hang. The other 29 `wait()` lines keep their 30 s cap: the lead opened **#469** for them (part of #415), lane C after #468 and #398 slice 4. Opus checker. #395 slice 1 edits the same line: the second merges `main` first. Then slice 4.  **Third session: #398 slice 3 is pull request #460 at `9a8a544`, auto-merge on.** It was opened without the planner's go and before #396 slice 2 (told to the builder: a landing waits for the go). Checked after the fact, no objection. Lane B merges it at its go. **Then #460 went red on 2 mutants, auto-merge is off, the fix `ef7a364` has no go** (mail after 726: the pinned mutant in `locate` is not equivalent, counter-example and two ways sent to the builder and to `ux-review-2`). Wait for the next sha with the verdict of `ux-review-2`, compare the changed lines, read the pin and the new row of table B, then go. Its STE message file passes. **Slice 4: plan ok at `c3f4037`** (mail after 781; three notes: the window's state when the show is not kept, the broad mutant pins of `meet` and `main`, merge `main` after #395 slice 1). Its check is an Opus checker. Then #454, #455. Before:  #398 slice 3: plan ok (mail 606), code may start. No wire change | the sha with the verdict of `ux-review-2`. It merges `main` after #396 slice 2 (`engine-server/src/lib.rs`, `docs/engine.md`). Then slice 4, #400 (after #436), #405 (after #430) |
| D | `dev-ux` (`f419aca1`) | **Third session: #430 (`d343b48`), #431 (`f80b77b`) and #377 (`0d445d7`) landed. The pane `f419aca1` is past its context budget: the lead started a fresh `dev-ux` (same pane id) for #432: **plan ok** (mail after 762; one row asked, native default actions). Next from it: sha, verdict of `ux-review-2`, STE message file, then go** (hand-over `.claude/decisions/crew/STATUS-dev-ux.md`; the plan sha comes to the planner before code). Before:  plans ok: #428, #430, #431, #377 (mails 605, 615, 621). #428 landed as `91ff58d` (pull request #452). #430 is pull request #453 (`90a4d63`, auto-merge on), #431 has the verdict land and waits for it. #430 (`2941f35`) and #431 (`28d62b8`) are checked and have their goes in advance (mail to `dev-ux`): #430 when #428 has merged and `ux-review-2` says land, #431 the same after #430. #431 conflicts with #430 in `catalog.spec.ts`: after its merge of `main` read its test numstat again. It builds #377 | each sha with the verdict of `ux-review-2`, then its go, one after the other. Then #432 (state table first), #433, #434, #436, #437, #438, #440, #441 |

| The planner's standing jobs | How |
|---|---|
| Landing turns | a builder mails a sha and its verifier's verdict. Check it (below), then mail "go". A go means: merge `main`, verify, land, mail the number. Two landings may run side by side when they share no file (trial merge clean, no generated doc in both) |
| Check of a sha | files against the plan; `git diff --numstat origin/main...origin/wip/N -- '*test*' '*spec*'` (a sha once deleted 62 test cases); trial merges with `main` and with every branch in flight; for app messages read `crates/wire/src/` and `ui/src/engine-api.ts`; for `engine-core`, the tick and outputs read the code. **After a merge that resolved a conflict** a numstat with no deleted line proves nothing: #431 at `b0ead00` lost a `});` and showed +60 -0. Compare the added lines with those of the sha checked before the merge (`git diff <base> <sha> -- <file> \| grep '^+' \| sort`, both sides, `diff`; for the side after the merge use three dots, `git diff origin/main...origin/wip/N`: with two dots a `main` that moved once more shows as a difference): one line fewer is a finding. For a `.ts` file run the worktree's `node_modules/.bin/tsc --noEmit` on a copy and count `error TS1` (TypeScript here is the native one: no `createSourceFile`) |
| Plans | "plan ok" or the gaps, by mail to the builder. Real-time core, app messages and module edges get a close read. A long review goes on the issue as a comment, the mail carries the verdict and the link |
| After each landing | `lanes.md`: header line, status line, queue table and its picture, the lane row, the watch list. For #426 also `426-tickets.md` |
| Mail | read: `tuios read-agent-messages -s bossy-crew -w "$TUIOS_PANE_ID" --unread`. Send: `tuios send-agent-message -s bossy-crew -w <pane> --from "$TUIOS_PANE_ID" '<text>'`. The lead is `d0171f9a` (its pane is named "acknowledgement"). Verifiers: `ux-review` (lanes A, B), `ux-review-2` (lanes C, D). **Mail may reach another builder's pane:** `dev-codex-2` read mails 665, 666 and 678, sent by pane id to `dev-codex` and `dev-codex-3`, and took their content as its own queue (2 Dec, told to the lead, mail after 682). Start every mail with the recipient and the lane: "to dev-codex (lane A): ..." |
| No compatibility, no versioning (owner, 2 Dec, lead's mail 652) | in every plan and landing review: reject a compatibility path, a migration, a version gate and "keep the old one working", and say so in the review. What is already built: `compat-sweep.md`. The three removal tickets are open and on the lanes (third planner session, mails 664 to 666, a comment on each ticket, the new section in `lanes.md`): **#456** lane A after #395 slice 1 and #396 slice 2; **#454** lane C after #398 slice 3, #395 slice 1 and #396 slice 2; **#455** lane C after #454, #398 slice 4 and #377. The owner's answer for #455 (lead, mail 662): `GET /version` stays and answers a fixed word, nobody compares a number. Each builder mails its plan sha first. **#456: plan ok at `34bb0bb`** (third session, mail after 760): the version refusal is #454's, the catalog's storage key `.v1` stays, code may start, the go only after #396 slice 2 and #395 slice 1 have merged |
| Public text in Simplified Technical English (owner, 2 Dec; lead's mail 713; #463) | rule card `docs/agents/ste.md` (on `wip/463`, the lead lands it). **In every landing review: the land message and the pull request text are STE**, or no go. The builder mails the path of its message file with the merged sha (told to all three builders). **#463 is on `main` as `9abf568`.** Check: 20 words in an instruction, 25 in a description, active voice, simple tenses, no phrasal verb, no "-ing" noun or adjective, crew words replaced (merge, part, work area, approval, the API messages, cell, increase). The planner's own issue comments are STE too. Not STE: crew mail, chat with the owner, `docs/`, `research/planning/` |
| #463 first (lead, mail 713) | no go until #463 is on `main`, unless the files are disjoint (`AGENTS.md`, `docs/agents/owner-rules.md`, `docs/agents/ste.md`). #460, #396 slice 2 and #395 slice 1 touch none of the three |
| #465 holds `AGENTS.md` and `docs/agents/*` (lead, mail 725) | shorter agent instructions, built by a helper of the lead. No ticket of the lanes edits those files until it merges. Watch: #393 slice 2 adds the `effects` crate, and a new crate gets a row in the folder table of `AGENTS.md`. The lead also said: no hold for goes with disjoint files, and a pull request opened before the STE rule gets STE text only if that costs nothing |
| Owner's question on skills (lead, mail 735) | which instructions move into skills that load at their step, each with its trigger, what stays always-on, which of the 9 drafts in `research/planning/skills/` fit. One table, path mailed to the lead. Read only: `AGENTS.md` and `docs/agents/*` belong to the helper of #465. **Done:** `research/planning/skills-loading.md` (the table, 15 skills, what stays always on, 7 contradictions to settle first) and `research/planning/skills-inventory.md` (the helper's 170 rows), path mailed to the lead |
| **#460 merged as `cb69eb4`** (#398 slice 3 landed). #465 landed as `1d1f5e3`: `AGENTS.md` and `docs/agents/*` are free again. **#396 slice 2 has the go at `76c8c45`** (compared with `99b920b`: equal; message read), **it landed as `dc5241b`** (pull request #467, API 15). **#395 slice 1 has the go at `bd2244a`** (compared with `af422ef`: equal but the four old version values; message passes). It is **pull request #470**, auto-merge on. **Red once on a test that depends on load** (`engine-server/tests/first_due_frame.rs:350`, not its change), the job runs again; the lead is asked for a ticket (or #415 slice b first, lane B). If its CI fails on the fixture library wait of the shell test: that is #468. After it #395 slice 1 the same way (base `af422ef`) | |
| #460: go given at `7002e64` (third session), done | the anchor is in, `ux-review-2` says land. The builder merges `main` (1 behind), verifies, writes the final sha into the text, switches auto-merge on, mails "merged". Then #396 slice 2 gets its turn. Earlier state: |
| #460, the point that was open | `ef6e5dd`: length test first in `located()`, row B4c, pin reason true. Asked (mail 736): the pin regex ends in `in locate$`, else it also hides the mutant in `located`. Then the verdict of `ux-review-2`, sha and message file, go |
| Owner decisions of mail 749 | verdict words in public text: MERGE, MERGE AFTER CHANGES, DO NOT MERGE (not LAND). Issue title "Test not reliable: ..." (not flaky). No answer in 10 minutes: a builder first looks for the answer in data, else the question goes to the decisions page of the cockpit and the lead tells the owner |
| **Bake-off: done** (third session). Result and pick in `research/planning/bakeoff.md`, data in `research/planning/bakeoff/`, mailed to the lead. Gemini 4 Neon 17 of 29, Fable 14, Opus 14; false alarms 0, 1, 4. Pick: `ux-review-2` stays, a fresh Fable checker as second pass for tickets that change the real app | |
| Bake-off of UX reviewers (owner asks, lead's mail 749), the task as given | 3 to 4 recent UI commits with real defects found later (ground truth from issue and pull request comments), the sha before the fix, the same short brief to `ux-review-2` (Gemini 4 Neon), one Opus 5.5 checker and one Fable agent, each blind. Score: found, missed, false alarms, minutes. One table and a pick, mailed to the lead. One review at a time. State and results: `research/planning/bakeoff.md` (cases A, E, D at `9f75f2a`, the final brief, the prepared copy, the order of the reviews, the blind judge). The scratchpad of the third planner session holds the copy, the ground truth (`bakeoff-cases.md`) and the reports: **a new session cannot read another session's scratchpad reliably, so copy `bakeoff-cases.md` and `bakeoff-reports/` into `research/planning/bakeoff/` before a hand-over** |
| **Who checks a commit (owner, 2 Dec, lead's mail 775)** | UI: `ux-review-2`. UI that reaches the real app: `ux-review-2` and then a fresh Fable checker. Engine and other Rust: an Opus checker. A ticket with both: each part by its row. Always last the planner's go. Told to the four builders (mails 776 to 779). A sha with a verdict from before keeps it (#395 slice 1, #396 slice 2). In every landing review ask: is the verdict from the right checker for this change? Next tickets: #456 Opus checker; #432 `ux-review-2` and Fable; #398 slice 4 Opus checker; #454 and #455 both rows. The owner gets a UX review tab in the Engine Room artifact: the lead will say how to read the answers |
| Waiting for mail | a background loop on `tuios list-agents -s bossy-crew --json`, field `.unread` of the pane named `planner`, that ends when it is above 0 |
| If nothing lands for long | `cat /tmp/bossylights-engine.slot`, then `ps -o pid,etime,command -p <pid>`: one run may hold the machine's engine slot. Mail the owner of the run and the lead. Never stop another agent's process |

| Open | State |
|---|---|
| #395 | the plan at `93d867c` is reviewed: comment 7337936267 on #395, mail 612. Asked: R2 (the shift test) for R1, `Scale` from the lowering's `Carry`, rows for a cell intensity without a channel, warnings as a field on the mode (`Library::Read.failed` counts rows of `Failures`), no edit of the shelf. The 79 modes with a shared dimmer and cell dimmers: the lead decided A (mail 619), slice 3, its pull request names them for the owner. Three slices. **Round 2 at `7e6d799`: plan ok** (comment 7338105093, mail to `dev-codex`): the 209 inherited grids are left out. The 4 own grids with spare places (two Acme fixtures) are kept sparse, show file 10: the planner had cut them and withdrew the cut (lead, mails 637 and 641; one condition in `bind_wave`; correction: comment 7338253374). Two rows asked for slice 3 (open end of a reverse or 16-bit dimmer; how the oracle counts an emitter in no cell beside cell dimmers). Each slice sha comes with the verdict of `ux-review` |
| The planner's corpus probes | `cells.py` and `shift.py` in the session scratchpad, gone with it. They read the QLC+ clone at `~/Desktop/projects/qlcplus/resources/fixtures` (1,782 files, the pin). The counts are in the review comment |
| #377 | the lead: `scripts/check-licences.mjs` must know OFL-1.1 (told to `dev-ux`, mail 621) |
| #398 slice 3 | the window says "the show file" where the locator is at fault: the words go to #442 |
| Asked of the lead, no answer yet | the wheel moves a fader only while it has the focus (#435 is built that way). 7 mutant pins landed with #398 after the verifier's verdict (mail 547) |
| #415 slice b | given to lane B on 2 Dec (lead, mail 804) |
| The lead's | close the old pull requests #379 to #382 and #385. #359 waits for the owner. #442 goes behind #433 |
| Owner rule, 2 Dec (lead, mail 637) | nobody uses the software yet: a show file or API version costs nothing. Never cut scope or pick an option to avoid one, and never list "old shows stop opening" as a consequence |
| Who lands after #460 (third session, mail to the lead after 699) | #396 slice 2 (`99b920b`, checked, round 2 of the verifier missing: `ux-review` stalled) and #395 slice 1 (`4f070ec`, checked, land from `ux-review-2`) both wait for #460 to merge (`docs/engine.md` is in all three). Then the one with a land goes first. Both: #396 slice 2. **Both have it since mail 711** (#396 slice 2 at `99b920b` from both verifiers), so the planned order holds: #460, #396 slice 2, #395 slice 1. Only #395 slice 1: it lands with API 16 and #396 slice 2 merges it and takes 17. The second always mails its merged sha: compare every changed line |
| Numbers | API: `main` 16 and show file 10 since `05bc6c2`. (Before: `main` 15 since `dc5241b`, #395 slice 1 takes 16.) (Before: `main` 14, #396 slice 2 takes 15.) Show file: `main` 9, #395 slice 1 takes 10 |
| Files | `compat-sweep.md` (compatibility code on `main`, 2 Dec), `lanes.md` (the map and the queue), `426-tickets.md`, `396-design.md`, `397-design.md`, `404-design.md`, `406-decisions.md`, `skills.md`. All untracked in this checkout: the lead commits `research/planning/`. **Pull request #462 (closes #461, auto-merge on) commits a snapshot of it.** The planner goes on editing the files here (local `main` is at `0b2cac4`, not pulled): what changed after the snapshot is only here, and a pull of `main` into this checkout will stop on these untracked files. Tell the lead before anybody pulls |

**Hand-over of the second planner session of 2 Dec, at 30% context (about 12:30).** Since then #428 landed (`91ff58d`) and #415 slice c landed (`3016c30`, pull request #451, lane A; the planner gave no go for it and did not check its sha): fourteen landings on 2 Dec and #430 is landing; #431 follows it with its go in advance and merges `main` first (conflict in `catalog.spec.ts`: read its numstat again). #396 slice 2 has the go, its sha has not come yet: read the Eurolite flip and the test numstat when it does. #395 slice 1 is being built. The lead has `compat-sweep.md` and one question in it for the owner (what `GET /version` still answers). A mail watch does not survive the session: start one (row "Waiting for mail").

**Last act of that session:** #377 at `02187ee` is checked (no objection) and has its go in advance for after #431 (mail to `dev-ux`). After each merge of `main` in lane D the builder mails the numstat of `catalog.spec.ts`: read it.

**Third planner session of 2 Dec** (started with `main` at `91ff58d`, #430 in CI as pull request #453): the three compat tickets #454, #455, #456 are placed (row "No compatibility" above). Nothing else changed. Its mail watch ends with the session.

## History

Planner (Fable 5.2), 2026-12-01. Written at about 37% of a 1M context. `main` was at `9b3257d`.

## State

| Job of the brief | State | Where |
|---|---|---|
| 1. Collision map | done, mailed (mail 167) | `lanes.md` |
| 2. Designs for #396, #397, #404 | done, mailed (mail 173) | `396-design.md`, `397-design.md`, `404-design.md` |
| 3. #406 for the owner | done, mailed (mail 173). Not yet on the decisions page: the lead's step | `406-decisions.md` |
| 4. Plan reviews for the real-time core | none asked yet | |
| 5. Keep watching | not started: nothing landed since | `lanes.md`, "Watch list" |
| Lead's addition: #399 against lane B | in `lanes.md`, change 1 to 3, and the #399 row | |
| Lead's addition: skills | done | `skills.md`, `skills/<name>/SKILL.md` (9 drafts) |

Nothing is committed. `research/planning/` is new and untracked: the lead commits it.

## Next

| # | Step |
|---|---|
| 1 | After each landing: run the commands of `skills/lane-check/SKILL.md`, then update the status line, the ticket's row and the watch list of `lanes.md`. Mail the lead one line |
| 2 | Plans to expect: #403 slice a (tap, `crates/engine-core/src/clock.rs:627-653`), #396 slice 3 (`Command::kind()` in `engine-core`), #404 (must change nothing in `engine-core`, `engine`, `rt-thread`, `outputs`), #406 decision 4 (`crates/engine/src/tick.rs:612-616, 690-693`). Answer "plan ok" or the gaps, against `docs/design/theory.md` and the tick rules |
| 3 | When the owner answers #406: check `406-decisions.md`, "After your answers", and tell the lead which tickets to cut |
| 4 | When #399 lands: confirm that it took API 13 and that `Request` is no longer `Copy`, then tell the lead that #396 slice 2 may start |

## Decisions I took, and why

| Decision | Why | Where |
|---|---|---|
| #399 stays in lane C and goes first on the app messages | it was already planned and in work. Moving it would stall lane C | `lanes.md`, change 1 |
| #396 does not generate `commands.ts`. It links each catalog command to an engine command by type | the catalog holds 89 commands that the engine does not have, with words for people | `396-design.md`, slice 1 |
| The wire gets its own four kinds of control. `wire` never depends on `rig` | #393 reshapes the rig's types. The four kinds are the AGENTS.md rule, one to one | `396-design.md`, slice 2 |
| Pick-up lives in a new calc crate `surface`, not in `engine-core`. No `SnapFader` command | the core knows channels only. One rule (value and thumb agree) covers the snap | `404-design.md` |
| #403 slice a takes the variant without auto-return | it keeps owner decision 23. The other variant would need the owner | `lanes.md`, change 8 |
| #395: the part "load a broken mode with a warning" is dropped | allow and flag. Owner decision Q18 | `lanes.md`, change 5 |

No question went to the lead or to the owner.

## Read, so you need not

| Read | Conclusion |
|---|---|
| `crates/wire/src/lib.rs`, `library.rs` | today's API is still the light model (`Light`, `Property`, `Step`). API version 12. The channel cut is #253 |
| `crates/rig/src/lib.rs:107-150`, `channels.rs` on `wip/394` | `compile()` calls `channels::lower()` and keeps the channel config, but drops the compounds. `Patch::mode(fixture)` exists |
| `crates/engine-core/src/project.rs:227-433`, `crates/engine/src/lib.rs:122-162`, `crates/engine-server/src/lib.rs:716-842` | 37 commands, each listed in three more places |
| `crates/engine-core/src/clock.rs:627-653` | one tap moves the beat grid at once. `docs/design/tempo-feeds.md:11` says two taps |
| `research/386-apc-midi/{fable,gemini}/concept.md` | both prototypes use the same pick-up idea. No SysEx on connect for the APC |
| The four reports of the search helpers | folded into `lanes.md`. The reports themselves are gone with this session |

## Pitfalls

| Pitfall | |
|---|---|
| Line numbers in the review issues | many have moved. Open the file |
| `tuios set-window` | this pane has no admin grant. The pane is named `planner` already |
| `tuios read-agent-messages` | needs the full pane id: `-w "$TUIOS_PANE_ID"` |
| Remote `wip/*` branches | many are landed or paused. Count only branches of open issues |

## Not checked

| Claim | Check |
|---|---|
| APC track, scene and Shift note numbers | `research/386-apc-midi/ref/apc/controls.jsonl` |
| The profile fits a Launchpad Mini MK3 and a MIDImix | their makers' references. Slice 1 of #404 must prove it |
| A range in `fixture-library` keeps the picture and the colour of a wheel slot | read `crates/fixture-library/src/model.rs` before #397 slice 2 |
| What `Patch::mode()` gives for a strip from `PatchStrip` | before the types of #396 slice 2 |
| A MIDI library with an allowed licence exists | `scripts/check-licences.mjs`, and vetting |
| QLC+ as a second opinion on controls | nobody opened a file in QLC+ |
| The `fixture-check` script | written, not run end to end. `lane-check` ran. The `regen` commands come from a helper's report |
| The line ranges for #400, #402 and #405 | from the search helpers. I checked the ones quoted in `406-decisions.md` |

## Added 1 Dec, after #413 landed (`main` at `0b2cac4`)

| | |
|---|---|
| Done | Check of the three lanes against the map and the designs: `lanes.md`, section "Check of the three lanes", changes 17 to 20. Mailed to the lead (247) and to each builder (248 to 250) |
| New role | The lead told the builders to send every plan and every sha before landing. Answer the builder by mail and copy the lead one line |
| Next | #393 plan (expect file version 8 and no old-show code, change 17). #368 plan, second version. #398 plan, second version, and its slice 3 plan for `engine-core`. The sha of #399 after round 2 |
| Open, the lead's call | Hold #394 for the old-show code or land it (I advised: land). Who holds the app messages after #399: #398 slice 3 or #396 slice 2. Who builds #415 |
| How I checked merges | `git merge-tree --write-tree --name-only --no-messages A B` with `GIT_OBJECT_DIRECTORY` set to a scratch folder and `GIT_ALTERNATE_OBJECT_DIRECTORIES` set to the repo's objects: the repo is not written |

## Added 1 Dec, evening: the landing queue is the planner's

| | |
|---|---|
| Landed since #413 | #369 (`ad1f14a`), #412 (`c79168b`), #420 (`5a6eb5d`) |
| Running | #399 in pull request #418 at `27fde36`, about 95 minutes of mutants. Nothing pushes to `wip/399` |
| New role | the lead's mail 331: the planner gives lanes and calls the landing order. Each builder waits for a "go" by mail |
| Queue after #418 | #394 (`dev-codex`), #396 slice 1 at `684d3b9` (`dev-codex-2`), #423 (`dev-codex-3`), #415 slice a. All in `lanes.md`, top section |
| Given out | #415 slice a to `dev-codex` (mail 343), #416 plan to `dev-codex-2` (mail 344), #423 plan review to `dev-codex-3` (mail 345: 3 gaps) |
| Next | when #418 merges: mail `dev-codex` the go for #394. After each landing: update `lanes.md`, give the next go. Review the #416 plan (mixer, real-time core) and the #423 plan round 2 when they arrive |
| Board | done by the lead (mail 364): #394 has one card (t189, review), #358 at plan, #359 at review, #423 has card t206. The planner cannot change cards: tuios lets a pane change only the card it holds |
| #416 | plan ok in version 2 as **one landing** (the lead agreed, mail 364). The sha comes to the planner before landing: real-time core |
| #418 | red once for a GitHub reason: the macOS test job got no runner. Fix mailed to `dev-codex-3`: `gh run rerun 46761205356 --failed`, no push |
| Open | #359 waits for the owner (scene "Two pads, same beat": "not sure"). The address of the APC tutorial for #423. Who builds #415 slices b and c |

How I watch #418: a background loop on `gh pr view 418` that ends when the pull request merges or a check turns red.

## Added 2 Dec: three landings, the queue, the UX audit

| | |
|---|---|
| Landed on 2 Dec | #399 (`1ea5fb8`, API 13), #394 (`ebe4657`), #396 slice 1 (`c9a6820`) |
| Queue now | 1. #415 slice a (`dev-codex`): go given, `main` merged in at `632614c`, no pull request yet. 2. #423 (`dev-codex-3`): verdict land, `main` merged in at `1c4ef7c`, waits for its go. 3. #416 (`dev-codex-2`) at `45729a2`: checked by the planner, waits for the verifier's verdict. 4. #368: plan ok, code may start |
| How a go works | when the pull request before it is merged or red: confirm `main`, trial-merge the waiting branches, mail the next builder "go". It merges `main`, verifies, lands, mails the number. Then update `lanes.md` (header, status line, queue table, lane row, watch list) |
| Numbers | API: `main` has 13, #416 takes 14, #396 slice 2 takes 15. Show file: `main` has 7, #416 takes 8, #393 takes 9, #395 takes 10 (the lead gave the planner the numbers, mail 423; lane A told in mail 425) |
| #416 | one landing. A Manual once look that reaches its end leaves nothing (option A, the owner keeps it). The owner's saved show of version 7 is left alone after it lands |
| New job | the lead's mail 424: cut the UX audit #426 (`research/ux-catalog/REPORT.md`) into tickets, map them on the lanes, propose who takes what. The planner opens no issue: the list goes to the lead by mail. Result: `426-tickets.md` |
| Open | #359 waits for the owner. Who builds #415 slices b and c. Old pull requests #379 to #382 and #385 are still open. #398's line "a working recovery button" |

## Added 2 Dec, later: lane D and the tickets of #426

| | |
|---|---|
| Landed | #415 slice a (`2cda4cb`, pull request #427) |
| Queue now | #423 has the go (`1c4ef7c`, a background watch runs on its pull request). Then #416 (`1b5b65e`, waits for the verifier), #398 slices 1, 2 and 5 (`01ae760`, needs the verifier and the lead's yes to a part landing), #368. Lane D's small landings go between, never beside #416 |
| #426 | cut into 15 tickets: `426-tickets.md`. The lead told the planner to open them (mail 436): #428 to #441 are open as sub-issues of #426 with their blockers, #402 is closed into four of them, #374 and #377 have a comment. The script that built the issue bodies is in the session scratchpad, not in the repo |
| Lane D | new builder `dev-ux` (pane `f419aca1`, Opus 5.5), verifier `ux-review-2`. First tickets #429, #439, #435. Plans ok: #429 (two notes), #439 (one note) |
| Lane A | #393 slice 1 plan ok: show file version 9, no API number, three notes (mail 453) |
| Asked the lead | may a landing run beside another one when the two share no file (mail 447). Branch protection does not ask for an up-to-date branch. Until the answer: one at a time |
| Open | the label `ready-for-agent` on #377. The answer on #398's slice 6 texts, which meet #433 |

## Added 2 Dec, night: two landings side by side

| | |
|---|---|
| Rule change | the lead allows two landings side by side when they share no file (trial merge clean, no generated doc in both) and the planner says so in the go. Lane D never beside #416 (mail 461) |
| In flight | #423 is pull request #443 (`e11876a`). #416 has the go beside it (`5a6a649`, verify was running, no pull request seen yet). A background watch runs on each |
| Ready, waiting for #416 to merge | #398 slices 1, 2, 5 and the shell half of 6 at `2b26b43` (shares `docs/engine.md` with #416). Lane D: #429 at `80f10a1`, then #439 at `0c7e9ad` (it will conflict with #416 in `ui/src/catalog/catalog.spec.ts`), one after the other |
| Next go, when #416 merges | #398 to `dev-codex-3` and #429 to `dev-ux` may run side by side: they share no file (trial merge `wip/398` + `wip/429` clean). Check again on the day. Then #439, then #435 |
| Plans | #435 ok in round 2 (mail 491). The lead has one open question from the planner: the wheel moves a fader only while it has the focus (mail 481). No answer means the default stands |
| New | #442 (the window half of #398 slice 6) goes behind #433. #415 slices b and c still wait for #416, #368 and #398, and are given to nobody |

## Added 2 Dec, late: #423 and #416 landed, three goes out

| | |
|---|---|
| Landed | #423 (`4e0ebd6`, pull request #443) and #416 (`8dcb841`, pull request #444). `main` has API 14 and show file version 8 |
| Goes given | #398 slices 1, 2, 5 and the shell half of 6 (`8bd1a9d`, `dev-codex-3`) and #429 (`80f10a1`, `dev-ux`), side by side. No watch runs on them: the builders mail "merged" or "red" |
| Next goes | #439 when #429 has merged. #393 slice 1 (`cae7b00` plus the merge of `main`) when `dev-codex` mails the verdict of `ux-review`: it may run beside the others. #435 after its "held by hand" part and a short re-check |
| Lanes | the lead moved #368 to lane C (`dev-codex-3`, branch `wip/368-local-engine`; the remote `wip/368` is the old pull request #381). Lane B (`dev-codex-2`) plans #396 slice 2 (API 15): its plan comes to the planner, it touches the wire. #368 lands before #396 slice 2 |
| Caught on 2 Dec | #435 at `23072f1` had deleted 62 test cases in `ui/src/kit.test.mjs` (fixed at `f82d1ee`). Worth a look at the test numstat of every sha: `git diff --numstat origin/main...origin/wip/N -- '*test*' '*spec*'` |
| #396 slice 2 | plan at `d697cc1` on `wip/396` reviewed (mail 523): the three questions answered A, A, A. Four gaps: a choice must say what it does (colour, split colour, gobo picture: the model keeps them, `fixture-library/src/model.rs:269-310`), the wire field `head` becomes `cell`, what a run compares, the byte of a fixed choice. Round 2 (`887b3fd`) closed all four: plan ok (mail to `dev-codex-2`), code may start. The sha comes to the planner before landing: read the wire types and the generated `ui/src/engine-api.ts` |

## Added 2 Dec, 06:40: an hour lost to the engine slot

| | |
|---|---|
| What happened | no landing moved for an hour after #416 merged, although #398 and #429 had the go. One run of `dev-codex-3` (`engine-slot cargo test -p engine-server --test process --test api`, for #368) held the machine's one engine slot: the wrapper holds the lock, and each engine that the tests start waits for the same lock. Every verify of every lane waited behind it |
| How to see it | `cat /tmp/bossylights-engine.slot` gives the holder's pid, `ps -o pid,etime,command -p <pid>` says who and for how long. A healthy slot changes hands every few seconds |
| Rule | the planner does not stop another agent's process: mail the owner of the run with the pid, and the lead |
| State | slot free since 06:38. The goes for #398 (`8bd1a9d`) and #429 (`f8c4f3c`) stand, their verifies run. #393 slice 1 has "land after fixes" from `ux-review` (one blocking defect) and still has to merge `main` |

## Added 2 Dec, morning: state at about 07:30

| | |
|---|---|
| In flight | #445 (#398 at `b6dfbb0`: red twice, a Linux-only lint and 7 shell mutants, both fixed, 7 pins in `.cargo/mutants.toml` reported to the lead) and #446 (#429), side by side |
| Next goes | #439 when #446 has merged, then #435 (`34630f4`, verdict land). #368 (`4b3520d`, verdict land) when #445 has merged and `dev-codex-3` mails the sha with `main` merged in. #393 slice 1: `ux-review` said "land after fixes" for `cae7b00`; wait for the new sha and verdict |
| #396 slice 2 | built at `0c026ec`. The planner read the wire types and `ui/src/engine-api.ts`: no objection to the message. The one fix asked is in at `e8b5522` (`guarded()` asks the declared group). No objection left. It waits for the verdict of `ux-review` and lands after #368, #393 slice 1 and #398: at its go it merges `main` and flips the Eurolite row to five colour parts |
| Watch | the generated `Cell` type and the UI's own `Cell` (behaviour table) will meet in #397 |

## Added 2 Dec, about 08:30

| | |
|---|---|
| Landed since | #429 (`89f8d2d`, pull request #446) and #398 slices 1, 2, 5 and the shell half of 6 (`684943f`, pull request #445). Eight landings on 2 Dec |
| In flight, side by side | #447 (#439 at `ab714d6`, lane D) and #448 (#368 at `c332874`, lane C: about an hour of `engine-server` mutants, nothing pushes to it) |
| Next goes | #435 to `dev-ux` when #447 has merged (it has #429 merged in at `3286933`; ask for the test numstat again after the next merge). #393 slice 1 (`7ed50f0`) to `dev-codex` when it mails the verdict of round 2: it may land beside the others. #396 slice 2 (`e8b5522`) to `dev-codex-2` after #448 and #393 slice 1 have merged and its verifier says land |
| After #448 | #398 slices 3 and 4 may start (`dev-codex-3`), #415 slice b is free of #368 (still not given), the old pull requests #379 to #382 and #385 can be closed by the lead |

## Added 2 Dec, about 09:15

| | |
|---|---|
| Landed since | #439 (`259bb74`, pull request #447). Nine landings on 2 Dec |
| In flight, side by side | #448 (#368 at `c332874`, lane C), #450 (#393 slice 1 at `07223db`, lane A), #449 (#435 at `e46f9b9`, lane D). No watch runs: each builder mails "merged" or "red" |
| Learned | `npm run land` asks for `main` in the branch at the moment of landing: a go always means "merge `main`, verify, land", also when no file is shared. Once the pull request is open, `main` may move under it (branch protection is not strict) |
| Next goes | #396 slice 2 (`e8b5522`, lane B) when #448 and #450 have merged and `ux-review` says land. Lane D got its next four tickets (#428, #430, #431, #377; then #432): their plans come to the planner |
| After #448 | #398 slices 3 and 4 may start, #415 slice b is free of #368 |
