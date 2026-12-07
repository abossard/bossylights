Parent: #391

```mermaid
flowchart TB
  Tap[Accidental 1st Tap on Tap button] --> Jump[clock.rs:627-647<br/>snaps beat grid immediately<br/>locks out VirtualDJ forever]
  Raw[Raw channel hold on DMX ch 66 = 255] --> Hide[Console shows '1 held' not 4<br/>Release all skips raw holds<br/>DMX says 'nobody wants it']
  Dead[Output adapter dies mid-show] --> Silent[Hidden from Console top bar<br/>LIVE blocks SetOutput recovery]
```

## What happens

| Live-show failure | Evidence | Operator impact |
|---|---|---|
| Single Tap snaps beat and locks out DJ | `crates/engine-core/src/clock.rs:627-647`, `ui/src/controls/rows/top.ts` | Tap #1 jumps the beat phase and switches `Source::Feed -> OneTap`, locking out VirtualDJ until the user hits a 28 px `from Tap` chip |
| Raw channel holds vanish from Console | `crates/engine-core/src/state.rs`, `ui/src/controls/rows/console.ts`, `rows/dmx.ts` | Raw channel holds are omitted from the held count (`1 held` instead of 4), skipped by `Release all`, and reported on DMX as `"nobody wants it"` while outputting 255 |
| Dead output hidden during show | `ui/src/controls/rows/top.ts`, `rows/inout.ts:24-35` | A failed USB DMX or DDP output does not surface clearly on Console, and `LIVE` disables `SetOutput`, forcing the user to leave `LIVE` (dropping DJ link, Recording, Autopilot, and Lock) to rebind a cable |

During a live 128 BPM set, every active override, dead output, and tempo source must stay visible and recoverable in one tap without killing the show.

## Recommendation

- Require 2+ taps within the tempo window before overriding an active DJ feed (no beat jump on tap #1), and auto-return to DJ feed after a configurable grace period or a `>= 44 px` `Back to DJ` target.
- Include raw channel grabs in the Console held count, `Release all`, and DMX origin labels (`"held by hand"` instead of `"nobody wants it"`).
- Always show failed outputs in the Console top bar, and allow `SetOutput` recovery while `LIVE` stays active (keeping DJ link, Recording, Autopilot, and Lock intact).

## Falsifiable check

With VirtualDJ active, press Tap once: beat phase and DJ source stay unchanged; hold raw channel 66 at 255 and verify Console counts it, `Release all` clears it, and DMX names the hold; unplug an output while `LIVE` is on and re-attach a replacement adapter without dropping `LIVE`.
