# Planner hand-over after the #626 approval and Ubuntu failure

| First check | Expected | If different |
|---|---|---|
| Read unread mail, then check PR #661, issue #662 and remote `main`. | #661 open at `21acb335`, approved tree `6e3f30dc`; main `90b6f72d`. On Ubuntu the unchanged test at `stop_send.rs:280` saw a reset after Stop. | If #661 merged, compare its GitHub merge tree with `6e3f30dc` and tell lead before updating the lane map. A second CI failure holds the slot; no extra retry. |

## State

Fixed pane `planner`, lead `dc668f17`, owner relay `artifacts`. The planner has no card or product branch. The shared main checkout is dirty and deliberately older than remote main. Do not fast-forward it, stash, clean it, make a worktree, commit, land, run live crew tests, or edit the session transcript. The lead coordinates session changes. Use one foreground `tuios wait-for agent-message -w "$TUIOS_PANE_ID" --timeout 3000000` when idle.

## Done

| Change | Evidence and decision |
|---|---|
| #632 A, #516 Parts 1 and 2, #604 | #654 merged `6ffd09a5` (tree `4cc15199`); #657 merged `63307f8b` (`317fba2a`); #649 merged `a0fdeb7e` (`878da1b2`); #659 merged `90b6f72d` (`b0f0fcde`). Each merge tree matched its exact approval. No live watcher activation. |
| #626 | Approved integrated `21acb335` / `6e3f30dc`, message `/tmp/bossylights-626-land.YesquF`, identical to `crew/messages/626-approved-text.md`. Four selected checks passed. The allocator observer is separate from DDP `0/0/1/0`. All three deliberate faults failed. Approval mail 1462. |
| #634, #614 A, #434 | Approved `5e5adc70` / `c196f2d6`, `638554bf` / `8930b849`, and `60803cf8` / `4a4ad1bf`, respectively. Later slots stay with lead. #614 B is not approved. |
| #635 | Approved integrated `39616b36` / `de495890`, `/tmp/wip-635-land-message.txt`. The actual window had 217 minus 41 = 176 paired handoffs and 176 in Health. A release DDP packet carried 197. USB used a test finder, not physical hardware. Mail 1358. |
| #523 | Approved `04b56616` / `b197df8a`, `crew/reports/523-merge-04b56616.txt`, mail 1487. DDP 192 then 64; dimmer/fine at 126/127, not Frost 118/119. No slot assigned. |

## Next

| Lane | Next action |
|---|---|
| Landing | #626 holds the slot. #634 is next, not automatically authorized to merge. Lead owns integration and the slot. Keep exact head, tree, verify record, independent verdict and message together. |
| A, #655 / #658 | Both parked. The original CI selected a dark frame. Two later runs lacked a frame. One replay under the corrected #658 plan found green as capture 2 and did not reproduce the failure; the final cut was incomplete. No cause, fix, patch approval or further run. Proposed independent #540 row 2 (D9, clock measurement only) to lead in mail 1489; not an assignment until lead confirms. |
| B | #588 plan `6cc44f12`: both checks pass. Only the production TCP default awaits owner decision. #309 tooling at `01684d03`: only scoped checks, no final verify or night result. Both readers passed the G1–G3 correction at `b9618102` / `ee718d80`. Lead cleared B to build in mail 1504. No merge slot or nightly result. |
| C | Lead accepted #523 custody (mail 1496). Planner confirmed #662 is eligible for a plan on the saved Ubuntu log and `tests/api/stop_send.rs:272–289`. No test run or code change. #455 has no live writer. Its remaining import and version route are separate from Controls and B's listener. |
| Catalog | #436 at `583caa59` passed both plan reviews. Wait for the owner's decision on the export and #434 to merge. #437 at `da4ed346` passed both reviews; owner artwork and shared-file clearance still gate code. No catalog change was found that avoids the held files. |
| Tools | #547 candidate `ca1753f8` passed its data and termination checks; two discovery lists remain unverified. #660 proposes an isolated kit, not permission to send or dispatch CI. #307 (`t114`, table tests of the wire Health states only) reserved after lead accepts #547 custody. |

## Decisions

| Rule | Source |
|---|---|
| Build availability is separate from merge order. Preserve a clean pushed branch and transfer its evidence before reusing a checkout. No moving a running session or detaching around a guard. | Lead 935, 1196; #656. |
| No owner decision by an agent. Send choices to lead for the artifacts relay. No local edit of a pinned skill to change model assignments; #631 supersedes stale historical Claude/Opus instructions. | Lead 1486; #631 comment 7409227207. |
| On a shared index, a worker records one actual repository question, the index SHA, ticket SHA and a confirmed citation. Git settles overlap. No search quota, no new index per worktree and no code index for an independent functional verifier. | Lead 961; guidance `747b06b0`. |
| Keep #631 post-restart dispatch, #614 B, #642 live VirtualDJ work, live watcher activation and #519 outside this assignment. | Earlier hand-over 886 and current lane map. |

## Read so you need not

| Source | Conclusion |
|---|---|
| `research/planning/lanes.md`, current rows first | Exact reservations, approvals, #309 G1–G3, and the remaining owner gates. Older rows are history, not a second merge queue. |
| `crew/reports/626-functional-21acb335.md` and `626-int-21acb335-evidence/` | Three negative controls detected; allocation measurement is separate from network output. |
| `crew/reports/635-functional-39616b36.md`, `523-functional-04b56616.md` | Integrated evidence, not a parent run. The older #635 raw addendum on `3335c5ce` did not prove endpoint equality. |
| #658 comment 7409022215 and `research/planning/658-plan-review.md` | The corrected paper plan kept raw green separate from an unverified anchor. One authorized replay passed; no causal conclusion. |
| `research/planning/2026-12-04-planner-restart-886.md` | Previous seven-section hand-over. Preserve it and the other uncommitted planning files. |

## Pitfalls

A document-only change on the ticket does not make a broad change on main irrelevant to verification. Check #616 reach and the actual integrated tree. Do not claim a queued stream was written, that a test finder witnessed physical USB, or that pixels prove readability on a physically dimmed display. Do not start a full run merely to produce a missing notification or repeat a test until green.

## Not checked

No physical DMX, full-night show, safe isolated discovery-list capture, VirtualDJ trace, live crew activation, or #614 Part B restart proof. No first scheduled #309 outcome. No #626 merge or #634 slot release was confirmed when this record was written.
