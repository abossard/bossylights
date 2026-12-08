# Bossylights Theory Lab

The Theory Lab is a standalone browser simulation, not the production app.

## Garage show

Play or scrub ten minutes at 120 BPM in 4/4 (300 bars). The compact Three.js
preview uses the [garage patch and fixture modes](../research/rig-viz/scene.json)
and the lab's mixed channel values, not a live rig or a photometric model.
Haze and strobes are symbolized, not physically simulated.

In **Look Stack**, choose a fixture and attribute to see the final value and
what contributed. Expand a look to edit or remove the selected target; use
**Target this attribute** to add it back or layer another look. A covered value
still updates in the stack; it reaches the rig only if it wins.

| Pad mode | Behavior |
|---|---|
| Flash | Active while held. Release cancels just that press, even if its launch is queued. |
| Toggle | Each press switches between on and off. |
| Hybrid | Release before 350 ms to latch, or hold for at least 350 ms for momentary playback. Press again to unlatch. |

Flash and Toggle are separate assignments in [grandMA3](https://help.malighting.com/grandMA3/2.4/HTML/executor_assign.html)
and [QLC+](https://docs.qlcplus.org/v5/virtual-console/button). Hybrid is the
original lab gesture, not the default here.

For a quick check, hold **Red Boost** against **Warmup** and let the show
reach **Build** at 0:02. Row 1 pixel 1 red starts at `64`, stays at `192` while
held, and reveals Build's `96` on release.

**Simulation bench** opens the separate technical sandbox for stepwise history,
clock feeds, recording, scripts, packet bytes, and capability evidence.
Neither workspace opens a hardware, mic, relay, controller, or engine connection.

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

Read [TRACEABILITY.md](TRACEABILITY.md) for every capability, source link and
proof limit.
