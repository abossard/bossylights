# #387 Rig Visualisation Verification (`VERIFY.md`)

Updated: 2026-11-30T23:32:47.928Z | Verifier: `viz-verify` (independent QLC+ QXF ground truth, three.js r187)

Status: ALL `rig-viz` CHECKS PASSED (8/8 API, 5/5 UI, 85/85 U1 channels, 4/4 pixel rows, 1280/1280 WLED individual slots, 26/26 deep optical & multi-channel checks, Fable 5/5 looks + hidden-tab PASS). Runtime errors: 0. Open items outside `rig-viz` core: 3 show-playback defects in Gemini desk (`../wip-386/research/386-apc-midi/gemini/prototype.html`); viewer haze/volumetric sliders pending (`sliderCount: 0`).

## Summary

| Area | Total | Pass | Fail | Pending |
|---|---:|---:|---:|---:|
| Fake DMX API contract | 8 | 8 | 0 | 0 |
| Scene, cameras, source UI & cutaway clip | 5 | 5 | 0 | 0 |
| Universe 1 fixture channels | 85 | 85 | 0 | 0 |
| Pixel rows (U2-U5 room overview) | 4 | 4 | 0 | 0 |
| WLED individual pixel slots (U2-U5, 4x80x4) | 1280 | 1280 | 0 | 0 |
| Deep optical & full-input behavior (`optics-and-inputs-verify.mjs`) | 26 | 26 | 0 | 0 |
| Show playback end-to-end: Fable desk (`show-playback-verify.mjs`) | 6 | 6 | 0 | 0 |
| Show playback end-to-end: Gemini desk (`show-playback-verify.mjs`) | 9 | 6 | 3 | 0 |

## Defects Caught & Re-Verified Fixed

| # | Defect caught by `viz-verify` | Evidence before fix | Re-verified after fix |
|---|---|---|---|
| 1 | Mover Ch 9 (`Static gobo`) circular Gobo 1 shake (`78..85`) spun in place with `0.00` motion | First sweep: `shake=0.00` on U1/9=82 | Off-axis spindle rock fixed; circular Gobo 1 shake clearly oscillates (`>0.08` motion) |
| 2 | Mover volumetric beam cone bled below `Y=0` into black void underneath floor slab in `Side` cutaway | Side cutaway: `4,669 px` lit below floor (`maxDiff=12.8`) | World-space room clipping fixed; `UI-05` verifies `0 px` exterior bleed below slab |
| 3 | WLED green pixels desaturated to bright mint (`G=42%, R=34%`) at `lensRadiance=18` under ACES | 1,280-slot sweep: 320/320 green slots peaked at `G=40.7..42.7%` | Recalibrated to `lensRadiance=3`; all 320 green slots pass strict `G>=60%` saturation check |

## 1. Fake DMX API Contract (`http://127.0.0.1:7477`, `ws://127.0.0.1:7477/dmx`)

| Check | Expected | Seen | Status |
|---|---|---|---|
| API-01 | GET / serves HTML page | 200 (2967 bytes) | PASS |
| API-02 | GET /rig matches patch and QXF channel definitions | 5 fixtures (85 ch) + 4 pixel rows verified against QXF | PASS |
| API-03 | WS /dmx broadcasts frames to every connected viewer | 2 viewers received identical 512-byte frame | PASS |
| API-04 | GET /state isolates sources across universes 1..5 and tracks newest | sources "verify-api-a" (U1-U5) and "verify-api-b" (U1) isolated; newest="verify-api-b" | PASS |
| API-05 | Late-joining WS viewer receives cached frames on connect | replayed 22 cached frames | PASS |
| API-06 | 44 fps cap enforced per source without blocking other sources | burst delivered 44/60 (<=44 fps cap), unrelated source "verify-api-a" unblocked | PASS |
| API-07 | Malformed WS payloads rejected cleanly without affecting healthy clients | all 8 invalid cases rejected (invalid JSON:1008, unknown type:1008, non-array data:1008, unpatched universe 6:1008, empty source:1008, short 511-byte array:1008, out-of-range byte 256:1008, negative byte -1:1008); healthy clients intact | PASS |
| API-08 | Disconnecting one viewer does not disrupt remaining viewers | viewer2 continued receiving frames after viewer1 disconnected | PASS |

## 2. Scene, Cameras & Source Selector

| Check | Expected | Seen | Status | Screenshot |
|---|---|---|---|---|
| UI-01 | Zero-DMX room renders cleanly with three.js r187 and zero console/page/HTTP errors | three.js r187, conn="Receiving DMX", meanLuma=34.9, errors=0 | PASS | [ui-01-zero-baseline.png](verify-shots/ui-01-zero-baseline.png) |
| UI-02 | 3 camera presets (Audience, Side, Top) with distinct lens/DoF switchable by button and keys 1-3 | lenses=[22 mm   ƒ/2.8   5.8 m \| 18 mm   ƒ/4   7.1 m \| 22 mm   ƒ/8   8.2 m], keysMatch=true, diffs=36.6/40.1/29.9 | PASS | [ui-02-camera-presets.png](verify-shots/ui-02-camera-presets.png) |
| UI-03 | Source selector lists senders, follows newest, pins chosen source without cross-desk bleed | optionsListed=true, follow=verify-src-red->verify-src-blue, pinned=verify-src-blue, redVsBlueDiff=34.9, pinnedDrift=0.00 | PASS | [ui-03-source-selector.png](verify-shots/ui-03-source-selector.png) |
| UI-04 | Patch panel lists all 9 entries and fixture selection updates camera focus & telemetry | 9 rows verified (Mover:Pan -270.000°   Tilt -95.000°; Haze:Pump 0%   Fan 0%; UV wash:Strobe 0 Hz   Flash 1 ms; Ball:Pan -270.000°   Tilt -180.000°; Strobe:Strobe 0 Hz   Frost 0%) | PASS | [ui-04-patch-telemetry.png](verify-shots/ui-04-patch-telemetry.png) |
| UI-05 | Side cutaway clips Mover volumetric beams & haze to room bounds (0 px bleed below floor slab) | belowFloor changedPx=0 (maxDiff=0.0), interior changedPx=4064 (maxDiff=196.3) | PASS | [ui-05-side-cutaway-clip.png](verify-shots/ui-05-side-cutaway-clip.png) |

## 3. Per-Channel Fixture Verification (Universe 1: 85 channels)

| Fixture | Channel | Name | Expected | Seen | Pass/Fail | Screenshot |
|---|---|---|---|---|---|---|
| Mover | Ch 1 (U1/1) | Pan | Pan across 540 deg (0..255) | 72->128 diff=1.97 (20090px), 128->184 diff=1.09 (11532px) | PASS | [mover-ch01-pan.png](verify-shots/mover-ch01-pan.png) |
| Mover | Ch 2 (U1/2) | Pan fine | 16-bit fine pan LSB (0..255) | Pan fine 0 vs 255: meanDiff=0.065, changedPx(>3)=3854, maxDiff=165.3 | PASS | [mover-ch02-pan-fine.png](verify-shots/mover-ch02-pan-fine.png) |
| Mover | Ch 3 (U1/3) | Tilt | Tilt across 190 deg (0..255) | 64->128 diff=3.22 (19477px), 128->192 diff=5.30 (46815px) | PASS | [mover-ch03-tilt.png](verify-shots/mover-ch03-tilt.png) |
| Mover | Ch 4 (U1/4) | Tilt fine | 16-bit fine tilt LSB (0..255) | Tilt fine 0 vs 255: meanDiff=0.057, changedPx(>3)=3081, maxDiff=109.7 | PASS | [mover-ch04-tilt-fine.png](verify-shots/mover-ch04-tilt-fine.png) |
| Mover | Ch 5 (U1/5) | Pan/Tilt speed | Pan/Tilt speed: 0 fast -> 255 slow (SpeedPanTiltFastSlow) | @220ms distToTarget: fast(0)=0.95 vs slow(245)=2.75; movedFromStart: fast=2.54 vs slow=0.26; slow@1120ms delta=0.64 | PASS | [mover-ch05-pan-tilt-speed.png](verify-shots/mover-ch05-pan-tilt-speed.png) |
| Mover | Ch 6 (U1/6) | Spot: Dimmer | Spot: Dimmer 0%..100% (0..255) | luma 0=34.86 < 128=35.70 < 255=36.12 | PASS | [mover-ch06-spot-dimmer.png](verify-shots/mover-ch06-spot-dimmer.png) |
| Mover | Ch 7 (U1/7) | Spot: Stroboscope | 0-9 Spot: Stroboscope open; 10-250 Spot: Stroboscope, increasing speed; 251-255 Spot: Stroboscope open | 60fps rAF: open0 range=0.01, slow35=2.47Hz (6 edges, range=1.28), fast230=17.9Hz (43 edges, range=1.33), open255 range=0.01 | PASS | [mover-ch07-spot-stroboscope.png](verify-shots/mover-ch07-spot-stroboscope.png) |
| Mover | Ch 8 (U1/8) | Color wheel | 19 capability ranges (0-4 White ... 200-255 Clockwise rotation, speed increasing) | colors=8/8 (all match); splitDiff(W=0.40,R=0.43); spinCCW=0.94, stop=0.00, spinCW=1.05 | PASS | [mover-ch08-color-wheel.png](verify-shots/mover-ch08-color-wheel.png) |
| Mover | Ch 9 (U1/9) | Static gobo | 20 capability ranges (0-7 Open ... 204-255 Counter-clockwise rotation, speed increasing) | diffs 0/1=1.05, 1/3=0.35, 3/8=0.30; shake=0.11, CW=0.73, stop=0.00, CCW=0.75 | PASS | [mover-ch09-static-gobo.png](verify-shots/mover-ch09-static-gobo.png) |
| Mover | Ch 10 (U1/10) | Gobo wheel | 18 capability ranges (0-7 Open ... 204-255 Counter-clockwise rotation, speed increasing) | diffs 0/1=1.21, 1/3=0.36, 3/7=0.60; shake=0.30, CW=0.66, stop=0.00, CCW=1.21 | PASS | [mover-ch10-gobo-wheel.png](verify-shots/mover-ch10-gobo-wheel.png) |
| Mover | Ch 11 (U1/11) | Gobo rotation | 0-7 Rotation stop; 8-129 Gobo 2: Clockwise rotation, speed increasing; 130-133 Rotation stop; 134-255 Gobo 2: Counter-clockwise rotation, speed decreasing | stop0=0.001, CW95=0.216, stop131=0.001, CCW150=0.288, staticCh9Iso=0.001 | PASS | [mover-ch11-gobo-rotation.png](verify-shots/mover-ch11-gobo-rotation.png) |
| Mover | Ch 12 (U1/12) | Focus | Optical focus near -> far (0..255) | 0->128 changedPx=7205 (diff=0.160), 128->255 changedPx=7677 (diff=0.236), 0->255 changedPx=5930 | PASS | [mover-ch12-focus.png](verify-shots/mover-ch12-focus.png) |
| Mover | Ch 13 (U1/13) | Prism | 0-7 White (open); 8-130 Prism; 131-255 Prism: Clockwise rotation, speed increasing | open->prism diff=0.34, staticDrift=0.000, rot210Motion=0.296 | PASS | [mover-ch13-prism.png](verify-shots/mover-ch13-prism.png) |
| Mover | Ch 14 (U1/14) | Wash: Dimmer | Wash: Dimmer 0%..100% (0..255) | luma 0=34.86 < 128=36.24 < 255=36.92 | PASS | [mover-ch14-wash-dimmer.png](verify-shots/mover-ch14-wash-dimmer.png) |
| Mover | Ch 15 (U1/15) | Wash: Stroboscope | 0-9 Wash: Stroboscope open; 10-250 Wash: Stroboscope, increasing speed; 251-255 Wash: Stroboscope open | 60fps rAF: open0 range=0.00, slow35=2.47Hz (6 edges), fast230=18.09Hz (44 edges), open255 range=0.00 | PASS | [mover-ch15-wash-stroboscope.png](verify-shots/mover-ch15-wash-stroboscope.png) |
| Mover | Ch 16 (U1/16) | Red | Red 0..255 (red output) | luma 0=34.86 -> 128=35.14 -> 255=35.27, added R:81% G:11% B:8%, changedPx=10757 | PASS | [mover-ch16-red.png](verify-shots/mover-ch16-red.png) |
| Mover | Ch 17 (U1/17) | Green | Green 0..255 (green output) | luma 0=34.86 -> 128=35.57 -> 255=35.91, added R:17% G:69% B:15%, changedPx=11546 | PASS | [mover-ch17-green.png](verify-shots/mover-ch17-green.png) |
| Mover | Ch 18 (U1/18) | Blue | Blue 0..255 (blue output) | luma 0=34.86 -> 128=34.97 -> 255=35.02, added R:12% G:4% B:84%, changedPx=10460 | PASS | [mover-ch18-blue.png](verify-shots/mover-ch18-blue.png) |
| Mover | Ch 19 (U1/19) | White | White 0..255 (white output) | luma 0=34.86 -> 128=35.80 -> 255=36.28, added R:34% G:33% B:33%, changedPx=13551 | PASS | [mover-ch19-white.png](verify-shots/mover-ch19-white.png) |
| Mover | Ch 20 (U1/20) | Colour temperature | 0-255: Colour temperature | R/B ratio 0=1.04 -> 255=2.28, changedPx=13737, meanDiff=0.44 | PASS | [mover-ch20-colour-temperature.png](verify-shots/mover-ch20-colour-temperature.png) |
| Mover | Ch 21 (U1/21) | Color macro | 17 capability ranges (0-10 No function ... 201-255 Colour transition, increasing speed) | R=true G=true B=true, change175=0.56, transition230=0.53 | PASS | [mover-ch21-color-macro.png](verify-shots/mover-ch21-color-macro.png) |
| Mover | Ch 22 (U1/22) | Colour Sequences | 9 capability ranges (0-24 No function ... 201-255 Automatic colour sequence, gobo (sound control, from sound control to high microphone sensitivity)) | Seq1(38) motion=0.46, Seq6(165) motion=1.18 | PASS | [mover-ch22-colour-sequences.png](verify-shots/mover-ch22-colour-sequences.png) |
| Mover | Ch 23 (U1/23) | Automatic Shows & Reset | 12 capability ranges (0-10 No function ... 241-255 No function) | Show1(15) motion=9.58, Show5(55) motion=6.28, Reset(235 @3.4s) delta=1.95 | PASS | [mover-ch23-automatic-shows-reset.png](verify-shots/mover-ch23-automatic-shows-reset.png) |
| Haze | Ch 1 (U1/25) | Haze | 0-255: Amount of haze 0-100 % | roomHaze 0.58% -> 1.99% -> 1.77% (@+10s); beamROI(7989px) 45.6 -> 64.4 -> 61.7 | PASS | [haze-ch01-haze.png](verify-shots/haze-ch01-haze.png) |
| Haze | Ch 2 (U1/26) | Fan Speed | 0-255: Fan speed 0-100 % | Fan 0 vs 255: meanDiff=12.73, changedPx=172284, maxDiff=142.7 | PASS | [haze-ch02-fan-speed.png](verify-shots/haze-ch02-fan-speed.png) |
| UV wash | Ch 1 (U1/27) | Dimmer | Dimmer 0%..100% (0..255) | luma 0=34.87 < 128=35.24 < 255=35.59, added R:23% G:1% B:76% | PASS | [uv-ch01-dimmer.png](verify-shots/uv-ch01-dimmer.png) |
| UV wash | Ch 2 (U1/28) | Strobe | Strobe shutter: 0 open, increasing rate slow -> fast | 60fps rAF: open0 range=0.00, slow35=3.29Hz (8 edges), fast220(Dur=4)=21.01Hz (51 edges), overlap(220,Dur=128) range=0.00 | PASS | [uv-ch02-strobe.png](verify-shots/uv-ch02-strobe.png) |
| UV wash | Ch 3 (U1/29) | Duration | 0-255: Flash duration (1ms to 510ms) | Dur=5 meanLuma=34.89 (1/18 lit) vs Dur=255 meanLuma=35.60 (18/18 lit) | PASS | [uv-ch03-duration.png](verify-shots/uv-ch03-duration.png) |
| UV wash | Ch 4 (U1/30) | Sound | 0-5 Sound control OFF (Mic Sensitivity); 6-255 Sound control ON Low -> High (Mic Sensitivity) | mic=true; Sound=0 range=0.00 vs Sound=220 range=0.75 (6 edges, 1.86Hz), maxDiff=2.25; tel="Strobe 0 Hz   Flash 1 ms Mic 0%   Sensitivity 86%" | PASS | [uv-ch04-sound.png](verify-shots/uv-ch04-sound.png) |
| Ball | Ch 1 (U1/31) | Pan | Pan across 540 deg (0..255) | 64->128 diff=8.09 (124412px), 128->192 diff=8.88 (97009px) | PASS | [ball-ch01-pan.png](verify-shots/ball-ch01-pan.png) |
| Ball | Ch 2 (U1/32) | Pan Fine | 16-bit fine pan LSB (0..255) | Pan Fine 0 vs 255: meanDiff=1.608, changedPx(>3)=31750, maxDiff=235.0 | PASS | [ball-ch02-pan-fine.png](verify-shots/ball-ch02-pan-fine.png) |
| Ball | Ch 3 (U1/33) | Tilt | 0-191 Fixed position; 192-222 Endless rotation CW, fast to slow; 223-224 Stop; 225-255 Endless rotation CCW, slow to fast | fixed diffs 32/96=4.91, 96/170=4.38; CW196=32.13, stop223=0.00, CCW252=6.57 | PASS | [ball-ch03-tilt.png](verify-shots/ball-ch03-tilt.png) |
| Ball | Ch 4 (U1/34) | Tilt Fine | 16-bit fine tilt LSB (0..255) | Tilt Fine 0 vs 255: meanDiff=0.837, changedPx(>3)=22371, maxDiff=224.7 | PASS | [ball-ch04-tilt-fine.png](verify-shots/ball-ch04-tilt-fine.png) |
| Ball | Ch 5 (U1/35) | Pan/Tilt Speed | Pan/Tilt speed: 0 slow -> 255 fast (SpeedPanTiltSlowFast) | @220ms distToTarget: fast(255)=5.29 vs slow(10)=5.38; movedFromStart: fast=6.21 vs slow=4.87; slow@1120ms delta=5.77 | PASS | [ball-ch05-pan-tilt-speed.png](verify-shots/ball-ch05-pan-tilt-speed.png) |
| Ball | Ch 6 (U1/36) | Master Dimmer | Master Dimmer 0%..100% (0..255) | luma 0=34.87 < 128=36.51 < 255=37.53 | PASS | [ball-ch06-master-dimmer.png](verify-shots/ball-ch06-master-dimmer.png) |
| Ball | Ch 7 (U1/37) | Strobe | 0-9 No function; 10-255 Strobe effect, slow to fast | 60fps rAF: open0 range=0.00, slow35=2.88Hz (7 edges), fast230=17.69Hz (43 edges) | PASS | [ball-ch07-strobe.png](verify-shots/ball-ch07-strobe.png) |
| Ball | Ch 8 (U1/38) | Red LED 1 | Red LED 1 0..255 (red output) | changedPx=5218, maxDiff=102, added R:95% G:1% B:4%, centroid=(506,461) | PASS | [ball-ch08-red-led1.png](verify-shots/ball-ch08-red-led1.png) |
| Ball | Ch 9 (U1/39) | Green LED 1 | Green LED 1 0..255 (green output) | changedPx=5278, maxDiff=153, added R:4% G:93% B:3%, centroid=(506,458) | PASS | [ball-ch09-green-led1.png](verify-shots/ball-ch09-green-led1.png) |
| Ball | Ch 10 (U1/40) | Blue LED 1 | Blue LED 1 0..255 (blue output) | changedPx=5231, maxDiff=80, added R:0% G:0% B:99%, centroid=(506,462) | PASS | [ball-ch10-blue-led1.png](verify-shots/ball-ch10-blue-led1.png) |
| Ball | Ch 11 (U1/41) | White LED 1 | White LED 1 0..255 (white output) | changedPx=5589, maxDiff=220, added R:33% G:33% B:33%, centroid=(506,463) | PASS | [ball-ch11-white-led1.png](verify-shots/ball-ch11-white-led1.png) |
| Ball | Ch 12 (U1/42) | Red LED 2 | Red LED 2 0..255 (red output) | changedPx=6779, maxDiff=240, added R:82% G:8% B:10%, centroid=(328,195) | PASS | [ball-ch12-red-led2.png](verify-shots/ball-ch12-red-led2.png) |
| Ball | Ch 13 (U1/43) | Green LED 2 | Green LED 2 0..255 (green output) | changedPx=6872, maxDiff=241, added R:9% G:81% B:10%, centroid=(332,198) | PASS | [ball-ch13-green-led2.png](verify-shots/ball-ch13-green-led2.png) |
| Ball | Ch 14 (U1/44) | Blue LED 2 | Blue LED 2 0..255 (blue output) | changedPx=6819, maxDiff=239, added R:9% G:6% B:85%, centroid=(330,196) | PASS | [ball-ch14-blue-led2.png](verify-shots/ball-ch14-blue-led2.png) |
| Ball | Ch 15 (U1/45) | White LED 2 | White LED 2 0..255 (white output) | changedPx=7206, maxDiff=241, added R:33% G:33% B:34%, centroid=(342,205) | PASS | [ball-ch15-white-led2.png](verify-shots/ball-ch15-white-led2.png) |
| Ball | Ch 16 (U1/46) | Red LED 3 | Red LED 3 0..255 (red output) | changedPx=16749, maxDiff=99, added R:96% G:0% B:3%, centroid=(238,454) | PASS | [ball-ch16-red-led3.png](verify-shots/ball-ch16-red-led3.png) |
| Ball | Ch 17 (U1/47) | Green LED 3 | Green LED 3 0..255 (green output) | changedPx=16972, maxDiff=147, added R:1% G:96% B:3%, centroid=(241,453) | PASS | [ball-ch17-green-led3.png](verify-shots/ball-ch17-green-led3.png) |
| Ball | Ch 18 (U1/48) | Blue LED 3 | Blue LED 3 0..255 (blue output) | changedPx=16796, maxDiff=79, added R:0% G:0% B:100%, centroid=(237,455) | PASS | [ball-ch18-blue-led3.png](verify-shots/ball-ch18-blue-led3.png) |
| Ball | Ch 19 (U1/49) | White LED 3 | White LED 3 0..255 (white output) | changedPx=18124, maxDiff=216, added R:33% G:33% B:33%, centroid=(235,456) | PASS | [ball-ch19-white-led3.png](verify-shots/ball-ch19-white-led3.png) |
| Ball | Ch 20 (U1/50) | Red LED 4 | Red LED 4 0..255 (red output) | changedPx=5148, maxDiff=52, added R:96% G:0% B:4%, centroid=(468,471) | PASS | [ball-ch20-red-led4.png](verify-shots/ball-ch20-red-led4.png) |
| Ball | Ch 21 (U1/51) | Green LED 4 | Green LED 4 0..255 (green output) | changedPx=5198, maxDiff=55, added R:0% G:98% B:2%, centroid=(468,470) | PASS | [ball-ch21-green-led4.png](verify-shots/ball-ch21-green-led4.png) |
| Ball | Ch 22 (U1/52) | Blue LED 4 | Blue LED 4 0..255 (blue output) | changedPx=5154, maxDiff=51, added R:0% G:0% B:100%, centroid=(468,470) | PASS | [ball-ch22-blue-led4.png](verify-shots/ball-ch22-blue-led4.png) |
| Ball | Ch 23 (U1/53) | White LED 4 | White LED 4 0..255 (white output) | changedPx=5477, maxDiff=153, added R:33% G:33% B:33%, centroid=(468,470) | PASS | [ball-ch23-white-led4.png](verify-shots/ball-ch23-white-led4.png) |
| Ball | Ch 24 (U1/54) | Red LED 5 | Red LED 5 0..255 (red output) | changedPx=4542, maxDiff=240, added R:84% G:7% B:9%, centroid=(377,208) | PASS | [ball-ch24-red-led5.png](verify-shots/ball-ch24-red-led5.png) |
| Ball | Ch 25 (U1/55) | Green LED 5 | Green LED 5 0..255 (green output) | changedPx=4601, maxDiff=240, added R:8% G:82% B:10%, centroid=(380,210) | PASS | [ball-ch25-green-led5.png](verify-shots/ball-ch25-green-led5.png) |
| Ball | Ch 26 (U1/56) | Blue LED 5 | Blue LED 5 0..255 (blue output) | changedPx=4566, maxDiff=240, added R:8% G:5% B:86%, centroid=(378,208) | PASS | [ball-ch26-blue-led5.png](verify-shots/ball-ch26-blue-led5.png) |
| Ball | Ch 27 (U1/57) | White LED 5 | White LED 5 0..255 (white output) | changedPx=4832, maxDiff=240, added R:33% G:33% B:34%, centroid=(386,215) | PASS | [ball-ch27-white-led5.png](verify-shots/ball-ch27-white-led5.png) |
| Ball | Ch 28 (U1/58) | Red LED 6 | Red LED 6 0..255 (red output) | changedPx=5221, maxDiff=102, added R:95% G:1% B:4%, centroid=(506,461) | PASS | [ball-ch28-red-led6.png](verify-shots/ball-ch28-red-led6.png) |
| Ball | Ch 29 (U1/59) | Green LED 6 | Green LED 6 0..255 (green output) | changedPx=5280, maxDiff=153, added R:4% G:93% B:3%, centroid=(506,458) | PASS | [ball-ch29-green-led6.png](verify-shots/ball-ch29-green-led6.png) |
| Ball | Ch 30 (U1/60) | Blue LED 6 | Blue LED 6 0..255 (blue output) | changedPx=5233, maxDiff=80, added R:0% G:0% B:99%, centroid=(506,462) | PASS | [ball-ch30-blue-led6.png](verify-shots/ball-ch30-blue-led6.png) |
| Ball | Ch 31 (U1/61) | White LED 6 | White LED 6 0..255 (white output) | changedPx=5589, maxDiff=220, added R:33% G:33% B:33%, centroid=(506,463) | PASS | [ball-ch31-white-led6.png](verify-shots/ball-ch31-white-led6.png) |
| Ball | Ch 32 (U1/62) | Red LED 7 | Red LED 7 0..255 (red output) | changedPx=11672, maxDiff=91, added R:96% G:0% B:4%, centroid=(711,460) | PASS | [ball-ch32-red-led7.png](verify-shots/ball-ch32-red-led7.png) |
| Ball | Ch 33 (U1/63) | Green LED 7 | Green LED 7 0..255 (green output) | changedPx=11807, maxDiff=134, added R:1% G:97% B:2%, centroid=(711,460) | PASS | [ball-ch33-green-led7.png](verify-shots/ball-ch33-green-led7.png) |
| Ball | Ch 34 (U1/64) | Blue LED 7 | Blue LED 7 0..255 (blue output) | changedPx=11694, maxDiff=76, added R:0% G:0% B:100%, centroid=(711,460) | PASS | [ball-ch34-blue-led7.png](verify-shots/ball-ch34-blue-led7.png) |
| Ball | Ch 35 (U1/65) | White LED 7 | White LED 7 0..255 (white output) | changedPx=12443, maxDiff=200, added R:33% G:33% B:34%, centroid=(711,460) | PASS | [ball-ch35-white-led7.png](verify-shots/ball-ch35-white-led7.png) |
| Ball | Ch 36 (U1/66) | Red LED 8 | Red LED 8 0..255 (red output) | changedPx=6440, maxDiff=229, added R:80% G:9% B:11%, centroid=(706,214) | PASS | [ball-ch36-red-led8.png](verify-shots/ball-ch36-red-led8.png) |
| Ball | Ch 37 (U1/67) | Green LED 8 | Green LED 8 0..255 (green output) | changedPx=6535, maxDiff=230, added R:10% G:78% B:12%, centroid=(702,216) | PASS | [ball-ch37-green-led8.png](verify-shots/ball-ch37-green-led8.png) |
| Ball | Ch 38 (U1/68) | Blue LED 8 | Blue LED 8 0..255 (blue output) | changedPx=6489, maxDiff=228, added R:10% G:7% B:84%, centroid=(705,215) | PASS | [ball-ch38-blue-led8.png](verify-shots/ball-ch38-blue-led8.png) |
| Ball | Ch 39 (U1/69) | White LED 8 | White LED 8 0..255 (white output) | changedPx=6843, maxDiff=230, added R:32% G:33% B:34%, centroid=(692,222) | PASS | [ball-ch39-white-led8.png](verify-shots/ball-ch39-white-led8.png) |
| Ball | Ch 40 (U1/70) | Red LED 9 | Red LED 9 0..255 (red output) | changedPx=8568, maxDiff=222, added R:79% G:10% B:11%, centroid=(556,106) | PASS | [ball-ch40-red-led9.png](verify-shots/ball-ch40-red-led9.png) |
| Ball | Ch 41 (U1/71) | Green LED 9 | Green LED 9 0..255 (green output) | changedPx=8713, maxDiff=222, added R:11% G:76% B:13%, centroid=(554,112) | PASS | [ball-ch41-green-led9.png](verify-shots/ball-ch41-green-led9.png) |
| Ball | Ch 42 (U1/72) | Blue LED 9 | Blue LED 9 0..255 (blue output) | changedPx=8644, maxDiff=221, added R:10% G:8% B:82%, centroid=(556,105) | PASS | [ball-ch42-blue-led9.png](verify-shots/ball-ch42-blue-led9.png) |
| Ball | Ch 43 (U1/73) | White LED 9 | White LED 9 0..255 (white output) | changedPx=9158, maxDiff=223, added R:32% G:33% B:34%, centroid=(551,124) | PASS | [ball-ch43-white-led9.png](verify-shots/ball-ch43-white-led9.png) |
| Ball | Ch 44 (U1/74) | Red LED 10 | Red LED 10 0..255 (red output) | changedPx=31537, maxDiff=129, added R:88% G:5% B:7%, centroid=(669,451) | PASS | [ball-ch44-red-led10.png](verify-shots/ball-ch44-red-led10.png) |
| Ball | Ch 45 (U1/75) | Green LED 10 | Green LED 10 0..255 (green output) | changedPx=31675, maxDiff=193, added R:24% G:60% B:16%, centroid=(662,447) | PASS | [ball-ch45-green-led10.png](verify-shots/ball-ch45-green-led10.png) |
| Ball | Ch 46 (U1/76) | Blue LED 10 | Blue LED 10 0..255 (blue output) | changedPx=31556, maxDiff=112, added R:4% G:1% B:95%, centroid=(673,453) | PASS | [ball-ch46-blue-led10.png](verify-shots/ball-ch46-blue-led10.png) |
| Ball | Ch 47 (U1/77) | White LED 10 | White LED 10 0..255 (white output) | changedPx=32463, maxDiff=240, added R:33% G:33% B:34%, centroid=(677,457) | PASS | [ball-ch47-white-led10.png](verify-shots/ball-ch47-white-led10.png) |
| Ball | Ch 48 (U1/78) | Scenes/Programmes | 18 capability ranges (0-49 No function ... 250-255 Sound control) | Red=true, Green=true, Cyan=true, Prog1(145) motion=0.45 | PASS | [ball-ch48-scenes-programmes.png](verify-shots/ball-ch48-scenes-programmes.png) |
| Ball | Ch 49 (U1/79) | Microphone Sensitivity | 0-255: Sensitivity of the built-in microphone | mic=true; MicSens=0 range=0.000 motion=0.000 vs MicSens=255 range=1.080 motion=1.036, maxDiff=2.49 | PASS | [ball-ch49-microphone-sensitivity.png](verify-shots/ball-ch49-microphone-sensitivity.png) |
| Strobe | Ch 1 (U1/81) | Red | Red 0..255 (red output) | luma 0=34.88 -> 128=46.24 -> 255=52.69, added R:94% G:2% B:4% | PASS | [strobe-ch01-red.png](verify-shots/strobe-ch01-red.png) |
| Strobe | Ch 2 (U1/82) | Green | Green 0..255 (green output) | luma 0=34.88 -> 128=78.28 -> 255=103.78, added R:8% G:83% B:8% | PASS | [strobe-ch02-green.png](verify-shots/strobe-ch02-green.png) |
| Strobe | Ch 3 (U1/83) | Blue | Blue 0..255 (blue output) | luma 0=34.88 -> 128=38.66 -> 255=40.95, added R:1% G:1% B:98% | PASS | [strobe-ch03-blue.png](verify-shots/strobe-ch03-blue.png) |
| Strobe | Ch 4 (U1/84) | Warm white | 0-255: Increasing brightness 0-100% | luma 0=34.88 -> 128=66.66 -> 255=88.67, added R:48% G:32% B:19% (R/B=2.50 vs Cold R/B=0.94) | PASS | [strobe-ch04-warm-white.png](verify-shots/strobe-ch04-warm-white.png) |
| Strobe | Ch 5 (U1/85) | Cold white | 0-255: Increasing brightness 0-100% | luma 0=34.88 -> 128=83.17 -> 255=112.55, added R:32% G:33% B:34% (R/B=0.94 vs Warm R/B=2.50) | PASS | [strobe-ch05-cold-white.png](verify-shots/strobe-ch05-cold-white.png) |
| Strobe | Ch 6 (U1/86) | Strobe | 0-8 No function; 9-255 Strobe effect with increasing speed | 60fps rAF: open0 range=0.01, slow35=3.33Hz (8 edges), fast230=22.2Hz (54 edges) | PASS | [strobe-ch06-strobe.png](verify-shots/strobe-ch06-strobe.png) |
| Strobe | Ch 7 (U1/87) | Frost | 0-255: Increasing frost effect 0-100% | 0->128 changedPx=351623 (diff=3.93), 128->255 changedPx=324256 (diff=3.70), 0->255 changedPx=494140 | PASS | [strobe-ch07-frost.png](verify-shots/strobe-ch07-frost.png) |

## 4. Pixel Rows Verification (Universes 2-5: 4 x 80 RGBW = 1,280 channels)

Per-slot index of all 1,280 individual slots tested one byte at a time: [verify/wled-1280-slots.md](verify/wled-1280-slots.md). Simultaneous 4-row check: [pixels-all4-simultaneous.png](verify-shots/pixels-all4-simultaneous.png).

| Fixture | Channel | Name | Expected | Seen | Pass/Fail | Screenshot |
|---|---|---|---|---|---|---|
| Row 1 | U2/1-320 (80 RGBW) | 80 x RGBW | U2/1-320: 80 RGBW pixels on ceiling strip, independent R/G/B/W and px 1/40/80 addressing | R=true G=true B=true W=true; px centroids start=(267,176) mid=(522,162) end=(837,145) \| 1-byte sweep: 320/320 PASS (X=45.9..963.8px, step=11.62px, maxLinErr=0.5px, HUD="80 / 80 pixels lit") | PASS | [pixels-row-1-u2.png](verify-shots/pixels-row-1-u2.png), [pixels-row-1-u2-strip.png](verify-shots/pixels-row-1-u2-strip.png) |
| Row 2 | U3/1-320 (80 RGBW) | 80 x RGBW | U3/1-320: 80 RGBW pixels on ceiling strip, independent R/G/B/W and px 1/40/80 addressing | R=true G=true B=true W=true; px centroids start=(232,165) mid=(507,148) end=(858,127) \| 1-byte sweep: 320/320 PASS (X=45.9..964.1px, step=11.62px, maxLinErr=0.4px, HUD="80 / 80 pixels lit") | PASS | [pixels-row-2-u3.png](verify-shots/pixels-row-2-u3.png), [pixels-row-2-u3-strip.png](verify-shots/pixels-row-2-u3-strip.png) |
| Row 3 | U4/1-320 (80 RGBW) | 80 x RGBW | U4/1-320: 80 RGBW pixels on ceiling strip, independent R/G/B/W and px 1/40/80 addressing | R=true G=true B=true W=true; px centroids start=(188,151) mid=(489,131) end=(883,105) \| 1-byte sweep: 320/320 PASS (X=45.9..964.1px, step=11.62px, maxLinErr=0.4px, HUD="80 / 80 pixels lit") | PASS | [pixels-row-3-u4.png](verify-shots/pixels-row-3-u4.png), [pixels-row-3-u4-strip.png](verify-shots/pixels-row-3-u4-strip.png) |
| Row 4 | U5/1-320 (80 RGBW) | 80 x RGBW | U5/1-320: 80 RGBW pixels on ceiling strip, independent R/G/B/W and px 1/40/80 addressing | R=true G=true B=true W=true; px centroids start=(136,134) mid=(467,109) end=(917,75) \| 1-byte sweep: 320/320 PASS (X=45.9..964.1px, step=11.62px, maxLinErr=0.4px, HUD="80 / 80 pixels lit") | PASS | [pixels-row-4-u5.png](verify-shots/pixels-row-4-u5.png), [pixels-row-4-u5-strip.png](verify-shots/pixels-row-4-u5-strip.png) |

## 5. Open Hardware Calibration Notes (Non-QXF)

| Area | Verified against QXF / spec | Requires physical unit measurement |
|---|---|---|
| Auto shows & colour sequences (Mover Ch 22-23, Ball Ch 48) | Capability ranges, DMX band switching, motion and 3s reset timing verified | Exact maker firmware cue choreography per show number is undocumented in QXF |
| Optical photometry (RGBW lumen ratios, exact beam-angle falloff) | Color separation, dimmer monotonicity, frost diffusion, CTO warmth shift, focus blur verified | Real diode flux ratios and garage wall/floor albedo curves |
| Beam Ball physical LED numbering (LED 1-10) | 10 distinct lens heads across sides A/B with 40 independent RGBW channels verified | Exact physical lens-to-channel order on the real dome |

## 6. Deep Optical & Full-Input Verification (`verify/optics-and-inputs-verify.mjs`, 26/26 PASS)

Run on an isolated private relay (`RIG_PORT=0`) with 60 fps hardware WebGL (macOS Metal ANGLE) and matched in-browser rAF frame pairs. Raw JSON: [verify/optics-and-inputs-results.json](verify/optics-and-inputs-results.json).

| Subsystem | What was measured optically | Measured result | Status | Evidence |
|---|---|---|---|---|
| Mover Focus (`Ch 12`) near throw (~2.6 m floor) | Sharpness curve across `Focus=0,50,101,150,200,255` | Peaks cleanly at `Focus=101` (`lapRms=43.00`, `edge=1.220`) vs `0` (`21.13`) and `255` (`17.29`) | PASS | [deep-focus-floor.png](verify-shots/deep-focus-floor.png) |
| Mover Focus (`Ch 12`) far throw (~9.54 m wall, `Tilt=235`) | Optimal focus shifts upward with throw distance | Peaks cleanly at `Focus=219` (`lapRms=18.89`, `edge=0.519`) vs `0` (`3.30`), `101` (`4.23`), `255` (`11.69`) | PASS | [deep-focus-far.png](verify-shots/deep-focus-far.png) |
| All 15 Mover Gobos (`Ch 9` 8 static + `Ch 10` 7 rotating) | Load and project every QXF gobo SVG/PNG with 0 network errors | 15/15 distinct patterns (`minDiff=1,814 px`, 0 missing) | PASS | [deep-all-15-gobos.png](verify-shots/deep-all-15-gobos.png) |
| Mover Gobo Rotation (`Ch 11`, `ActsOn=9`) | Signed angular velocity (CW/CCW slow/fast), stops, `ActsOn=9` isolation, dual-wheel, shake, wheel spins | Stop `0`/`131`=`0 px`; CW slow `25`=`+76.3°/s`, CW fast `115`=`+449.8°/s`; CCW fast `145`=`-465.5°/s`, CCW slow `245`=`-54.6°/s`; static `Ch 9` untouched (`0 px`); dual-wheel (`1,279 px`), shake (`1,243`/`2,355 px`), wheel spins (`2,634`/`2,792 px`) | PASS | [deep-gobo-rotation-strip.png](verify-shots/deep-gobo-rotation-strip.png) |
| Mover 3-Facet Prism Split (`Ch 13`) | Floor 3-lobe beam expansion, static hold, CW slow/fast spin, volumetric haze split | Width `1.25x` (`63px -> 75px`), 3rd harmonic `0.414`, static hold `0 px`; CW slow `145`=`+55.7°/s`, CW fast `215`=`+345.3°/s`; haze diff `2,455 px` | PASS | [deep-prism-floor-compare.png](verify-shots/deep-prism-floor-compare.png), [deep-prism-haze-open.png](verify-shots/deep-prism-haze-open.png), [deep-prism-haze-split.png](verify-shots/deep-prism-haze-split.png) |
| Mover remaining channels (`Ch 1..8, 14..23`) | 16-bit Pan/Tilt fine, `FastSlow` speed polarity, Spot/Wash strobes, half-color wheel + spin/stop, Wash CTO, Macro, Seq, Auto Show, 3 s Reset hold | Fine shifts telemetry; speed `0` (`198°`) >> `240` (`11.4°`); Spot strobe `4.52 / 17.28 Hz`, Wash `4.48 / 17.03 Hz`; half-color split + spin/stop; CTO `R/B 1.026 -> 1.285`; Reset holds at 1.2 s, homes by 3.5 s | PASS | `optics-and-inputs-results.json` |
| Hazer (`Ch 25..26`) | Pump + Fan plume & room density persistence | `offVsFan255=149,035 px`, `fan0Vs255=168,940 px`, room haze `0.75% -> 1.17% -> 1.22%` after pump off | PASS | `optics-and-inputs-results.json` |
| Cameo UV (`Ch 27..30`) | Dimmer monotonic, Strobe slow<fast, Duration duty, Sound+Mic trigger | Luma `34.26 < 34.43 < 34.59`; strobe `6.58 < 14.81 Hz`; Duration delta `+0.317`; Sound range `0.334` @ `2.29 Hz` | PASS | `optics-and-inputs-results.json` |
| Beam Ball 100 Quad (`Ch 31..79`) | 16-bit fine, `SlowFast` polarity, endless tilt CW/Stop/CCW, Strobe, all 10 RGBW heads, Scenes, Programme 1, Sound+Mic | Speed `255` (`189°`) >> `10` (`9.2°`); endless tilt `+159.5° / +42.4° / 0° / -34.2° / -248.1°`; strobe `5.0 / 17.03 Hz`; 10/10 heads lit; Scene `2,186 px`, Prog 1 `2,364 px`, Sound `3,544 px` | PASS | `optics-and-inputs-results.json` |
| Eurolite Strobe Frost (`Ch 81..87`) | RGB + WW vs CW tint + Frost diffuser + Strobe cadence | WW `R/B=2.854` vs CW `0.883`; Frost `0->255` diff `35,879 px`; Strobe `0 / 5.83 / 19.27 Hz` | PASS | [deep-strobe-frost-compare.png](verify-shots/deep-strobe-frost-compare.png) |
| WLED 4x80 RGBW (`U2..U5`) | Simultaneous R/G/B/W segments on all 4 rows | `62,012 / 67,144 / 74,007 / 71,151 px` | PASS | `optics-and-inputs-results.json` |

Viewer UI note: no haze/volumetric sliders exist yet (`sliderCount: 0`, `mentionsHazeControl: false`); the owner's request for stronger haze and exposed volumetric parameters was forwarded to `viz-codex` (tuios #85).

## 7. Show-Programming End-to-End Verification (`verify/show-playback-verify.mjs`)

Tested both desks (`fable` and `gemini` from `../wip-386/research/386-apc-midi`) against the live 3D visualizer on a private relay (`RIG_PORT=0`). Raw JSON: [verify/show-playback-results.json](verify/show-playback-results.json).

| Desk | Show | Looks verified | Hidden-tab playback | Status | Screenshots |
|---|---|---|---|---|---|
| `fable` | Example show (5 looks: Intro, Build, Drop, Break, Outro) | 5/5 looks match DMX + 3D canvas (mover color/gobo/prism/pan-tilt, ball motion/RGBW, WLED chases, UV, strobe) | PASS (`distinctMoverPan=[102,179]`, `distinctRow2Frames=20`, `14,481 px` live canvas motion) | PASS | [show-fable-1-intro.png](verify-shots/show-fable-1-intro.png), [show-fable-2-build.png](verify-shots/show-fable-2-build.png), [show-fable-3-drop.png](verify-shots/show-fable-3-drop.png), [show-fable-4-break.png](verify-shots/show-fable-4-break.png), [show-fable-5-outro.png](verify-shots/show-fable-5-outro.png) |
| `gemini` | Owner Rig Midnight Drive (7 looks: `lk0`..`lk6`) | Foreground look switching, motion & WLED rows work; 2 look/fade defects found below | FAIL: freezes when tab is hidden (`beatDelta=0.22`, `distinctMoverPan=[92]`, `distinctRow2Frames=1`) | 3 DEFECTS | [show-gemini-lk0-intro-warm.png](verify-shots/show-gemini-lk0-intro-warm.png), [show-gemini-lk1-build-wave.png](verify-shots/show-gemini-lk1-build-wave.png), [show-gemini-lk2-uv-stripes.png](verify-shots/show-gemini-lk2-uv-stripes.png), [show-gemini-lk3-full-drop.png](verify-shots/show-gemini-lk3-full-drop.png), [show-gemini-lk4-uv-break.png](verify-shots/show-gemini-lk4-uv-break.png), [show-gemini-lk5-white-peak.png](verify-shots/show-gemini-lk5-white-peak.png), [show-gemini-lk6-warm-outro.png](verify-shots/show-gemini-lk6-warm-outro.png) |

### Confirmed Gemini Desk Defects (`../wip-386/research/386-apc-midi/gemini/prototype.html`)

| Severity | Line(s) | Defect | Evidence |
|---|---|---|---|
| HIGH | `4839` | Hidden-tab playback freeze: `tick(now)` runs only via `requestAnimationFrame` with no Worker / timer fallback | Over 2 s hidden, `beatDelta=0.22`, `framesSentDelta=4`, `distinctMoverPan=[92]`, `distinctRow2Frames=1` |
| HIGH | `1975-1985` | Discrete-channel fade interpolation: `evaluateMixer()` linearly interpolates all `showTarget` channels during look fades instead of snapping stepped channels | Caught mid-fade sweeping `colorWhl: 126->2` (`59`), `gobo1: 28->0` (`13`), `prism: 190->0` (`87`), `ball.tilt: 252->96` (`167`), `uv.strobe: 165->0` (`76`) |
| MEDIUM | `1970` | Stale `uv.strobe=165` leaks into `lk5-white-peak` (`if (c.guarded && !(k in liveShow)) continue`); plus `st_uv_2` uses `strobe=165` (~19.3 Hz) + `duration=160` (~320 ms) = 100% duty (steady UV, not strobe) | `lk5-white-peak` omits UV yet retains `U1/28=165` from `lk4-uv-break` |
