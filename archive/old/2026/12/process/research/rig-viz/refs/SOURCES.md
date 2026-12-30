# Fixture references

| Fixture | Photograph for measurement | Drawing and specification |
|---|---|---|
| [Varytec Hero Spot Wash 140][mover-shop] | [Front][mover-front.jpg] | [Original manual pp. 71–75][mover-manual.pdf], [later drawing pp. 55–56][mover-current.pdf] |
| [Stairville Hz-200][haze-shop] | [Housing and outlet][haze-front.jpg] | [Original Hz-200 manual pp. 30–31][haze-manual-original.pdf] |
| [Cameo Thunder Wash 600 UV][uv-maker] | [Panel and bracket][uv-front.jpg] | [CLTW600UV manual p. 9][uv-manual.pdf] |
| [Stairville Beam Ball 100 Quad][ball-shop] | [Overview][ball-front.jpg], [front][ball-straight.jpg], [rear][ball-rear.jpg] | [Drawing and photometry pp. 46–47][ball-current.pdf] |
| [Eurolite LED IP PIX Strobe FROST][strobe-maker] | [Panel and bracket][strobe-front.webp] | [Dimension drawing][strobe-dimensions.pdf], [datasheet][strobe-spec.pdf], [DMX manual][strobe-manual.pdf] |

The photographs and PDFs belong to their publishers. The links open the originals. For local measurement copies in `refs/study/`, run `node research/rig-viz/refs/download.mjs`. The cache stays outside version control. The renderer uses original geometry. No open redistribution licence was identified for these photographs.

## Garage capture

[Live Fable Build in Chrome](live-desk.png) shows the Audience camera after the on-screen APC switched from Drop to Build. The desk sent the red spot, UV wash, pixel colours and haze to the relay. Reproduce the capture with `node research/rig-viz/test/desks.mjs research/rig-viz/refs/live-desk.png` while the local server and both desk files are available.

## Geometry and light

Sizes are width × height × depth as viewed facing the upright fixture. Beam angles are full angles. A three.js spotlight uses half that angle.

| Fixture | Size (mm) | Light and motion |
|---|---|---|
| Hero | 255 × 380 × 187 | Central 100 W white spot, 18°. Four 10 W RGBW wash lenses on the face corners, 25°. Two gobo wheels, three-facet prism, motor focus. [Manual][mover-manual.pdf] |
| Hz-200 | 233 × 280 × 280 housing. Filler height 330, raised bracket 380. | Up to 34 m³/min. The first channel meters fluid and the second controls the fan. The raised metal outlet directs the plume. [Original manual][haze-manual-original.pdf] |
| Thunder Wash UV | 335 × 197 × 93 housing | 648 × 0.2 W SMD LEDs, 395 nm, 75°. Treat visible violet intensity and fluorescence as display estimates. [Maker][uv-maker], [manual][uv-manual.pdf] |
| Beam Ball | 230 × 320 × 180 | Ten 10 W RGBW lenses. Single beam 4°, overall beam spread quoted at 11°. Pan travel 540°, continuous tilt, strobe 1–20 Hz. [Shop][ball-shop], [manual][ball-current.pdf] |
| IP PIX Strobe FROST | 380 × 176.5 × 108 including bracket | Three-pin item 52200937. Central 40 warm/cold-white emitters between 240 RGB emitters. 120° half-peak full angle, 3,200–6,600 K white, 1–25 Hz. [Datasheet][strobe-spec.pdf] |
| WLED rows | Four 5 m strips at 0.5 m spacing | 80 RGBW pixels per row, or 62.5 mm nominal pitch. The owner specifies the layout without a strip part number. [Rig brief](../../../docs/history/process/research/rig-viz/BRIEF.md) |

## What the references resolve

| Question | Evidence |
|---|---|
| Which Hero tilt range? | The owner's QXF and the original manual agree on 190° tilt and 540° pan. A later manual for item 460307 gives 220° tilt. The later drawing confirms the housing axes. [Original manual][mover-manual.pdf], [later manual][mover-current.pdf] |
| Which hazer enclosure? | The original Hz-200 manual measures case, filler and bracket separately. Later Hz-200 Compact dimensions differ. The older case matches the photograph. [Original manual p. 31][haze-manual-original.pdf], [Compact manual p. 26][haze-compact.pdf] |
| What is the Beam Ball's light output? | 5,500 lx at 2 m gives an on-axis intensity of 22,000 cd by inverse square. A full intensity distribution is needed to integrate total lumens. The QXF places 5,500 in its lumens field. [Manual p. 46][ball-current.pdf] |
| Where are the individual Ball LEDs? | In front and rear views, lens centres lie near 0 and ±0.62 globe radii along the horizontal tilt axle. The front shows a high central lens and two low flank lenses. Published views lack DMX head numbers. [Front][ball-straight.jpg], [rear][ball-rear.jpg] |
| How much of the strobe emits light? | Scaling its dimension drawing gives approximately 330 × 94 mm housing and 286 × 44 mm active area. The drawing shows 40 columns of LEDs, with three RGB rows either side of the white strip. [Drawing][strobe-dimensions.pdf] |
| Which flux figures are published? | The strobe QXF lists 10,000 lm. Its manufacturer gives the beam angle and lamp powers. The Hero and UV manuals also give lamp powers and angles. A measured total flux for those units and for the unspecified WLED strips remains open. [Strobe datasheet][strobe-spec.pdf], [Hero manual][mover-manual.pdf], [UV manual][uv-manual.pdf] |

[mover-shop]: https://www.thomann.de/de/varytec_hero_spot_wash_140_2in1_rgbww.htm
[haze-shop]: https://www.thomann.de/be/stairville_hz_200_compact_hazer_dmx.htm
[ball-shop]: https://www.thomann.co.uk/stairville_beam_ball_100_quad_led_10x10w.htm
[uv-maker]: https://www.cameolight.com/en/wash/thunder-wash-600-uv-cltw600uv
[strobe-maker]: https://www.steinigke.com/mpn52200937-eurolite-led-ip-pix-strobe-frost.html

[mover-front.jpg]: https://thumbs.static-thomann.de/thumb//bdbmagic/pics/prod/460307.jpg
[ball-front.jpg]: https://thumbs.static-thomann.de/thumb//bdbmagic/pics/prod/400480.jpg
[ball-straight.jpg]: https://thumbs.static-thomann.de/thumb/padthumb600x600/pics/bdb/_40/400480/11840540_800.jpg
[ball-rear.jpg]: https://thumbs.static-thomann.de/thumb/padthumb600x600/pics/bdb/_40/400480/11840545_800.jpg
[haze-front.jpg]: https://thumbs.static-thomann.de/thumb//bdbmagic/pics/prod/326263.jpg
[uv-front.jpg]: https://cdn.adamhall.com/media/1900x1900/article/productbrand_cameo/CLTW600UV/CLTW600UV_1.jpg
[strobe-front.webp]: https://media.steinigke.de/images/7640p/00/52200937a.webp
[mover-manual.pdf]: https://images.thomann.de/pics/atg/atgdata/document/manual/460307_c_460307_481680_v4_en_online.pdf
[mover-current.pdf]: https://fast-images.static-thomann.de/pics/atg/atgdata/document/manual/460307_v7_en_online.pdf
[haze-manual-original.pdf]: https://images.thomann.de/pics/atg/atgdata/document/manual/326263_c_326263_v2_r2_en_online.pdf
[haze-compact.pdf]: https://images.static-thomann.de/pics/atg/atgdata/document/manual/326263_c_326263_v7_en_online.pdf
[uv-manual.pdf]: https://adamhall.s3.amazonaws.com/media/MARKEN/CAMEO/CLTW600UV/CLTW600UV_Cameo_Bedienungsanleitung_EN_DE_FR_ES_PL_IT.pdf
[ball-current.pdf]: https://fast-images.static-thomann.de/pics/atg/atgdata/document/manual/400480_v6_en_online.pdf
[strobe-manual.pdf]: https://images.static-thomann.de/pics/atg/atgdata/document/manual/634027_52200937-anleitung-164079-1.0000-eurolite-led-ip-pix-strobe-frost-de_en.pdf
[strobe-dimensions.pdf]: https://www.steinigke.com/download/52200937-Dimensions-163764-eurolite-led-ip-pix-strobe-frost-Dimensions-52200937-de.pdf
[strobe-spec.pdf]: https://www.steinigke.com/data/mpn52200937-eurolite-led-ip-pix-strobe-frost.pdf
