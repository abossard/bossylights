# Engine Room feedback, 1 Dec: what the owner said and what follows

Planner, 2026-12-01. Source: the owner's feedback on the conflict lab of the Engine Room page, pasted into the planner's pane. Page source: `.claude/decisions/crew/engine-room-next/index.patched.html:2222-2276`.

**Status:** one change to build (point 2), one scene to explain better (point 1), the rest stays.

| # | Scene | The owner said | What follows |
|---|---|---|---|
| 1 | Two pads, same beat | "Not sure. I don't understand" | the rule stays. The scene needs a text that teaches, see below |
| 2 | A flash over a latched look | "I want it different. If white flash is unlatched, it should go back to warm wash, why are the values held?" | **a change to rule 4**, see below |
| 3 | An effect over a static look | "This is right. Last one wins, right?" | yes. Nothing changes |
| 4 | A hand over an effect | "This is right. Manual should win" | nothing changes |
| 5 | HTP or LTP on a shared dimmer | "Not sure. Can we keep it configurable?" | yes, it stays a choice. Nothing changes |
| 6 | Master and Blackout over an effect | "This is right" | nothing changes |
| 7 | Anything else | does reading the presses at the tick cause a delay? | no. Answer below, nothing changes |

## Point 2: one setting cannot give both of the owner's answers

```mermaid
flowchart LR
  P["A pad you latched,<br/>then switched off"] --> PW["The owner wants:<br/>what is under it shows again"]
  H["A hand on a colour<br/>or a fader, let go"] --> HW["The owner wants:<br/>it stays until Release"]
  PW --> S{"Today one setting<br/>decides both"}
  HW --> S
```

| The setting today (rule 4) | A latched pad is switched off | A hand lets go | Fits the owner |
|---|---|---|---|
| Until Release (the default) | its values stay until Release | stays until Release | the hand: yes. The pad: no |
| Until it stops | what is under it shows | gone at once | the pad: yes. The hand: no |

| Option | A pad switched off | A hand let go | Cost |
|---|---|---|---|
| **A. Two fixed rules, no setting (recommended)** | gone: what is under it shows | stays until Release | one row less in "Who wins", one state less on a pad ("off, still held" goes) |
| B. Two settings | a choice | a choice | one more setting, and the pad state "off, still held" stays possible |
| C. Flip the one default | gone | gone at once | a colour you picked jumps back when you lift the finger |

With A the busking rule still works: "Red alert" holds the PARs red for as long as its pad is on. Switch the pad off, or press Release, and the autopilot has them again. A flash already ends this way.

<details><summary>For agents: the lines</summary>

| What | Where |
|---|---|
| The table of how a source ends | `crates/engine-core/src/mix.rs:16-26`, the match at `:43-46` |
| The default | `crates/engine-core/src/lib.rs:143` (`ManualEnd::UntilRelease`) |
| Release ends every Manual play and every grab | `crates/engine-core/src/lib.rs:708-715` |
| The design | `docs/design/who-wins.md:26` (rule 4), `:53-66` (the busking rule), `:76-78` (when a source ends) |
| Owner-approved catalog rows that change | `ui/src/controls/rows/console.ts:49, 225, 227, 241` ("pad off, still held", the pink lamp) |
| On the wire | `SetMixRules` carries the setting: an API number |
| Who reads the plan | the planner: it is the mixer in the real-time core. A removes the kept offers of Manual looks, so the core gets smaller |

</details>

## Point 1: a text for the scene that teaches

> You press Warm wash, then Deep blue. Both pads are set to "start on the next bar", so neither starts at once. Both wait, and both start together on the bar line. Now two looks start in the same instant. The PARs show the one you pressed last: Deep blue. The mover belongs only to Warm wash, so it keeps Warm wash.

The page is the lead's. The rule (`docs/design/who-wins.md:25`, rule 3) stays.

## Point 7: is there a delay because the tick reads the presses?

```mermaid
sequenceDiagram
  participant Y as Your press
  participant Q as Queue
  participant T as Tick
  participant O as Output (44 frames a second)
  Y->>Q: press, stamped with its time
  Note over T: sleeps until the next frame is due
  T->>Q: takes every press that arrived
  T->>T: applies them in time order, computes the frame
  T->>O: frame
```

| | Read at the tick (built) | Read at once, output buffered (the owner's idea) |
|---|---|---|
| When the byte leaves | at the output's next frame | at the output's next frame: the same moment |
| Longest wait after a press | one frame: 23 ms at 44 a second, 17 ms at 60 | the same |
| Effects, fades, the beat | computed for the moment of sending | a result computed at the press is old when it is sent: it must be computed again at the tick |
| Who changes the state | the tick alone, no lock | two threads: a lock, which the tick may never take |
| A fader sweep, 100 messages between two frames | one calculation | 100 calculations, 99 thrown away |

What the idea gets right is built: every press carries its own time, and the tick applies presses in that order (`crates/engine/src/tick.rs:406-432`). So "start on the next beat" is judged by when you pressed. The engine also measures the time from a press to the frame handed over, and shows it in Health.

## Questions on the page that the owner did not answer

| Scene | Question | My recommendation |
|---|---|---|
| 1 | Which channels should not be "last pressed"? | none |
| 2 | A flash set to "next bar" and let go before the bar never shows. Right? | yes: a flash shows only while it is held |
| 5 | Which channels start as "highest wins"? | none, as today |
| 3 | In a Sparkle gap, does the dimmer stay full? | the owner called the scene right with "dimmer stays full" set. That is my reading, not an answer |
