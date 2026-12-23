# Decisions: Outputs and the MIDI controller

These decisions are for features that open items build or name. The standing rules are in `DECISIONS.md`.

- Execute is a grid with pages. A control fills one or more cells. A page can mirror the controller. (Q32)
- A page of Execute is a grid of 8 columns and 8 rows, as the 64 pads of the APC mini mk2, so that a page can mirror the controller (Q32, Q37). Each cell has the name "Column 3, row 2", as in the group grid, and a control is in its cell. The next free cell is the first cell with no control, row by row. Record puts the button of the new cue stack in that cell in the same change, so a show file that holds a cue stack also holds the cell of its button. When no cell is free, the desk refuses Record. (A 22)
- Each layout has its own grid, and each page of Execute has its own grid. The Layout options and the Page options have "Columns" and "Rows". A page of Execute has 4 to 12 columns and 4 to 12 rows, 8 by 8 at first: this replaces the fixed grid of A 22. Only a page of 8 by 8 mirrors the MIDI controller one to one. (owner, 2026-12-14)
- Output setup shows each DDP device that it finds as "DDP" and its IP address, for example "DDP 192.168.1.50:4048". The IP address is the address and port of the device reply. (A 5)
- Output setup has the fields "First universe" and "Number of universes", as the start universe and universe count of a DDP controller. The number is 1 at first. A DDP output sends its universes one after the other in one frame. A DMX USB Pro sends 1 universe. (A 6)
- MIDI: a built-in profile for the APC mini mk2 that mirrors a page, plus Learn. The engine reads MIDI. (Q37)
- A fader with no motor uses pickup, with the fader position on the pads. (Q38)
- LED feedback: the colour of the cue stack, bright for running and dim for ready, a blink for a cue stack that waits for the beat, the fader position. (Q39)
- While the layout Programmer shows, the APC mini mk2 is its control surface. Faders 1 to 8 set the linear values of the attribute that shows. In Colour, the pads are a field of hue and saturation. The eighth button at the right is Record. The 8 buttons below the pads select the fixtures, because a selection is the most frequent press. (owner, 2026-12-14)
- A layout button has no fixed place on the MIDI controller. Learn maps each layout button, with LED feedback, as each other control. (owner, 2026-12-14)
- Each output line in Outputs shows its Load, with Debug on or off: "Output late", "Oldest press" and "Last gap". The desk asks for Load two times each second while Outputs shows. It shows "No new reading" when the last question has no answer at the next one. A time above 0 and below 0.1 ms shows as "<0.1 ms". An empty value shows as "none". (A 191)
- Add output has the choice Pixels for DDP: RGBW, the first value, or RGB. An RGB output of one universe sends 510 of the 512 channels. The desk refuses an RGB output that does not send a channel of a fixture, and a fixture on such a channel. The text gives the channels, and for an output also the fixture. (A 226)
- When a DMX USB Pro comes back, the desk throws away the frames from before the loss and sends the newest frame first. An adapter that does not answer is closed and asked again, at most every 0.5 s, with 2 questions each time. The desk never refuses an adapter for ever.
