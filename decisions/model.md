# Decisions: Fixtures, groups, cues, palettes and the programmer

These decisions are for features that open items build or name. The standing rules are in `DECISIONS.md`.

- "Remove fixture" also removes the fixture from each cue, as the delete of a fixture in MagicQ. The cue keeps its other fixtures. (owner, 2026-12-11)
- Options for one fixture: pan and tilt limits, maximum intensity or dimmer curve, exclusion from Grand Master and Blackout, home position and default values. No invert. (Q11)
- Each group is a grid. A list is a grid with one row. (Q12)
- A colour on a fixture with a colour wheel: the desk selects the nearest colour of the wheel. (Q13)
- The model is a graph of references. The nodes are head, group, palette, cue, FX, cue stack and playback. When you change a node, each node that refers to it changes too. (M1)
- Each node shows a Used by list. (M1)
- The Why view shows the chain that gives one channel its value: playback, cue stack, cue, palette. (M1)
- The desk has no node editor. (M1)
- A cue stack is one kind of list with a timing setting. Chase timing runs on time. Cue timing waits for Go. You can change the setting. The show file stores the setting for each cue. (M3)
- A cue holds its own values, or it refers to a cue stack or to an FX. The engine refuses a loop of references. (M4)
- An entry of a cue is a group or a head. A head entry has priority over a group entry in the same cue. (M6)
- You build a cue in the programmer: select fixtures, set values live, press Record. (Q14)
- One cue holds many fixtures and groups, each with all its attributes. (Q16)
- When all heads of a group get the same value, Record stores one group entry. (M6)
- After Record, the programmer releases the values and the new cue stack starts. The DMX output does not change. (M12)
- Edits during a show: Record, Update, Undo. (Q22)
