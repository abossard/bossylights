Parent: #391

```mermaid
flowchart LR
  Wait[Learn state: wait<br/>user clicks a pad to bind] --> Leak[Pad fires live on stage<br/>before MIDI note arrives]
  Midi[Incoming MIDI message] --> Flat[String binding 'Note 36' / 'CC 48'<br/>drops channel 1..16, 14-bit CC, relative]
  Flat --> Clash[Duplicate binding wipes old target<br/>Undo fails to restore prior binding]
  Flat --> Comp[Cannot bind XY 2-axis<br/>or 3-way Speed selector]
```

## What happens

| MIDI / Learn defect | Evidence | Operator impact |
|---|---|---|
| Learn `wait` leaks clicks onto stage | `ui/src/controls/rows/inout.ts`, `ui/src/controls/machines.ts` | Clicking a pad or button while in Learn `wait` mode fires the look live on stage instead of merely selecting the binding target |
| Conflict silently wipes previous mapping | `ui/src/controls/rows/inout.ts` | Binding a hardware note already mapped to another control overwrites the first mapping with no warning, and Undo does not restore the evicted target |
| Compound controls cannot be learned | `ui/src/controls/rows/looks.ts`, `rows/inout.ts` | Learn lacks a multi-step flow for 2-axis XY pads (Pan + Tilt) and 3-way speed or named-slot selectors |
| Flat strings for MIDI bindings | `ui/src/controls/rows/inout.ts` (`'Note 36'`, `'CC 48'`, `feedback: boolean`) | Omits MIDI channel (`1..16`), 14-bit CCs (MSB + LSB), relative encoders (`twos-complement`/`binary-offset`), and semantic LED states (`idle`/`active`/`flashing`/`uncaught`) |

Note: this focuses on the Learn contract and typed MIDI schema alongside #215 (Learn spec).

## Recommendation

- Intercept pointer events in Learn `wait` mode. Clicking any control then selects it for binding without firing DMX output.
- Replace string bindings and boolean `feedback` with a typed MIDI signal schema (`device`, `channel: 1..=16`, `kind: Note | Cc7 | Cc14 | RelativeEncoder | PitchBend`, `number`, and semantic LED state map).
- Warn and record atomic swap operations in Undo when rebinding an already-mapped hardware input, and support multi-step Learn for compound targets (Pan axis then Tilt axis, or slot list).

## Falsifiable check

Enter Learn mode during an active show and click a strobe pad: zero DMX bytes change on stage. Bind Note 36 on channel 1 and Note 36 on channel 2 to two distinct pads: both coexist without collision. Rebind channel 1 Note 36 and press Undo: the original mapping returns intact.
