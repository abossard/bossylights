# Test data: QLC+ fixture definitions

Real `.qxf` files, copied unchanged from
[mcallegari/qlcplus](https://github.com/mcallegari/qlcplus), `resources/fixtures/`,
commit `ffcf8b8b1d358a1cf7b64a50b5be0a1a56667dc4`, except where the table names another
commit of the same repository.

Licence: Apache-2.0. QLC+ publishes the whole repository, these files included, under
the Apache License 2.0 (`COPYING` in the repository root, copied here as
`LICENSE-QLCPLUS.txt`). No GPL or AGPL material is copied.

| File | Maker folder | Used as |
|---|---|---|
| `Showtec-Par-64-100W-COB-UV.qxf` | Showtec | a dimmer |
| `Generic-Generic-RGB.qxf` | Generic | an RGB PAR, five modes |
| `Generic-Generic-RGBW.qxf` | Generic | an RGBW PAR, six modes |
| `Elation-EVC-MH.qxf` | Elation | a moving head with 16-bit pan and tilt |
| `XStatic-X-240Bar-RGB.qxf` | XStatic | a pixel bar, 8 pixels |
| `JB-Systems-Lounge-Laser-DMX.qxf` | JB_Systems | a laser |
| `Cameo-CLBARL10RGBA.qxf` | Cameo | a name with brackets, for search |
| `Lanta-Fireball-P64s.qxf` | Lanta | a name with a longer word than the query, for search |
| `American-DJ-Ultra-Bar-6.qxf` | American_DJ | a name one typo from the query, for search |
| `Shehds-LED-Spot-100W.qxf` | Shehds | a spot: strobe in hertz, rotation, prism, gobo pictures and shake, directions, pan and tilt in degrees. Commit `80856c2ce20794709ef7f8f0c784a3105c99f327` |
| `Eurolite-LED-IP-PIX-Strobe-Frost.qxf` | Eurolite | a mode whose last head names a channel past the mode ("32 Channel", line 475): that mode is refused, the others read. Warm white and cold white, both declared `White`, in one head ("7 Channel") or a head of their own ("19 Channel"). Commit `01377699e1ac80d0cb65f4d48c653a96cb0c5cde` |
