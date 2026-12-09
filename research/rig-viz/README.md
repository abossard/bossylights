# Garage rig viewer

| Start from the repository root | Open in your browser |
|---|---|
| `node research/rig-viz/server.mjs` | [Open the garage](http://127.0.0.1:7477/) |

Choose **Open fable** or **Open gemini** in the source panel. The garage selects that desk. Start a look in the desk tab, then switch back to the garage. **Follow newest** switches to whichever desk sent the latest frame.

| First look | On the APC desk |
|---|---|
| Fable | Choose **Example show**, press **AUTO**, then **Drop**. The mover changes position and Plasma travels along all four ceiling strips. |
| Gemini | Press **T1** to select the mover, then its red swatch. The mover changes colour in the garage. |

The room's work lights stay on before the first frame. Closing the control desk holds its last universe values. The time beside the picture shows when the viewer last heard from that desk.

If an older Fable tab freezes when you switch to the garage, reload the desk and start the look again. Reloading the desk resets its in-memory show. The updated Fable sender continues its DMX clock while Safari pauses drawing in the background tab.

| View | Control |
|---|---|
| Audience, side, top | Camera buttons or keys 1, 2, 3 |
| Fixture close-up and live readings | Select a row in Patch |
| Change angle or distance | Drag the picture or scroll |
| Sound-controlled fixtures | Enable microphone in the viewer and set the fixture's DMX sound channel on the desk |

Both desk links read the original prototype HTML from `research/386-apc-midi/` in the current checkout or its sibling `wip-386`. Set `RIG_DESKS` to a directory containing `fable/prototype.html` and `gemini/prototype.html` to use a different checkout. The viewer and relay run offline without an npm install. The separate desk pages can have their own external assets.

## Patch

| Universe | Address | Fixture | Mode |
|---|---:|---|---|
| 1 | 1 | Varytec Hero Spot Wash 140 | 23 Channel |
| 1 | 25 | Stairville Hz-200 | Default |
| 1 | 27 | Cameo Thunder Wash 600 UV | 4 Channel |
| 1 | 31 | Stairville Beam Ball 100 Quad | 49-Channel |
| 1 | 81 | Eurolite LED IP PIX Strobe Frost | 7 Channel |
| 2–5 | 1 | One 80-pixel RGBW strip per universe | 320 slots per row |

![Fable’s Build playing in the garage](refs/live-desk.png)

## Signal path

```mermaid
flowchart LR
  APC["APC desk"] -->|WebSocket| R["Relay<br/>source × universe"]
  R --> V["Selected desk's DMX"]
  Q["Scene and QXF"] --> D["Fixture runtime"]
  V --> D
  D --> P["Lights, motors,<br/>lens and haze"]
  V --> W["320 RGBW pixels"]
  P --> C["Garage camera"]
  W --> C
```

| Endpoint | Contract |
|---|---|
| `ws://127.0.0.1:7477/dmx` | Send a JSON text frame with `type` set to `frame`, a source name, a patched universe and `data` containing exactly 512 integers from 0 to 255. The relay echoes accepted frames to every client. |
| `GET /rig` | Returns `room`, `cameras`, available `desks` and `fixtures`. Each fixture has a one-based universe and address. Channel offsets are zero-based. |
| `GET /state` | Returns `{newest, sources}`. For example, `state.sources.fable["2"].data[0]` is the red byte of LED Matrix line 1, pixel 1. |
| Late connection | Receives the last frame of each source and universe in original reception order. A client can reconstruct the current picture without polling. |
| Rate | Up to 44 frames per rolling second per source across all universes. If a sender exceeds the limit, the relay keeps the latest pending frame per universe. The final look is delivered even if the sender stops. |

The WebSocket accepts ordinary Node or browser clients. In browser developer tools, this sends a red first pixel on an isolated source.

```js
const socket = new WebSocket('ws://127.0.0.1:7477/dmx');
socket.onopen = () => {
  const data = Array(512).fill(0);
  data[0] = 255;
  socket.send(JSON.stringify({type:'frame', source:'desk-check', universe:2, data}));
};
```

## Laser and IDN

The server starts an OpenIDN laser unit on UDP port `7255`. Set `RIG_IDN_PORT` to change the port. Set `RIG_IDN_PORT=0` to turn off the unit.

IDN senders find the unit as `Laserabc A2`. The unit uses laser service ID `1` (`Laser`).

The server limits each source to 60 frames per second and 4096 points per frame. It sends each frame as a JSON `laser` message to all `/dmx` WebSocket clients.

[laser-scenes.mjs](laser-scenes.mjs) defines 10 laser scenes: `tunnel`, `fan`, `wave`, `logo`, `sheet`, `spiral`, `lissajous`, `grid`, `starburst` and `chase`.

The sender sends these scenes as IDN-Stream frames to the built-in unit and to real OpenIDN units. The stage laser plays the scenes in turn when no IDN source sends a frame.

The Laser panel in the rig viewer provides Auto, Off, and 10 scenes. All open viewer pages share the selected laser mode.

Set `RIG_IDN_TARGET` to a comma-separated list of `host` or `host:port` values. The server sends the same IDN-Stream frames to each real OpenIDN unit on the network.

Run `node research/rig-viz/idn-send.mjs --scan` to discover OpenIDN units on the network.

| Action | Command |
|---|---|
| Send the 10 laser scenes in turn at 30 fps, 6 s each | `node research/rig-viz/idn-send.mjs` |
| Send one laser scene to a unit on the network | `node research/rig-viz/idn-send.mjs 192.168.1.50 --scene tunnel` |
| List the laser scenes | `node research/rig-viz/idn-send.mjs --list` |
| Send an ILDA file in a loop | `node research/rig-viz/idn-send.mjs 127.0.0.1 show.ild` |
| Run the IDN tests | `node --test research/rig-viz/test/idn.test.mjs` |

## Change the room or rig

Edit [scene.json](scene.json) and restart the server. Coordinates are metres, Y is up, the floor is Y=0 and the room is centred in X and Z. Negative Z is the stage end. Rotations are local XYZ Euler angles in degrees. Each camera specifies a position, target, up vector, focal length in millimetres, aperture as an f-number and focus distance in metres.

| Module | Responsibility |
|---|---|
| [stage.mjs](stage.mjs) | The garage as one module: renderer, room, fixtures, cameras and pipeline. A host gives bytes, the stage draws them |
| [rig.mjs](rig.mjs) | Build the patched fixtures from `scene.json` and the QXF texts. The server and the Theory Lab use it |
| [server.mjs](server.mjs), [dmx-client.mjs](dmx-client.mjs) | Parse and serve the patch, relay and cache bytes per source, choose a desk and reconnect |
| [qxf.mjs](qxf.mjs), [fixture-runtime.mjs](fixture-runtime.mjs) | Read mode slots, capabilities, heads and physical limits. Integrate axes, wheels, shutters, programs and air density for each desk. |
| [fixture-model.mjs](fixture-model.mjs), [beams.mjs](beams.mjs) | Build the fixture housings, project gobos and prism facets, integrate light scattered by haze up to the first opaque surface |
| [room.mjs](room.mjs), [pixels.mjs](pixels.mjs) | Build the garage, cut away walls outside the camera, place RGBW lenses and illuminate the room |
| [cameras.mjs](cameras.mjs), [camera-pipeline.mjs](camera-pipeline.mjs) | Frame the shot, combine HDR surfaces with scattered light, apply thin-lens focus blur, highlight bloom and ACES tone mapping |

To patch another fixture, copy its licensed QXF under `fixtures/` and add a scene entry with a unique ID, QXF file, exact mode, address, mount and geometry kind. Reuse a geometry kind for matching hardware. For a new housing, register its builder in `fixture-model.mjs`. It consumes physical state from the generic runtime. For a strip, set `kind` to `pixels`, `mode` to `RGBW`, and supply its pixel count and length.

## Use the stage in another page

[stage.mjs](stage.mjs) has no DOM controls, no fetch and no socket. The rig viewer ([app.mjs](app.mjs)) and the Theory Lab (`theorylab/src/stage/`) are two hosts of it.

| Call | Does |
|---|---|
| `createStage(canvas, rig, { onCamera })` | Builds the garage in the canvas. `rig` is `/rig`, or `{ ...scene, fixtures: buildFixtures(scene, qxfTexts) }` |
| `stage.draw(now, sources, selected, sound)` | `sources`: `[name, Map<universe, Uint8Array(512)>]` pairs. Steps the motors, shutters and haze of each source by `now` minus the last `now`, and draws `selected` |
| `stage.setHaze(level)` | Haze in the room from 0 to 1. The hazer's own output adds to it. The rig viewer keeps 0, the Lab starts at 0.8 |
| `stage.cameras` | `set(preset)`, `inspect(fixture, room)`, `lens` |

These hooks stay for tests and the simulation harness:

| Hook | Where |
|---|---|
| Last bytes of each source and universe | `GET /state` of the relay |
| Relay echo for a sender | `sender()` in [test/capture.mjs](test/capture.mjs) |
| Render done before a screenshot | Canvas `data-render-frame` (stage) and `data-input-frame` (rig viewer) |
| Time from the animation frame only | `draw(now)`: Playwright `page.clock` controls motors, shutters and haze |
| One page per source | The source picker of the rig viewer, the Source picker of the Lab |

## Calibration and evidence

| Known | Basis |
|---|---|
| Optics and dimensions | Models follow manufacturer drawings and photographs. The Beam Ball manual's 5,500 lux at 2 m gives 22,000 cd on axis. The strobe's modelled intensity uses the QXF flux and the published beam angle. [References](refs/SOURCES.md) |
| Estimates | Hero and UV brightness, visible UV colour, WLED spill, motor timings and haze decay are configurable approximations. Published photos establish Ball lens positions but omit the DMX numbering. |
| Firmware | Automatic show and sound ranges are decoded. Internal cue lists are representative. The Hero provides indexed wheel slots and bidirectional gobo spin. The Ball has continuous tilt. [Fixture semantics](fixtures/README.md) |
| First connection | A viewer receives current universe bytes. It starts its own history of haze, shutter phase and motor travel from that moment. |

| Check | Command or output |
|---|---|
| Runtime regression, physical units and boundary cases | `node --test research/rig-viz/test/fixture-runtime.test.mjs` |
| Relay regression, isolated loopback ports | `node --test research/rig-viz/test/relay.test.mjs` |
| Builder's per-channel Playwright captures, after repository npm dependencies are installed | `npx playwright test -c research/rig-viz/test/playwright.config.mjs` |
| Live APC desks in Chrome, with the default relay running | `node research/rig-viz/test/desks.mjs` |
| Sustained Fable playback with the garage in front, using private relays | `node research/rig-viz/test/desk-playback.mjs` runs Playwright WebKit and Chrome. Set `WEBKIT_EXECUTABLE_PATH` to use an existing WebKit runner. |
| Optical shutter rates and long-pulse overlap | `node research/rig-viz/test/optical-cadence.mjs` |
| Independent verification | [Verifier's report](../../docs/history/process/research/rig-viz/VERIFY.md) |

Set `RIG_PORT` for an isolated relay. The APC desks use 7477. Third-party licenses are included beside the [renderer and relay](vendor/README.md), fonts and [QLC+ data](fixtures/README.md).
