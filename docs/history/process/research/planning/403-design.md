# #403 part a (Tap tempo): do not build it now

Planner, 2026-12-02, read on `main` at `6b5666e`. Part a of #403 is the tap in `crates/engine-core/src/clock.rs`, the real-time core.

**Result:** two of the ticket's three claims are not true of the code. The third cannot be reached in the product today. Part a leaves lane A's queue and becomes one row of #243 (beats from a producer, `prio:not-now`).

## What the ticket says, what the code does

| The ticket says | The code | True? |
|---|---|---|
| One tap locks the DJ out "forever", until the `from Tap` chip | `OneTap` lapses 2 s after the tap and the clock follows the list again (`clock.rs:10`, `:241-247`, `:512-530`) | no |
| It needs "2 or more taps before a tap takes over" | that is the rule already: only a second tap, 200 ms to 2 s later, sets the tempo and holds it (`clock.rs:9`, `:637`; `docs/design/tempo-feeds.md:11`) | built |
| Tap 1 jumps the beat while VirtualDJ sets it | tap 1 moves the grid to "a beat is now", the tempo stays (`clock.rs:630`, `:645-651`) | yes, but see below |

## Today's table (unchanged)

```mermaid
stateDiagram-v2
  direction LR
  Feed --> OneTap: tap. The grid moves, the tempo stays
  OneTap --> Tapped: second tap, 200 ms to 2 s later
  OneTap --> Feed: 2 s with no tap
  Tapped --> Tapped: tap
  Tapped --> Feed: ReleaseTempo
```

## Why the one true claim cannot be built now

| Fact | Where |
|---|---|
| No feed but Tap can have the beat. Nothing outside `clock.rs` calls `Clock::lock`, `Clock::beat` or `Clock::set_feeds` | `engine-core/src/lib.rs:789-800` calls only `tap`, `release`, `set_feed`. `Clock::lock` is marked dead code: "the tick takes beats and locks in ticket D, #242" (`clock.rs:717-720`) |
| Audio, MIDI clock and VirtualDJ are tempo C to G: #242 to #246, all `prio:not-now` | the issue list |
| So "VirtualDJ sets the beat, one tap comes" has no way in through the API. No end-to-end test can send it | AGENTS.md: every feature has an end-to-end test that checks DMX; nothing half-working is reachable |

While Tap is the only feed, tap 1 that marks the beat is what the hand wants: "the one is here".

## The row to add to #243, and the owner's choice then

The row: `Feed`, another feed drives, one tap.

| | A: as today | B: tap 1 only starts an interval (recommended) |
|---|---|---|
| Grid at tap 1 | moves to "a beat is now" | stays with the DJ |
| Tempo at tap 1 | stays | stays |
| Tap 2 within 2 s | takes over: tempo and grid | the same |
| No tap 2 | 2 s later the DJ's next beat takes the grid back (up to half a beat) | nothing to take back |
| A pad that waits for a beat, pressed in those 2 s | can start up to one beat off the music | starts on the music |
| While Tap drives (no DJ) | tap 1 marks the beat | the same as A |
| Code | none | one more condition on the `Feed` row of `Clock::tap`: `driving()` is not Tap. The table test in `tests/unit/clock_feeds.rs` gets the row |

Owner decision 23 stays in both: taps that took over never end by themselves. No auto-return.

## The other parts of #403

| Part | State |
|---|---|
| The `from Tap` target is 28 px, the ticket asks 44 px | a kit and catalog row for lane D (`ui/src/controls/rows/top.ts`), behind the catalog gate (#102). Not engine work |
| b, raw holds | `ReleaseAll` gives raw holds back already (`engine-core/src/lib.rs`, lanes map, change 8). Catalog rows only, after #402 |
| c, an output lost while LIVE | waits for #406, decision 2 |

## Lane A after this

#456 (in merge), #395 parts 2 and 3, #393 part 2, #397. #403 has no part that lane A can build now.
