# Fixture data and motion

| Packaged data | Source |
|---|---|
| Five original fixture definitions, with their authors in each file | [QLC+ fixture library, project checkout](https://github.com/abossard/qlcplus/tree/c7758f636ec2a0561459660e74ab7b9788a4d43e/resources/fixtures) |
| Gobo masks named by the Hero definition, in the adjacent `gobos/` folder | [QLC+ gobo resources](https://github.com/abossard/qlcplus/tree/c7758f636ec2a0561459660e74ab7b9788a4d43e/resources/gobos) |
| License for both directories | [Apache License 2.0](LICENSE.txt) |

### What changes from one rendered frame to the next

| Input range | Previous state | Next state |
|---|---|---|
| Axis position | Cold start or last position | On first frame take the DMX position. Subsequently slew toward it at the selected speed. |
| Wheel slot or axis index | Any position | Move to the selected slot or index. Fine bytes subdivide the active coarse range. |
| CW / CCW | Last angle or wheel slot | Integrate signed rotation over elapsed seconds. A stop range holds the last position. |
| Open shutter / strobe | Shutter phase | Open passes light. Strobe advances phase at its selected frequency and passes light during the pulse. |
| Listen to sound | Previous microphone level | A rising threshold crossing advances the sound sequence or triggers a timed UV flash. Silence makes no new trigger. |
| Reset | Idle, holding, homing, held | Hold for the specified delay, home the motors with lamps off, then resume DMX. Re-arm on leaving the range. |
| Haze | Airborne density | Add haze at the selected pump output. Fan speed changes the room mixing rate. With pump off the density decays exponentially. |

### Physical calibration

| Fixture | Input to simulation |
|---|---|
| Hero | Spot and wash shutter bands come from the QXF. The manual specifies a 20 Hz maximum, 540° pan, 190° tilt and three facets. [Manual](https://images.static-thomann.de/pics/atg/atgdata/document/manual/c_460307_481680_v4_r1_en_online.pdf) |
| Ball | 1 to 20 Hz, 540° pan, endless tilt. The local QXF defines the two directions and a 360° fixed tilt range. [Manual, technical data](https://images.static-thomann.de/pics/atg/atgdata/document/manual/c_400480_v5_en_online.pdf) |
| Thunder Wash | DMX 0 to 5 opens the shutter. DMX 6 to 255 runs below 1 Hz through 30 Hz. Flash length spans 1 to 510 ms. Sound overrides strobe. The simulation uses 0.5 Hz at the low endpoint. [Manufacturer's DMX table](https://www.cameolight.com/fr/downloads/file/id/-1451607220) |
| Eurolite | 1 to 25 Hz, with warm and cold white emitters at 3200 K and 6600 K. The QXF defines the open band as 0 to 8. [Manufacturer specifications](https://www.steinigke.de/mpn52200937-eurolite-led-ip-pix-strobe-frost.html) |
| Hazer | 34 m³/min maximum output. The density model treats the garage as one mixed volume. [Manufacturer's listing](https://www.thomann.de/intl/stairville_hz_200_compact_hazer_dmx.htm) |

QLC+ names the internal shows and colour sequences but does not supply their firmware cue lists. Their previews use repeating colour, dimmer and movement cues. Wheel speeds, motor slew times, colour-temperature endpoints on the Hero, haze settling times and UV's visible violet are estimates. None of the configured ranges on the Hero provides endless pan or absolute gobo angle indexing. Its gobo wheels select individual slots and its second wheel has bidirectional spin with stop bands. The Ball provides endless tilt.

### Reproducing shutters and sound

| Check | Input and observation |
|---|---|
| Optical shutter rates | Run `node research/rig-viz/test/optical-cadence.mjs`. It samples luminance from the rendered canvas each animation frame for 3.2 seconds per setting. Results and timestamps are in `test/evidence/cadence.json`. |
| Overlapping UV flashes | At strobe 220 the period is 38.7 ms. Duration 4 gives 9.0 ms pulses, while duration 20 gives 40.9 ms pulses and steady illumination. |
| Ball microphone threshold | Run `node research/rig-viz/test/mic-pulse.mjs`. Give Chrome the printed WAV path with `--use-fake-device-for-media-stream --use-file-for-fake-audio-capture=<absolute path>`. Enable the viewer microphone, set U1/78 to 252 and compare U1/79 at 0 and 255. |
| Input waveform | The 240 Hz tone plays for 150 ms every half-second. Its peak amplitude is 0.18, which produces an envelope of about 0.38 in the viewer. The sensitivity thresholds at the extremes are 0.92 and 0.055. |
