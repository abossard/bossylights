# Garage model decisions

| Choice | Reason | Alternative |
|---|---|---|
| Eurolite seven-channel mode | Exposes RGB, warm and cold white, strobe and frost directly. | The 35-channel mode adds independent segments. |
| Place the stage toward negative Z, with Y up | One coordinate system for all mounts, cameras and dimensions. | Reverse the garage direction. |
| Keep the last frame of every universe separately for each source | Switching desks must never combine their output. | A single universe cache would mix desks. |

## Viewer and relay transitions

| From | Event | To | Picture |
|---|---|---|---|
| Connecting | Open and receive snapshot | Listening | Restore the selected desk's last universes |
| Listening, following newest | Frame arrives | Follow its source | Render that source's complete cache |
| Listening | Select a named source | Pinned | Stay with that desk as other desks send |
| Pinned | Select newest | Following newest | Show the latest sender |
| Listening | Socket closes | Reconnecting | Hold the last look with a connection notice |
| Reconnecting | Open | Listening | Restore cache from a fresh snapshot |
| Any | No frames yet | Waiting for DMX | Room work lights, all patched outputs at zero |

The server sends the existing frames as ordinary frame messages on connection, oldest first. The last replayed frame restores the newest source. The browser uses live and replayed frames through the same path.

| Optical calibration | Basis |
|---|---|
| The scene exposure is 0.12 with working lights at 3.6. | A full White/RGB strobe and four lit strips clipped the fixture housings at the renderer's default exposure. Compared camera captures of the same real desk look. |
| A down-facing strip uses three broad spill samples and 80 individually addressable lenses. | Mounts and housings shield light from the ceiling. Directional spill illuminates the garage surfaces below the strip. |
| Four samples per screen pixel on the opaque surfaces | Reduces stair steps on the thin ceiling rails and pixel covers. Verified with Chrome and the r187 depth pass. |
| LED Matrix: lens radiance 24, spill 190 cd for each sample at full RGB, 380 cd with white added | The four lines take 24 V and about 300 W for 320 pixels: about 66 lm a pixel at full RGBW. One spill sample covers a third of a line in a 150° cone: about 380 cd at full RGBW. Black tape above the lines: no light goes to the ceiling. |
| Walls #242426, floor #2e2e30, ceiling #f4f3ee, all with roughness 1 | Black molton on the walls (the garage door stays bare) and a thick dark fabric on the floor take most of the light. The ceiling is white fireproof styrofoam: it glows where a beam hits it. |

| Desk integration decision | Reason | Outcome |
|---|---|---|
| Tested a temporary transport for Gemini's first prototype while its native sender was in development. | The prototype exposed real fixture values and four real pixel buffers, but did not transmit them. | Gemini added its native sender and aligned the Ball and Strobe patch. The same Chrome test passed through its own WebSocket. The temporary adapter was removed. |
