# The Magnetic Matrix: play your rig from the APC Mini MK2

A beginner guide to the Gemini desk prototype.
Every step below was played through the desk's test hook and checked on the LEDs and the output.
Screenshots: `tutorial/`.

## The map

The APC has three views. The buttons around the grid keep their meaning in all three.

```mermaid
flowchart LR
  S["STAGE<br/>(S1 lit green)<br/>cues, looks, saved steps"]
  F["FIXTURE LENS<br/>(one T button lit red)<br/>one light, its controls"]
  T["TIMELINE<br/>(S2 lit green)<br/>cue length, fade, tempo"]
  S -- "tap T1..T6" --> F
  F -- "tap the same T, or S1" --> S
  S -- "tap S2" --> T
  T -- "tap S1" --> S
  T -- "tap T1..T6" --> F
```

### Stage view (home)

Rows count from the top, columns from the left. `R3 C4` = row 3, pad 4.

```text
          C1       C2       C3       C4       C5       C6       C7       C8      side
R1   [1 Intro][2 Build][3 Drop ][4 Break][5 Outro][6 Lift ][7 Peak ][8 End  ]  S1 STAGE   (hold: LIVE lock)
R2   [ beat bar: runs left to right while the show plays             ]  S2 TIMELINE
R3   [Intro W][Build W][UV Strp][FullDrp][UV Brk ][WhtPeak][WarmOut][Look 8 ]  S3 SAVE    (hold: undo)
R4   [Look 9 ][Look 10][Look 11][Look 12][Look 13][Look 14][Look 15][Look 16]  S4 CLEAR
R5   [Mover 1][Haze 1 ][UV 1   ][Ball 1 ][Strobe1][Rows 1 ][Red Stk]  ---     S5 TAP     (hold: show BPM)
R6   [Mover 2][Haze 2 ][UV 2   ][Ball 2 ][Strobe2][Rows 2 ][Cyn Stk]  ---     S6 GO
R7   [Mover 3][Haze 3 ][UV 3   ][Ball 3 ][Strobe3][Rows 3 ][FX x1  ]  ---     S7 BACK
R8   [Mover 4][Haze 4 ][UV 4   ][Ball 4 ][Strobe4][Rows 4 ][LTP Dim]  ---     S8 BLACKOUT
      (T1)     (T2)     (T3)     (T4)     (T5)     (T6)     (T7)     (T8)     (Shift: does nothing)
      [F1]     [F2]     [F3]     [F4]     [F5]     [F6]     [F7]     [F8]     [F9]
      Mover    Haze cap UV wash  Ball     Strobe   Rows     Beams    FX speed MASTER
```

| Zone | What it is |
|---|---|
| R1 | the song's 8 cues (parts). Tap = jump there |
| R3 to R4 | 16 look pads. Tap = play. Empty pads are dark |
| R5 to R8, C1 to C6 | 4 saved steps per light, one column per light |
| C7, R5 to R8 | busking tools: red colour, cyan colour, effect speed, dimmer rule |
| T1 to T6 | one per light. Tap = open that light (Fixture lens) |
| F1 to F7 | group levels on Stage. F9 = master |

### Your rig on the T buttons

| Button | Light | Where |
|---|---|---|
| T1 | Mover (Varytec Hero Spot Wash 140) | DMX 1 to 23 |
| T2 | Haze (Stairville Hz-200), guarded | DMX 25 to 26 |
| T3 | UV wash (Cameo Thunderwash 600 UV) | DMX 27 to 30 |
| T4 | Ball (Stairville Beam Ball 100 Quad) | DMX 31 to 79 |
| T5 | Strobe (Eurolite LED IP PIX Strobe) | DMX 81 to 87 |
| T6 | Rows (4 WLED strips, 80 pixels each) | DDP |
| T7, T8 | empty | pressing them is refused |

### Fixture lens (example: T1 Mover)

```text
          C1    C2    C3    C4  |  C5     C6     C7     C8
R1   [ aim pad: 4 x 4      ]   | [WarmW][CoolW][Amber][ Red ]
R2   [ tap where the       ]   | [Coral][Pink ][Magnt][Violt]     colour field:
R3   [ light should point  ]   | [Indgo][Blue ][Cyan ][IceCy]     16 colours
R4   [                     ]   | [Mint ][Green][Lime ][Yellw]
R5   [ colour wheel: W  R  O  G  B  Y  LB  Pr                ]
R6   [ Open  Gobo1  Gobo2  Gobo3  Gobo4  Gobo5  Prism  P-Spin ]
R7   [Step1][Step2][Step3][Step4] [ Main ][Extra][Guard!][ ID ]
R8   [Seq 1][Seq 2][Seq 3][Speed] [Repeat][Props][Group ][ Rel ]
      F1 Spot dim  F2 Wash dim  F3 Focus  F4 P/T speed  F5 Pan  F6 Tilt  F7 White  F8 Colour temp
```

Each light gets its own lens, built from its fixture file.
The Ball has no gobos: R5 is spin, R6 picks LED 1-10, 1-5 or 6-10.
The Rows lens has effects (Solid, Wave, Stripes, Plasma, Sparkle) on the left and patterns on R8.

### Colours on the pads

| You see | Means |
|---|---|
| dark | nothing here |
| very dim grey | empty slot you can save into |
| dim, own colour | stored, ready |
| bright, own colour + "NOW" | playing |
| bright pink | your hand (a change you made, on top of the show) |
| cyan "In Look" | part of the look that plays |
| white | NOW, or the aim point |
| cyan pulsing | the next cue |
| green slow pulse | SAVE is armed: tap one of these to save |
| red fast blink "NO" | refused. Nothing changed |
| amber | guarded (haze), or the Magnet Catch trail |
| T button solid red | that light is open in the lens |
| T button blinking red | your hand holds that light |

### Magnet Catch (the faders)

The APC faders have no motor. They can sit somewhere else than the light.
A fader that does not match does nothing until it "catches".

| You see in the column above the fader | Means |
|---|---|
| white pulsing pad, "YOU" | where your fader is now |
| pink pad, "TGT 83%" | where the light is |
| amber "^" pads | the way to go |
| whole column green, "LOCK" | caught. The fader now moves the light |

Slide through the pink pad, or tap the white YOU pad to jump the light to your fader.

## 0 Setup

| # | Do | You see |
|---|---|---|
| 1 | In a terminal, at the repo root: `node research/rig-viz/server.mjs` | `Garage rig at http://127.0.0.1:7477` |
| 2 | In Chrome, open `http://127.0.0.1:7477/desks/gemini` | the desk: APC on the left, stage on the right. "3D Viz: Live" turns green |
| 3 | Optional, second tab: `http://127.0.0.1:7477/`, then **Open gemini** | the 3D garage with your rig. It shows what the desk sends |
| 4 | Plug the APC Mini MK2 in by USB | its pads stay as they were |
| 5 | Click **Connect APC Mini MK2** (top bar) | Chrome asks for MIDI access |
| 6 | Allow it | the button shows the APC's name, the APC pads light up like the screen |

![Boot: dark, S1 lit](tutorial/00-boot-dark.png)

- It starts dark and silent: no light, haze 0.
- An example show "Midnight Drive" is loaded: 7 looks, 8 cues.
- No APC at hand? Use the APC on screen. Click = press. Right-click = keep a pad held (for "hold X, tap Y"). Drag the faders.
- Keys: Space = GO, B = Blackout, S = Save, T = Tap, hold C = Clear, 1 to 6 = T1 to T6, Cmd+Z = undo.
- Steps 5 and 6 with a real APC were not run for this guide (no device here).
- Not in the prototype yet: output to the real fixtures. The desk drives the 3D garage only.
- Not in the prototype yet: saving the show. A reload starts fresh.

## 1 First light in 60 seconds

| # | Do | You see |
|---|---|---|
| 1 | Tap **R3 C4** "Full Drop" | the pad goes bright with "NOW". The whole rig lights in the garage |
| 2 | Tap **S4** CLEAR | all dark again. Haze untouched |
| 3 | Tap **T1** | T1 solid red. The grid turns into the Mover lens: "LOCKED T1 · MOVER · MAIN" |
| 4 | Tap **R1 C8** "Red" | the Mover lights red. The pad shows "*" |
| 5 | Tap **T1** again | back to Stage. T1 blinks: your hand still holds the Mover |
| 6 | Tap **S4** CLEAR | Mover dark, T1 off |

![Full Drop playing](tutorial/01-first-look.png)
![Mover red](tutorial/02-mover-red.png)

## 2 Make a look

A look is built from steps: one saved state per light.
Here: Mover red with a gobo, Ball blue, Rows in a cyan Plasma.

| # | Do | You see |
|---|---|---|
| 1 | Tap **T1** | Mover lens |
| 2 | Tap **R2 C2** in the aim pad | that pad turns white "AIM". The Mover points there and wakes up |
| 3 | Tap **R1 C8** "Red" | Mover red |
| 4 | Tap **R6 C3** "Gobo 2" | Gobo 2 bright (its neighbours light too: a prototype glitch) |
| 5 | Move **F1** (Spot dim) to the bottom | column 1 shows white YOU at the bottom, pink TGT near the top, amber "^" between. The light does not change |
| 6 | Push **F1** up through the pink pad, to the top | column 1 flashes green "LOCK". Now F1 dims the spot |
| 7 | Tap **S3** SAVE | S3 blinks. Step and sequence pads pulse green |
| 8 | Tap **R7 C4** "Save S4" | flashes "OK". Saved as step "R Gobo 2" |
| 9 | Tap **T4** | Ball lens. T1 now blinks (your hand) |
| 10 | Tap **R3 C6** "Blue" | all 10 Ball LEDs blue |
| 11 | Tap **S3**, then **R7 C4** | saved as step "Ball #4" |
| 12 | Tap **T6** | Rows lens |
| 13 | Tap **R8 C3** "Plasma P" | Plasma runs on all four strips |
| 14 | Tap **R7 C2** "Cyan Pal" | Plasma takes its colours from the Cyan palette step |

![Magnet Catch on F1](tutorial/03-magnet-catch.png)
![Save armed: pulsing green targets](tutorial/04-save-armed.png)
![Rows: Plasma with cyan colours](tutorial/05-rows-plasma-cyan.png)

## 3 Save it to a pad

| # | Do | You see |
|---|---|---|
| 1 | Tap **S1** | Stage. Pink "Hand" pads: R8 C1 (R Gobo 2), R8 C4 (Ball #4), R6 C6 (Cyan Pal) |
| 2 | Tap **S3** | badge "SAVE ARMED". Empty look pads say "Save #8" and pulse green |
| 3 | Tap **R3 C8** | flash "OK", then "Look 8 · NOW". The pink pads turn cyan "In Look". T buttons stop blinking |
| 4 | Tap **R3 C4** "Full Drop", then **R3 C8** | Look 8 comes back in the next frame |

Faster: skip S3 and hold an empty look pad for half a second.

The look keeps links to its steps, not a copy.
Change step "R Gobo 2" later, and Look 8 changes with it.

![Stage: your hand in pink](tutorial/06-stage-hand-pink.png)
![Look 8 saved and playing](tutorial/07-look-saved.png)

## 4 Build a sequence and a cue

### A chase on the Ball

| # | Do | You see |
|---|---|---|
| 1 | Tap **T4** | Ball lens |
| 2 | Tap **S3** | steps and Seq pads pulse green |
| 3 | Tap **R8 C2** "Seq 2" | it turns into "OK". Toast: "tap Steps ... in order" |
| 4 | Tap **R7 C4** "Ball #4" | flash, toast "Added ... (1 steps)" |
| 5 | Tap **R7 C2** "Pink Spin" | 2 steps |
| 6 | Tap **R7 C3** "White Peak" | 3 steps |
| 7 | Tap **R8 C2** again | saved "BALL 3-Stp". The Ball changes step on every beat |
| 8 | Tap **S1**, **S3**, then **R4 C1** | Look 9 = the Ball chase |

![Ball sequence saved](tutorial/08-ball-sequence.png)

### Put looks on cues

| # | Do | You see |
|---|---|---|
| 1 | Tap **S2** | Timeline: "BEAT GRID · 130 BPM" |
| 2 | Tap **R1 C3** "3 Drop" | cue 3 white. Careful: it also plays cue 3 now |
| 3 | Tap **R5 C8** "Look 8" | flash "OK". Cue 3 uses Look 8 |
| 4 | Tap **R3 C3** "4 bt" | cue 3 lasts 4 beats ("3 Drop 4bt") |
| 5 | Tap **R4 C1** "0 Snap" | no fade: a hard cut |
| 6 | Tap **R7 C2** "-1 BPM" twice | "BEAT GRID · 128 BPM" |
| 7 | Tap **R1 C4** "4 Break", then **R6 C1** "Look 9" | cue 4 uses the Ball chase |

Timeline rows: R3 = length, R4 = fade (C8 = AUTO on/off), R5 to R6 = looks, R7 = tempo and transport.
Or set the tempo by hand: tap **S5** four times on the beat.
On Stage there is a shortcut: play a look, tap **S3**, tap a cue pad. That look goes on that cue.

![Timeline: cue 3 is 4 beats, snap, Look 8](tutorial/09-timeline-cue.png)

## 5 Play live (busking)

| # | Do | You see |
|---|---|---|
| 1 | Tap **S1**, then **S4** | Stage, all dark |
| 2 | Push **F1** to **F7** and **F9** to the top | each column flashes green once: caught |
| 3 | Tap **S6** GO | cue 1 "Intro" white, its look plays. Cue 2 pulses cyan (next) |
| 4 | Tap **S6** GO twice | cue 3: your Look 8 |
| 5 | Tap **S7** BACK | cue 2 |
| 6 | Tap any look, e.g. **R3 C4** "Full Drop" | it plays in the next frame |
| 7 | Hold **R3 C6** "White Peak" | White Peak flashes over everything |
| 8 | Tap **R5 C7** "Red Stk" | every colour light goes red. Movement and patterns keep running |
| 9 | Tap **R5 C7** again | colours back to the look |
| 10 | Tap **R7 C7** "FX x1" | x2, then x0.5, then x1: speed of effects and chases |
| 11 | Pull **F1** down | only the Mover dims |
| 12 | Pull **F9** down | everything dims (Master) |
| 13 | Hold **S5** | the pads show the tempo as big digits: "128" |

- After step 7, White Peak stays on when you let go. Not in the prototype yet: a flash that drops back to the look before.
- Auto run: in Timeline, tap **R7 C5** PLAY. Cues with AUTO move on by themselves after their length.
- While PLAY runs, GO waits for the next beat ("Queued Cue 2 ... on next beat"). R7 C8 QUANT turns that off.
- F8 sets the effect speed too (bottom x0.5, middle x1, top x2).

![Flash held](tutorial/10-flash-held.png)
![Red colour stack](tutorial/11-red-stack.png)
![Hold S5: tempo on the pads](tutorial/12-bpm-digits.png)

## 6 Blackout and getting out of trouble

```mermaid
flowchart TD
  P["Something looks wrong"] --> Q{"How fast?"}
  Q -- "now" --> B["S8 BLACKOUT<br/>all light off, haze stays"]
  Q -- "my hand is in the way" --> C["S4 CLEAR once<br/>hand released, show stays"]
  Q -- "one light only" --> H["hold S4 + tap its T"]
  Q -- "stop the show" --> D["S4 CLEAR again<br/>all dark"]
  Q -- "I saved something wrong" --> U["hold S3: undo"]
```

| # | Do | You see |
|---|---|---|
| 1 | Tap **S8** BLACKOUT | all light off. S8 blinks. Haze and movement stay |
| 2 | Tap **S8** again | the look is back |
| 3 | Tap **S4** CLEAR | your hand (pink) is released. The show keeps playing |
| 4 | Hold **S4**, tap **T1**, let go | only the Mover's hand is released |
| 5 | Tap **S4** with no hand active | all dark. Haze untouched |
| 6 | Hold **S3** for half a second | toast "Undid: ..." The last save or edit is back |
| 7 | Hold **S1** for half a second | S1 blinks: LIVE lock. SAVE and the "all dark" CLEAR are refused |
| 8 | Hold **S1** again | LIVE lock off |

The desk refuses what would break the show:

| Try | You see |
|---|---|
| hold **S4**, tap **R3 C1** "Intro Warm" (to delete it) | refused: cue 1 and cue 8 blink red "NO". They use that look |
| tap **T7** | the pad above T7 blinks red "NO": nothing there |
| hold **T2** (identify the haze) | refused: the haze has no light |
| tap **S3** under LIVE | refused, toast "LIVE is on" |

- Undo covers saves and edits. Playing looks, GO and CLEAR are not undone.
- Haze only moves when you open **T2** and pick a level. Blackout and CLEAR never touch it.
- Hold **T1** to **T6** = identify: that light goes bright while you hold.
- APC pads stop lighting: unplug the USB cable, plug it back in, click Connect again.
- Never press **Shift** with **S6** or **S7** on the APC: it switches the APC to another mode. The desk tries to switch it back.

![Blackout](tutorial/13-blackout.png)
![Delete refused: cues 1 and 8 still use it](tutorial/14-delete-refused.png)
![Haze lens: guarded levels only](tutorial/15-haze-lens.png)

## 7 Cheat sheet

| Button | Tap | Hold |
|---|---|---|
| T1 to T6 | open that light (lens). Again = back to Stage | identify (bright while held) |
| T7, T8 | refused (empty) | |
| S1 STAGE | home | LIVE lock on/off |
| S2 TIMELINE | cue lengths, fades, tempo | |
| S3 SAVE | arm save: then tap a pulsing pad | undo |
| S4 CLEAR | 1st: release your hand. 2nd: all dark | + T = release that light. + look = delete it |
| S5 TAP | tap the tempo | show BPM on the pads |
| S6 GO | next cue | |
| S7 BACK | previous cue | |
| S8 BLACKOUT | all light off / back on | |
| Shift | nothing | |
| look pad (R3, R4) | play it | flash it. Empty pad: save the look here |
| step pad (R5 to R8) | put that step in your hand | empty pad: save that light here |
| cue pad (R1) | jump to that cue | |
| F1 to F6 | level per light (F2 only lowers haze) | |
| F7 | Beams: Mover, Ball and Strobe together | |
| F8 | effect speed | |
| F9 | Master | |

| In a lens | Does |
|---|---|
| R1 to R4, left | aim (moving lights) or levels (UV, strobe, rows effects) |
| R1 to R4, right | 16 colours |
| R5 to R6 | wheel, gobos, prism, spin, which LEDs |
| R7 C1 to C4 | the light's 4 steps |
| R7 C5 to C8 | Main, Extra, Guard!, ID |
| R8 C1 to C3 | sequences (patterns on the Rows) |
| R8 C8 Rel | release this light's hand |

## Expert tips

| Tip | How |
|---|---|
| Fine aim | hold two aim pads: the light points between them |
| One colour for all | Red Stk / Cyn Stk change colour only. Positions, chases and Plasma keep running |
| Recolour a running pattern | in the Rows lens tap another palette step (R7). Plasma keeps its motion |
| Save only colour, or only position | R8 C6 "Props" cycles All, Color, Pos before you save a step |
| Faders up before doors | push F1 to F7 and F9 to the top once. Every column catches and stays caught |
| Snap instead of slide | tap the white YOU pad: the light jumps to your fader |
| Dimmer rule | R8 C7 on Stage switches LTP (latest wins) and HTP (highest wins) |
| Tag a look with a song part | R8 C7 "Grp" in a lens cycles intro, build, drop, break, outro |
| Swap two cues | Timeline: hold one cue pad, tap the other |
| Tempo from elsewhere | Timeline R8 C7 cycles Tap, Audio, MidiClock, VirtualDJ. Only Tap is wired in the prototype |
| Check without colour | top bar "Vision": grayscale and deuteranopia. Every state also differs by brightness or blink |
