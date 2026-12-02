# The fixture shelf: QLC+ fixture definitions

Every `.qxf` file of [mcallegari/qlcplus](https://github.com/mcallegari/qlcplus) `resources/fixtures/`, copied
unchanged at commit `b02dc4a2336964d3a6810ddd77fe4d883f143ba2`, the pin of `crates/rig/tests/definitions`.
1,782 files, all read by `fixture-library` (`read_folder` example: read 1782, failed 0; 5 modes refused: the
"32 Channel" modes of `Eurolite-LED-IP-PIX-Strobe-Frost` and `-MK2` name a channel past their last; `Eurolite-LED-IP-PIX-Strobe-Frost`
"33 Channel", `Fun-Generation-PicoWash-40Z-Pixel-Quad-LED` "26 Channel" and `Robe-Robin-800-LEDWash` "38 Channel #2" have
cells that all start one channel off, #395). The engine's `library` counts each: `Read { read: 1782, failed: 5 }`.
The desktop app ships this folder and starts the engine with `--fixtures` on it (#398).

Licence: Apache-2.0. QLC+ publishes the whole repository, these files included, under the Apache License 2.0
(`COPYING` in the repository root, copied here as `LICENSE-QLCPLUS.txt`). No GPL or AGPL material is copied.

No hand edits. A fix to a definition comes through QLC+ and a new pin.
