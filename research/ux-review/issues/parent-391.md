## Executive verdict

Bossylights has a solid real-time Rust core, yet real fixtures, cold desktop startup, and live show controls break on hardcoded shapes and coupled state across four drifting worlds (engine API v12, storyboard catalog, `mockups/`, and `rig-viz`).

```mermaid
flowchart TB
  Corpus[1,782 QLC+ + 5 Garage .qxf] --> Lower[fixture-library + rig<br/>#392 #393 #394 #395]
  Lower --> Wire[Wire API v12 vs v13 + commands.ts<br/>#396]
  Wire --> UI[Step Compiler + rig-viz<br/>#397]
  Boot[Cold Start + ShowFile + In/Out<br/>#398 #399 #400] --> Live[Live Safety + Top Bar + Tap<br/>#401 #402 #403]
  HW[Hardware Pickup + Profiles + Learn<br/>#404 #405] --> Live
  Coupling[Axiomatic Matrix: 9 FRs x 7 DPs coupled<br/>#406] --> Live
```

## Measured evidence

| Source | Measured result |
|---|---|
| Fixture corpus (`fixture-library` `read_folder`) | 1,782 QLC+ files and 5 files from the garage rig: 110 hybrid-wheel modes, 336 multi-dimmer modes, 352 dimmers demoted to `Other("Intensity")`, 63.8% unparsed capability ranges, 442/891 dropped 2D layouts, 367 double-dimmed modes, 782 RGBAWUV/RGBL modes |
| Cross-layer audit (`param-audit.json`) | 103 catalog commands vs 37 engine commands (only 14 match); `API_VERSION = 12` already spent on legacy `Light` API; 24 static `looks.step.*` rows; 8 open reviews from the owner |
| Live Chromium capture (30 screenshots, `ui-metrics.json`) | Top bar overflows all 6 screens (`+127 px` at `1280x800`, `+81 px` at `1024x768`); 6 native `<select>` menus; `8-64` targets `<44 px` per screen; `#386` prototype has `246` nodes `<13 px`, `99/107` targets `<44 px`, `6` contrast failures, and `+352 px` vertical overflow |
| Axiomatic Design (`adx.py matrix`) | Current design: **coupled** (9 FRs x 7 DPs, violates Independence Axiom, Theorem 1). Target design: **uncoupled** (9 FRs x 9 DPs diagonal) |

## Child issues (15 sub-issues, deduplicated against #357-#359, #367-#378, #201-#286)

### Parametrisation and data-driven pipeline

| Issue | Severity | Area | Title and summary |
|---|---|---|---|
| #392 | critical | fixtures | **Patch headless dual-beam fixtures without refusing colour wheels or merging beams**: Varytec 140 2in1 16/23-Ch refused at patch; 12-Ch merges Spot, Wash, and CTO dimmers |
| #393 | critical | fixtures | **Preserve dual-white and 5+ colour emitters in rig and effects instead of deduplicating or returning NoCell**: WW+CW drops Cold White; Eurolite 25/26-Ch grid fails `NoCell`; 782 RGBAWUV/RGBL modes zeroed |
| #394 | high | fixtures | **Unify `Channel::function` and `Channel::role` and derive fade-vs-jump and positional `Travel` from range data**: 352 dimmers ignore Blackout and Master; Beam Ball Tilt spins past 75%; variable ranges snap to midpoint |
| #395 | high | fixtures | **Degrade broken QLC+ Head indices cleanly, catch shifted heads, and eliminate shared-dimmer double-dimming**: Eurolite 32-Ch rejects whole file; 33-Ch drives `Frost` as Blue; 367 multi-head modes double-dim to 25% |
| #396 | critical | foundation | **Expose lowered compounds on `API_VERSION 13`, generate `commands.ts` from `engine-api.ts`, and cut command lockstep**: Wire strips lowered shapes; API v12 spent on legacy schema; 89/103 catalog commands unverified |
| #397 | critical | looks | **Compile controls for steps from metadata and drive `rig-viz` from Rust metadata**: Catalog hardcodes a Spot/Wash moving head; `rig-viz` hardcodes 6 kinds, 4-byte RGBW, and a duplicate JS QXF parser |

### Cold start, first five minutes, and show reliability

| Issue | Severity | Area | Title and summary |
|---|---|---|---|
| #398 | critical | first-five-minutes | **Give desktop cold start bundled fixtures, a persisted show path, 5+ universes, and version-mismatch recovery**: Shell omits `--fixtures` and `--show`, caps at 4 universes, exits silently on 2nd launch, and dead-ends `other_version` |
| #399 | critical | project | **Surface `ShowFile::LeftAlone` and `NotSaved` in UI trouble states and allow live save recovery without restart**: UI drops show status; autosave stops for process life; Stop falsely promises the file saved automatically |
| #400 | high | outputs | **Add real transport fields to `In/Out`, allow offline or non-blinking `Add lights`, and fix `AddFixture` + `Identify` race**: `In/Out` omits DDP IP/RGBW/spans and USB picker; `Add lights` blocks hazer and offline setup; `talk` queue races edit worker |

### Live-show UX and safety

| Issue | Severity | Area | Title and summary |
|---|---|---|---|
| #401 | critical | playback | **Fix Blackout and pad release past 350 ms, emit `SetBlackoutLatch`, and derive UI state from the engine**: `upLong` and `pointercancel` wedge latched Blackout and pads; UI reload snaps latched Blackout bright |
| #402 | high | view | **Fit the top bar inside 1024 px with 44 px live targets and close all 8 owner reviews**: Top bar overflows `+127 px` at `1280` and `+81 px` at `1024`; live targets `<44 px`; 8 reviews and stale mockups stay open |
| #403 | high | playback | **Unify raw holds, output alerts, live output recovery, and safe Tap tempo**: Tap #1 jumps beat and locks out VirtualDJ; raw holds vanish from Console and DMX; `LIVE` blocks `SetOutput` recovery |

### Hardware surfaces, MIDI, and cross-spec architecture

| Issue | Severity | Area | Title and summary |
|---|---|---|---|
| #404 | critical | surface | **Add engine `FaderPickup`, declarative profiles for controllers, and `Guard!` modes**: Non-motorized faders slam DMX on boot or page switch. No schema exists for controller profiles, and `#386` UI rules need graduation |
| #405 | high | surface | **Isolate `Learn` clicks from stage output, support compound controls, and replace flat MIDI strings with a typed schema**: Learn `wait` fires pads live; conflicts wipe old targets without Undo; flat strings drop MIDI channel, 14-bit CC, and relative encoders |
| #406 | high | foundation | **Resolve 5 cross-spec coupling contradictions across `Overlaps`, `LIVE`/`Lock`, global `highest`, and `audio.input` Undo**: `adx.py` verifies a 9 FRs x 7 DPs coupled design across 5 conflicting rules in specs, `tick.rs`, and catalog |

## Recommended sequence

| Wave | Issues | Why first |
|---|---|---|
| 1. Unblock invariants and schema | #406, #396, #392, #393, #394, #395 | Settles conflicting specs, bumps `API_VERSION 13`, and fixes real garage fixture lowering before UI work |
| 2. Fix live safety and cold start | #401, #398, #399, #403, #400 | Stops silent data loss, crash-bright Blackout, dead cold start, and Tap or output traps |
| 3. Compile UI and hardware from data | #397, #402, #404, #405 | Compiles views from metadata, adds fader pickup, and replaces flat MIDI strings |

## Evidence pack (local worktree `research/ux-review/`)

- `DEEP.md`: Step 0 architectural model and working brief.
- `angles/A1.md` to `A6.md`: 6 blind independent forensic angle reviews.
- `evidence/fixture-corpus-{qlcplus,garage,tests}.txt`, `param-audit.json`, `ui-metrics.json`, `axiomatic-matrix.md`, `axiomatic-verdict.txt`.
- `shots/`: 30 live Playwright PNG captures across product UI, catalog, mockups, and `#386` APC prototype.
