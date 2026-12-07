# AGENTS.md

Bossylights: an open-source lighting desk, easy first, deep on request. Rust engine, web UI in a Tauri shell, Apache-2.0. Status: the owner's [cockpit](https://claude.ai/artifact/RFGnHgq9gcwYVJdaRWJcBt).

## Commands with a trap

| Command | Trap |
|---|---|
| `npm test` | runs everything CI runs |
| `engine-slot` | wraps only suites that start the real app. Never wrap `cargo test`: crate tests take the slot themselves, a wrap deadlocks |

Expected answers: hand tables, fixture files and manuals, standards, catalog rows, and the owner's words.

## Rules

- Code: `docs/coding.md`, read before writing or reviewing code. Allowed edges: `scripts/layers.mjs`; a new crate or ui file goes there first.
- One engine, one API, no UI in the engine. The engine is its own process and outlives the window.
- The output thread never blocks, locks or allocates, and runs real-time. A press is in the very next frame. Each output has its own rate (`docs/design/theory.md`).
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
- A map item (issue labelled `map`) becomes buildable as a spec, then `ready-for-agent` tickets naming it as parent.
- `proof/tried.json` holds the owner's own words only: an entry comes from a `verified_human` answer, by `npm run tried`, alone in its pull request.

## Git

Never push or force-push `main`: push your branch only.

## How to write

The owner has ADHD and is a visual learner. Every output: a picture or table first, one or two short lines per idea, choices as a table with the recommended one marked, more than five items is a table, mermaid with `<br/>` and no light fills, no em dashes. Run `stop-slop` first. Public text is in Simplified Technical English: `public-text`.

## Skills

A harness without skills reads the file at its step.

| Skill | Use |
|---|---|
| [public-text](.agents/skills/public-text/SKILL.md) | before an issue, comment, pull request text, commit message or artifact page |
| [start-ticket](.agents/skills/start-ticket/SKILL.md) | when you begin a ticket: an issue number, a card, the next ticket |
| [ticket-plan](.agents/skills/ticket-plan/SKILL.md) | before code: write or check the plan of a ticket |
| [build-and-test](.agents/skills/build-and-test/SKILL.md) | read before you write product code or tests |
| [use-repowise](.agents/skills/use-repowise/SKILL.md) | before a broad search for code, callers, or decisions |
| [verify-working-software](.agents/skills/verify-working-software/SKILL.md) | verify the real product or a crew command as a person uses it |
| [verify-branch](.agents/skills/verify-branch/SKILL.md) | when the code is done: verify, then ask for the check |
| [land-ticket](.agents/skills/land-ticket/SKILL.md) | when the checker says MERGE and the planner approves: land it |
| [hand-over](.agents/skills/hand-over/SKILL.md) | when you stop: ticket done, 30% context, any other reason. When you take over |

## Read next

| When | Read |
|---|---|
| Crew or effects | `docs/agents/orchestration.md`, `docs/agents/map/AGENTS.md` |
| Owner rules beyond this file | `docs/agents/owner-rules.md` |
| You check a change | `docs/agents/failure-list.md` |
| You change a rule above | `docs/agents/rules.md` |
| A skill asks for the issue tracker, labels or domain docs | `docs/agents/issue-tracker.md` |

Skills in `skills-lock.json` are pinned from bossycode, pstack and icm-architect (`npm run skills:update`, licences in `.agents/`). Never edit them here.
