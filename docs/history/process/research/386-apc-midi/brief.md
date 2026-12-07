# #386 Exploration brief: the rig from an Akai APC Mini MK2

A UX competition. Two contestants work alone and never see each other's work. Best means: **simple, ingenious, Nintendo style**. Depth, not breadth: an exploration and an interactive simulation that becomes the foundation. No product code.

## The core flow (must work, in this order)

```mermaid
flowchart LR
  A["Lock onto<br/>one fixture"] --> B["Tune every parameter<br/>(from fixture metadata)"] --> C["Save the<br/>fixture setup"] --> D["Build looks from<br/>saved fixture setups"] --> E["Manage looks"] --> F["Beat timing<br/>and timeline"] --> G["Run: Go / Back"]
```

## What "Nintendo style" means here

| Principle | On a 64-pad grid |
|---|---|
| One idea, felt in the hands | the core flow learned by doing, without a manual, in the first 2 minutes |
| Instant, joyful feedback | every press answers at once with light: on the pads, on stage, on screen |
| Few verbs, combined cleverly | a small set of gestures (press, hold, chord) that combine, not many modes |
| Lateral thinking with withered technology (Gunpei Yokoi) | the APC's limits (no motor faders, 64 coloured pads) become the trick, not the problem |
| Safe to play | no wrong press ruins the show: nothing jumps on stage by surprise, everything can be undone |
| Discoverable | lit pads show what you can do now; what is dark does nothing |

## What a top professional would do (beyond the request)

| What | Why it matters here |
|---|---|
| Design for the hardware limits first | APC Mini MK2 faders have no motor and no LED. When another fixture is locked, the fader position does not match its value: pick-up (soft takeover) is a central design problem, not a detail |
| The mode model first, as a state table | mode errors (pressing in the wrong mode) are the top failure on pad grids. Choose held modes (hold Shift) vs latched modes on purpose |
| Measurable targets before design | time to first look, wrong presses per task, eyes leaving the controller per task |
| Paper / Wizard-of-Oz before code | 5 people without instructions find most problems before anything is built |
| Pad colours as a language | 64 pads, 128 colours, blink, pulse: one colour grammar for the whole system, readable in a dark room and with colour blindness |

## Raw material (start here, not from summaries)

| Material | Where |
|---|---|
| Akai APC Mini MK2 communication protocol: note map, colour table (velocity to colour), what the MIDI channel does to brightness, blink and pulse | Akai Professional's official protocol document for the APC Mini MK2 (find it on akaipro.com). Quote the parts you use |
| The real device | not recorded yet. The owner records the MIDI stream of every control and photographs the LEDs later. Name exactly what you need recorded |
| The fixtures of the owner's real rig | The owner's Bossylights show file (#202, #275) and the QLC+ fixture definitions. See the [fixture files used in tests](../../crates/fixture-library/tests/definitions/). |
| A real song with a known BPM | pick one, name it and its BPM |
| How lighting designers busk on pad controllers | public videos and manuals of QLC+, SoundSwitch, Lightkey, grandMA onPC with an APC. Name your sources |

## Methods and tools

| Method / tool | For |
|---|---|
| Task analysis with KLM / GOMS timings | predict presses and seconds per task |
| Statecharts as tables | the mode model; every row testable |
| Cognitive walkthrough, heuristic review | find problems without users |
| Think-aloud tests with 5 people, SUS | the judging after the competition (by people, not by agents) |
| Chrome Web MIDI API (`navigator.requestMIDIAccess`), macOS IAC Driver, MIDI Monitor | real input, a simulated APC, recorded traffic |
| Playwright with replayed MIDI streams | simulation tests later |
| The project's UI kit ([kit files](../../ui/src/kit/): Button, Fader, Pad, Picker, XY, Field, Status, Preview, Block, Item, Handle) and its catalog ([catalog files](../../ui/src/catalog/), [kit design](../../docs/design/kit.md), [controls design](../../docs/design/controls.md)) | the screen side. Extend their parameters rather than invent new widgets |

## What shows it is right (other than the agents or the owner)

1. The same MIDI stream gives the same LEDs on the real APC and in the simulation (compared by photo).
2. Timed tasks by 3 to 5 people who built nothing, without instructions, meeting the targets.
3. Recorded DMX output matches hand-worked expected values for lock, tune, save, look, Go.
4. The owner runs the core flow on the real rig.

## Project rules that bind every idea

Read [AGENTS.md](../../AGENTS.md), the [desk theory](../../docs/design/theory.md), [Mixer table](../../docs/design/who-wins.md), [looks](../../docs/design/looks.md), [tempo feeds](../../docs/design/tempo-feeds.md), [channel model](../../docs/design/channel-model.md), [kit](../../docs/design/kit.md), and [requirements](../../docs/plan/requirements.md). Read issues #386, #33, #8 and #102 with `gh issue view N`.

| Rule | Meaning for the design |
|---|---|
| Plain words | looks, pads. Desk words: Playback, Patch, Show file, Looks, Tempo |
| Controls from fixture metadata | colour picker where channels form a colour, X/Y for pan and tilt, named ranges as buttons, faders otherwise; never a raw number only |
| The engine knows channels, not "lights" | a fixture is data; no fixture shape assumed |
| Who wins | one table decides between two values for the same channel (the Mixer table above). The controller does not add a second rule |
| A press is in the very next frame | feedback is immediate |
| Haze, strobe, sound, macro channels | never move unless a look or a hand sets them |
| No invalid state | a press that would make one is refused, visibly |

## Skills to use

Use the project's [installed skills](../../.agents/skills/): `axiomatic-formulate` and `axiomatic-decompose` for functional requirements, `axiomatic-design` for independent design parameters, `simplicity-review` and `ousterhout-review` to cut, `stop-slop` for the write-up.

## How to push yourself (3 rounds, all written down)

| Round | Do |
|---|---|
| 1 Diverge | at least 12 different core ideas for lock / tune / save / look / time / run on the APC. Include wild ones |
| 2 Converge | pick one, build it out fully. Score it against the rubric below, honestly |
| 3 Rival attack | play the strongest rival designer: tear your concept apart (mode errors, fader jumps, dark-room readability, a beginner's first 2 minutes, a pro at 128 BPM). Rebuild. Repeat until the score stops rising |

## Rubric (score 1 to 5 each, with evidence)

| Criterion | Evidence |
|---|---|
| Simple | number of modes, number of gestures, KLM seconds for the core flow |
| Ingenious | the one trick a reviewer will remember |
| Nintendo feel | first 2 minutes without a manual; feedback on every press |
| Safe on stage | what a wrong press does; how pick-up works |
| Fits the project | the rules above, the UI kit, who-wins |

## Deliverable (in your own folder only)

1. `concept.md`: the winning concept. Visual first (tables, mermaid with `<br/>`, no light fills, no em dashes).
   - one picture of the 8x8 grid + 9 faders + 17 buttons per mode, with colours
   - the mode model as a state table (every row)
   - the colour grammar (colour, brightness, blink, pulse: meaning)
   - the pick-up strategy
   - the core flow step by step with KLM timings
   - beat timing and the timeline
   - what the screen shows, built from the UI kit (which element, which new parameters)
   - targets (time to first look, wrong presses, eyes off controller)
   - what the owner must record on the real device
   - the 12 round-1 ideas (one line each) and the round-3 attacks with what changed
   - your rubric scores
2. `prototype.html`: one self-contained page. A simulated APC Mini MK2 (all 64 pads with the real colour table, 9 faders, buttons, Shift) driving a tiny simulated rig from the real fixtures (at least 4 fixtures), so a person can do the core flow by clicking. Plus real input: if Chrome Web MIDI finds an APC Mini MK2, it drives the same state and its LEDs light like the simulation. No external network at runtime except fonts. Works at phone width.
