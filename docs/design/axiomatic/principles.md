# Core principles

Each requirement comes from these principles. When a principle decides a question, nobody asks the owner.

```mermaid
flowchart LR
  P["Principles<br/>(this page)"] --> F["Functional requirements<br/>what the operator does and sees<br/>fr.json"]
  P --> N["Non-functional requirements<br/>how fast, how big, how robust<br/>nfr.json"]
  F --> M["Design matrix<br/>(Phase 1)"]
  N --> M
```

Two kinds of requirement, never mixed:

| Kind | Says | Who decides | Example |
|---|---|---|---|
| Functional (FR) | what the operator does and sees | the owner, only when no principle decides it | "Undo the latest change" |
| Non-functional (NFR) | speed, size, rate, limits | the design lead, from the principles and the evidence | "Undo goes back 100 actions" |

## Product principles

From `PRODUCT.md`, with the owner's answers of 2026-12-08.

| Id | Principle | Source |
|---|---|---|
| P1 | A result before any setup. | PRODUCT.md |
| P2 | Simple by default, expert on request. | PRODUCT.md |
| P3 | Hands win: a hand on a control overrides what runs. | PRODUCT.md |
| P4 | Nothing to hold in your head. The state is always visible. | PRODUCT.md |
| P5 | Every action can be undone. A history window shows the actions. | PRODUCT.md; owner, #3.R10 |
| P6 | No Lock. Nothing in the app stops a hand. | owner, D9 |

## Design principles

| Id | Principle | What it decides | Source |
|---|---|---|---|
| D-1 | An invalid state cannot exist. Types, static checks, state machines and the file format make it impossible. A command that would make one is refused. | patch overlaps, wrong modes, bad maps, a file that cannot open | owner, D1 (Ousterhout) |
| D-2 | A press acts at the press. A pad starts its content when you press it. | no "press at the beat" | owner, D4 |
| D-3 | Beat alignment belongs to the content that runs, not to the press. Each beat-aligned item has a setting: eager or late. | how a pattern, sequence or show item meets the beat | owner, D4 |
| D-4 | The engine knows channels only. DMX and DDP are both lists of channels. For each channel the later value wins (LTP). A channel can be set to HTP. | who wins, for every output kind | owner, D3; who-wins.md |
| D-5 | Opening a show changes no output. Only content that plays changes the lights. When the playhead of a song reaches an item, that item starts. | New show, Open show | owner, D8 |
| D-6 | After a restart the engine goes back to its last state, always in the same way. The engine page shows what stops it, for example a missing DMX output. Some hardware is optional (MIDI input), some is required (DMX output). | restart, lost devices | owner, D2 |
| D-7 | Save is an operator action. Autosave is an option, off by default. | save, New show, quit | owner, #3.R4, #3.R8 |
| D-8 | Each output module owns its own settings. Example: "send a black frame on Stop", off by default. | Stop, output faults | owner, D7 |
| D-9 | A new map on a mapped control replaces the old map. | control maps | owner, D5 |
| D-10 | Speed comes from lean code, clear requirements and good design. No speed target is a product requirement now. | NFRs stay with the design lead | owner, #3.R1 |

## Words

| Word | Meaning |
|---|---|
| Show | the project file: patch, looks, songs, controls, outputs |
| Song | one piece of music in a show, with its own timeline |
| Playhead | the current time in a song |
| Eager | a beat-aligned item starts at the press and plays faster until the next beat, then it is on the beat |
| Late | a beat-aligned item starts at the press and its first beat is longer, so the second beat is on the beat |

## Docs that the answers make wrong

| Doc | Text | Principle |
|---|---|---|
| docs/design/controls.md | Lock and the LIVE lock, in many rows | P6 |
| docs/design/controls.md:820 | New saves the open show first | D-7 |
| crates/engine-server | autosave on each change, with no option | D-7 |
| crates/engine-core, docs/engine.md:220 | after a restart all plays are idle | D-6 |
| crates/engine-core/src/mix.rs:55-57 | at the same instant the first value wins | D-4 |
