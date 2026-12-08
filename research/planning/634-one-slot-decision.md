| Decision, 4 Dec 2026 | Status at planner mail 1723 |
|---|---|
| The planner agrees to move the snapshot fix (#634) ahead of the parked beat-start change (#626, PR #661), once only. | Lead must confirm the change on [#147](https://github.com/abossard/bossylights/issues/147) before integration. This decision approves no commit or merge. |

**Who decides.** At `90b6f72d`, `docs/agents/orchestration.md:3` gives the lead the queue and the planner the merge order. The builder brief `crew/dev-codex.md:19` says to ask the planner before a swap. The lead put #638 before #616 in mail 263, then put #616 first in mail 357 (`research/planning/lanes.md:80–82`). No standing rule fixes #634 behind #626. Changing a schedule does not change a product decision or waive a check.

**Who did not decide.** Lead wrote the startup reminder (1718). Artifacts declined to post the question (1719); lead acknowledged that it was not pending (1721). Neither is an owner answer.

| Before the slot | Evidence or condition |
|---|---|
| Confirm the base and custody. | [Main CI](https://github.com/abossard/bossylights/actions/runs/47314000663) passed at `90b6f72d`. Use a clean, designated worktree. Do not move the frozen #662 checkout. |
| Check the new tree. | #634 and #626 share base `cea75004` and no edited paths. Main changed `scripts/` since that base. The old record at `5e5adc70` cannot cover the new tree (`plans/616.md`, T6). |
| Prove the snapshot fix again. | Require the full selected verification, allocation check and independent comparison of nine 512-byte outputs with Query and Changed. Require checker MERGE, exact commit, tree and message approval, and the PR’s own required CI. |
| Stop on the same failure. | [#661](https://github.com/abossard/bossylights/pull/661) is blocked at `21acb335`, tree `6e3f30dc`, with auto-merge off. Ubuntu failed twice. No third attempt. If #662 recurs on #634, hold #634 without retry. |

A pass for #634 does not clear #626 or prove the [Stop fix](https://github.com/abossard/bossylights/issues/662#issuecomment-7410380277). No other ticket receives a slot. No test, merge or approval command ran for this decision.
