# Garage handover

| Ready | Evidence |
|---|---|
| [Open the viewer](http://127.0.0.1:7477/) | The `rig-relay` pane in `bossy-crew` serves the garage. Chrome reports three.js r187. |
| Both real APC desks | Fable Drop lights 80/80 pixels in Row 1. Gemini's own WebSocket drives ten blue Ball heads, a steady red strobe and Plasma across all four rows. [Desk test](test/desks.mjs) |
| Fable playback in a background tab | The macOS system WebKit test held the Fable desk hidden for 20 seconds. It sent 441 frames, alternated between two mover positions and produced 94 distinct patterns on each row. The old sender delivered zero frames under the same conditions. [Two-tab regression](test/desk-playback.mjs) |
| Every patched byte has a capture | The nine Playwright sweeps passed. 85 conventional fixture channels and 1,280 pixel slots have 1,918 linked pictures. Pixel checks include colour, increasing brightness and physical order. [Local gallery](test/evidence/index.html) |
| Source isolation and reconnect | Each desk keeps its own five universes, motor and haze history. The relay and fixture runtime passed 12 Node regressions. [Relay checks](test/relay.test.mjs) |
| Independent review | Gemini 4 Neon passed 85/85 conventional channels, 1,280/1,280 individual pixel slots, 8/8 API checks and 5/5 viewer checks in Chrome. It recorded zero runtime errors. [Report](VERIFY.md) · [Pixel index](verify/wled-1280-slots.md) |

## What changed after looking at the picture

| Finding | Correction and evidence |
|---|---|
| Garage-door tracks hid individual strip LEDs. | Matched the tracks to the door height. The straight-up row camera shows every emitter. All 1,280 individual slots passed. |
| A circular static gobo spun in place during shake. | The wheel now rocks the aperture about its spindle. The mover sweep passed again after the correction. [Mover pictures](test/evidence/hero/index.html) |
| Fast strobes looked steady in occasional screenshots. | At 60 samples/s the spot and wash each measured 2.53 and 18.41 Hz. UV measured 3.93 and 25.76 Hz with a short pulse. Longer overlapping UV pulses gave continuous light. [Optical measurements](test/evidence/cadence.json) |
| One Ball optic faced away. The test microphone peaked at both thresholds. | Tilt 160 exposes all four dies of LED 5. A moderate microphone pulse distinguishes low and high sensitivity. [Pulse generator](test/mic-pulse.mjs) |
| Whole-room brightness diluted the visible haze change. | Across 4,012 beam pixels, mean luminance rose from 17.47 to 43.30 at pump-off, then fell to 37.91 after 24 s. [Measurements](test/evidence/air/measurement.json) |
| Side-view haze extended beyond the garage floor. | Clipping to the room removed all 5,023 lit exterior pixels. The same 3,685 interior pixels stayed lit. [Before](test/evidence/cutaway-before.png) · [After](test/evidence/cutaway-after.png) |
| The strip camera washed out green LEDs at full power. | Calibrated the strip lens brightness under ACES. Across all rows, pure red, green and blue now account for at least 95%, 81% and 99% of their respective image changes. [96 measurements](test/evidence/wled-native-calibration.json) |
| Bright specks broke up the horizontal ribs on the garage door. | Replaced the raised steel strips with 2 mm pressed enamel. Average seam contrast fell by 43% with the work lights on. [Before](test/evidence/door-steel.png) · [After](test/evidence/door-native.png) |

The maker measurements, unknowns and photo rights are in [the references](refs/SOURCES.md). The [startup and patch guide](README.md) covers the owner’s controls.
