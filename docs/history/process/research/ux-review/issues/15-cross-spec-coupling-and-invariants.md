Parent: #391

```mermaid
flowchart LR
  Live[DP1: SetLive] --> FR1[DJ / Rec / Auto / Lock]
  Live --> FR2[Output recovery + Identify]
  Live --> FR3[Lock vs PutLook]
  Lock[DP2: Lock] --> FR3
  Rules[DP4: MixRules.brightness] --> FR6[Overwrites per-channel HIGHEST<br/>skips dimmerless LEDs]
  Undo[DP6: Show Undo] --> FR8[Contains OS-local SetAudioInput]
```

## Axiomatic matrix verdict (`adx.py`)

Verified with `research/ux-review/bossycode/axiomatic/tools/adx.py` (`research/ux-review/evidence/axiomatic-matrix.md`):
- **Before (9 FRs x 7 DPs)**: **coupled** (violates Independence Axiom, Theorem 1: fewer DPs than FRs).
- **After (9 FRs x 9 DPs)**: **uncoupled** (diagonal matrix; each DP controls one FR independently).

## Contradictions verified in code and specs

| Conflict | Side A | Side B | Impact |
|---|---|---|---|
| Shared DMX address | `docs/agents/owner-rules.md:20`, `ui/src/controls/rows/patch.ts:128-182` allow clashes as the one exception | `docs/design/who-wins.md:79-85` (Decision 48), `crates/rig/src/patch.rs`, `patch.ts:281` refuse `Overlaps` | Spec and UI promise shared-address patching while engine refuses it |
| `LIVE` & `Identify` | `rows/inout.ts:24-35`, `patch.ts:183,285` disable `SetOutput` and `Identify` during `LIVE` | `docs/design/channel-model.md:382` allows `Identify`; `output-lost` relies on `SetOutput` mid-show | Replacing a dead adapter forces turning `LIVE` off, killing active show automation |
| `Lock` vs look edits | Decision 21 (`ui/src/controls/spec.ts:235-248`) keeps look edits allowed while `Lock` protects presses | `docs/design/effects.md:291, 336` refuses `PutLook` with `Locked` | Operators cannot tweak a look mid-show without unlocking the press layout |
| Global `MixRules.brightness` vs per-channel `HIGHEST` | `crates/engine/src/tick.rs:610-614, 686-694` bulk-overwrites `Flags::HIGHEST` on `table.dimmers()` on every patch swap | `docs/design/channel-model.md` makes `highest` per-channel; RGB/RGBW strips have no dimmer | Patching any light clobbers per-channel overrides and skips dimmerless LEDs |
| OS-local `audio.input` inside show Undo + tempo feed shape | `docs/design/tempo-feeds.md:137` stores `audio.input` outside the show, yet line `154` puts `SetAudioInput` on show Undo; `rows/inout.ts:43-53` uses a single radio feed | `docs/design/theory.md:241-249` limits Undo to portable Project state; `tempo-feeds.md:14,150,169` specifies an ordered `feeds: TempoFeed[]` list; `PRODUCT.md:53` claims every action undoes while `songs.recorded.undo-last-pass` splits Recorded passes | Unplugging an audio device wedges show Undo behind a refused step; `Cmd+Z` skips recorded passes |

Note: distinct from #359 (equal-start who-wins tie).

## Recommendation

Decouple each FR onto its own DP in the design docs before further engine/UI tickets land:
1. Pick one overlap rule (either allow intentional shared-address fixtures cleanly in `rig` + `who-wins.md`, or remove the clash UI from `patch.ts` and `owner-rules.md`).
2. Split `LIVE` arming per subsystem, keep `SetOutput` recovery available when an output is lost, and align `Lock` on Decision 21 (`PutLook` allowed; layout/patch locked).
3. Make per-channel `Flags::HIGHEST` the single source of truth across both dimmers and colour channels instead of bulk-overwriting from `MixRules.brightness` in `tick.rs`.
4. Remove `SetAudioInput` from the show Undo stack, align `rows/inout.ts` with `tempo-feeds.md`'s ordered `feeds: TempoFeed[]`, and state the exact show-edit Undo scope in `PRODUCT.md`.

## Falsifiable check

Every doc row above agrees on one rule with zero contradictions; `tick.rs` never overwrites per-channel `Flags::HIGHEST` during `Brings::Fields`; unplugging an audio device never adds to or blocks show Undo.
