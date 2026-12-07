# #499 part 5: report of the build (3 Dec)

Branch `wip/499-skills`, worktree `/Users/abossard/Desktop/projects/wip-499-skills`, from `origin/main` at `c1543931`. Not pushed. The plan is the section "Slice 5: the 4 pstack skills, unchanged and pinned" in `plans/499.md`.

## Commits

| Commit | What |
|---|---|
| `5a6ef2c2` | the plan of slice 5 |
| `1ea27f33` | the answers to the 7 gaps of the plan check |
| `d6a308ba` | the build: 4 skills (7 files, 4 links), lock entries, `.agents/LICENSE-pstack`, the check, the docs |
| `c55f1e14` | the "Seen red" table in the plan |
| `78a677ab` | the changes of the Opus code check (MERGE AFTER CHANGES, 1 must, 7 should) |

## The 7 gaps of the plan check

Plan check: `.claude/decisions/crew/reports/499-part5-plan-check.md` (Opus).

| # | Gap | Answer |
|---|---|---|
| 1 | W4 made a new rule; W8 is a choice | W4 is open for the owner (section "Open for the owner"). W8 is marked as the planner's choice |
| 2 | no row for "add or drop a rule" | W12 |
| 3 | W3 named the fix rounds | W3 now: one ticket, one branch, a plan before code. A new check or rule is its own ticket |
| 4 | the step of each skill was not where the agent reads it | a table of steps. One pointer line in `ticket-plan`, `build-and-test` and `verify-branch` (none is in `skills-lock.json`). The loading sentence is correct now: Claude Code loads by description, Codex loads the 3 principles only by name |
| 5 | the fix text of L2 | `git restore .agents/skills/<name>` |
| 6 | a missing link of a pinned skill | L11: `lockFindings` uses the link check of `skillFindings` |
| 7 | the false text for an index row; open cells | IX1 (`index: <name> is pinned in skills-lock.json: a pinned skill has no row`), L10 (order files, link, pin), LC5 (a `LICENCES` source that the lock does not hold: no finding) |

## W4 and W8, as written in `docs/agents/owner-rules.md`, "Skills from pstack"

- W4, `correct`: "an exception has a reason, an expiry date and a human's approval". Ours: "open for the owner (#557). Until the owner decides: an exception names its issue and quotes the owner's own word (a `verified_human` answer). The issue is the expiry: when it closes, the exception goes."
- W8, `principle-build-the-lever`: "a script for each task that is not trivial". Ours: "the planner's choice: a new script follows `docs/coding.md`, has table tests, and is in the plan."

## The 8 findings of the Opus code check

Check: `.claude/decisions/crew/reports/499-part5-check.md`, at `c55f1e14`. All 8 are in `78a677ab`.

| # | Finding | Answer |
|---|---|---|
| 1 (must) | no `new Set` in `licenceFindings` stayed green | LC2 has two entries of one source and expects one line. The plant turns it red |
| 2 | L9 had no L5 and no L6 finding | L9 has a finding of L2, L3, L5, L6 and L8 |
| 3 | no `^`, and capital hex, stayed green | two L6 cases: 41 characters, capital letters. Each plant turns its case red |
| 4 | W6 read against the skill | "a heavy run writes all its output to a file. The exit code is the proof. Read the tail for the cause" |
| 5 | no row for a runtime check | W13: never on the output thread or in the real-time core. A check runs in a test or in CI |
| 6 | W4 had no place for the question | #557 in W4, in "Open for the owner" and in this report. The interim text stays: the planner confirms it |
| 7 | the PR draft said too much | corrected below |
| 8 | the head comment of `check-skills.mjs` had 35 words | two sentences, 22 and 17 words. `d6a308ba` is not rewritten: the squash message of `land` replaces its subject |

## Seen red (by hand, at `d6a308ba`, each break taken back)

| Break | `node scripts/check-skills.mjs` |
|---|---|
| one byte in `correct/SKILL.md` | `correct: the files differ from skills-lock.json. Never edit a pinned skill: git restore .agents/skills/correct`, exit 1 |
| one byte in `stop-slop/SKILL.md` (bossycode) | the same line for `stop-slop`, exit 1 |
| no `ref` | `correct: michael-denyer/pstack-claude has no ref: add it with @<full sha>`, exit 1 |
| short `ref` | `correct: ref c5c8417 is not a full sha of 40 characters`, exit 1 |
| `ref` = `main` | `correct: ref main is not commit c5c8417a...`, exit 1 |
| no folder | `principle-build-the-lever: no folder in .agents/skills` and the line of `claudeOnlyFindings`, exit 1 |
| no link | `correct: .claude/skills/correct is missing, not a link to ../../.agents/skills/correct`, exit 1 |
| changed licence | `michael-denyer/pstack-claude: .agents/LICENSE-pstack is not the licence of the source`, exit 1 |
| no licence | `michael-denyer/pstack-claude: no .agents/LICENSE-pstack`, exit 1 |
| a source not in `LICENCES` | `someone/skills: no licence file in LICENCES`, exit 1 |
| index row for `correct` | `index: correct is pinned in skills-lock.json: a pinned skill has no row`, exit 1 |

9 plants in the calculations (sort, CRLF, binary, `metadata.json`, a left-out folder below the top, a `ref` for bossycode, the order, the licence line, the index text): each turned 1 to 4 table tests red.

"Unchanged" on the final tree: `git hash-object` of the 7 files equals the blob shas of the tree at `c5c8417aea6bac28da9b9166f85d143f61d2b2ca`, 7 of 7. `npm run skills:update` after the first copy: "All project skills are up to date". The 8 bossycode folders pass the new hash check with no change.

## `npm run test:checks`, the end

At `78a677ab`:

```
ℹ pass 1467
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
488 crates, 298 npm packages, 2 fonts, 0 refused
14 crates, 70 ui files, 0 violations
```

Exit 0. The worktree first had no `node_modules`: `scripts/inventory.test.mjs` failed on `vite`, on `origin/main` too. `npm ci` corrected it.

## Not checked

- `npm test`, `npm run verify`, cargo, Playwright: not run (the engine slot was in use).
- How Claude Code and Codex load the 4 skills: from the documented behaviour only, no harness trial.
- `skills:update` on the CI runner: which agent folders it writes there.
- The tool version after `skills@1.9.0`.
- The text of the owner-rules section and the pointer lines: no STE check by a second reader.

## Draft of the pull request message

The owner gets 4 skills from pstack in this repository, unchanged.
- `correct`, `principle-prove-it-works`, `principle-build-the-lever`, `principle-encode-lessons-in-structure`, at the pstack commit `c5c8417a`.
- `npm run skills:update` keeps that commit. It does not change.
- The MIT licence of pstack is in `.agents/LICENSE-pstack`, with both copyright lines.
- `npm test` fails when a pstack skill is edited, has lost its link or its pin, or has no licence.
- The 8 bossycode skills get the same file, link and licence check. Their pin still moves with `skills:update`.
- Where a skill and our rules differ, our rule wins: `docs/agents/owner-rules.md`, "Skills from pstack".
- The last line of `AGENTS.md` names pstack. `ticket-plan`, `build-and-test` and `verify-branch` each point to the skill of their step.
- One open question for the owner: #557, who approves an exception to a check.
- No skill is named `verify`.

(#499 part 5)
