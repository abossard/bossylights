# Planner hand-over, after the two exact approvals (lead mail 886)

| First check | Expected result | If different |
|---|---|---|
| Read planner mail, then check [PR #654](https://github.com/abossard/bossylights/pull/654) and `origin/main`. | At hand-over, #654 was open at `f9241971`; `main` was `cea75004`. | A merge of #654 must have tree `4cc15199`. Report it to the lead before updating the lane map. A different tree is not approved. |

## State

`planner` in `bossy-crew`; no card, product branch, verify job or live probe. The lead is `lead` (`dc668f17`), the owner relay is `artifacts` (`fe0f33b8`). The lead coordinates any restart. Keep the fixed pane name. The shared main checkout stays at its local revision; `origin/main` includes #653.

## Done

| Ticket | Result |
|---|---|
| #589 | #652 merged at `27cbc975`, tree matches the approved `0b343716`. |
| #583 | #653 merged at `cea75004`, tree `0c6f8990` equals approved `00c4bf59`. Exact functional capture: 40/40 two-output and 12/12 three-output cycles aligned. Released `tick.rs` to #634. |
| #632 A | Approved `f9241971`, tree `4cc15199`, mail 883. Eight suites passed. Independent real-app check: 160/160, 518 DDP packets; both planted errors detected. PR #654 open. No claim about physical hardware or a full night. |
| #604 | Approved `16daed69`, tree `88e32283`, `crew/reports/604-message.md`, mail 791. Docs only. Independent release check 3/3, DDP levels 201–206 and no late DDP after Stop. Slot after #649. |
| #626 | Approved `8d1cdbb3`, tree `f590f2dc`, message `/tmp/bossylights-626-land.YesquF`, mail 884. Four selected checks; independent allocator test 4/4 and beat tests 7/7; three deliberate errors failed. Slot after #604. |

## Next

| Order or lane | Action |
|---|---|
| Landing queue | #632 A (#654), #516, #649, #604, #626. The lead assigns each slot. Approval of a future slot does not authorize merging main or opening a PR. |
| #634, Area C | Plan `e833124b`. Old engine sent VR8 `80 80 00 10` but Query showed zeros at the same marker. #583 merged. First verify at `0fbae60d` found a scorecard assertion expecting zero for a released channel under a Wave. Mail 869 permits a test-only correction: assert four hold bits, three final held bytes; keep all work and queue counts. Await exact verify and independent release evidence. |
| #642, VirtualDJ | Pre-trace PLAN OK at `dd1fe644`. No product code or live action authorized. Ask the lead for startup, Bonjour scope and trace authority. T1–T6 and post-trace review precede code. #643–#646 follow; keep full integration scope. |
| #614, hand-over command | Part A plan OK `482b7aaf`: validate and compact copies only. Keep both archive generations, preserve a prior lane archive on a no-op, omit an absent one. No live planner file changes. B retains restart, dependent on supported #631 start and complete second turn in the same disposable session. |
| #631 and #516 | #631 B exact `5bbc1653` verify 8/8. A separate disposable shell lost its Freehand binding before dispatch in 3 runs; no second provider call (mail 868). Do not relax the identity check or infer live readiness. Check independent verdict and scope before approval. #516 and draft #649 stay separate from live activation. |
| #588 and #531 part 2 | #588 read-only plan until lead assignment after #604. Coordinate shared server entry point with #642 and docs with #634. #531 part 2 stays a draft: it shares tick, snapshot and docs with #634 and the allocation test with #626. |

## Decisions

| Decision | Source |
|---|---|
| No numeric version bump or compatibility gate for #634. Use the matching build to prove Query, Changed and DDP. | Owner [#455](https://github.com/abossard/bossylights/issues/455), merged #628; mails 765, 769. This supersedes planner mail 751. |
| A verifier runs the exact candidate in a clean copy. The planner checks the tree, diff and message. | #631, `verify-working-software`, #583 exact addendum. Do not pass off a parent run as one on the merged commit. |
| No new worktree for independent evidence. Reuse clean released checkouts; an archive is enough for a release build. | Owner limit, #631; #583/#604/#626 reports. No planner worktree removal or skill tests. |
| Asset and runtime safety | No live VirtualDJ control, crew restart, name change, or archive installation from these plans. No work on #519. |

## Read so you need not

| Source | Conclusion |
|---|---|
| `research/planning/HANDOVER.md`, **Start here** only; `research/planning/lanes.md`, top rows | Prior decisions and owners. Preserve uncommitted contents. |
| `.claude/decisions/crew/reports/{583-check,604-functional-check,626-check,632-functional-f9241971}.md` | Exact evidence for the four latest reviews. The 632 report distinguishes real observed failures from missing evidence. |
| `plans/634.md` at `e833124b`; `plans/642.md` at `dd1fe644` | Mixed snapshot contract and bridge investigation gates. Written bridge plan is not product approval. |
| #147 handover and lead mails 819, 820, 886 | Dirty main could not fast-forward. The lead stopped without changing it. This separate hand-over does not replace the shared files. |

## Pitfalls

Run `verify` in the candidate's clean checkout; never edit it while verify runs. For landing, the caller needs current land scripts and the shared Git common directory. A checked-out target must have the expected `wip-<ticket>` folder. Do not detach merely to bypass the dirty/name guard. For #626 the builder asked the lead about preserving the old path (mail 888); the lead decides, not the planner. No landing if the gate refuses.

Approval mail to a builder includes “Auto-merge on” only with the approval line, exact SHA, message and slot. A changed head requires fresh exact confirmation. Do not assume an open PR merged. Read mail after each step, then use one foreground mail wait when idle.

## Not checked

No physical DMX, full-night show, product VirtualDJ trace, live crew restart, or #614 Part B second turn succeeded in this session. #632 A is not approval for its later parts. No planner-run tests or profiles of skills. Do not discard the local changes to make Repowise current. The lead owns checkout coordination.
