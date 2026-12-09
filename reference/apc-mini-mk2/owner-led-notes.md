# Owner's LED check, real APC Mini MK2, dark room (30 Nov, evening)

Tour: `research/386-apc-midi/ref/tools/led-tour.mjs` at the tag `before-cut`, answers in `led-tour.jsonl` (pad pressed per page; note 0 = bottom left).

| Page | What was shown | Owner's answer |
|---|---|---|
| 1 | colours 0-63, channel 6 (full) | hard to tell from a neighbour: colour indices 5, 14, 15, 22, 24, 31, 34, 39, 42, 50, 57 |
| 2 | colours 64-127, channel 6 | hard to tell from a neighbour: 66, 74, 75, 85, 91, 115, 117 |
| 3 | brightness, channels 0-6 per row (bottom = 0), top row off | "the darkest row is on the top" (the top row was off on purpose); no pad pressed |
| 4 | pulse, channels 7-10 | "different blinking speeds for different purposes, ideally it would blink on the BEAT" |
| 5 | blink, channels 11-15 | no pad pressed |

Device note: after the recorder sent an Introduction sysex (`F0 47 7F 4F 60 00 04 00 00 00 00 F7`), the pads ignored LED messages until the USB cable was replugged. Do not send that message, or find out from the protocol what it changes.
