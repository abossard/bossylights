# Garage rig viewer

The viewer draws the garage rig in 3D from DMX values: fixtures, beams, haze, pixels, room and cameras.

The viewer has no data source now. W20 connects it to the engine. Until then, the page shows no rig. `connect()` in [app.mjs](app.mjs) is the single place that gives the rig and its DMX.

| View | Control |
|---|---|
| Audience, side, top | Camera buttons or keys 1, 2, 3 |
| Fixture close-up and live readings | Select a row in Patch |
| Change angle or distance | Drag the picture or scroll |
| Sound-controlled fixtures | Enable microphone in the viewer and set the fixture's DMX sound channel |

## Patch

| Universe | Address | Fixture | Mode |
|---|---:|---|---|
| 1 | 1 | Varytec Hero Spot Wash 140 | 23 Channel |
| 1 | 25 | Stairville Hz-200 | Default |
| 1 | 27 | Cameo Thunder Wash 600 UV | 4 Channel |
| 1 | 31 | Stairville Beam Ball 100 Quad | 49-Channel |
| 1 | 81 | Eurolite LED IP PIX Strobe Frost | 7 Channel |
| 2–5 | 1 | One 80-pixel RGBW strip per universe | 320 slots per row |

## Signal path

```mermaid
flowchart LR
  E["DMX input"] --> D["Fixture runtime"]
  Q["Scene and QXF"] --> D
  D --> P["Lights, motors,<br/>lens and haze"]
  E --> W["320 RGBW pixels"]
  P --> C["Garage camera"]
  W --> C
```

## Change the room or rig

Edit [scene.json](scene.json). Coordinates are metres, Y is up, the floor is Y=0 and the room is centred in X and Z. Negative Z is the stage end. Rotations are local XYZ Euler angles in degrees. Each camera specifies a position, target, up vector, focal length in millimetres, aperture as an f-number and focus distance in metres.

| Module | Responsibility |
|---|---|
| [stage.mjs](stage.mjs) | The garage as one module: renderer, room, fixtures, cameras and pipeline. A host gives bytes, the stage draws them |
| [qxf.mjs](qxf.mjs), [fixture-runtime.mjs](fixture-runtime.mjs) | Read mode slots, capabilities, heads and physical limits. Integrate axes, wheels, shutters, programs and air density for each source. |
| [fixture-model.mjs](fixture-model.mjs), [beams.mjs](beams.mjs) | Build the fixture housings, project gobos and prism facets, integrate light scattered by haze up to the first opaque surface |
| [room.mjs](room.mjs), [pixels.mjs](pixels.mjs) | Build the garage, cut away walls outside the camera, place RGBW lenses and illuminate the room |
| [cameras.mjs](cameras.mjs), [camera-pipeline.mjs](camera-pipeline.mjs) | Frame the shot, combine HDR surfaces with scattered light, apply thin-lens focus blur, highlight bloom and ACES tone mapping |

To patch another fixture, copy its licensed QXF under `fixtures/` and add a scene entry with a unique ID, QXF file, exact mode, address, mount and geometry kind. Reuse a geometry kind for matching hardware. For a new housing, register its builder in `fixture-model.mjs`. It consumes physical state from the generic runtime. For a strip, set `kind` to `pixels`, `mode` to `RGBW`, and supply its pixel count and length.

## Use the stage in another page

[stage.mjs](stage.mjs) has no DOM controls, no fetch and no socket. The rig viewer ([app.mjs](app.mjs)) is its host.

| Call | Does |
|---|---|
| `createStage(canvas, rig, { onCamera })` | Builds the garage in the canvas. `rig` is `scene.json`, and each fixture also has its QXF mode |
| `stage.draw(now, sources, selected, sound)` | `sources`: `[name, Map<universe, Uint8Array(512)>]` pairs. Steps the motors, shutters and haze of each source by `now` minus the last `now`, and draws `selected` |
| `stage.setHaze(level)` | Haze in the room from 0 to 1. The hazer's own output adds to it. The rig viewer keeps 0 |
| `stage.cameras` | `set(preset)`, `inspect(fixture, room)`, `lens` |

These hooks stay for tests:

| Hook | Where |
|---|---|
| Render done before a screenshot | Canvas `data-render-frame` (stage) and `data-input-frame` (rig viewer) |
| Time from the animation frame only | `draw(now)`: Playwright `page.clock` controls motors, shutters and haze |

## Calibration and evidence

| Known | Basis |
|---|---|
| Optics and dimensions | Models follow manufacturer drawings and photographs. The Beam Ball manual's 5,500 lux at 2 m gives 22,000 cd on axis. The strobe's modelled intensity uses the QXF flux and the published beam angle. [References](refs/SOURCES.md) |
| Estimates | Hero and UV brightness, visible UV colour, WLED spill, motor timings and haze decay are configurable approximations. Published photos establish Ball lens positions but omit the DMX numbering. |
| Firmware | Automatic show and sound ranges are decoded. Internal cue lists are representative. The Hero provides indexed wheel slots and bidirectional gobo spin. The Ball has continuous tilt. [Fixture semantics](fixtures/README.md) |
| First connection | A viewer receives current universe bytes. It starts its own history of haze, shutter phase and motor travel from that moment. |

| Check | Command or output |
|---|---|
| Runtime regression, physical units and boundary cases | `node --test visualizer/test/fixture-runtime.test.mjs` |
| Ball microphone input | `node visualizer/test/mic-pulse.mjs` writes the test tone. [Fixture semantics](fixtures/README.md) tells how to use it |

Third-party licenses are included beside the [renderer](vendor/README.md), fonts and [QLC+ data](fixtures/README.md).
