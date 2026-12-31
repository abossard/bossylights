# Faults

Last run: 36 rows, 34 passed, 2 failed. The 2 failed rows are the faults 1 and 2. They have the same kind of cause.

R3 stays: the lead decided that the colours Green and Blue of a new show are pure (D3).

## 1. The colour Green also lights blue

- Test: `colour: Green` (`tests/colour.spec.ts`, table `colour`, R3).
- Steps:
  1. Open an empty show.
  2. In Patch, select "Pixel panel" and press Add. It is at 1/1.
  3. In the Programmer, select the fixture Pixel panel.
  4. Press "Add 10 colours".
  5. Press the palette "Green".
- Expected: 1/1 = 0, 1/2 = 255, 1/3 = 0.
- Got: 1/1 = 0, 1/2 = 255, **1/3 = 25** (blue at 10 %). All 320 pixels are the same.

## 2. The colour Blue also lights green

- Test: `colour: Blue`.
- Steps: as fault 1, but press the palette "Blue".
- Expected: 1/1 = 0, 1/2 = 0, 1/3 = 255.
- Got: 1/1 = 0, **1/2 = 40** (green at 16 %), 1/3 = 255. All 320 pixels are the same.

## Rows and steps that changed after the desk started

- Row "spread 20 to 80": it was wrong. Garage has only 1 Mover. A spread over fixtures needs 2 fixtures. Now it is the Mover and the UV wash. The values 20 % and 80 % are the same.
- Row "Go after the last cue": removed. The order of a cue stack is not decided.
- Row "a pad in Programmer does not play": the output must now stay dark for 0.5 s. Before, the check could pass too early.
- Grand Master: the steps now move the 9th fader of the APC mini. A typed number does not go into the Grand Master of the screen.
- Other steps (patch, colour, cells, record, Flash): corrected to the names on the screen.
