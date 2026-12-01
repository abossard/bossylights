# #386 ux-fable: White is you

The rig from an Akai APC mini mk2. Play it: `prototype.html`. Proof: `scenarios.spec.mjs`, 174 checks, all pass, pictures in `shots/`. The duel with ux-gemini: `duel.md`. Round 5, the first look: `round5.md`.

## The idea in one picture

```mermaid
flowchart LR
  A["Seven columns<br/>are the lights"] --> B["Press a free pad:<br/>you are inside that light"]
  B --> C["Colour is the light.<br/>White is you"]
  C --> D["The white corner pad<br/>keeps it and steps out"]
  D --> E["The right column<br/>is the song, top to bottom"]
  E --> F["GO walks it.<br/>AUTO runs it on the beat"]
```

| | |
|---|---|
| **The one trick** | The APC's faders have no motor and no lamp. So the pads above a fader show two things: the light in colour, your fader in white. Slide white to the colour, or press white and the light comes to it |
| **The second trick** | A pad is a door. A free pad takes you inside its light. One white pad takes you out, and what you made stays in the pad you came in by. No Save button |
| **Views** | 2: the sheet, and inside one light |
| **Gestures** | 3: press, hold one and press another, press twice |
| **Shift** | not used, on purpose (see "Why no Shift") |

## The surface

Real size: 8 by 8 pads, 8 red buttons under them, 8 green buttons at the right, 9 faders, Shift.

### View 1: the sheet

![The sheet while the show runs and a hand holds the Mover](shots/S10-2-who-wins-on-the-pads.png)

| | Mover | Ball | Rows | UV wash | Strobe | Haze | free | **Looks** | green button |
|---|---|---|---|---|---|---|---|---|---|
| look 1 | ▫️ | ▫️ | 🟦 low | ▫️ | ▫️ | 🟩 low | · | 🟦 Intro | UNDO |
| look 2 | 🟥 half | ▫️ | 🟦 full | 🔷 full | ▫️ | 🟩 full | · | 🟨 Build, pulses | CLEAR |
| look 3 | 🔷 low | 🟥 low | 🟪 low | ▫️ | 🟧 low | 🟩 low | · | 🟪 Drop | RELEASE |
| look 4 | ▫️ | 🔷 low | 🟧 low | 🔷 low | ▫️ | ▫️ | · | 🔷 Break | BLACKOUT |
| look 5 | 🟥 full | ▫️ | 🟦 low | ▫️ | ▫️ | ▫️ | · | 🟩 Outro | AUTO, blinks |
| look 6 to 8 | ▫️ | ▫️ | ▫️ | ▫️ | ▫️ | ▫️ | · | · | TAP, BACK, GO |
| **red button** | 🔴 your hand holds it | · | · | · | · | · | · | 🔴 LIVE: lit when locked | Shift: nothing |
| **fader** | group | group | group | group | group | haze | asleep | speed | master |

| Part | Is | Press |
|---|---|---|
| A column | one light, or one group of lights (the four pixel rows are one) | |
| A row | one look. Top to bottom is the running order of the song | |
| A pad | what that light does in that look: a step, a sequence or a pattern | free pad: step inside. Saved pad: play it by hand |
| Right pad column | the looks, in the colour of their part of the song | the show goes to that look |
| Red button 1 to 7 | lit: your hand holds the light above it | give that light back |
| Red button 8, under the looks | lit: LIVE, nothing can be changed | press: lock. Hold: unlock |
| Fader 1 to 7 | the level of the light above it (for the Haze: the haze itself) | |
| Fader 8, 9 | speed of sequences and effects; Master | |

### View 2: inside one light

![Inside the Mover, second page](shots/S1-2-colour-red.png)

| | col 1 | col 2 | col 3 | col 4 | col 5 | col 6 | col 7 | col 8 |
|---|---|---|---|---|---|---|---|---|
| top row | ⬜ way out, blinks on the beat | 🟥 step 1 | ▫️ next step | · | · | · | · | look 1 |
| 7 rows | 🟧 Pan/Tilt speed | 🟨 Spot dimmer, with ⬜ where fader 2 stands | 🟧 Strobe: 3 pads | 🟥🟧🟩 Color wheel: 19 pads in 3 columns, each in its own colour | | | · | looks 2 to 8 |
| red button | page 1 | page 2, winks | page 3 | page 4 | page 5 | page 6 | · | · |
| fader | moves the strip above it | | | | | | | speed, master |

| Part | Is |
|---|---|
| Columns 1 to 7 | the strips of this light, built from its fixture file. Seven strips a page |
| Top row | the way out, then the steps of this pad. One step: it holds. More: a sequence |
| Red buttons | the pages of this light |
| Column 8, green buttons, faders 8 and 9 | **the same as on the sheet.** Looks still play, so you tune a light inside the look it is for |

![The stage field of the Mover](shots/S1-1-inside-the-mover.png)

### A control comes from the fixture file, never from the fixture's name

| The file says | On the pads | Fader under it |
|---|---|---|
| Pan and Tilt, each with a fine byte | a field of 7 by 7 pads: press where the beam should go | fader 1 pans, fader 2 tilts |
| Red, Green, Blue (and White), per head | two strips: seven colour pads, and how much white. Ten heads: "All heads", then a page with one strip per head | hue, white |
| A channel with named ranges | one pad per range, in the colour the file gives it. More than 7: the next column | the raw value, through all ranges |
| Any other channel | a bar of 7 pads | the value |
| No dimmer, but colour | a Level strip (the level lives in the colour bytes) | level |
| A matrix of pixels | a page "Effect": Off, Wave, Stripes, Plasma, Sparkle, its measure, its settings (from `docs/design/effects.md`) | each setting |
| Maintenance channel, a range that resets | not on the surface. That is for Patch | |

The rig (owner's own, `ref/rig.md`). No fixture is typed by hand: a script made the prototype's data from the QLC+ files.

| Column | Fixture file | Mode | Address | Pages |
|---|---|---|---|---|
| Mover | Varytec Hero Spot Wash 140 | 23 Channel | 1 / 1 | Position, 4 pages of strips, Timing |
| Ball | Stairville Beam Ball 100 Quad LED | 49-Channel | 1 / 31 | 2 pages, heads 1 to 7, heads 8 to 10, Timing |
| Rows | 4 WLED rows, 80 RGBW pixels each, DDP | matrix 80 by 4 | universes 2 to 5 | Colours, Effect, Timing |
| UV wash | Cameo Thunderwash 600 UV | 4 Channel | 1 / 27 | 1 page, Timing |
| Strobe | Eurolite LED IP PIX Strobe Frost | 7 Channel | 1 / 81 | 1 page, Timing |
| Haze | Stairville Hz-200 DMX | Default | 1 / 25 | 1 page, Timing |

## The mode model

```mermaid
stateDiagram-v2
  direction LR
  [*] --> Sheet
  Sheet --> Inside: press a free pad,<br/>or press a saved pad twice
  Inside --> Sheet: white corner pad (keep)
  Inside --> Sheet: RELEASE (drop)
```

Two latched states. Everything else is held: it ends when the finger lifts.

| State | Light pad, free | Light pad, saved | Look pad (right column) | Red button | Fader 1 to 7 |
|---|---|---|---|---|---|
| **Sheet** | step inside that light | down: it plays by hand. Up within 350 ms: it stays. Later: it was a flash. Twice within 350 ms: step inside it | the show goes there, in the next frame | give that light back. Dark: refused | level of the light above. Haze: the haze |
| Sheet, a saved pad held 350 ms | blinking pad of the same kind of light: the same thing is there too. Other light: refused | refused ("taken, clear it first") | as above | as above | as above |
| Sheet, a look pad held 350 ms | six green columns are its bars: press the length. The cyan seventh column is its fade | (bars, fade) | a free look pad: a copy lands there | names the part: Intro, Build, Drop, Break, Outro | as above |
| Sheet, CLEAR held | refused | it goes | the whole look goes | as above | as above |
| Sheet, TAP held 350 ms | the pads show the BPM in digits | | | | |
| **Inside a light** | strip pad: that value, or that range. Top row: way out, steps | | as on the sheet | the pages of this light | the strip above it |
| Inside, CLEAR held | this strip leaves the step. Top row: that step goes | | the whole look goes | as above | as above |
| **LIVE on** (red button 8): nothing can be changed | refused | plays, flashes. Carry, CLEAR, bars and names: refused | as on the sheet | as on the sheet | as on the sheet |

| Button | Does | In both views | Lamp |
|---|---|---|---|
| UNDO | takes back the last change of the show | sheet only: inside, step out first | lit: there is something to undo |
| CLEAR | hold it, press what should go | yes | lit: there is something to clear |
| RELEASE | gives back everything that the hand holds. Inside a light: drops what you made | yes | lit: the hand holds something |
| BLACKOUT | short: dark until pressed again. Held: dark while held | yes | lit: something plays. Blinks while dark. Dark rig: off, so the first thing a beginner sees lit is the pads |
| AUTO | the show runs itself on the beat | yes | blinks while it runs |
| TAP | two taps set the tempo | yes | is the beat |
| BACK, GO | one look back, one look on | yes | lit: there is a look to go to |
| Fader 8 | speed: quarter, half, 1, 2, 4 | yes | |
| Fader 9 | Master | yes | |

Every row of both tables is walked by `scenarios.spec.mjs` (S1 to S10, S6 for the refusals).

### Why no Shift

The owner's recording (`ref/apc/controls.jsonl`) shows what Akai's document does not: Shift with green button 6 or 7 switches the device itself to Drum or Note mode. It sends `F0 47 7F 4F 62 00 01 02 F7`, and from then on a pad sends `99 50 7F` and no longer a pad note. A design that asks for Shift puts that trap one slip away, in the dark. So nothing here needs Shift. If it happens anyway, the screen says what happened and how to get back.

ux-gemini read the same recording further: the owner's pads may have gone dead because the device was left in Drum mode, not because of the Introduction SysEx. Both are possible. Until item 9 below is recorded, this design sends neither a SysEx nor asks for Shift.

## The colour grammar

Colour is what the light does. Brightness and movement say the state. No state is told by hue alone.

| Light on a pad | Means |
|---|---|
| dim (channel 0, 10 %) | a free place. Press it |
| low (channel 1, 25 %) | saved, not on stage |
| half (channel 2, 50 %) | the show plays this, but your hand covers it |
| full (channel 6, 100 %) | on stage now |
| pulse, one a beat (channel 9) | the show is here and runs by itself |
| slow pulse, one in two beats (channel 10) | off, but still in your hand until RELEASE |
| blink, one a beat (channel 14) | the way out |
| blink, two a beat (channel 13) | press here: where a held thing can go, what CLEAR can take |
| fast red blink (channel 12), under half a second | no. The screen says why |
| **white** | **you**: the way out, and the pad where your fader stands (it pulses while the fader moves) |

| Lamp | On | Blinks or winks |
|---|---|---|
| Red, sheet | your hand holds the light above | |
| Red, inside | this light has a page here | the open page winks on the beat |
| Red, a look held | a name for the part | the chosen name winks |
| Green | it will do something now | AUTO runs, Blackout is dark, a wrong press |

| Why these choices | Source |
|---|---|
| Only 7 hues and a warm white are used: red 72 (the same `#FF0000` as 5, which is on the owner's list), orange 9, yellow 13, green 21, cyan 37, blue 45, magenta 53, warm 8 | the owner could not tell 18 other palette entries from a neighbour in the dark (`ref/apc/owner-led-notes.md`) |
| Dimming is done with the channel, never with the dark palette entries | the same notes: 14, 15, 22, 31, 34, 39, 42, 50 |
| Different speeds for different meanings, all on the beat | the owner, same notes |
| The pads blink on the beat by themselves: the desk sends MIDI clock from its one tempo | Akai, p. 3: "our LED will pulse red at 1/16 notes synced with an external clock rate" |
| One Note On per lamp, no SysEx at all | Akai, p. 1: "MIDI Note On messages on Port 0"; the owner's note that the Introduction SysEx left the pads dead until replug |

## Pick-up: white is where your fader stands

```mermaid
stateDiagram-v2
  direction LR
  [*] --> Unknown
  Unknown --> Away: first message (it only says where the fader is)
  Unknown --> With: first message is on the value
  Away --> With: the fader reaches or crosses the value
  Away --> With: you press the white pad (the value comes to the fader)
  With --> Away: you press another pad of the strip, or a new strip comes under the fader
  With --> With: move (the value follows)
```

| State | Fader moves | On the pads | On stage |
|---|---|---|---|
| Unknown | the desk learns where it is | no white yet | nothing |
| Away | white moves | the value in colour, the fader in white | **nothing** |
| With | the value follows | white is gone: the top of the bar is the fader | the value, next frame |

| Rule | Why |
|---|---|
| A fader never moves a value it has not reached | nothing jumps on stage by surprise |
| The pads above the fader are its display | the APC fader has no lamp. Sheet: the column lights as a bar for a moment while its fader moves. Master: the green column does |
| Three ways, all visible: slide to the light, press white, press a level | pressing is on purpose, so it may jump. White means this on the sheet too: press the white pad of a moving fader and its level comes to the fader |
| Fine: hold a pad inside a light and move the fader under it | the whole travel is an eighth of the range, 16 bit on pan and tilt, and no pick-up is needed because it is relative |
| The desk never asks the device where its faders are | that needs the Introduction SysEx, which left the owner's pads dead. The first move tells it |
| Haze: the fader under the Haze column sets haze, held by hand until given back | D18 of `docs/history/screens-slice-1.md`. Pick-up means a bumped fader cannot spray haze (S5) |

![The haze does not move: white shows where fader 1 stands](shots/S5-1-white-is-your-fader.png)

## The core flow, step by step

```mermaid
flowchart LR
  A["Lock<br/>1 press"] --> B["Tune<br/>pads and faders"] --> C["Save<br/>1 press"] --> D["Build a look<br/>hold and press"] --> E["Manage<br/>hold and press"] --> F["Time<br/>tap, hold and press"] --> G["Run<br/>GO, BACK, AUTO"]
```

KLM operators (Card, Moran, Newell 1980; Kieras): M 1.35 s think, P 1.1 s reach a new pad, K 0.28 s press, H 0.4 s hand to the faders. A fader move with pick-up is my guess, 2.0 s, and must be measured.

| Step | Hands | Presses | KLM |
|---|---|---|---|
| Lock onto the Mover | a free pad of its column | 1 | M P K = 2.7 s |
| Tune: Tilt 30 % | fader 2, through the value, to 30 % | 1 move | H + 2.0 = 2.4 s |
| Tune: Colour Red | red button 2, the red pad | 2 | P K + M P K = 4.1 s |
| Save the setup | the white corner pad | 1 | P K = 1.4 s |
| Ball: heads blue, save | free pad, blue pad, white pad | 3 | 6.8 s |
| Rows: Plasma, save | free pad, red button 2, Plasma pad, white pad | 4 | 8.2 s |
| Build a look from the three | 3 times: hold the saved pad, press the free pad in the look's row | 6 | 3 x 4.5 = 13.4 s |
| Manage: copy a look, clear a pad | hold look pad, press a free look pad; hold CLEAR, press | 4 | 8.6 s |
| Tempo | 5 taps | 5 | 4.3 s |
| Length of 3 looks | 3 times: hold the look pad, press the bar | 6 | 13.4 s |
| Run | GO, GO, BACK, GO, RELEASE | 5 | 5.8 s |
| **Core flow** | | **37 presses, 1 fader move** | **about 71 s** |

| A beginner's first look (B1) | Presses | KLM, thinking before each |
|---|---|---|
| a dim pad, a colour pad, the blinking pad, the pad that appeared on the right | 4 | 4 x (M P K) = 10.9 s |

## Looks the Bossylights way

`docs/design/looks.md` has five primitives. Each has one place on the surface. `state()` holds them as such, not as a flat snapshot (S8).

| Primitive | On the surface | Made by |
|---|---|---|
| **Step**: values, no time | one pad with one step. It holds only what you touched, and its dimmer | step inside, touch, step out |
| **Sequence**: steps on the beat grid | a pad with 2 to 6 steps. And the looks themselves, top to bottom | inside: press the dim pad next to the last step |
| **Pattern**: generated motion | the Effect page of a matrix. It takes its colours from the step of the same pad | inside the Rows: second page |
| **Use settings**: per place of use | step length and loop or once, kept with the pad where it is used. Bars, kept with the look | inside: the Timing page. Sheet: hold the look |
| **Group**: a label | the part of the song a look is: Intro, Build, Drop, Break, Outro. The look pad takes its colour | hold the look, press a red button |

| Rule | How it shows |
|---|---|
| A step sets only what was touched | inside a light a touched strip is bright, an untouched one dim. CLEAR and a strip pad takes it out again |
| Stacking by property | two pads of one column can both be full: one wins the position, the other the colour (X1) |
| Swap the step, the motion stays | a pattern pad and a colour pad of the Rows play together. Press another colour pad: Plasma goes on in the new colours (X1) |
| A dark light wakes when you step inside | its dimmers come up and it turns white, so the first press answers on stage. Haze has no dimmer and never wakes |
| The same thing in two places | a carried pad is the same setup, not a copy: change it once (press it twice), both follow |

## Beat timing and the timeline

| | |
|---|---|
| The song | Martin Garrix, "Animals", 128 BPM (MusicRadar). The prototype starts at the product's 124 until taps or the plus and minus on the screen set it |
| One clock | TAP: two taps take over, as in `docs/design/tempo-feeds.md`. The beat lands on the tap and the count goes on |
| The timeline | the looks, top to bottom. Hold a look: six columns of pads are its bars (up to 48, a column is eight). `beats = bars x 4` |
| Fade | the seventh column while a look is held: a cut at the top, then half a beat, 1, 2, 4, 8, 16, 32 beats. Values glide. A wheel or a named range jumps, as the channel model says (the fade row is ux-gemini's idea) |
| Parts | hold a look, press a red button: Intro, Build, Drop, Break, Outro. Once a look has a name, GO and AUTO walk the named looks. Looks without a name are a shelf: pads for the hand |
| Run by hand | GO and BACK, or a look pad. In the next frame. After the last look GO is back before the first, as GO on the Console |
| Run on the beat | AUTO. The look pad pulses on the beat, the next look starts on a beat |
| Inside a look | a sequence starts on its first step at once and changes on the beat grid. Speed on fader 8 in whole factors |
| Hold TAP | the pads show the tempo in digits |

![The Drop is held: 16 bars, two columns of eight](shots/S9-1-drop-16-bars.png)

| Who plays | Rank in `who-wins.md` | On the surface |
|---|---|---|
| AUTO, the show by itself | Show | the look pad pulses |
| A look by GO or by its pad, AUTO off | Manual (the hand runs the list) | the look pad is full |
| A saved pad pressed, a light you are inside, the haze fader | Manual, the latest wins | full, and the red lamp under the column |
| Group fader, Master, Blackout | after the winner, toward dark | the column as a bar for a moment |

RELEASE gives back the hand. A show on the beat goes on: it is not yours. The surface adds no rule of its own: it only starts, stops and holds, and the one table decides.

## The guide: the screen teaches while you play

Round 5. The owner found the first look hard to understand. Now one control is ringed, one line says why, and ten words fill in as you do them.
All of it is on the screen. The lamps of the device are as before. Before and after pictures, and what I took from ux-gemini: `round5.md`.

![first look](shots/F1-1-first-look.png)

```mermaid
flowchart LR
  S["State of the desk"] --> L["lesson: what comes next<br/>(a calculation)"]
  L --> G["guide: unless Blackout, Master<br/>or LIVE stand in the way"]
  G --> R["a ring and a verb<br/>on one control"]
  G --> B["the band: what to press,<br/>why, the ten words"]
  G --> A["Show me: the page<br/>presses it itself"]
```

| # | Word | Its place on the pads | You do | The brief calls it |
|---|---|---|---|---|
| 1 | LIGHT | a column | press a free pad: step inside | Lock |
| 2 | TUNE | the pads of that light, and its pages | press a pad, press a red button | Tune |
| 3 | WHITE | the pad that shows where a fader is | slide until white reaches the light | Tune |
| 4 | STEP | a saved pad | press the white corner pad | Save |
| 5 | LOOK | a row | give the row a second light, play it from the right column | Build looks |
| 6 | SEQUENCE | steps in one pad | add a second step on the top row | Build looks |
| 7 | MANAGE | a held look | hold it, press a bar pad | Manage looks |
| 8 | BEAT | the TAP lamp | tap four times | Beat timing |
| 9 | SONG | the right column, top to bottom | GO, BACK | Run |
| 10 | WHO WINS | the red lamp under a light | AUTO, press a pad, give it back | who wins |

| Rule of the guide | |
|---|---|
| It reads the state, not a script | do things in any order, load the example: the next line fits. `window.apc.guide()` |
| One new thing at a time | inside a light the top row, the red buttons and the faders wait, faded, until their lesson. A name comes with its lesson |
| It never points at what cannot work | Blackout, Master down and LIVE come first. Inside the Haze it rings the way out, never a haze control |
| It can do it for you | Show me, Watch it all: the same bytes as a hand, on the simulated device |
| It steps aside | all ten ticked: one line. "Guide: off": gone |

| Checked | |
|---|---|
| F1 | one ring, its verb at it, the line in at most 5 and 16 words, ten words with pictures, one screen |
| F2 | a robot that presses only the ringed control builds and plays a show in 25 inputs |
| F3 | Watch it all: the page plays the whole path in 37 seconds. A press of yours stops it |
| F4 | LIVE, Blackout, Master, Haze, a mouse, the example show, Guide off |
| Judged by newcomers who know nothing | first look 3 of 10 before, 8 to 9 now. Method and table: `round5.md` |

Credit: the stepper with the next step spelled out, names on controls, a named view, names on the stage and the engine output are ux-gemini's ways of teaching. Mine rings the control and brings each name in with its lesson.

## What the screen shows

The screen only shows what the hands do. It is built from the kit (`docs/design/kit.md`).

| On the screen | Kit element | New parameter |
|---|---|---|
| The sheet: lights across, looks down | `Pad` per cell (label, colours, state) | `state: covered` (the show's, under your hand) |
| The looks at the right, with bars and beats | `Block` kind bar, `Handle` edge for the length | none |
| Held by hand, per light | `Status` pill, colour manual | none |
| Tempo, what runs, speed, Master, Blackout | `Status` pill, `Button` action for Tap | none |
| Inside: the steps and the pages | `Picker` kind tabs, twice | none |
| Inside: a strip | `Fader` percent or byte, with its `Status` value | **`ghost`**: where the hardware fader stands, drawn as a line; absent when it has the value |
| Inside: named ranges | `Picker` segments, or pictures for gobos | none |
| Inside: Position | `XY` kind position | **`ghost: {across, up}`** |
| Inside: colour | `XY` kind colour | `ghost` |
| Not in this step | any of the above | **`set: false`**: quieter, says "not set" |
| The one line that says what the lit things mean now, and why a press was refused | `Item` kind strip (the Now strip) | none |
| The pads themselves, for a remote helper | `Preview` kind matrix, 8 by 8 | none |
| The guide: what to press next and why, and the path of ten words | `Item` kind strip, twice | none |
| Who has each light (you, a look, the show), at the light | `Status` pill, colour manual or show | none |
| What goes out to each light | `Preview` kind matrix, one row: a bar a channel | none |

## A beginner's first two minutes, read from the lamps (S7)

No manual. Only what is lit. Checked step by step in `scenarios.spec.mjs` (S7, B1).
This is what the lamps alone say, with the guide off. With the guide on, the same path is ringed one press at a time (F1, F2).

| # | What is lit | So the hand | What answers |
|---|---|---|---|
| 1 | 48 dim pads in six colours, a green lamp that ticks, nothing else. GO, UNDO, RELEASE are dark | presses a dim pad (there is nothing else to press) | that light comes on, on stage. The pads change: one white pad blinks, strips in colour |
| 2 | Coloured pads. One is brighter | presses another coloured pad | the stage takes that colour at once. That pad is now the bright one |
| 3 | A white pad that pulses when a fader is touched, in the column above that fader | slides the fader. White moves with it | when white reaches the colour, the stage follows the fader |
| 4 | Exactly one pad blinks: the white corner | presses it | back on the sheet. The pad they came in by is full, in the colour they chose. A pad lit up on the right. GO, UNDO, RELEASE and a red lamp lit up |
| 5 | The new pad on the right | presses it | the look plays. That pad is full |
| 6 | More dim pads in the same row and below | fills two more, in another row | a second look pad appears |
| 7 | GO is lit. BACK is dark until something runs | presses GO, then BACK | the full pad on the right moves down and up, the stage with it |
| 8 | The ticking green lamp (TAP) | taps along with the music | the tick follows the taps |
| 9 | AUTO is lit | presses it | the look pad pulses on the beat and the show walks by itself |
| 10 | RELEASE is lit while the hand holds something | presses it | the stage is the show's again, or dark |

| What they do not find alone | Costs them |
|---|---|
| Hold a pad and press another (carry, bars, names, CLEAR) | nothing breaks. A held pad makes the places it can go blink, so the second press is invited |
| Press twice to step inside a saved pad | they make a new pad in its place, which also works |

## For scripts: where things are

| Thing | Message |
|---|---|
| Pad of light `x` (0 to 6) in look `k` (0 at the top) | note `(7 - k) * 8 + x` |
| Look pad `k` | note `(7 - k) * 8 + 7` |
| Inside a light: strip `x`, pad `y` from the bottom | note `y * 8 + x`. Way out: note 56. Steps: 57 to 62 |
| Red buttons | notes 100 to 106: give light back, or page, or name of a held look. 107: LIVE (press locks, hold unlocks) |
| Green buttons | 112 UNDO, 113 CLEAR, 114 RELEASE, 115 BLACKOUT, 116 AUTO, 117 TAP, 118 BACK, 119 GO |
| Faders | CC 48 to 54 lights, 55 speed, 56 master |
| A look is held: bars `n` (1 to 48) | note `(7 - ((n - 1) & 7)) * 8 + ((n - 1) >> 3)` |
| A look is held: fade step `i` (0 = cut, then 0.5, 1, 2, 4, 8, 16, 32 beats) | note `(7 - i) * 8 + 6` |
| Fresh start | `window.apc.reset()`, or `reset(true)` for the example show |
| What the guide asks for now | `window.apc.guide()`: `key`, `stop`, `title`, `why`, `verb`, `targets` (a note or a fader), `done` (ten flags) |
| Let the page do it | `window.apc.show()` one step, `show(true)` the whole path |

## Targets

| Target | Number | Today |
|---|---|---|
| Light on stage after the first press | 1 press | B1 passes |
| First saved look, no instructions | 4 presses, under 60 s | B1: 4 presses, KLM 10.9 s |
| Core flow S1 to S4 by someone who knows it | under 90 s | KLM about 71 s |
| Wrong presses that change the show or the stage unseen | 0 | S6, B2: every wrong press answers in red, 600 random inputs leave no damage |
| Fader jumps | 0 | S5, X2 |
| Eyes leaving the controller: running, busking | 0 | everything is a lamp or a pad colour |
| Eyes leaving the controller: tuning | 1 glance per page of an unknown light (names are on the screen) | honest limit: pads cannot show words |
| SUS with 5 people | 80 or more | not measured |

## What the owner must record on the real device

| # | Record | Why |
|---|---|---|
| 1 | Send MIDI clock (24 a beat) at 100, 128 and 150 BPM and film pads on channels 9, 10, 13, 14: do they follow? What do they do with no clock? | the whole beat grammar rests on Akai's one sentence on p. 3 |
| 2 | Send MIDI Start (`FA`), then clock: does the blink start on the beat line? | the prototype assumes it. Without it the pads blink in time, but off the beat |
| 3 | Photos of one pad per channel 0 to 6 in the 7 hues, dark room and daylight | dim, low, half and full must read apart. If half and low do not, "covered" becomes low |
| 4 | Send a second Note On for a lit pad on another channel: does the behaviour change at once? | every state change is one message |
| 5 | The lamp of a red and a green button with velocity 2: how fast, on the clock? | "press here" on buttons |
| 6 | After Shift + green 6 or 7: which presses bring Session mode back? Does `F0 47 7F 4F 62 00 01 00 F7` from the host do it? | the recovery line on the screen |
| 7 | 64 Note On at once, 30 times a second: any lag or lost lamp? | a full redraw on a view change |
| 8 | Move each fader slowly and fast: how many steps does a fast move skip? | pick-up by crossing must not miss |
| 9 | After a fresh replug, in Session mode: send only the Introduction SysEx (byte `00`, then `41` as QLC+ sends). Do the pads still take Note On? Then Shift + green 6: do they go dead now? | tells which of the two killed the pads: the Introduction, or Drum mode (ux-gemini's reading). Fader positions at start would save the first move |

Already recorded by the owner and used: every control's message (`controls.jsonl`), the mode SysEx, the palette check, the Introduction hazard.

## The three rounds

### Round 1: the ideas

| # | Core idea | One line | In the final design |
|---|---|---|---|
| 1 | Session sheet | columns are lights, rows are looks | **yes**, since round 3 |
| 2 | Drum machine for light | rows are lights, columns are beats | no: faders did not sit under their lights |
| 3 | A pad is a door | a free pad takes you inside, a white pad out | **yes** |
| 4 | Ghost faders | the pads above a fader show light and fader | **yes, the one trick** |
| 5 | Carry | hold a thing, press where it should go | **yes** |
| 6 | The grid is the stage | a field of pads for a mover | **yes** |
| 7 | Shift layers | four latched modes behind Shift | no |
| 8 | Programmer and Store | select, tune, hold Store and press a pad | no: two modes and a chord |
| 9 | Parameter tape | Shift and arrows scroll parameters under the faders | no |
| 10 | Bent faders | bend each fader's law so its cap equals the value | no: the same travel does different amounts |
| 11 | Clutch | faders are relative, Shift lifts them | no |
| 12 | Beat ruler | hold a look, the pads are its length | **yes**, in bars |
| 13 | Play it in | record looks in time with the song | later (recording, theory idea 7) |
| 14 | Snake | the timeline as one snake of pads | no |
| 15 | Simon says | the desk blinks the next useful pad | partly: blink always means "press here" |
| 16 | Split halves | left half programs, right half plays | no |
| 17 | Owner colours | pads in pink, cyan, amber for hand, show, autopilot | no: the pad colour is the light's colour |
| 18 | Stage mirror | pads glow in the real output | partly: full means on stage |
| 19 | Tempo in digits | hold TAP, read the BPM on the pads | yes |
| 20 | Channel strips | each column: pads, button, fader | **yes**, since round 3 |

### Round 2: the first design, scored

Rows were lights, columns were looks, red buttons played the looks, Shift opened a saved pad, a setup was a whole snapshot, the rig was one VJ fixture and three lights.

| Criterion | Score | Why |
|---|---|---|
| Simple | 4 | 2 views, but faders 1 to 8 dead on the sheet |
| Ingenious | 4 | white pad and door |
| Nintendo feel | 3 | first light needed the dimmer found first |
| Safe on stage | 3 | Shift trap unknown, SysEx for fader positions |
| Fits the project | 2 | no steps, sequences, patterns, no show rank |

### Round 3: the attacks, and what changed

| # | Attack | Evidence | Change |
|---|---|---|---|
| 1 | "Shift is one slip from Drum mode" | owner's recording | Shift does nothing. A saved pad opens by pressing it twice |
| 2 | "Your fader positions come from a SysEx that kills the LEDs" | owner's note | no SysEx. Unknown until the first move, and pick-up covers it |
| 3 | "Nobody can read your colours in the dark" | owner's palette check | 7 hues, state by brightness and movement only |
| 4 | "Eight dead faders, and a pro wants group masters" | S10 | columns became lights: pads, red lamp and fader of a light are one strip |
| 5 | "A pro cannot see who wins" | `who-wins.md` | red lamp per light, half for the covered pad, the look pad pulses for the show |
| 6 | "Inside a light the look column lies" | mode error | column 8, tools, faders 8 and 9 mean the same in both views |
| 7 | "A beginner saves a dark look" | a step holds only what was touched | a light wakes white, every step carries its dimmer |
| 8 | "A flat snapshot is not the Bossylights model" | `looks.md`, S8 | a pad is a step, a sequence or a pattern; use settings per pad; labels on looks |
| 9 | "A chase starts on a random step" | X3 failed | it starts on step 1 at once and changes on the beat grid |
| 10 | "A wrong press is silent" | S6 | every wrong press: fast red on that pad, the reason on the screen |
| 11 | "RELEASE kills the show" | S10 | RELEASE gives back the hand; a show on the beat goes on |
| 12 | "A reset range is a pad" | Ball, Scenes channel | ranges with a Reset preset never reach the surface |
| 13 | "At 128 BPM a held bump makes the column blink" | S10 picture | true outside LIVE. In LIVE nothing is carried, so nothing blinks. Kept |

After round 3 no attack raised a score further without adding a mode or a gesture, so I stopped.

### The duel: what ux-gemini found, and what I took

Full record: `duel.md`. Every row is a change made after reading the rival's attacks or its concept.

| # | From ux-gemini | Change | Check |
|---|---|---|---|
| 1 | attack: white on the sheet did not mean "press me" | the white pad of a moving fader takes hold of its level on the sheet too | S5 |
| 2 | attack: a reset range without a preset was a pad | a range whose name says reset is never a pad | S6 |
| 3 | attack: LIVE only by mouse; a double press in a show opens a light | red button 8 is LIVE: press locks, hold unlocks | S6 |
| 4 | attack: velocity 5 is on the owner's list | red is 72, the same `#FF0000` | all |
| 5 | attack: eight looks, every shelf row is a part of the song | named looks are the song, GO and AUTO walk only those. Unnamed looks are a shelf | S9 |
| 6 | attack: cuts only | a fade per look, values glide and wheels jump | S9 |
| 7 | its concept: hold a pad, slide the fader, fine trim | the same, for every strip and the field | X2 |
| 8 | its concept: a colour-blind view | a button on the page: red-green blind, no colour | by eye |
| 9 | its concept: the dead pads were Drum mode | both causes are now in "what to record" | |
| kept | attack: RELEASE ends a haze hold | by design: the haze fader is a hold "kept until Release" (D18, `who-wins.md`) | S5 |

### Round 5: the first look

| Owner's verdict | What I did | Result |
|---|---|---|
| ux-gemini is far better at first look: its screen explains the concepts while it shows them | studied how it teaches, built the guide, had newcomers who know nothing judge the screenshots | first look from 3 of 10 to 8 to 9. `round5.md` |

## Rubric, final

| Criterion | Score | Evidence |
|---|---|---|
| Simple | 4 | 2 views, 3 gestures, 8 tools that never change, no Shift. Core flow 37 presses, about 71 s. Not 5: a light with 23 channels has 6 pages |
| Ingenious | 5 | the white pad: a motorless fader shown on the pads above it, three ways to take over, none jumps. And the pad as a door |
| Nintendo feel | 4 | first press lights the light, 4 presses to a look, every press answers (a wrong one in red), 600 random inputs cannot break it. Since round 5 the next press is ringed and a newcomer knows it in about 4 seconds. Not 5: the pick-up lesson is still the hard one |
| Safe on stage | 5 | pick-up shown, the first message of a fader never moves anything, haze behind pick-up, LIVE on the device locks every change, Undo for all, no Shift, no SysEx, refusals with reasons |
| Fits the project | 4 | the five primitives, show and manual rank, one who-wins rule, controls from fixture files, kit elements with 3 new parameters. Not 5: group levels need a virtual dimmer per light, and one colour with a pattern is my rule |

## Beyond the brief, and why

| Added | Why |
|---|---|
| Live DMX to the rig visualisation of #387 (`ws://127.0.0.1:7477/dmx`, 43 frames a second, quiet when nobody listens). Checked by `dmx-check.mjs` | the owner sees the real rig move while the pads are played |
| The engine goes on in a hidden tab: a worker's timer drives the beat, the lamps and the DMX when animation frames pause (found by viz-codex when the owner's rig view froze). Checked in Chromium by `dmx-check.mjs`, not yet in Safari | "a hidden window never touches the lights" is a rule of the product |
| MIDI clock and Start to the device | the owner's wish: pads that blink on the beat, by themselves |
| The simulated APC is driven only by MIDI bytes, as the real one | one stream, two devices: what the photo test of the brief needs |
| Six show-off scenarios, B1 to B3 and X1 to X3 | a beginner cannot break it (600 random inputs), an expert stacks by property and never gets a fader jump |
| The reason of every refusal on the screen | "refused with its reason" is the product's rule |
| Tune in context: looks play while you are inside a light | an expert tunes the Mover for the Drop while the Drop runs |
| Tempo in digits on the pads | eyes stay on the controller |
| An example show for the song, five parts | to play at once: `prototype.html?example` |
| The guide (round 5): one ring, one line, ten words, Show me | the owner asked for a screen that teaches while it shows |
| The first look judged by newcomers who know nothing | "clear in 10 seconds" becomes a number |
| Who has each light and what goes out, written at the light | who wins and the engine output, without a panel to read |

## Requirements and how they are met

| Must | Range | Met by |
|---|---|---|
| Take one light into the hands | one press, exactly one, shown | a free pad |
| Set any value its fixture file offers | every channel but maintenance; next frame; no jump | pages of strips, the white pad |
| Keep what was set | one press, can be undone | the white corner pad |
| Combine kept things into a look | one gesture per light, the same thing | carry |
| Arrange looks: copy, remove, name | one gesture each | look pad with hold, CLEAR, red buttons |
| Give a look its length on the beat | 1 to 48 bars, a fade from a cut to 32 beats | bars and fade on the pads, TAP |
| Walk the looks | next frame, or on the beat | GO, BACK, AUTO |
| Let one light differ from the running show until it is given back | next frame, one press each, the winner is visible | a saved pad, the red lamp |

Each choice touches its own need and at most the one before it, so they can be built and changed in this order (checked with the tool for design matrices: decoupled).

## Methods used

| Skill or method | Where it shows |
|---|---|
| `axiomatic-formulate`, `axiomatic-decompose` | the table "Requirements and how they are met": eight needs, one choice each, the matrix classified by `adx.py` as decoupled |
| `simplicity-review` | the prototype keeps data, calculations and actions apart: `ledFrame`, `effective`, `lightBytes`, `paint` are calculations of state and time; every change of state is in section 4; devices and the page only act |
| `ousterhout-review` | few deep parts: one `target` says what a fader moves in any view, one `effective` is the only place where two values meet, a control is one object with `val`, `put`, `has`, `leave` whatever the file says it is |
| `stop-slop` | this file was checked with `readcheck` |
| Cognitive walkthrough | the S7 table above |
| KLM | the core flow table |
| Statechart as table | the mode model; `scenarios.spec.mjs` walks its rows |

## Open questions

| Question | Taken | Asked |
|---|---|---|
| Which fixtures | the owner's rig in `ref/rig.md` | lead, answered |
| S1 on a light without tilt | moot: the Mover has both | lead, answered |
| The unit of a look's length | bars (4 beats). `looks.md` counts items in beats: a step inside a pad does | my choice |
| A pattern with one colour | that colour and dark, so it moves | my choice, differs from `effects.md` (a ramp of one colour is still) |
| Group level on a fader | assumes one virtual dimmer per column, made with the surface | my choice, the theory says none by default |
| More than 7 lights or 8 looks | groups as columns, more sheets as Console pages | not built |

## Sources

| Source | Used for |
|---|---|
| Akai Professional, APC mini mk2 Communications Protocol v1.0 (`cdn.inmusicbrands.com/akai/attachments/APC mini mk2 - Communication Protocol - v1.0.pdf`), p. 1 to 6, 15, 16 | notes, palette (all 128 entries are read from the PDF by script), channels: "0 90 On 10% brightness ... 6 96 On 100% ... 7 97 Pulsing 1/16 ... 11 9B Blinking 1/24", buttons: "LED Off = 0x00, LED On = 0x01, LED Blink = 0x02", "This color palette is predetermined and cannot be changed" |
| `ref/apc/controls.jsonl`, `owner-led-notes.md` | real messages, the Shift trap, the Introduction hazard, readable colours |
| Ableton Live manual, Takeover Mode | "Moving the physical control has no effect until it reaches the value of its destination parameter" |
| Avolites, ChamSys, ETC Eos manuals | pick-up on desks: "the fader will not resume control ... until it matches"; Eos shows which way to move |
| QLC+ docs and forum | "Catch up" sliders; stale lamps after quit: the prototype darkens the device on leaving |
| Ableton Push 2, Novation Circuit, Elektron manuals | hold a button and press a pad: delete, duplicate |
| ETC Eos Busking Workbook | "There is no need to go farther than three colors": three colours per pattern on the pads |
| Card, Moran, Newell 1980; Kieras | KLM times |
| MusicRadar, "Anatomy of a hit: Animals" | 128 BPM |
