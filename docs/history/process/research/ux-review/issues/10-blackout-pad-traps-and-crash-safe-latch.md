Parent: #391

```mermaid
stateDiagram-v2
  [*] --> Off
  Off --> Held: pointerDown / Space down
  Held --> Latched: pointerUp (<350ms) [no SetBlackoutLatch sent!]
  Held --> Off: pointerUp (>=350ms)
  Latched --> Stuck: pointerDown + upLong (>=350ms) or pointercancel
  Latched --> BrightCrash: UI disconnects -> engine holds no latch!
```

## What happens

| Safety trap | Evidence | Live-show failure |
|---|---|---|
| Latched Blackout ignores `upLong` and `pointercancel` | `ui/src/controls/machines.ts` (`blackout`, `pad`) | Holding Blackout or a running pad past 350 ms (or losing pointer focus on touch/trackpad) leaves it stuck on |
| `SetBlackoutLatch` never emitted | `ui/src/controls/machines.ts`, `crates/engine-core/src/command.rs` | `blackout` latches only inside browser memory; if the UI crashes, refreshes, or disconnects during a latched blackout, the engine snaps every light back on |
| Keyboard + pointer collision | `ui/src/controls/machines.ts` (`held -> down -> upLong`) | Holding Space while clicking releases Blackout even though Space is still held down |
| Dual-source UI state | `ui/src/controls/machines.ts` | Client machines track running/latched state locally instead of deriving directly from engine snapshots |

In a dark booth at 128 BPM, a blackout button that ignores a long press (>350 ms), leaves the stage bright if the window reloads, or gets stuck on `pointercancel` breaks the one emergency control that an operator relies on.

## Recommendation

- Move Blackout latch ownership into the engine via `SetBlackoutLatch`. Derive button appearance solely from engine state (view -> command -> engine -> state).
- Handle `upLong` and `pointercancel` explicitly on every state in `blackout` and `pad` machines so neither can ever wedge a button or pad.
- Track pointer and keyboard hold sources separately (or count active holds in the engine) so releasing one input never drops Blackout while another input still holds it.

## Falsifiable check

Walk every state-event cell of `blackout` and `pad`. First, tap Blackout to latch, close the UI window, and verify DMX output stays at dark bytes. Second, tap Blackout to latch, hold for 500 ms then release, and verify Blackout toggles cleanly. Third, fire `pointercancel` mid-press and verify the control returns to idle.
