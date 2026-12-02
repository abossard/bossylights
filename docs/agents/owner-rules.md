# The owner's standing rules

`AGENTS.md` (Rules, Workflow, How to write) and `docs/coding.md` come first. This file holds only the owner's rules they do not state. A rule changes only by the owner or the planner.

## Who writes and checks

| Rule | Why | Since |
|---|---|---|
| Claude writes all code. Never a `TODO(human)` or "Learn by Doing" for the owner. A design choice inside code: make it and name it in one line, or ask a plain question with options | the owner writes no code | 30 Nov |
| Every check comes from Opus: the `checker` planting breaks in a clean copy. No Codex or Copilot builds or second looks | Codex rounds kept coming back | 21 Nov |
| Every role runs Opus 5.5: planner xhigh, lead high, worker high (xhigh for the real-time core). No Fable. Always pass `--model` | new sessions default to Fable | 25 Nov |
| At most 4 workers at once | token and quota burn | 20 Nov |
| Hand over at 30% context (about 300k), workers and lead | token and quota burn | 20 Nov |

## The product

| Rule | Why | Since |
|---|---|---|
| No backward compatibility: no old shows, file versions or migration. Never ask about old shows | there are no real shows yet: only look forward | 21 Nov |
| Simplest behaviour: pressed is pressed. A late beat press starts when the engine sees it. A press goes first, even behind a pending edit | "make it very simple, don't over think it" | 22 Nov |
| Shared addresses are allowed and shown as a clash: the one exception to "No invalid project state" | the owner's own exception | decisions page |
| Size: 1,024 universes and 16 outputs | | 24 Nov |
| Delay: no fixed millisecond limit, not in a test, the scorecard or the product. The engine reports its delay accurately to the user and every API caller and names what it leaves out | how much delay is acceptable is up to the user and the showrunner | 25 Nov |
| The product sleeps by default and spins only where the measured delay needs it. Efficiency through clean code, profiling and tuning | Bossylights never blocks the machine | 25 Nov (#318) |
| The example rig is the owner's real lights from their QLC+ workspaces, loaded as a real show. No demo mode | nothing fake is reachable | 20 Nov |

## The machine

| Rule | Why | Since |
|---|---|---|
| Machine load is normal: ignore it. Never wait for a quiet machine, retry or raise a limit because of it | the Mac always runs other tools; results under load are the real ones | 20 Nov, sharpened 25 Nov |
| No artificial load: no `yes`, CPU burners, stress tools or extra copies of a suite to make load. Not to reproduce, not to prove, not in a checker copy. A load flake is fixed by its cause, proven by the plain test run many times one after the other | the Mac is the owner's working machine | 25 Nov |
| A heavy run (`npm test`, `npm run verify`, `npm run mutants`, a whole suite in a checker copy) starts as `nice -n 15 env CARGO_BUILD_JOBS=4 <command>`. One heavy run per worker at a time, the checker's included. Goes when the scripts do it themselves (#313) | the Mac nearly froze with four workers | 25 Nov |
| Test engines stay as real as the product, real-time priority included. Never make them less real to save load. No load gates or CPU assertions in tests | real-time core tests are wanted | 25 Nov (#319) |
| Stop only your own processes: by task id, or PIDs whose command line holds your sha or worktree. Never `pkill` by tool name | a broad `pkill` killed another worker's mutants run | 24 Nov |

## Talking and tools

| Rule | Why | Since |
|---|---|---|
| Plain words to the owner in chat: no ticket numbers, milestone codes or engine terms without a one-line meaning. A new term goes into `GLOSSARY.md`. Issues, PRs and docs may keep ids | the owner follows the result, not the machinery | 20 Nov |
| Public text in Simplified Technical English (ASD-STE100): issues, pull requests, commits, review comments, README, cockpit. Not product docs, not crew mail. Rule card: `docs/agents/ste.md` | non-native readers and translation tools read it one way | 2 Dec |
| No AI attribution: no `Co-Authored-By`, no "Generated with" | | standing |
| Never push `main` by hand, force-push, delete someone's work, or create issues in another repository | | standing |
| JSON: `jq`, never grep or sed | | standing |
| Tool output to a file, show only the tail or the failures | keeps contexts small | standing |
