# Fable desk: your first show on the APC mini mk2

A step by step guide for the Fable prototype (round 5), on your own rig.
Every step below was played on the prototype through its test hook, and the lamps and the stage were checked after each one.
Pictures: `tutorial/`.

```mermaid
flowchart LR
  A["0 Setup"] --> B["1 First light<br/>5 presses"]
  B --> C["2 A look<br/>3 lights in one row"]
  C --> D["3 Keep, copy,<br/>undo, clear"]
  D --> E["4 A chase and<br/>a song of 3 parts"]
  E --> F["5 Play live"]
  F --> G["6 Out of trouble"]
```

## The map: what each part of the APC does

```text
          col 1   col 2   col 3   col 4   col 5   col 6   col 7   col 8       green buttons
          Mover   Ball    Rows    UV      Strobe  Haze    (free)  LOOKS       (right side)
         +-------+-------+-------+-------+-------+-------+-------+-------+
 row 1   | yel   | ora   | cyan  | blue  | purp  | green |       | look 1|     1 UNDO
 row 2   | yel   | ora   | cyan  | blue  | purp  | green |       | look 2|     2 CLEAR
 row 3   |       |       |       |       |       |       |       | look 3|     3 RELEASE
 row 4   |   one pad = what that light does in that look          | look 4|     4 BLACKOUT
 row 5   |   (a row = one look, top to bottom = the song)         | ...   |     5 AUTO
 row 6   |                                                        |       |     6 TAP
 row 7   |                                                        |       |     7 BACK
 row 8   |       |       |       |       |       |       |       | look 8|     8 GO
         +-------+-------+-------+-------+-------+-------+-------+-------+
 red      [  1  ] [  2  ] [  3  ] [  4  ] [  5  ] [  6  ] [  7  ] [  8  ]    [Shift: not used]
          lit = your hand holds this light                        LIVE lock
 faders   |  1  | |  2  | |  3  | |  4  | |  5  | |  6  | |  7  | |  8  | |  9  |
          level of the light above it         haze     asleep   speed   master
```

| Zone | On the sheet (the song) | Inside one light |
|---|---|---|
| Columns 1 to 6 | your 6 lights, each in its own colour | the controls of that light, from its fixture file |
| Column 8 | the looks, top to bottom: the song | the same looks, they still play |
| Top row | looks 1 | top-left: the way out (white). Then the steps of this pad |
| Red buttons 1 to 7 | lit: your hand holds that light. Press: give it back | the pages of this light |
| Red button 8 | LIVE: press to lock, hold to unlock | the same |
| Green buttons | UNDO, CLEAR, RELEASE, BLACKOUT, AUTO, TAP, BACK, GO. They never change | the same |
| Faders 1 to 7 | level of the light above (fader 6: the haze itself) | the control above it |
| Fader 8, 9 | speed, master | the same |

Printed on the APC, for finding them in the dark: the green buttons say CLIP STOP, SOLO, MUTE, REC ARM, SELECT, DRUM, NOTE, STOP ALL CLIPS. The red ones say VOLUME, PAN, SEND, DEVICE and four arrows. Those print names are for Shift, which this desk does not use.

### Two places, one door

```mermaid
stateDiagram-v2
  direction LR
  [*] --> Sheet
  Sheet --> Inside: press a free pad<br/>or a saved pad twice
  Inside --> Sheet: white corner pad<br/>(keeps what you made)
  Inside --> Sheet: RELEASE<br/>(drops what you made)
```

### What the light on a pad means

Colour is the light. Brightness and blinking say the state.

| Pad looks | Means |
|---|---|
| dim | free. Press it |
| low | saved, not on stage |
| half | the show plays this, but your hand covers it |
| full | on stage now |
| pulses on the beat | AUTO plays the show here |
| blinks fast | press here: where a held pad can go, or what CLEAR can take |
| blinks white, top-left | the way out |
| white in a column | where your fader stands |
| blinks red, short | no. The screen says why |
| green button lit | it does something now |

Colours of the columns on a fresh sheet: Mover yellow, Ball orange, Rows cyan, UV wash blue, Strobe purple, Haze green.

Saved looks take the colour of their part: unnamed orange, Intro cyan, Build yellow, Drop purple.

## 0 Setup

| # | Do | You see |
|---|---|---|
| 0.1 | In a terminal, at the repo root: `node research/rig-viz/server.mjs` | `Garage rig at http://127.0.0.1:7477` (or "already running") |
| 0.2 | Open Chrome at `http://127.0.0.1:7477/desks/fable` | the first look: an on-screen APC with 6 coloured columns, one pad ringed, "PRESS THE RINGED PAD" |
| 0.3 | Optional, second tab: `http://127.0.0.1:7477/` | the garage: your rig in 3D. It moves with the desk |
| 0.4 | Plug the APC mini mk2 in by USB. Do not touch Shift | the APC powers up in Session mode (the normal one) |
| 0.5 | Click **Connect APC mini mk2**. Chrome asks to use MIDI devices: **Allow** | under the on-screen APC: "APC mini mk2 connected: it drives this page and shows the same lamps." The real pads now show the same colours |
| 0.6 | No APC at hand? Use the on-screen one | click = press. Drag a fader cap. Double click = press twice. **✋ Hold next press**, then a pad: that pad stays down (for "hold one, press another") |

![First look](tutorial/0-1-first-look.png)

| Good to know | |
|---|---|
| The ring | the guide on screen rings the next useful control. It may ring something else than this tutorial: both work. **Guide: on** turns it off |
| Show me | the page does the ringed step itself, on the on-screen APC |
| Safari | has no Web MIDI. Use Chrome |
| Your real lights | do not move. The prototype sends DMX only to the garage view. Real DMX out: not in the prototype yet |
| Your show is not saved | a reload, **Example show** or **Empty show** throws it away without asking. Saving: not in the prototype yet |
| No SysEx | the page never sends SysEx to the APC. It sends MIDI clock, so pads blink on the beat by themselves |

## 1 First light in 60 seconds

| # | Do | You see |
|---|---|---|
| 1.1 | Press row 1, column 1 (the top-left yellow pad: the Mover) | you are **inside the Mover**. The top-left pad blinks white (the way out). A field of 7 by 7 blue pads, one bright cyan: where the Mover points. Red buttons 1 to 6 lit: its pages. On stage the Mover comes on, white |
| 1.2 | Press another blue pad in the field, e.g. row 3, column 6 | that pad turns cyan. The beam moves there |
| 1.3 | Press red button 2 | page 2: column 2 a full yellow bar (the spot dimmer), columns 4 to 6 the colour wheel, each pad in its own colour |
| 1.4 | Press the red pad in column 4, 3rd from the bottom | the pad goes full red. The beam is red |
| 1.5 | Press the blinking white pad, top-left | back on the sheet. Row 1, column 1 is **full red**: that is a saved step. Row 1, column 8 lights orange: look 1. Red button 1 is lit: your hand holds the Mover. UNDO, CLEAR, RELEASE, BLACKOUT, AUTO, GO light green |

There is no Save button. The white corner pad keeps what you made, in the pad you came in by.

| Inside the Mover | Kept on a pad |
|---|---|
| ![Inside the Mover](tutorial/1-1-inside-the-mover.png) | ![Kept](tutorial/1-5-kept-on-a-pad.png) |

## 2 Make a look

A look is one row: what all lights do together. Row 1 gets the Ball and the pixel rows next to the red Mover.

| # | Do | You see |
|---|---|---|
| 2.1 | Press row 1, column 2 (orange: the Ball) | inside the Ball. It wakes up white. Column 4 is its master dimmer (yellow bar), column 6 the colour of all ten beams (7 colour pads), column 7 their white |
| 2.2 | Press the blue pad in column 6 (6th from the bottom) | all ten beams turn blue |
| 2.3 | Touch fader 4 and leave it half way | a **white pad** in column 4: where your fader stands. The Ball does **not** change. Screen: "SLIDE UP UNTIL WHITE REACHES THE LIGHT" |
| 2.4 | Slide fader 4 all the way up | when white reaches the top of the bar, it disappears. The fader has the dimmer now |
| 2.5 | Pull fader 4 down to three quarters | the Ball dims. The yellow bar follows |
| 2.6 | Press the white corner pad | back on the sheet. Row 1, column 2 is full blue. Red button 2 lit |
| 2.7 | Press row 1, column 3 (cyan: the Rows) | inside the four pixel rows. Page 1 is Colours: colour 1, 2 and 3 with their white, Level in column 7 |
| 2.8 | Press red button 2 | the Effect page: 5 green pads in column 1. From the bottom: Off, Wave, Stripes, Plasma, Sparkle |
| 2.9 | Press the 4th pad from the bottom (Plasma) | Plasma runs along all four rows |
| 2.10 | Press red button 1 | back to the Colours page |
| 2.11 | Press the top pad of column 1 (purple) | colour 1 is purple |
| 2.12 | Press the blue pad in column 3 (6th from the bottom) | colour 2 is blue. Plasma now flows purple and blue |
| 2.13 | Press the white corner pad | row 1: Mover red, Ball blue, Rows purple, all full. Red buttons 1, 2, 3 lit |
| 2.14 | Press row 1, column 8 (the look pad) | the look pad goes full. Red buttons go dark: look 1 plays them now, not your hand. Screen: "Look 1 · by hand" |

Pick-up rule: a fader never moves a light it has not reached. Three ways to take over:

| Way | Effect |
|---|---|
| slide until white meets the top of the bar | no jump |
| press the white pad | the light jumps to where the fader is |
| press a pad of the bar | the light jumps to that level |

| White shows the fader | Plasma on the rows | Look 1 plays |
|---|---|---|
| ![White](tutorial/2-3-white-shows-the-fader.png) | ![Plasma](tutorial/2-9-plasma-on-the-rows.png) | ![Look 1](tutorial/2-14-look-1-plays.png) |

## 3 Save it to a pad

Saving already happened at every white corner press. This section moves, changes and removes what you saved.

| # | Do | You see |
|---|---|---|
| 3.1 | Hold the Mover pad of row 1 (keep holding) | the free pads of the Mover column blink: places it can go |
| 3.2 | Still holding, press the Mover pad of row 2. Let go | row 2, column 1 is red (low). Row 2, column 8 lights orange: look 2 exists |
| 3.3 | Press row 2, column 1 twice quickly | inside the Mover again, on page 1 |
| 3.4 | Press red button 2, then the top pad of column 4 (green) | the beam is green |
| 3.5 | Press the white corner pad | **both** Mover pads, rows 1 and 2, are green: it is one step in two places |
| 3.6 | Press UNDO | both are red again |
| 3.7 | Hold the look 1 pad (row 1, column 8) | the pads turn into its settings: green columns = bars, the cyan column = fade, red buttons 1 to 5 = names. The free look pads blink |
| 3.8 | Still holding, press row 4, column 8. Let go | look 4 is a copy of look 1 |
| 3.9 | Hold CLEAR | everything that can go blinks |
| 3.10 | Still holding, press row 4, column 8. Let go | look 4 is gone |

| Carry: free places blink | One step, two places |
|---|---|
| ![Carry](tutorial/3-1-carry.png) | ![Both follow](tutorial/3-4-both-pads-follow.png) |

## 4 Build a sequence and a cue list

### A chase in one pad

| # | Do | You see |
|---|---|---|
| 4.1 | Press row 2, column 2 (a free Ball pad) | inside the Ball. Top row: step 1, and a dim pad next to it |
| 4.2 | Press blue (column 6, 6th from the bottom) | step 1 is blue |
| 4.3 | Press the dim pad right of step 1 (top row, column 3) | step 2 appears and is open |
| 4.4 | Press red (column 6, bottom pad) | step 2 is red |
| 4.5 | Press top row, column 4 | step 3 |
| 4.6 | Press green (column 6, 4th from the bottom) | step 3 is green. The top row shows three steps |
| 4.7 | Press the white corner pad | row 2, column 2 holds a chase: blue, red, green, one step a beat. Look 2 is now Mover plus Ball chase |

![Three steps in one pad](tutorial/4-6-three-steps-in-one-pad.png)

### Two more looks

| # | Do | You see |
|---|---|---|
| 4.8 | Press row 3, column 4 (UV wash) | inside the UV wash. It wakes to full |
| 4.9 | Press the white corner pad | row 3 is look 3 |
| 4.10 | Hold the Rows pad of row 1, press the Rows pad of row 3. Let go | look 3: UV plus Plasma |
| 4.11 | Press row 4, column 5 (Strobe) | inside the Strobe. It wakes white |
| 4.12 | Press the 2nd pad from the bottom in column 6 | the strobe flashes |
| 4.13 | Press the white corner pad | row 4 holds a strobe pad. We give this row no name: it is a shelf of pads for your hand |

### The song: tempo, length, names

| # | Do | You see |
|---|---|---|
| 4.14 | Tap TAP four times with the music (128 BPM: a tap every half second) | screen: "127.9 BPM · from Tap". The TAP lamp ticks with you |
| 4.15 | Hold look 1. Press column 1, 4th pad from the top (4 bars). Press red button 1. Let go | look 1 is **Intro**, 4 bars. Its pad turns cyan |
| 4.16 | Hold look 2. Press column 1, 4th from the top. Press red button 2. Let go | look 2 is **Build**, 4 bars, yellow |
| 4.17 | Hold look 3. Press column 1, bottom pad (8 bars). Press column 7, 4th from the top (fade of 2 beats). Press red button 3. Let go | look 3 is **Drop**, 8 bars, fades in over 2 beats, purple |
| 4.18 | Press RELEASE | nothing plays. Your hand is empty |
| 4.19 | Press GO | Intro plays. Its pad is full |
| 4.20 | Press GO | Build |
| 4.21 | Press BACK | Intro again |

| While a look is held | |
|---|---|
| Columns 1 to 6, green | bars. Top to bottom 1 to 8, the next column 9 to 16, up to 48 |
| Column 7, cyan | fade: cut at the top, then 1/2, 1, 2, 4, 8, 16, 32 beats |
| Red buttons 1 to 5 | Intro, Build, Drop, Break, Outro. Press again: no name |
| A blinking look pad | a copy goes there |

GO and AUTO walk only looks with a name. Look 4 has none, so GO skips it. GO after the last part: nothing plays, the next GO starts at the top.

![A look is held](tutorial/4-15-a-look-is-held.png)

## 5 Play live (busking)

| # | Do | You see |
|---|---|---|
| 5.1 | Press AUTO | the show runs on the beat: Intro, Build, Drop, then from the top. The playing look pad pulses. AUTO blinks |
| 5.2 | Hold the Strobe pad (row 4, column 5) | a bump: the strobe flashes while you hold |
| 5.3 | Let go | the strobe is gone |
| 5.4 | During the Intro, press the Ball pad of row 2 once, short | the Ball runs your chase over the show. Red button 2 is lit. The Ball pad of the Intro goes half: covered by your hand |
| 5.5 | Press red button 2 | the Ball goes back to the show |
| 5.6 | Touch fader 3 (under the Rows) | column 3 shows a level bar for a moment, white where the fader stands |
| 5.7 | Slide fader 3 to the top, then to the middle | white meets the top, then the rows dim to half. The show goes on |
| 5.8 | Fader 8 from the middle one step up | speed x2: chases and Plasma run twice as fast. Middle is normal. Steps: 1/4, 1/2, 1, 2, 4 |
| 5.9 | Fader 9 from the top down a bit | everything dims. Screen: "Master 71%". Push it back up |
| 5.10 | Fader 6 (Haze): pull it to the bottom, then up a quarter | haze comes on. Red button 6 lit: your hand holds the haze |
| 5.11 | Hold TAP | the pads show the tempo: "28" in green, one yellow pad bottom-left per hundred |
| 5.12 | Press AUTO | the show stops walking. The look on stage stays, by hand |

| The show runs | Your hand holds the Ball |
|---|---|
| ![Show runs](tutorial/5-1-the-show-runs.png) | ![Hand](tutorial/5-4-your-hand-holds-the-ball.png) |

Who wins, in one table:

| Who plays | On the APC |
|---|---|
| AUTO | look pad pulses |
| GO, BACK or a look pad, AUTO off | look pad full |
| your hand: a saved pad, a light you are inside, the haze fader. The latest press wins | pad full, red lamp under the light |
| group fader, master, Blackout | always pull toward dark, after the winner |

## 6 Blackout and getting out of trouble

| # | Do | You see |
|---|---|---|
| 6.1 | Press BLACKOUT, short | every light dark. BLACKOUT blinks. Screen: "Blackout is on". The haze keeps going: Blackout darkens lights, not fog |
| 6.2 | Press BLACKOUT again | everything back |
| 6.3 | Hold BLACKOUT | dark only while you hold |
| 6.4 | Press RELEASE | your hand lets go of everything: the haze goes to 0, a look you started by hand stops. A show under AUTO goes on |
| 6.5 | Press red button 5 (you do not hold the Strobe) | it blinks. Screen: "Your hand does not hold the Strobe." Nothing changed |
| 6.6 | Press red button 8 (under LOOKS) | **LIVE**: its lamp is lit, free pads go dark. You can play, nothing can be changed |
| 6.7 | Press a dark pad | refused: "LIVE: play only. Nothing can be changed." GO still works |
| 6.8 | Hold red button 8 about half a second | unlocked. A short press only says "Hold this button to unlock" |

| Trouble | Way out |
|---|---|
| Lost inside a light | white corner pad: keep and out. RELEASE: drop it and out |
| A change was wrong | UNDO (step out of the light first) |
| Everything dark, BLACKOUT off | fader 9 is down: push it up. The guide rings it |
| Pads do nothing, screen says "The APC left Session mode" | Shift and green 6 or 7 switched the APC to Drum or Note mode. Press the same two again. Not checked on the real APC yet: if it stays dead, replug the USB and click Connect again |
| A pad press is refused | read the line on screen: it says why |
| Wrong show loaded | no way back: the show is not saved |

| Blackout | LIVE |
|---|---|
| ![Blackout](tutorial/6-1-blackout.png) | ![LIVE](tutorial/6-6-live.png) |

## 7 Cheat sheet

| Control | Short press | Hold |
|---|---|---|
| free pad | step inside that light | |
| saved pad | play it by hand (stays). Again: off | a bump while held. Then press a blinking pad: carry it there |
| saved pad, twice quickly | step inside it to change it | |
| white blinking corner (inside) | keep and step out | |
| top row (inside) | open a step. Dim pad: add a step | |
| look pad (column 8) | play that look | bars, fade, name, copy |
| red 1 to 7, sheet | give that light back | |
| red 1 to 7, inside | page of the light | |
| red 1 to 5, a look held | name: Intro, Build, Drop, Break, Outro | |
| red 8 | LIVE on | LIVE off |
| UNDO | take back the last change | |
| CLEAR | | then press what should go |
| RELEASE | give back all your hand holds. Inside: drop it | |
| BLACKOUT | dark until pressed again | dark while held |
| AUTO | show runs on the beat / stops | |
| TAP | tap the tempo | the BPM on the pads |
| BACK / GO | one look back / on | |
| fader 1 to 7 | level of the light above (inside: the strip above) | |
| fader 6, sheet | haze, held by your hand until RELEASE | |
| fader 8 / 9 | speed / master | |
| Shift | nothing, on purpose | |

## Expert tips

| Tip | How |
|---|---|
| Fine control | inside a light, hold a pad of a strip and move the fader under it: the whole travel is an eighth of the range. Pan and tilt get 16 bit |
| Tune in context | step inside a light while a look plays: you tune it in the look it is for |
| Stack by property | two pads of one column can both play: one gives the position, the other the colour |
| Swap colours, keep motion | a Plasma pad and a colour pad of the Rows play together. Press another colour pad: Plasma goes on in the new colours |
| Shelf rows | a look without a name is skipped by GO and AUTO. Fill it with bumps and specials for your hand |
| Practice show | **Example show**: "Animals", 128 BPM, Intro, Build, Drop (16 bars), Break, Outro. Press AUTO |
| Lock before the gig | red button 8. Every edit is refused, playing still works |
| See what goes out | under each light on screen: a bar per DMX channel. The garage tab shows the rig |
| Colour blind check | **Colours: all** under the on-screen APC switches to red-green blind or no colour |

## Not in the prototype yet

| Wish | State |
|---|---|
| DMX to the real fixtures | only to the garage view (`ws://127.0.0.1:7477/dmx`) |
| Save and load your own show | none. Reload empties it |
| Patch: add a fixture, change an address | fixed rig. Strobe sits at 1 / 81 |
| More than 6 lights or 8 looks | not built |
| Recording a look in time with the song | not built |
| Shift recovery and pads on the beat | designed, not yet checked on the real APC (`concept.md`, "What the owner must record") |
