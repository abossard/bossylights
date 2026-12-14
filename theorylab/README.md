# Bossylights Theory Lab

The Theory Lab is a standalone browser simulation, not the production app.
It uses the real UI kit (`ui/src/kit`) and opens no hardware, mic, controller or engine connection.

## Workspaces

| Tab | What it shows |
|---|---|
| Round 3 | The last desk layout round: what changed, the guided path, the design language and the ratings. It opens first. |
| Round 2 | The guided path and the ratings of the desk layout round 2. |
| Round 1 | The guided path and the ratings of the desk layout round 1. In the artifact, each rating is saved in its database. |
| Stage | The 3D garage from [`research/rig-viz`](../research/rig-viz/README.md). Haze, beams and the LED Matrix come from the DMX bytes of the selected source. The rail has pads, Master, Haze (80 % at start), Room light and the patch. |
| Desk | Six desks: Round 3 in `src/round3` (you arrange each layout in the desk), Round 2 in `src/round2`, the two desk pages of the #386 bake-off (Fable, Gemini) and the two layout concepts (Concept A, Concept B) in `src/concepts`. The DMX of each desk goes to the stage by postMessage. A concept has its own Visualizer, so the Lab gives it the full width. |
| Look stack | Choose a fixture and attribute to see the final value and what contributed. Edit, remove or layer a look. A covered value still updates; it reaches the rig only if it wins. |
| Bench | The technical sandbox: stepwise history, clock feeds, recording, scripts, packet bytes and capability evidence. |

**Source** in the top bar selects which bytes the stage draws: the Lab show or one desk.
The Lab show continues while a desk plays.

## Garage show

"Sodium and steel" plays ten minutes at 120 BPM in 4/4 (300 bars).
Its source is [`src/engine/garage-design.js`](src/engine/garage-design.js).

| Phrase | Bars | Idea |
|---|---:|---|
| Doors | 16 | Haze in dark. A sodium gobo opens on the garage door, slides down and walks out over the floor. The LED Matrix breathes in ember. |
| Sodium | 32 | The rotating gobo draws a figure eight over the floor and changes in black at bar 17. A sodium tide moves on the LED Matrix. |
| Steel | 48 | The spot goes to light blue and sweeps from wall to wall. The LED Matrix turns from sodium to steel and ice. |
| Undertow | 32 | Breakdown in deep cobalt and UV. The wash lights the garage door, the Beam Ball sweeps the room. |
| Rise | 32 | Cold colours lift toward the drop. The spot walks toward the audience, one step each two bars. The prism comes in. |
| Peak | 64 | Blinder hit on beat 1. Sodium and steel together. The prism gobos circle the whole floor. |
| Afterglow | 48 | Back to ember and sodium. A dot gobo drifts along the left wall, then settles on the door. |
| Last Light | 28 | The gobo on the door and the rear of the LED Matrix fade to black. |

Wheels, gobos and prism change only while the spot is dark (move in black).
The spot aims at points in the room in metres, so a path can use the floor, the walls and the door.
The four ceiling strips act as one LED Matrix of 4 lines x 80 RGBW pixels.

| Pad mode | Behavior |
|---|---|
| Flash | Active while held. Release cancels just that press, even if its launch is queued. |
| Toggle | Each press switches between on and off. |
| Hybrid | Release before 350 ms to latch, or hold for at least 350 ms for momentary playback. Press again to unlatch. |

Flash and Toggle are separate assignments in [grandMA3](https://help.malighting.com/grandMA3/2.4/HTML/executor_assign.html)
and [QLC+](https://docs.qlcplus.org/v5/virtual-console/button). Hybrid is the
original lab gesture, not the default here.

For a quick check, hold **Red Boost**. LED Matrix line 1, pixel 1 red goes to `192` while held.
Release it and the show value comes back.

The stage is an approximation: optics, haze and bounce light are not photometric.

## Run

```sh
npm ci
npm run dev
```

Open `http://127.0.0.1:5190`.

## Verify

```sh
npm test
npm run build
npx playwright install chromium
npm run test:e2e
```

`npm test` runs the unit tests of code that the e2e tests do not reach.
`npm run test:tools` checks the capability list. It proves no functional requirement.

Read [TRACEABILITY.md](TRACEABILITY.md) for every capability, source link and
proof limit.
