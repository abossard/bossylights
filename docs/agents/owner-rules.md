# The owner's standing rules

Rules `AGENTS.md` does not state. Only the owner or the planner changes one.

## Crew

| Rule | Why | Since |
|---|---|---|
| Claude writes all code. Never a `TODO(human)` or "Learn by Doing". A design choice in code: make it and name it, or ask with options | the owner writes no code | 30 Nov |
| Builders are Claude and write all code. UX checks may come from Copilot (Gemini) panes; code checks from Opus or the `checker` | Codex and Copilot builds kept coming back; Gemini judges screens well | 21 Nov, 2 Dec |
| Long window for every agent (`[1m]`). Builders and lead: Opus 5.5 high (xhigh for the real-time core). Fable only for the planner. Always pass `--model` | the long window holds a whole ticket; Fable for long-horizon planning only | 25 Nov, 1 Dec, 2 Dec |
| At most 4 workers at once. Hand over at 30% context | token and quota burn | 20 Nov |

## Product

| Rule | Why | Since |
|---|---|---|
| No backward compatibility: no old shows, file versions, migration or version gate. Never ask about old shows | no real shows yet | 21 Nov |
| Pressed is pressed. A late beat press starts when the engine sees it. A press goes first, even behind a pending edit | "make it very simple" | 22 Nov |
| Shared addresses are allowed and shown as a clash: the one exception to "No invalid project state" | the owner's exception | decisions page |
| Size: 1,024 universes and 16 outputs | | 24 Nov |
| No fixed millisecond delay limit, not in a test, the scorecard or the product. The engine reports its delay accurately and names what it leaves out | the user and the showrunner judge delay | 25 Nov |
| The product sleeps by default and spins only where the measured delay needs it | it never blocks the machine | 25 Nov (#318) |
| The example rig is the owner's real lights in a Bossylights show file (#202, #275). Only QLC+ fixture files are product inputs from QLC+ | Bossylights does not import QLC+ workspaces (#88) | 3 Dec |

## Verification

| Rule | What to use |
|---|---|
| Verify the result as the user would (#632). The verifier does not read source code or a diff | Use the real app or send the same input that the user's controller sends. Check the visible result or the bytes that the real output sends. |
| Use expected answers that do not come from the implementation or from QLC+ behavior | Use hand tables, fixture files and manuals, standards, catalog rows, and the owner's words. |
| Verify a crew change as a crew member would | Use the documented steps in a fresh pane. Check the result and that a planted mistake fails where a test should detect it. |

## Machine

| Rule | Why | Since |
|---|---|---|
| Never wait for a quiet machine, retry or raise a limit because of load | results under load are the real ones | 25 Nov |
| No artificial load: no `yes`, CPU burners, stress tools or extra suite copies. Not to reproduce, not to prove, not in a checker copy. A load flake is fixed by its cause, proven by plain repeated runs | the Mac is the owner's working machine | 25 Nov |
| A heavy run (`npm test`, `verify`, `mutants`, a whole suite in a checker copy) starts as `nice -n 15 env CARGO_BUILD_JOBS=4 <command>`. One heavy run per worker, checker included | the Mac nearly froze | 25 Nov |
| Test engines stay as real as the product, real-time priority included. No load gates or CPU assertions in tests | real-time tests are wanted | 25 Nov (#319) |
| Stop only your own processes: by task id, or PIDs whose command line holds your sha or worktree. Never `pkill` by name | a `pkill` killed another worker's mutants | 24 Nov |

## Talking

| Rule | Why | Since |
|---|---|---|
| Chat with the owner: no ticket numbers, milestone codes or engine terms without a one-line meaning. A new term goes into `GLOSSARY.md` | the owner follows the result | 20 Nov |
| No AI attribution. Never push `main` by hand, force-push, delete someone's work, or create issues in another repository | | standing |
| Simplified Technical English (ASD-STE100) for public text: issues, pull requests, commits, review comments, README, every artifact page. Terms in `GLOSSARY.md` stay. Not product docs, not crew mail: the skill [public-text](../../.agents/skills/public-text/SKILL.md) | non-native readers and translation tools read it one way | 2 Dec |

## Skills from pstack

The skills `correct`, `principle-prove-it-works`, `principle-build-the-lever` and `principle-encode-lessons-in-structure` are copies from pstack, unchanged (`skills-lock.json`). Claude Code loads them by their description. Codex loads the 3 principles only when a prompt names them. Where a skill and our rule differ, our rule wins.

| Skill | Step |
|---|---|
| `principle-build-the-lever` | the plan, part Files: the tool that does the work or proves it (`ticket-plan`) |
| `principle-encode-lessons-in-structure` | a correction that comes a second time: a check, not more text (`build-and-test`) |
| `correct` | the owner corrects you (`build-and-test`) |
| `principle-prove-it-works` | before `verify`, step 3 (`verify-branch`) |

| Skill says | Our rule |
|---|---|
| `correct`: a rule table in the agent instruction file | the table is `docs/agents/rules.md`. `AGENTS.md` keeps 580 words |
| `correct`: the frequent classes now, one commit each | one ticket, one branch, a plan first. `land` squashes |
| `correct`: fix it at the highest level in the same change | one ticket, one branch, and a plan before code (`start-ticket`, `ticket-plan`). The fix of the mistake stays in the ticket when its plan covers it. A new check or rule is its own ticket with its own plan |
| `correct`: an exception has a reason, an expiry date and a human's approval | open for the owner (#557). Until the owner decides: an exception names its issue and quotes the owner's own word (a `verified_human` answer). The issue is the expiry: when it closes, the exception goes |
| `correct`: add the rule when the operator corrects you; drop a rule once its mistake cannot occur | propose a new or dropped rule to the planner. Only the owner or the planner changes a rule. `docs/agents/rules.md` has one row for each rule of `AGENTS.md` |
| `principle-prove-it-works`: run the feature | a suite that starts the real app runs in `engine-slot`. A heavy run follows "Machine" above |
| `principle-prove-it-works`: truncated output proves nothing | a heavy run writes all its output to a file. The exit code is the proof. Read the tail for the cause |
| `principle-prove-it-works`: before you declare done | done is `npm run verify`, the checker, then `land` |
| `principle-build-the-lever`: a script for each task that is not trivial | the planner's choice: a new script follows `docs/coding.md`, has table tests, and is in the plan |
| `principle-build-the-lever`: a skill that the delegates read | a new skill is a local skill with its index row. A pinned skill is never edited |
| `principle-build-the-lever`: fan out to delegates | the crew roles decide who works (`docs/agents/orchestration.md`) |
| `principle-encode-lessons-in-structure`: make the instruction more prominent | `AGENTS.md` has a limit of 580 words. Longer text goes in another file |
| `principle-encode-lessons-in-structure`: a runtime check | never on the output thread or in the real-time core: the output thread never blocks, locks or allocates (`AGENTS.md`, Rules). A check runs in a test or in CI |
