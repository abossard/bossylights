# #387 Rig visualisation: brief for Codex (builder) and the Gemini verifier

You build a three.js visualisation of the owner's real lighting rig. In the morning the owner wants to open it and see their rig, driven live by the two APC simulations of #386. Depth, not breadth: a few things done with very high accuracy beat many things done roughly.

Read first: issue #387 (`gh issue view 387`), `AGENTS.md`, `docs/design/channel-model.md`, `docs/design/effects.md`, the rig below and each fixture's QLC+ file.

## The rig (the owner's real fixtures, nothing else, no VJ content)

| Name | Fixture file (QLC+ library) | Mode | DMX universe / address |
|---|---|---|---|
| Mover | `qlcplus/resources/fixtures/Varytec/Varytec-Hero-Spot-Wash-140-2in1-RGBW+W.qxf` | 23 Channel | 1 / 1 |
| Haze | `qlcplus/resources/fixtures/Stairville/Stairville-Hz-200-DMX.qxf` | Default | 1 / 25 |
| UV wash | `qlcplus/resources/fixtures/Cameo/Cameo-Thunderwash-600-UV.qxf` | 4 Channel | 1 / 27 |
| Ball | `qlcplus/resources/fixtures/Stairville/Stairville-Beam-Ball-100-Quad-LED.qxf` | 49-Channel | 1 / 31 |
| Strobe | `qlcplus/resources/fixtures/Eurolite/Eurolite-LED-IP-PIX-Strobe-Frost.qxf` (pick a mode that reads cleanly) | as chosen | 1 / 81 |
| Row 1 to 4 | WLED pixel strip, 80 RGBW pixels each (320 channels), one WLED box over DDP | | universes 2 to 5, address 1 |

## The scene (defaults; every value is a parameter in one scene file)

| Part | Default |
|---|---|
| Room | a garage, 5 m wide (x), 12 m long (z), 2.6 m high, dark walls, concrete floor |
| Pixel rows | 4 strips on the ceiling, 5 m long across the width, 50 cm apart, parallel, near the front of the room |
| Fixtures | mount point and rotation per fixture (ceiling, wall, floor, truss), sensible defaults; the hazer on the floor at the back |
| Cameras | at least 3 presets (audience, side, top), each with its own aperture (depth of field), focus distance and focal length |

`scene.json` (or a JS module of plain data) holds room, fixtures (file, mode, universe, address, mount position, rotation) and cameras. Changing the room, a fixture or its mount needs no code change.

## How an expert 3D artist works here (do this)

| Step | How |
|---|---|
| Reference first | download photos of each named fixture (maker and shop pages) and their spec sheets (dimensions, beam angle, lumen). Keep them in `refs/` with source URLs in `refs/SOURCES.md`. Use only images whose licence allows it, otherwise only measure from them |
| Blockout | proportions from the spec sheet dimensions, then detail. Low-poly hero models with PBR materials; instancing for the 320 pixels; no heavy downloads at runtime |
| Light physics | three.js physically correct lights; beam angle and lumen from the spec sheet; ACES tone mapping; bloom only where real light would bloom |
| Volumetrics | beams visible in haze by a raymarched volume (or a proven cone shader with depth fade), density driven by the hazer's DMX and decaying over time like real haze |
| Gobos and rotation | gobo images as spotlight textures, gobo rotation (indexed and endless, both directions), prism, focus, colour wheel positions and colour mixing exactly as the fixture file's channels and capabilities say |
| Moving head | pan and tilt ranges in degrees from the fixture file, 16-bit fine channels, motion speed channel |
| Beam Ball | its heads, their rotation and colours from its 49 channels |
| Strobe | strobe rate in Hz from the fixture file's capabilities |
| Building blocks | one module per job: `room`, `fixture-model` (geometry per type), `fixture-runtime` (DMX bytes to physical state, generic, driven by the parsed .qxf: channel presets and capabilities), `beams` (volumetric), `pixels`, `cameras`, `dmx-client`. Reusable and parametrised: a new fixture type is a model plus its .qxf, no new runtime code |

## Fake DMX API (contract; the APC simulations already code against it)

| | |
|---|---|
| Server | `node research/rig-viz/server.mjs`, listens on `http://127.0.0.1:7477`, serves the visualisation at `/` |
| Frames in | WebSocket `ws://127.0.0.1:7477/dmx`, JSON text messages `{"type":"frame","source":"<name>","universe":1,"data":[512 numbers 0-255]}`. Universes 2 to 5 carry the pixel rows (320 used). At most 44 frames per second per source |
| Frames out | every viewer connected to the same WebSocket gets every frame |
| Rig | `GET /rig` returns the patch from the scene file (name, fixture file, mode, universe, address, channels with their names) |
| Last state | `GET /state` returns the last frame per universe and per source |
| Choose a source | the page shows the sources it hears (e.g. `fable`, `gemini`) and lets the viewer pick one; default: the newest |

Keep it this simple. It is replaced later by the real engine API (#387 says so).

## Deliverables (all in `research/rig-viz/`)

1. `server.mjs` (Node, no dependency beyond what the repo already has; `ws` only if needed, else a plain HTTP upgrade)
2. `index.html` + modules: the visualisation. Works in Chrome. Camera presets switchable by key and button
3. `scene.json`: the garage and the rig
4. `refs/` with photos and `SOURCES.md`
5. `test/channels.spec.mjs`: Playwright, sends sweeps through the API and screenshots every channel's effect (used by the verifier)
6. `README.md`: how to start, the API, the modules, how to add a fixture or change the room

## Verification (Gemini 4 Neon via Copilot, pane `viz-verify`)

The verifier checks the DMX API and the picture, independently. For every fixture, every channel: send a sweep through the API, screenshot, and confirm the picture matches what the fixture file says that channel does. Result table in `VERIFY.md` (fixture, channel, name, expected, seen, pass/fail, screenshot). A fail goes straight to Codex. Done when every channel passes.

## Coordination through tuios (works even if the lead is gone)

| Pane | Who | Does |
|---|---|---|
| `viz-codex` | Codex, GPT 6.2 Astra, highest reasoning | builds the visualisation and the API |
| `viz-verify` | Gemini 4 Neon via Copilot, highest reasoning | verifies API and picture, every channel |
| `ux-fable`, `ux-gemini` | the #386 contestants | send their DMX to the API |
| `lead` (`d0171f9a`) | Claude lead | may be gone (usage limit). Never wait for it |

- Talk directly: `tuios send-agent-message -s bossy-crew -w <pane> --from "$TUIOS_PANE_ID" '<text>'`, or `tuios ask-agent -s bossy-crew -w <pane> '<question>'` when you need the answer to go on.
- Codex tells `ux-fable` and `ux-gemini` when the API is up. They connect their prototypes. Codex tells `viz-verify` when a version is ready to verify.
- No answer within 10 minutes: decide yourself, write the decision in `DECISIONS.md` (what, why, alternatives), go on.
- Never commit or push; never touch other folders' files. The lead commits.
- Save often. Write `STATUS.md` after each milestone (done, next, open), so anyone can pick up.

## Done in the morning

The owner runs one command, opens one page, picks `fable` or `gemini`, and sees their garage with the rig moving as the simulation plays. `VERIFY.md` shows every channel passed.
