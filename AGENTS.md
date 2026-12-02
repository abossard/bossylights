# AGENTS.md

Bossylights is an open-source lighting desk: easy first, deep on request.
Rust engine, web UI in a Tauri shell, Apache-2.0. Where the project stands: the owner's [cockpit](https://claude.ai/artifact/RFGnHgq9gcwYVJdaRWJcBt), the one status page.

## Commands

| What | Command |
|---|---|
| Install | `npm install` |
| Try everything: desktop app, garage and desks server, their tabs and the APC tutorial. Reuses what runs, Ctrl+C stops what it started | `npm run up` |
| Run (desktop app, dev) | `npm run dev` |
| Test and check everything (lints, layers, generated types, tests, scorecard). CI runs the same | `npm test` |
| Check what a commit can reach, in your own clean worktree, and record it for `land`. Names what it leaves to CI | `npm run verify -- <commit>` |
| Hand a reviewed `wip/` branch to GitHub: a pull request with auto-merge, merged when CI and mutants are green | `npm run land -- wip/<ticket> <message-file>` |
| Scorecard with timings / mutation score | `npm run scorecard` / `npm run mutants` (needs `cargo-mutants`) |
| What each test reaches and kills, which tests overlap (`docs/testing.md`) | `npm run test-reach -- rust\|node\|kills <crate>\|report` |
| Build | `npm run build` |
| Engine alone / UI alone | `npm run engine` / `npm run ui` (browser at http://127.0.0.1:5174) |

| Folder | What |
|---|---|
| `crates/engine-core` | the real-time core: `update`, state, commands. No `std`, no `alloc` |
| `crates/engine` | the `Engine` and its tick thread around the core |
| `crates/rt-thread` | starts the tick thread with real-time priority. The only `unsafe` in the product. Four tests carry a counting allocator, which needs `unsafe` too |
| `crates/outputs` | every output kind (DDP, DMX USB Pro) and its bytes. Opened off the tick thread, `take` a frame without waiting |
| `crates/fixture-library` | fixture definitions as a model: QLC+ `.qxf` bytes in, maker, model, modes, channels out. Reads no files. `cargo run -p fixture-library --example read_folder -- <folder>` reads a folder and prints how many were read, why any failed, and the tally of the model (functions, "other", fine bytes, defaults, what ranges do, shutters, pixels) |
| `crates/rig` | the Rig: a mode at an address becomes writers (which light, what to take, how, where) and channels as its file says (rest, dark, fade, pair). Off the tick thread. The tick reads its field table every frame: a light index to the channels its words go to. `cargo run -q --release -p rig --example frame_lateness -- 10 10000` measures a frame of 10 000 lights |
| `crates/engine-server` | `bossylights-engine`, the headless process serving the API |
| `crates/engine-slot` | tests only: the machine's one engine slot, a file lock on `/tmp/bossylights-engine.slot`. `cargo run -q -p engine-slot -- <command>` runs a command under it |
| `ui/` | the product web UI (SolidJS). `mockups/` is design reference only |
| `shell/` | Tauri window: starts the engine, hosts `ui/` |
| `e2e/` | Playwright tests |

## Plan

- Map of all work: the GitHub issue labelled `map`. State of the project: the cockpit (top of this file).
- Requirements: `docs/plan/requirements.md`. Research: `docs/plan/capability-map.md`.
- A map item is not a ticket. It becomes buildable in two steps: a spec on the item, then tickets labelled `ready-for-agent` that name it as their parent.
- Gate for the real UI: no product UI ticket starts before its controls are approved in the storyboard catalog (issue #102): every element, in every situation.

## Rules

- How we write code: `docs/coding.md`. Read it before writing or reviewing code: data, calculations and actions apart; state flows one way (view, command, update, state); state machines written down; deep modules; errors as states.
- Allowed edges between crates and ui layers: `scripts/layers.mjs`. A new crate or ui file goes there first.
- One engine, one API, no UI inside the engine.
- The output thread never blocks, locks or allocates. It runs with the real-time policy of the system.
- The engine is its own process and outlives the window. A UI crash or a hidden window never touches the lights.
- A press is in the very next frame. Each output has its own rate (`docs/design/theory.md`, idea 1).
- First engine slice: `docs/history/engine-slice-1.md`.
- Every feature has an end-to-end test that checks DMX output.
- A test starts a fresh engine, one at a time on the machine: in a test build every engine start waits for the machine's one engine slot. A suite that starts the real app runs through `engine-slot`. A test never holds two engines at once.
- Apache-2.0 only: no GPL or AGPL code or dependencies. Ideas from BlinderKitten, Chataigne and Mizer are fine, their code is not.
- Plain words in the default view: looks, pads. Desk words: Playback, Patch, Show file, Looks, Tempo. A song has one show.
- All who-wins rules live in one place (one table in the Mixer, one panel in the app). No other code decides between two values for the same light. See `docs/design/who-wins.md`.
- The engine is a channel manager. It knows channels, their metadata and types, and compound types in the API (X/Y, RGB, CMYK, RGBW, …), never a "light". 1 byte of value per channel; coarse and fine are two channels that move as one 16-bit value. Fixtures are data: no fixture shape is assumed anywhere. Owner decisions: #239.
- Outputs are protocol adapters over one channel space: DMX USB, Art-Net and sACN as 512-slot universes, DDP as one stream to an IP address.
- Every control comes from fixture metadata: a colour picker where channels form a colour, an X/Y pad for pan and tilt, named ranges as buttons, faders otherwise; never a raw number only.
- Nothing mocked, demo or half-working is reachable in the app. It grows by complete pieces, each working end to end on the real engine.
- No Test output that drives every channel: Identify only. Haze, strobe, sound and macro channels never move unless a look or a hand sets them.
- Machine load is normal: never hold, delay or stop work because of it.

## How to write: visual first, few words

The owner has ADHD and is a visual learner. This applies to every output: docs, issues, pull requests, reviews, reports and chat answers.

- A picture or a table before prose. One idea per picture.
- Mermaid for structure and flow (flowchart, sequence, state). Use `<br/>` for line breaks and no light fill colours, so it works in dark mode.
- At most one or two short lines per idea. Cut every word that carries no information.
- Questions and choices as a table with the options side by side, the recommended one marked.
- Animated and interactive is welcome where it explains better than a still picture: a small live demo beats a paragraph.
- No walls of bullets. If a list has more than five items, it wants to be a table or a diagram.
- No em dashes.
- Public text (issues, pull requests, commit messages, review comments, README, cockpit) is in Simplified Technical English, ASD-STE100: `docs/agents/ste.md`. Product docs in `docs/` and crew mail are not.

## Workflow

| Rule | How |
|---|---|
| One ticket, one branch | `wip/<ticket>` in its own worktree, folder named like the branch: `git worktree add -b wip/<ticket> ../wip-<ticket> origin/main`. Push the branch, never `main` |
| Lands as one commit | after `npm run verify -- <sha>` passed and the Opus review: `npm run land -- wip/<ticket> <message-file>` opens the pull request with auto-merge and returns. GitHub squashes it onto `main` when CI and the mutants of the diff are green. Main moved: merge `origin/main`, push, verify again. Same day |
| `main` stays green | `main` takes no direct push: only pull requests with green required checks. CI on `main` runs every commit again. Red: open a `CI red on main:` issue, then fix forward or revert, each a pull request that names it. Never force-push or rewrite `main` |
| Plan before code | a ticket that changes behaviour or a module edge starts with an Opus explain-back of the plan against the theory (`docs/design/theory.md`). Test, CI and doc fixes skip it |
| State machines first | written in the design doc before code. The tests walk every row |
| Expected answers from outside the code | charts, QLC+, hand-worked tables, saved real output |
| End of a slice | a hand-over comment on the issue, tuios mail to the lead (a chat answer reaches nobody), stop |
| No invalid project state | a command that would make one is refused, and so is a later command that would break it. Never allow and flag |

## Agent skills

### How the work is run

| What | Where |
|---|---|
| The crew in tuios: planner, lead, workers and checker, a worker's steps, mail, hand-over, step gates | `docs/agents/orchestration.md` |
| The lead's playbook: loop, audits, cockpit, hand-over | `docs/agents/lead.md` |
| The owner's standing rules beyond this file | `docs/agents/owner-rules.md` |
| A worker brief / what a checker tries to break | `docs/agents/brief-template.md` / `docs/agents/failure-list.md` |
| The tuios board kept in step with the issues | `scripts/agents/board-watch`, `board-sync`, `board-context` |

### Design and writing skills

`.agents/skills/` (linked into `.claude/skills/`), installed from [bossycode](https://github.com/abossard/bossycode) (MIT) with the skills CLI and pinned in `skills-lock.json`. Update: `npm run skills:update`. Use them; never edit them here.

| Skill | When |
|---|---|
| `stop-slop` | before every text a person reads: issues, PRs, comments, docs, chat |
| `simplicity-review`, `ousterhout-review` | reviewing a plan or a change: data, calculations and actions; deep modules |
| `axiomatic-formulate`, `-decompose`, `-select`, `-design`, `-review` | a ticket that changes a module edge: requirements, split, choice, coupling |

### Issue tracker

Issues and specs live in GitHub Issues of abossard/bossylights. See `docs/agents/issue-tracker.md`.

### Triage labels

The default label vocabulary. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context. See `docs/agents/domain.md`.
