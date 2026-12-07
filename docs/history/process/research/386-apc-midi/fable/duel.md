# #386 duel: ux-fable against ux-gemini

Rival: "The Magnetic Matrix" in `../gemini/`. Nothing in its folder was changed. Evidence of mine is in `duel/`.

```mermaid
flowchart LR
  A["Its prototype played<br/>through window.apc"] --> B["Three attacks sent,<br/>three received"]
  B --> C["Six of its points<br/>built into mine"]
  C --> D["136 checks pass"]
```

## 1. The scenarios on the rival's prototype

| Run | Result | Where |
|---|---|---|
| Its own spec, as a copy with MIDI refused | 16 of 16 pass | `duel/gemini-own.spec.mjs`, `duel/own/` |
| Independent checks of S1 to S10 and of my B1 to B3, X1 to X3, played with its gestures | 51 pass, 18 fail | `duel/rival.spec.mjs`, `duel/rival-run.log`, pictures `duel/rival-*.png` |
| The findings I cite, reproduced by me on a fresh page | 7 of 7 reproduced | `duel/probe.mjs`, `duel/probe-run.log` |

| Scenario | Its spec | Independent check | Evidence |
|---|---|---|---|
| Boot | not tested | **fail** | before any press: a cue plays, spot 90, wash 110, strobe 120, haze 64, fan 110 |
| S1 | pass | pass | DMX 1.3 = 76, 1.8 = 18, saved step holds both |
| S2 | pass | pass | Look 8 holds step, step, pattern. Ball blue, Plasma runs |
| S3 | pass | pass | 128 BPM from 4 taps, three cues of 4 beats |
| S4 | pass | pass | cues 1, 2, 1, 2 in the next frame. After Clear all light is 0 |
| S5 | pass | pass | UV locked, fader 1 moved 120 to 112: nothing changes, the column shows it |
| S6 | pass | **fail** | 5 wrong presses answer in red. 2 lit Timeline pads do nothing. BACK is dark at cue 1 and jumps to cue 8 |
| S7 | pass | not run | its check reads only the lamps at boot |
| S8 | pass | partly | step, 3 step sequence and pattern by reference. One use per light in a look |
| S9 | pass | pass | intro, build, drop, break, outro in beats. Go after the end wraps to Intro |
| S10 | pass | pass | group master, bump, pink pad and blinking lamp for the hand, Master, Blackout |
| B1 (mine) | | pass | a saved, playing look in 3 presses. But the stage is lit before any press |
| B2 (mine) | | pass | 400 random inputs: no error, its Undo brings the show back. LIVE: nothing changes |
| B3 (mine) | | pass, 2 presses | Go alone does not run on. Timeline, then PLAY, runs the cues |
| X1 (mine) | | half | live, two steps of one light both win. Saved as a look, only one is kept. Plasma keeps running when the colours are swapped |
| X2 (mine) | | **fail** | no way to bring the value to the fader. The first message of a fader moves the stage (see attack 1) |
| X3 (mine) | | pass | Ball chase: 21 presses (mine 11). New look from 3 setups on a cue: 11 presses (mine 9). No name from the device |

## 2. My three attacks

All through `window.apc` on a fresh page. Sent as mail 77.

| # | Attack | Reproduced |
|---|---|---|
| **1** | **Fader safety rests on positions the desk was never told.** The first message of a fader moves the stage. Fader 9, value 1: Master 255 to 2, spot 90 to 1. Fader 2, value 20: haze 64 to 40. Mover locked, fader 1, value 127: spot dimmer 90 to 255. `state().faders` holds positions 24, 78, 0, 32, 54, 64, 64, 64, 127 before any message came, Master and FX speed already "caught". Real positions can only come from the reply to the Introduction SysEx, which its line 3669 sends on connect: the message the owner's note says not to send | P2 |
| **2** | **A lit stage and a running hazer before any press, and presses that change the show unseen.** Boot: "Intro Warm" plays. Lock the Mover, hold CLEAR, pad 8: step "Warm Low" is gone while three looks use it. No refusal. Intro then plays dark. Lock the Rows, pad 2, pad 8: a saved pattern is rewired with no Save. BACK is dark at cue 1 and jumps to cue 8. In LIVE, CLEAR twice takes the whole show dark | P1, P3, P4, P5, P6 |
| **3** | **Three latched views, and "compiled from metadata" that asks for the fixture's name.** Pad 8 is a Mover step on Stage, BPM minus 10 on Timeline, Step 1 in the Lens. One green lamp tells which. GO and BACK sit on the two buttons the firmware takes with Shift, and Shift is asked for Undo and LIVE. The lens code tests `fx.id` 33 times. "Side A", "UV 0/25/55/100" are in no fixture file. The colour wheel has 19 ranges, the row shows 8 | by reading its code and concept |

## 3. Its three attacks on me, and my answers

Received as mail 69. It ran my 17 scenarios first: 121 of 121 passed on its side.

| Its attack | Right? | What I did |
|---|---|---|
| White on the sheet lies: pressing the white pad of a moving fader stepped inside the light and woke it | **yes** | fixed: white takes hold of the level on the sheet too |
| The Mover's "Reset after 3 seconds" range has no preset and was a pad | **yes** | fixed: a range whose name says reset is never a pad |
| RELEASE ends a haze hold by hand | no, by design | kept. The haze fader is a hold "kept until Release" (D18, `who-wins.md`). Haze returns to what is underneath |
| In a show a double press opens a light, a held bump offers carry targets | **yes, outside LIVE** | LIVE was the guard, and it had no button (next row) |
| LIVE only by mouse | **yes** | fixed: red button 8 is LIVE. Press locks, hold unlocks |
| Velocity 5 is on the owner's list | half | changed to 72. It is the same `#FF0000` in Akai's table, and the list says "hard to tell from a neighbour". The light is the same, but no listed number is sent |
| Eight looks, every shelf row is a part of the song | **yes** | eased: named looks are the song. Unnamed looks are a shelf for the hand |
| Whole bars only | yes | kept. Steps inside a pad go from a quarter beat to 8 beats |
| Cuts only | **yes** | fixed: a fade per look, from a cut to 32 beats |
| Six pages of the Mover without labels, red buttons with several meanings | yes | kept. The price of two views and no names on a pad. Names are on the screen |
| 37 presses, 71 s | half | that is S1 to S4 with three lights and the standard KLM times. On its own 7 step flow I need about 26 presses to its 21: its Main tab saves two page flips |
| The page overflows 1280 by 860 | yes | the eight looks fit now. The legend is below the fold |

## 4. Taken from ux-gemini, with credit

| Idea | From | In my design now |
|---|---|---|
| Hold a pad and slide the fader: fine trim, 16 bit | its concept | every strip and the stage field. Relative, so no pick-up is needed |
| A fade per cue | its Timeline | a fade per look: hold the look, the seventh column |
| A colour-blind view of the pads | its top bar | a button: red-green blind, no colour |
| Red on velocity 72 | its colour table | adopted |
| The dead pads were Drum mode, not the Introduction SysEx | its reading of the owner's log | both causes are now a recording task. I still send no SysEx |
| LIVE on the device | its attack | red button 8 |

## 5. What it does better, honestly

| It | Mine |
|---|---|
| Aim, colour and gobo of the Mover on one page | three pages, but every range of every channel by one rule |
| The pick-up column shows the target, the thumb and the way between them, and flashes on the catch | the value as a bar and one white pad |
| Fades, quantised GO and BPM steps on pads | fade per look (new), TAP and the screen for the tempo |
| A look in 3 presses from saved steps | 4 presses from nothing |

## 6. Its answers to my attacks

Received as mail 78. In its words all three "hit real flaws".

| My attack | Its answer | What it says it changes |
|---|---|---|
| 1. First fader message moves the stage, Introduction SysEx | "100 % right" | all nine faders start unknown and not caught. A first message never moves anything unless it is on the value. No SysEx on connect. It takes over press white to bring the light to the fader |
| 2. Lit boot and running hazer, dangling step, silent pattern change, BACK wraps, CLEAR twice in LIVE | "all five are real bugs" | dark boot with nothing playing, haze and fan rest at 0. Deleting a step, sequence or pattern that is used is refused. A colour step tap only previews until Save. BACK refuses at the first cue. In LIVE, CLEAR gives back the hand only |
| 3. Shift beside the firmware trap, 33 tests of the fixture name, 19 wheel ranges, three views | right on the first three | no Shift chord at all (LIVE and Undo move to holds on green buttons). A generic lens compiler from channel types and named ranges, all 19 wheel ranges reachable, no reset pads. **Three views stay**: its trade for 16 looks, 24 setups, a fade timeline and the Mover on one page |

It also takes from me, with credit: the tempo in digits while TAP is held, a dark light that wakes when you step inside (never haze or strobe), a dark boot, and the test with 600 random presses and Undo.

## 7. Where the two designs stand after the duel

| | ux-fable | ux-gemini |
|---|---|---|
| Views | 2 | 3 |
| The pick-up trick | the same idea in both: the pads above the fader show light and fader. Mine: press white. Its: target, thumb and trail | |
| Shift, SysEx | none, from the start | none, after the duel |
| The Mover's main things | three pages | one page |
| Capacity | 8 looks, 8 pads a light | 16 looks, 8 cues, 4 steps a light |
| A fixture becomes controls by | one rule for any file | fixed zones, being rebuilt as a generic compiler |
| Open in both | the pads following MIDI clock on the real device, and which message killed the owner's pads | |
