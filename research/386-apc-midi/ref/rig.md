# The owner's real rig (use this, nothing else)

Owner, 30 Nov: focus on the real rig's fixtures. **No VJ stuff**: the Synthwave Planet (bossi3dj) is out.

| Name | Fixture (QLC+ library file) | Mode | Address |
|---|---|---|---|
| Mover | Varytec Hero Spot Wash 140 2in1 RGBW+W (`qlcplus/resources/fixtures/Varytec/Varytec-Hero-Spot-Wash-140-2in1-RGBW+W.qxf`) | 23 Channel | 1 / 1 |
| Haze | Stairville Hz-200 DMX (`qlcplus/resources/fixtures/Stairville/Stairville-Hz-200-DMX.qxf`) | Default | 1 / 25 |
| UV wash | Cameo Thunderwash 600 UV (`qlcplus/resources/fixtures/Cameo/Cameo-Thunderwash-600-UV.qxf`) | 4 Channel | 1 / 27 |
| Ball | Stairville Beam Ball 100 Quad LED (`qlcplus/resources/fixtures/Stairville/Stairville-Beam-Ball-100-Quad-LED.qxf`) | 49-Channel | 1 / 31 |
| Strobe | Eurolite LED IP PIX Strobe (owner has a Eurolite; library: `qlcplus/resources/fixtures/Eurolite/Eurolite-LED-IP-PIX-Strobe-Frost.qxf`, MK2 and RGB-CW-WW variants beside it) | pick a mode the file reads cleanly | free address on universe 1 |
| Row 1 to Row 4 | WLED pixel strip, 80 pixels RGBW each, one WLED box over DDP (one stream to an IP) | 320 channels per row | universes 2 to 5 |

Source: docs/history/screens-slice-1.md (the example show, #275), owner message 30 Nov.

Pixel rows: matrix effects from docs/design/effects.md (Wave, Stripes, Plasma, Sparkle: functions that paint a matrix through the one mixer). Programming effects on the rows from the APC is part of the core flow.
