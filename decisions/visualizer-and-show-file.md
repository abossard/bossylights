# Decisions: Visualizer and show file

These decisions are for features that open items build or name. The standing rules are in `DECISIONS.md`.

- The visualizer is a live monitor in the desk. It shows each patched fixture, and the engine sends DMX to it. (Q43)
- It shows beams, colours, gobos, prism, haze and pixels. Fixtures stand in rows by group with a general 3D model. No audience figures, no laser. (Q44)
- Show file: Open, New, recent files, automatic copies of the last 10 states, and the last file opens at start. (Q45)
- The desk writes `"version": 1` first in each show file. It opens files without this key. It refuses other versions so that autosave cannot overwrite a show in an unknown format. (A 188)
- In a browser, New and Open in Show file work as Save as: type a path and press Enter. Each file in Recent files has a button with its file name. (A 189)
- Recent files shows the five most recent other show files, newest first. A show change releases the programmer and stops playback. The Grand Master and Blackout stay as the operator set them. (A 190)
- The view head of the Visualizer shows the frames per second and the time of one frame, in 2D and in 3D. (owner, 2026-12-14)
- `research/rig-viz` moves to `visualizer/`. (follow-up)
