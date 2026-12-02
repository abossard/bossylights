# AGENTS.md

Bossylights: an open-source lighting desk, easy first, deep on request. Rust engine, web UI in a Tauri shell, Apache-2.0. Status: the owner's [cockpit](https://claude.ai/artifact/RFGnHgq9gcwYVJdaRWJcBt).

## Commands with a trap

| Command | Trap |
|---|---|
| `npm test` | runs everything CI runs |
| `npm run verify -- <sha>` | run it in the branch's own clean worktree. Never edit that worktree while it runs. It records the tree for `land` |
| `npm run land -- wip/<ticket> <msg-file>` | run it from another checkout: it refuses inside the branch's worktree |
| `engine-slot` | wraps only suites that start the real app. Never wrap `cargo test`: crate tests take the slot themselves, a wrap deadlocks |

## Rules

- Code: `docs/coding.md`, read before writing or reviewing code. Allowed edges: `scripts/layers.mjs`; a new crate or ui file goes there first.
- One engine, one API, no UI in the engine. The engine is its own process and outlives the window.
- The output thread never blocks, locks or allocates, and runs real-time. A press is in the very next frame. Each output has its own rate (`docs/design/theory.md`).
- Every feature has an end-to-end test that checks DMX output. A test holds at most one engine, and every test engine waits for the machine's one engine slot.
- Apache-2.0 only: no GPL or AGPL code or dependencies. Ideas from BlinderKitten, Chataigne and Mizer are fine, their code is not.
- Words: looks, pads in the default view. Desk words: Playback, Patch, Show file, Looks, Tempo. A song has one show. QLC+ head = cell (`GLOSSARY.md`).
- Who wins between two values for one channel is decided only in the Mixer table (`docs/design/who-wins.md`).
- The engine is a channel manager: channels, their metadata and types, compound types in the API (X/Y, RGB, CMYK, RGBW). Never a "light". 1 byte per channel; coarse and fine move as one 16-bit value. Fixtures are data, no shape assumed (#239).
- Outputs are adapters over one channel space: DMX USB, Art-Net, sACN as 512-slot universes, DDP as one stream.
- Every control comes from fixture metadata (colour picker, X/Y pad, named ranges as buttons, faders); never a raw number only.
- Nothing mocked, demo or half-working is reachable in the app.
- Identify only, no Test output. Haze, strobe, sound and macro channels move only when a look or a hand sets them.
- No invalid project state: refuse the command, and a later command that would break it. Never allow and flag.
- Machine load is normal: never hold, delay or stop work because of it.
- No product UI ticket starts before its controls are approved in the storyboard catalog (#102).
- A map item (issue labelled `map`) becomes buildable as a spec, then `ready-for-agent` tickets naming it as parent.

## Workflow

| Rule | How |
|---|---|
| One ticket, one branch | `git worktree add -b wip/<ticket> ../wip-<ticket> origin/main`. Push the branch, never `main` |
| Land | `verify`, Opus review, `land`. GitHub squashes when CI and the diff's mutants are green. Same day |
| Plan before code | behaviour or module edge: an Opus explain-back of the plan against `docs/design/theory.md`. State machines written before code, tests walk every row |
| Expected answers | from outside the code: charts, QLC+, hand tables, saved real output |
| `main` red | open `CI red on main:`, fix forward or revert by pull request. Never force-push `main` |

## How to write

The owner has ADHD and is a visual learner. Every output: a picture or table first, one or two short lines per idea, choices as a table with the recommended one marked, more than five items is a table, mermaid with `<br/>` and no light fills, no em dashes. Run `stop-slop` first. Public text (issues, PRs, commits, review comments, README, every artifact page) is in Simplified Technical English, glossary terms stay: `public-text`.

## Skills

Each skill loads at its step. A harness without skills: read the file at that step.

| Skill | Use |
|---|---|
| [public-text](.agents/skills/public-text/SKILL.md) | before an issue, comment, pull request text, commit message or artifact page |
| [hand-over](.agents/skills/hand-over/SKILL.md) | when you stop: ticket done, 30% context, any other reason. When you take over |

## Read next

| When | Read |
|---|---|
| You work in the crew (tuios) | `docs/agents/orchestration.md` |
| Owner rules beyond this file | `docs/agents/owner-rules.md` |
| You check a change | `docs/agents/failure-list.md` |
| A skill asks for the issue tracker, labels or domain docs | `docs/agents/issue-tracker.md` |

Skills in `skills-lock.json` are pinned from bossycode (`npm run skills:update`). Never edit them here.
