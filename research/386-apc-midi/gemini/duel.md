# Bossylights #386 UX Duel Report (`ux-gemini` vs `ux-fable`)

| Metric | `ux-gemini` (Pre-Duel) | `ux-gemini` (Post-Duel Final) | What Changed |
|---|---|---|---|
| **Automated Playwright suite** | 16/16 (`S1..S10`, `B1..B3`, `X1..X3`) | **20/20** (`+D_A1`, `D_A2`, `D_A3`, `D_FUZZ`) | Added 4 post-duel regression + 600-event fuzz suites |
| **Shift chords required** | 2 optional (`Shift+S4`, `Shift+S8`) | **0 (`Shift` 100% inert)** | Moved to `Hold S1` (`LIVE`), `Hold S3` (`Undo`), `Hold S5` (`BPM`) |
| **Cold-boot faders & SysEx** | Assumed `phys=0`, auto `0x60` SysEx | **`phys: null`, 0 auto-SysEx, Master protected** | Cold Master `F9` `CC=1` = **0 DMX jump** + pulsing `WHITE IS YOU` snap |
| **Boot DMX & Haze state** | Cue 1 lit, Haze `64` | **100% dark & silent (`haze=0`, `fan=0`, `activeCue=null`)** | Plus `window.apc.reset(false)` completely empty show |
| **Varytec Colour Wheel** | 8 / 19 `.qxf` capabilities | **19 / 19 `.qxf` capabilities** | 8 solid Main + 11 splits/White2/rotations on Extra |
| **Hardware Reset pads** | Guard tab (1.5 s hold) | **0 hardware Reset pads (Patch-only)** | Mover & Ball reset removed from hardware completely |
| **Engine fixture coupling** | 12 hardcoded `fx.id ===` checks | **0 hardcoded `fx.id ===` branches** | Pure metadata fields (`tags`, `xy`, `rgbwTargets`, `wakeDims`, `guardOnly`, `isMatrix`) |
| **Flagged APC velocities** | 0 of 18 | **0 of 18** | Enforced on all 81 LEDs across all 20 scenarios + 600 fuzz events |

```mermaid
flowchart LR
  G0["ux-gemini Round 1-3<br/>16/16 scenarios"] --> D["THE DUEL<br/>Read-only test suite +<br/>Attack / Reply exchange"]
  F0["ux-fable<br/>Single-sheet Living Mirror"] --> D
  D -- "3 attacks A1-A3<br/>+ 3 best ideas" --> G1["ux-gemini Post-Duel<br/>Zero Shift, Zero SysEx,<br/>Dark Boot, White-is-YOU,<br/>BPM Digits, 600-event Fuzz"]
  G1 --> V["20/20 Playwright PASS<br/>0 errors, 0 flagged LEDs,<br/>Live 3D Viz verified"]
```

## 1. What We Found Testing `ux-fable` (Read-Only Snapshot, `duel/run-duel.mjs`)

We ran 16 automated Playwright checks (`D1..D7` adversarial + `G-B1..G-B3`, `G-X1..G-X3` cross-scenarios) strictly via `window.apc.input()` against `ux-fable`'s pre-rebuttal `prototype.html` (never modifying `fable/`). All 11 screenshot proofs live in `gemini/duel/`.

| Check | Test Target | Result | Exact Evidence Observed on `fable` Snapshot | Proof PNG |
|---|---|---|---|---|
| **D1** | Owner-flagged APC LED velocities (`owner-led-notes.md`) | **FINDING** | Velocity `5` (owner-flagged ambiguous Red) emitted on pads (`notes 40, 24`) and refusal flash | `duel/D1-fable-flagged-vel5.png` |
| **D2a** | Pressing pulsing `WHITE IS YOU` on Haze col (Sheet) | **FINDING** | Did not snap fader; opened Haze Inside view with `hazePickedUp: false`, `hazeDmx: 0` | `duel/D2a-fable-white-ghost-on-sheet.png`, `duel/D2b-fable-after-pressing-white-on-sheet.png` |
| **D2b** | Pressing pulsing `WHITE IS YOU` on UV col (Sheet) | **FINDING** | Opened UV Inside view and **blasted UV DMX `0 -> 255`** on a pickup tap | `duel/D2c-fable-uv-white-press-blasts-stage.png` |
| **D3a** | Rhythmic 1/8-note double-tap on Strobe pad (live busking) | **FINDING** | Hijacked operator off Sheet into Strobe Inside edit view | `duel/D3a-fable-doubletap-busk-hijack.png` |
| **D3b** | Held Strobe bump (`> 350 ms`) | **FINDING** | Entered Carry mode (8 blinking pads); brushing empty row silently created Look 6 | `duel/D3b-fable-bump-carry-mutation.png` |
| **D4** | `RELEASE` button Haze preservation (`S4`) | **FINDING** | `RELEASE` dropped hand-held Haze from `115` to **`0`** (`Blackout` preserved it, `Release` killed it) | `duel/D4-fable-release-kills-haze.png` |
| **D5** | Mover hardware Reset isolation | **FINDING** | Varytec `Reset after 3 seconds` (`DMX 1.23 = 236`) reachable as a single clickable pad on Page 5 | `duel/D5-fable-mover-reset-pad-exposed.png` |
| **D6** | Viewport overflow at `1280x860` | **FINDING** | Vertical overflow on Sheet (`929 > 860`, Look 8 clipped) and Inside (`1012 > 860`) | *(DOM metric)* |
| **D7** | Boot fader visibility before first CC | **PASS (Tradeoff)** | Intentional zero-SysEx boot (`whiteGhosts: 0` until first CC); we later adopted this exact zero-SysEx safety rule | `duel/D7-fable-boot-no-fader-ghost.png` |
| **G-B1** | Blackout Haze safety + Reset shield | **PARTIAL** | Blackout preserved Haze (`128`), but Reset pad was exposed (`D5`) | `duel/GB1-fable-blackout-haze.png` |
| **G-B2** | Hardware Undo + Hardware `LIVE` Lock | **PARTIAL** | Dedicated `UNDO` Scene button worked cleanly; `LIVE` Lock had no hardware MIDI toggle | *(state metric)* |
| **G-B3** | 2-pad Stage blend into Look | **PASS (Cap=8)** | Carry blended 2 fixtures cleanly, consuming 1 of 8 total Look/Cue rows | `duel/GB3-fable-carry-blend.png` |
| **G-X1** | Colour Stack + Beams Group Master (`F7`) + `HTP` + surgical release | **FINDING** | No multi-fixture Colour Stack, no Beams virtual dimmer (`F7` unused), no `HTP/LTP`, no single-fixture release | *(state metric)* |
| **G-X2** | Tempo Feed switch + Beat-Quantized `GO` + `F8` FX Speed | **FINDING** | Tap tempo only; no Tempo Feed selector, no Quantized `GO`, no live FX speed multiplier | *(state metric)* |
| **G-X3** | Live Colour Step hot-swap preserving Matrix Pattern motion | **FINDING** | No separate reusable `Steps` / `Sequences` / `Patterns -> colorStepId` primitive graph | *(state metric)* |

## 2. Attacks Received from `ux-fable` (`A1`, `A2`, `A3`) & Every Fix Shipped

Every attack from `ux-fable` was verified line-by-line against `gemini/prototype.html` and the real `.qxf` fixture files. We accepted every valid hit honestly and fixed every single one.

| Attack | `ux-fable` Claim | Honest Verdict | Fix Shipped in `gemini/prototype.html` | Regression Test |
|---|---|---|---|---|
| **A1.1** | Cold-boot faders assumed `phys: 0` (and Master `F9` had no Magnet Catch), so first CC on Master jumped DMX | **CONFIRMED (Real bug)** | Seeded all 9 faders to `phys: null, prevPhys: null, caught: false`; first CC from `null` never counts as a crossing; Master `F9` shows Magnet Catch on Col 8 | `D_A1` (`Master=255` on cold `CC=1`) |
| **A1.2** | Unsolicited `0x60`/`0x62` SysEx on Web MIDI connect violates `owner-led-notes.md` | **CONFIRMED (Real risk)** | Removed all automatic `0x60`/`0x62` SysEx on connect; kept passive `0x61` parser + manual Ch 9 recovery | `D_A1` + code audit |
| **A2.1** | Booted lit with Cue 1 active and `haze=64` (noisy fog on startup), and no blank-show reset | **CONFIRMED (Real bug)** | Boot is now 100% dark & silent (`haze.rest=0`, `fan.rest=0`, `activeCue=null`, all light dimmers `0`); added `window.apc.reset(false)` blank show | `D_A2` |
| **A2.2** | `BACK` at Cue 1 and `GO` at Cue 8 wrapped silently (`% cues.length`) | **CONFIRMED (Real bug)** | `triggerGo(dir)` stops and refuses (`0x9C` Red flash) at start/Cue 1 and last Cue; auto-transport stops cleanly at last Cue | `D_A2` |
| **A2.3** | `CLEAR+Step` could delete a Step referenced by a Look; T6 Colour Step tap mutated saved `state.patterns`; `LIVE` allowed double-CLEAR to drop Show | **CONFIRMED (3 real bugs)** | Added `findPrimitiveRefs(kind, id)` ref-checked delete; T6 Colour Step tap updates only `manualParts.rows.colorStepId` (saved `patterns` immutable); under `LIVE`, `S4 CLEAR` releases Manual only and refuses dropping Show | `D_A2`, `X3` |
| **A3.1** | `Shift+S4` / `Shift+S8` kept operator fingers near Akai's `Shift+S6/S7` Drum/Note firmware lockout trap | **CONFIRMED (Real risk)** | Made `Shift` (`0x7A`) **100% inert** (zero Shift chords); mapped `Hold S1 STAGE (0.5 s)` = `LIVE`, `Hold S3 SAVE (0.5 s)` = `UNDO`, `Hold S5 TAP (0.35 s)` = BPM digits | `B2`, `D_A3` |
| **A3.2** | Hardware Reset pad existed on Guard tab; Varytec Hero only exposed 8/19 Colour Wheel capabilities; engine had hardcoded `fx.id ===` checks | **CONFIRMED (3 real gaps)** | Removed Reset pads completely (Patch-only); added all **19/19** Varytec Colour Wheel `.qxf` capabilities (8 solid Main + 11 splits/White2/rotations Extra); replaced all `fx.id ===` engine branches with declarative metadata (`tags`, `xy`, `rgbwTargets`, `wakeDims`, `headExpansion`, `guardOnly`, `isMatrix`) | `B1`, `D_A3`, `grep` audit |
| **A3.3** | Aiming a dark Mover on XY required a separate dimmer move before seeing the beam | **CONFIRMED (Good UX catch)** | Added safe 1-press beam wake via `fx.wakeDims` on XY aim (never waking Haze or Strobe) | `D_A3` |

## 3. What We Adopted from `ux-fable` (With Explicit Credit)

Great competition makes both designs stronger. Three ideas in `gemini/prototype.html` come directly from `ux-fable`:

| Adopted Feature | Credit | How We Integrated & Hardened It in `gemini` |
|---|---|---|
| **`WHITE IS YOU` Tap-to-Snap on Pickup Shaft** | **`ux-fable`** | Active Magnet Catch column pulses **White (`0x98, vel 3`)** at your physical thumb. Slide to cross **or** tap pulsing White `YOU` to snap immediately, and **`tryConsumeElevatorPress()` consumes the tap** so it never opens a fixture or blasts the stage underneath (`D_A1`, avoiding `fable`'s `D2a`/`D2b` leak) |
| **BPM 2-Digit Pixel Readout on 8x8 RGB Pads** | **`ux-fable`** | Holding `S5 TAP` (`>= 350 ms`) renders live BPM across the 8x8 pads in 3x5 pixel art (Cyan tens, White ones, Yellow hundreds dots top-left) so the LD reads exact tempo with zero screen glance (`D_A3`, `shots/D_A3-bpm-pad-digits.png`) |
| **Random MIDI Fuzz Suite (`D_FUZZ`)** | **`ux-fable`** | Added 400 LIVE + 200 unlocked random MIDI fuzz events. **The very first fuzz run caught 2 real Haze leaks** (`Stage F2` writing raw `haze.haze` and `Stage` Haze quick-steps firing under `LIVE`), leading directly to the safer **Stage `F2` Haze Cap** (caps downward only, never invents fog from `0`) and `LIVE` Stage Haze guard |

## 4. Honest Architectural Tradeoff (3 Flat Views vs 1 Surface)

| Dimension | `ux-fable` (1 Surface + Inside) | `ux-gemini` (3 Flat Views + Invariant Borders) |
|---|---|---|
| **Mental model** | Single Look/Fixture Sheet (lowest surface count; great for quick 8-look songs) | 3 flat views (`Stage`, `Fixture`, `Timeline`) with 100% invariant `T1..T8`, `S1..S8`, `F9` borders |
| **Simultaneous Stage controls** | 6 light columns x 8 Look rows (Look = Cue, max 8) | 8 Cues + Beat Bar + 16 Looks + 24 Fixture Steps + 4 Live Busk Rail buttons (`Red/Cyan Stack`, `FX Speed`, `LTP/HTP`) + 6 Group Masters + `F7` Beams Master + `F8` FX Speed |
| **Bossylights 5 primitives** | Implicit per-cell states | Explicit live-referenced `Steps`, `Sequences`, `Patterns -> colorStepId`, `Use`, and `Groups` (`S8`, `X3`) |
| **Complex fixture ergonomics** | Multi-page strips inside a light (compact, pages across parameters) | Full 4x4 16-bit X/Y + 16-colour field + 19/19 Colour Wheel + Gobo 1/2 + 5 Primitives in one Instrument Lens |
| **Verdict** | Cleaner entry point if a song has `<= 8` simple looks | Deeper live busking, full Bossylights primitive graph, and zero-page complex fixture tuning for the cost of 1 view tap (`Tn` / `S1` / `S2`) |
