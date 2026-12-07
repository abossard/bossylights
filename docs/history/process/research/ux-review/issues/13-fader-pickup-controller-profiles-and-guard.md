Parent: #391

```mermaid
stateDiagram-v2
  [*] --> Unknown: cold boot / page switch
  Unknown --> Uncaught: physical fader moves away from target
  Uncaught --> Caught: physical value crosses engine target
  Caught --> Caught: physical value drives engine live
  Uncaught --> Caught: explicit SnapFader command
```

## What happens

| Hardware gap | Evidence | Live-show impact |
|---|---|---|
| No `FaderPickup` state machine or UI cue | `ui/src/kit/Fader.tsx`, `crates/engine-core/src/`, `docs/design/theory.md` | Non-motorized faders (such as Akai APC mini mk2) slam DMX output immediately on cold boot or bank switch. No `unknown`/`uncaught`/`caught` state, crossing rule, `SnapFader` command, or ghost marker exists |
| No declarative controller profile schema | `research/386-apc-midi/`, `docs/plan/capability-map.md`, `ui/src/controls/rows/inout.ts` | No schema captures controller layout, SysEx setup, LED tables, or quirks like APC LED ambiguities, `0x60` SysEx lockout, and Ch 9 drum routing. `#386` hardcodes an 8x8 grid + 9 faders in JS |
| Proven `#386` live patterns missing from main spec | `research/386-apc-midi/` | The main surface plan (#214/#215) omits `#386`'s zero-Shift 4-band layout, `Guard!` isolation (Patch-only Reset, Haze Cap, Clear/Blackout preserving haze), and metadata-compiled Fixture Lens |
| `#386` companion UI breaks Bossylights visual rules | `research/ux-review/evidence/ui-metrics.json`, `shots/30-apc-perform.png` | Prototype fails live legibility: `246` text nodes `<13 px`, `99/107` interactive controls `<44 px`, `6` contrast failures, and `+352 px` vertical overflow at `1280x800` (`scroll.h = 1152`) |

Note: this complements #214/#215 by defining the pickup state machine in the engine, the profile schema for controllers, and `#386` graduation criteria.

## Recommendation

- Specify and implement `FaderPickup` (`unknown`, `uncaught`, `caught`) in `engine-core` with a crossing threshold and `SnapFader`, and render a second physical-thumb marker on `ui/src/kit/Fader.tsx` whenever a hardware fader is uncaught.
- Store hardware definitions as declarative profiles (control IDs, MIDI message shapes, SysEx init, semantic LED state-to-velocity maps) and persist surface mappings in the show file.
- Adopt `#386`'s zero-Shift layout, `Guard!` haze/reset isolation, and metadata-compiled Fixture Lens into the surface spec while bringing its companion UI up to Bossylights' `>= 13 px` text, `>= 44 px` target, WCAG AA contrast, and `1280x800` fit rules.

## Falsifiable check

Set engine Master to 80%, set the physical fader to 10%, and switch hardware pages. Moving the fader to 50% changes zero DMX bytes and shows the physical marker at 50%. Crossing 80% transitions to `caught` and tracks smoothly. Loading a second controller profile requires zero JS or Rust code changes.
