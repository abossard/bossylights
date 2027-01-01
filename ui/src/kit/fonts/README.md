# Fonts of the kit

The two fonts `kit.css` names, taken unchanged from their makers (only renamed), and the digits that we make from one of them. Each has its licence beside it: `scripts/check-licences.mjs` refuses a font without one.

| File | Font | Taken from | Licence |
|---|---|---|---|
| `Archivo-wdth-wght.ttf` | Archivo, variable: weight 100 to 900, width 62 % to 125 % | [Omnibus-Type/Archivo](https://github.com/Omnibus-Type/Archivo) at `2111276`, `fonts/variable/Archivo[wdth,wght].ttf` | SIL OFL 1.1, `Archivo-wdth-wght.licence.txt` |
| `BigShouldersDisplay-wght.ttf` | Big Shoulders Display, variable: weight 100 to 900 | [xotypeco/big_shoulders](https://github.com/xotypeco/big_shoulders) at `8ba99c9`, `Big-Shoulders/fonts/variable/display/BigShouldersDisplay[wght].ttf` | SIL OFL 1.1, `BigShouldersDisplay-wght.licence.txt` |
| `BigShouldersDisplay-digits-wght.ttf` | Only the digits 0 to 9 of Big Shoulders Display, variable: weight 100 to 900. A modified version | Made from `BigShouldersDisplay-wght.ttf` with `scripts/digit-font.py` | SIL OFL 1.1, `BigShouldersDisplay-digits-wght.licence.txt` |

## The digits of the display font

The digits of Big Shoulders Display have different widths, and the font has no tabular figures (`tnum`). So a time or a value moves while it changes. `kit.css` uses the digits file for `U+30-39` in the family of the display font.

- `scripts/digit-font.py` keeps the design of each digit. It puts each one in the middle of a cell, and it removes the kerning. At each weight, the cell is 96 % as wide as the 0 of the original.
- To make the file again, run `python3 scripts/digit-font.py` from the root of the repository. It needs `fontTools`.
- The copyright notice of Big Shoulders names no Reserved Font Name. The name in the file is "Big Shoulders Digits".

Archivo has tabular figures: its `@font-face` in `kit.css` turns them on.
