# #386 ux-fable, round 5: the first look

Owner's verdict: ux-gemini's screen explains the concepts while it shows them. Mine was hard to understand at first look.
This round: my screen teaches while you play. Play it: `prototype.html`. Proof: `scenarios.spec.mjs`, 174 checks, all pass (F1 to F4 are new).

```mermaid
flowchart LR
  A["Owner: hard to understand<br/>at first look"] --> B["Studied how<br/>ux-gemini teaches"]
  B --> C["The guide: one ring,<br/>one line, ten words"]
  C --> D["Newcomers who know nothing<br/>judge the screenshots"]
  D -->|"what they stumbled on"| C
  D --> E["First look: 3 of 10<br/>becomes 8 to 9"]
```

## Before and after

| | Before | After |
|---|---|---|
| First look | ![before](round5/before-1-first-look.png) | ![after](round5/after-1-first-look.png) |
| Inside a light | ![before](round5/before-2-inside-a-light.png) | ![after](round5/after-2-inside-a-light.png) |
| The white fader | one line of text under the title | ![after](round5/after-3-white-is-your-fader.png) |
| The show runs | ![before](round5/before-4-the-show-runs.png) | ![after](round5/after-4-the-show-runs.png) |

ux-gemini's first look, for comparison: `round5/gemini-1-first-look.png`. On a phone: `round5/after-phone-first-look.png`.

## 1. What I learned from ux-gemini

How it teaches, not its code. Its folder is untouched.

| What its screen does | Why it helps a newcomer | In mine now |
|---|---|---|
| A stepper for the core flow, on top. The next step is spelled out and moves on by what you do | you know where you are and what comes next | **taken**: the path of ten words, and one line that says what to press |
| Every pad and button has a name | nothing is a mystery | **taken in part**: names above the columns, and on a pad when its lesson comes |
| The device panel says which view you are in | three views stay apart | **taken**: "the song" or "inside the Mover" on the device, a breadcrumb on the screen |
| The stage names its lights | hands, screen and rig belong together | **taken**, plus the colour of its column and who has it (YOU, LOOK, SHOW) |
| Panels for the look and its parts, the who-wins table, group masters | the project's concepts are on screen | **taken as places, not panels**: a row is a look, a pad is a step, who has a light is written at the light |
| Engine output as a table of DMX numbers | what goes to the rig is visible | **taken as a picture**: a bar a channel under each light. The numbers come when the path is done |
| A legend | lamp colours have a meaning | kept mine, plus "green lamp: it works now" and "faded: comes later in the guide" |

| Where I went another way | ux-gemini | Mine |
|---|---|---|
| How much at once | 439 words in the first 1280 by 860 | 153 |
| How the next control is named | in words ("green S3", "Setup 4"). The pad is not marked | the control itself is ringed, its verb sits at it |

## 2. What changed

| New | What it is | Checked in |
|---|---|---|
| The ring | exactly one control pulses: the next press. Its verb sits at it: PRESS, SLIDE ↑, HOLD, TAP ×4, LET GO | F1 |
| One line | what to press in five words, why in one line | F1 |
| The path | ten words: LIGHT, TUNE, WHITE, STEP, LOOK, SEQUENCE, MANAGE, BEAT, SONG, WHO WINS. Each is a place on the pads, so its picture is a tiny pad grid. A word gets its caption when you reach it, a tick when you have done it | F1, F2 |
| Names when they matter | KEEP on the corner pad at the keep lesson. STEP 1 and + STEP at the sequence lesson. FADER and LIGHT at the fader lesson | F2 |
| The white lesson | two beats: move the fader and a white pad shows where it is, then slide until white reaches the light. On a straight column over its fader, with an arrow from the white pad to the light and a moving dot | F2 |
| Pages | one press on a red button: a light has pages | F2 |
| One new thing at a time | inside a light the top row, the red buttons and the faders wait, faded, until their lesson. Tabs and numbers on the screen too. The screen starts empty | F2 |
| Show me, Watch it all | the page presses the ringed control itself, on the simulated device, with the same bytes a hand sends. The whole path plays in 37 seconds. Any press of yours stops it | F3 |
| It never points at what cannot work | Blackout on, Master down, LIVE locked: that comes first. Inside the Haze it rings the way out, never a haze control. A mouse has one finger: the pad to hold stays down | F4 |
| Who has each light | on the stage and on the screen, at the light: YOU, LOOK, SHOW | S10 pictures |
| What goes out | a bar a channel under each light: the engine knows channels, never a light | |
| The guide is a calculation | state in, the next press and its reason out: `window.apc.guide()`. A robot that presses only what it rings builds and plays a show in 25 inputs | F2 |
| Guide off | one button: no band, no ring, no names. The desk alone | F4 |

Kept: 2 views, one rule for any fixture file, no Shift, no SysEx, pick-up, LIVE, refusals with reasons. The lamps of the device are unchanged: all of the above is on the screen.

## 3. The check "first look"

Statement judged: "within 10 seconds it is clear what to press and why".

| Method | |
|---|---|
| Who | a fresh Opus agent per row. It knows nothing, sees three screenshots of one prototype, may open nothing else |
| What it is not told | whose prototype it is, or that there are two |
| Questions | the same nine for every row: purpose, first press, how sure, why, seconds, labels scanned, what seven words mean, what confuses, a score |

| Screens judged | First look | Seconds to know what to press | Labels read first | After the first press | Fader lesson |
|---|---|---|---|---|---|
| Mine before round 5 | 3 | 25 | 40 | 5 | not there |
| ux-gemini | 3 | 20 to 30 | 60 to 80 | 4 | 3 |
| Mine, the guide's first build | 8 | 5 | 6 | 8 | 5 |
| + the white lesson in two beats, names on pads | 8 | 4 | 5 | 7 | 5 |
| + a direction, an arrow, literal words | 9 | 3 to 5 | 3 to 4 | 7 | 6 |
| + pages, the fader lesson on a straight column | 9 | 3 to 5 | 4 | 7 | 5 |
| + one new thing at a time (**final**) | **8** | **4 to 6** | **4** | 7 | 5 |

| Honest reading | |
|---|---|
| One reader a row | a score moves by one from reader to reader. The step from 3 to 8 or 9 is far outside that |
| ux-gemini also got 3 | its reader found the first press only through the stepper text, and missed "Setup 4". The owner liked that its screen shows every concept. Both are true: it explains more, it points less |
| The fader lesson stays at 5 to 6 | every reader asked for a small moving demo. It is there (the dot along the arrow, Show me), a still picture cannot show it. The owner's hands decide |
| What each reader said first | "one ringed control, one headline, and the stage answers at once" |

## 4. Beyond ux-gemini

| Show, do not tell | |
|---|---|
| The next press is a ring on the control, not a sentence about it | nothing to find |
| A word is a place on the pads, drawn as a tiny pad grid | LIGHT is a column, LOOK is a row, STEP is where they meet |
| The stage answers every lesson | the beam comes on, moves, dims |
| The page can play itself | Watch it all: the whole path in 37 seconds, on the same device picture |
| It follows you, not a script | do things in any order, load the example show, lock it, black it out: the next line fits |
| It steps aside | when all ten words are ticked the band shrinks to one line |

## 5. Still open

| | |
|---|---|
| The pick-up idea | still the hardest lesson. To watch with the owner's own hands on the device |
| Ten words | the brief's seven steps, plus WHITE, SEQUENCE and WHO WINS. More than five |
| The device has no names | ring and names live on the screen. On the device the lamps alone speak, as before (S7) |
| A full show of 8 looks while the guide is still open | the sheet runs a little past one screen of 860 px. The example show (6 rows) fits. When the path is done the band shrinks to one line |

## 6. Run it

| What | Command (from `wip-386`) |
|---|---|
| All checks and pictures | `node research/386-apc-midi/fable/scenarios.spec.mjs` |
| First look only | open `prototype.html`, or `prototype.html?example` |
| Without the guide | the "Guide: on" button, or `prototype.html?noguide` |
| Watch it play itself | "Watch it all" |
