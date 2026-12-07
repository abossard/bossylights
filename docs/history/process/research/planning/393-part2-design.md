# #393 part 2 design: an effect colour on a cell with any emitters

Planner, 2026-12-02, read on `main` at `f60dfb2`. The floor for the builder's plan, not a script. Lane A, after #395 part 3. It shares no file with a ticket in flight.

**Status:** not started. `effects` is dark: no crate depends on it (each `Cargo.toml` read). Nothing of this reaches the app before E2 to E4 of `docs/design/effects.md`.

## The one picture

```mermaid
flowchart LR
  H["head of a mode<br/>emitters in channel order<br/>R G B W W"] --> C["Cell<br/>1 to 8 emitters<br/>built off the tick"]
  P["paint<br/>one Rgb per cell"] --> L["lower<br/>one rule per emitter"]
  C --> L
  L --> W["one word per driven lane<br/>191 64 0 64 64"]
```

| Today | After |
|---|---|
| `CellKind`: `Rgb`, `Rgbw`, `Cmy`, `Level` (`crates/effects/src/lower.rs:7-12`) | a cell is a list of 1 to 8 emitters, one rule per emitter |
| a head with R, G, B, warm white, cold white: no kind, `NoCell` | a cell: both whites take the shared white |
| a head with R, G, B, W, amber, UV (405 heads, 259 modes): no kind | a cell: R, G, B, W are driven, amber and UV are not driven |
| a head with one white emitter and no dimmer (341 heads): no kind | a level cell |

## The shelf (pinned QLC+ corpus, 1,782 files, 5,238 modes)

Counted with a script over `fixtures/qlcplus` that copies `Channel::role()`. It is not the Rust lowering: the builder's oracle gives the exact numbers.

| Emitters of a head | Heads | Modes | Today | After |
|---|---|---|---|---|
| R, G, B | 4,164 | 1,186 | `Rgb` | the same bytes |
| R, G, B, W | 3,378 | 1,097 | `Rgbw` | the same bytes |
| R, G, B, W, A, UV | 405 | 259 | none | cell, A and UV not driven |
| W | 341 | 47 | none without a dimmer | level cell |
| C, M, Y | 229 | 221 | `Cmy` | the same bytes |
| R, G, B, A | 207 | 166 | none | cell, A not driven |
| R, G, B, W, A | 119 | 95 | none | cell, A not driven |
| W, W | 114 | 68 | none | level cell, both whites |
| W, A | 109 | 18 | none | level cell |
| R, G, B, A, Lime | 60 | 56 | none | cell, A and Lime not driven |
| R, G, B, UV | 58 | 44 | none | cell, UV not driven |
| R, G, B, W, W | 31 | 17 | none | cell, both whites shared |
| W, C, M, Y | 13 | 13 | none | cell, W not driven |
| more than 8 emitters | 55 | 53 | none | refused, as `rig` gives no compound |

97 different lists in all. 238 groups have two or more whites; in 74 of them no channel name says warm or cold. So the rule cannot depend on which white is warm.

## Decision table of `lower`, per emitter (written in `effects.md` first)

A cell is a **hue cell** when it has R, G or B. Else it is a **subtractive cell** when it has C, M or Y. Else it is a **level cell**.

| Emitter | Hue cell | Subtractive cell | Level cell |
|---|---|---|---|
| Red, Green, Blue | its component, less the shared white when the cell has a White | (does not occur) | (does not occur) |
| White (each one) | the shared white: `min(r, g, b)` | not driven | `max(r, g, b)` |
| Cyan, Magenta, Yellow | `65535 -` its component | `65535 -` its component | (does not occur) |
| Amber, UV, Lime, Indigo | not driven | not driven | `max(r, g, b)` |
| Level (a dimmer, no emitter) | (does not occur) | (does not occur) | `max(r, g, b)` |

| Refused, nothing built | When |
|---|---|
| no emitter | an empty list (E2 turns it into `NoCell`) |
| too many | more than 8 emitters, the limit of `rig` (`channels.rs:887-891`) |

- "Not driven": the lowering gives no word for that lane, so E3 makes no offer. What is underneath, or the rest, shows.
- The four old kinds keep their bytes: the table of `effects.md:231-236` stays, unchanged.
- The same three rules are in `rig` for a step colour: White takes the shared part, R, G, B less shared, C, M, Y falling, the rest `return None` (`crates/rig/src/lib.rs:485-527`).

## Expected answers from outside the code

| Claim | From |
|---|---|
| R, G, B less the shared white; White is `min(r, g, b)` | WLED auto white "Accurate": `w = min; r -= w; g -= w; b -= w` (`wled00/bus_manager.cpp:107-132` at `c7cd3ee3`) |
| W, amber and UV of a head are not driven by a matrix colour | QLC+ RGB Matrix: "Channels not representing the selected color mode (e.g. R, G and B) will not be touched" (docs.qlcplus.org, RGB Matrix editor; `engine/src/rgbmatrix.cpp:930-939` at `6e7fdae6`) |
| a head with no R, G, B is driven by C, M, Y, and its White is not | QLC+ `rgbmatrix.cpp:940-952` |
| an emitter with no measured data stays manual | ETC Eos: "if there is not calibration data for some color parameters, control over those parameters is manual only" |
| a level lane takes `max(r, g, b)` | `effects.md:120` (approved, `Level`). WLED auto white "Max" is the same formula |
| the emitter list of each test cell | the QLC+ file, read by hand: Eurolite LED Bar-8 Frost `7 Channel` (W, W), `26 Channel` (R, G, B, W, W), one R, G, B, W, A, UV head, one R, G, B, A, Lime head, one W, C, M, Y head. The plan names file, mode, head and channel numbers |
| amber or UV from R, G, B | **no source.** Each amber formula is a forum formula. No UV formula exists. Eos and grandMA3 mix from measured emitter data |

Hand table (bytes are `word >> 8`; `-` is a lane that is not driven):

| Colour words | R G B | R G B W | R G B W W | R G B W A UV | R G B A | C M Y | W C M Y | W W | G B | Level |
|---|---|---|---|---|---|---|---|---|---|---|
| 65535, 0, 0 | 255,0,0 | 255,0,0,0 | 255,0,0,0,0 | 255,0,0,0,-,- | 255,0,0,- | 0,255,255 | -,0,255,255 | 255,255 | 0,0 | 255 |
| 32768, 0, 32768 | 128,0,128 | 128,0,128,0 | 128,0,128,0,0 | 128,0,128,0,-,- | 128,0,128,- | 127,255,127 | -,127,255,127 | 128,128 | 0,128 | 128 |
| 65535, 65535, 65535 | 255,255,255 | 0,0,0,255 | 0,0,0,255,255 | 0,0,0,255,-,- | 255,255,255,- | 0,0,0 | -,0,0,0 | 255,255 | 255,255 | 255 |
| 65535, 32768, 16384 | 255,128,64 | 191,64,0,64 | 191,64,0,64,64 | 191,64,0,64,-,- | 255,128,64,- | 0,127,191 | -,0,127,191 | 255,255 | 128,64 | 255 |

The fourth colour is new: it is the only row where the shared white is not 0 and not all (49151, 16384, 0, 16384 as words).

## Edges

| Edge | Rule |
|---|---|
| `scripts/layers.mjs:20` | `effects: { kind: "core", deps: [] }` stays. No new edge |
| The emitter names | `effects` has its own small enum. It cannot read `fixture_library::Function` (no dependency). E2 (`rig::matrix`) maps a channel's role to it |
| One module holds the table | which emitter is driven, and with what, is decided only in `effects`. `rig` does not drop amber before it asks |
| The tick | `lower` has no allocation, no panic, no branch on "is this lane driven": the cell knows its driven lanes when it is built, off the tick. `no_std` stays |
| API, show file | no change. API 16, show file 10 |

## Slices

| Slice | What | Lands |
|---|---|---|
| 1 | the cell and its table in `crates/effects` (`lower.rs`, `lib.rs`, `tests/tables.rs`, both examples), and `docs/design/effects.md` in the same commit: lines 20, 44, 49, 50, 58, 120, 231-236, 289, 319, 328, and row 404 of section 9 | within hours. One landing |
| 2, only if slice 1 gets long | the cost numbers of section 6 (`effects.md:306-333`) with the `cost` example for 3, 4 and 8 lanes | the same day |

## Risks

| Risk | Floor |
|---|---|
| Cost: a cell had at most 4 lanes, now 8 | measure 4 lanes before and after (same pass lines: p99 of a wake of 10,922 `Rgbw` cells under 0.5 ms), and 8 lanes. Write the numbers into section 6. The booking weight (6 units per cell) is E3's row: say there that it follows the measured 8-lane number |
| The step colour and the effect colour drift apart | E2 gets the row: for each head of the shelf with R, G, B or C, M, Y, a step colour and an effect colour give the same words. Not in this part: `rig` has no dependency on `effects` yet. Name it in the message |
| No end-to-end test with DMX output | the crate is dark. E4 has `effects_on_the_wire.rs` (`effects.md:389`). Say it in the message, as #282 did |
| A level cell differs from `rig`: a red step on a white-only head gives 0 (shared), a red effect gives full | see the choice below |
| Repeated emitters in a mode without heads (R, R, G, G, B, B) | by rule: each Red takes red. No extra code |

## Two choices, both changeable later in one table row

| Choice | A | B | Recommended |
|---|---|---|---|
| Amber, UV, Lime, Indigo beside R, G, B | not driven (QLC+, Eos, and `rig` for a step colour) | at 0 (`effects.md:44` today) / or mixed by a forum formula (the issue's check asks for a value that is not 0) | **A.** B at 0 removes the amber a look holds under the effect. A mix has no source. A mix is a later ticket with measured data or an owner choice |
| White, amber or UV in a cell with no R, G, B and no C, M, Y | level: `max(r, g, b)`, as a dimmer-only cell | shared white: `min(r, g, b)`, as `rig` for a step | **A.** A red chase over a white bar moves. With B the bar stays dark for each colour that is not white |

Nothing here reaches the app before E4, so no owner answer blocks slice 1. The lead has both rows (mail of 2 Dec).

## Plants for the checker (Opus: Rust only)

| Plant | Must turn red |
|---|---|
| the second White takes 0 | column R G B W W |
| R, G, B are not made less when the cell has a White | columns R G B W, R G B W W, fourth colour |
| amber is driven with any value | columns R G B W A UV and R G B A |
| White in a level cell takes `min` | column W W, first two colours |
| White beside C, M, Y is driven | column W C M Y |
| 9 emitters are accepted | the refusal row |
| an old kind changes a byte | the unchanged table of `effects.md:231-236` |
