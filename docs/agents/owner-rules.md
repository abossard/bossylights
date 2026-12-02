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
| The example rig is the owner's real lights from their QLC+ workspaces, loaded as a real show | nothing fake is reachable | 20 Nov |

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
