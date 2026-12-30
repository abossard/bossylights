# Bossylights

A lighting desk for a working operator in small clubs, on mobile rigs and at DJ sets. In function it is a clone of QLC+, with better operation.

## The goal

Bossylights is complete when every item in `plan/` is built. (owner, 2026-12-23)

The operator can do this, in one desktop app on macOS:

1. Set up an output: ENTTEC DMX USB Pro or DDP.
2. Patch fixtures on a universe grid, from the QLC+ fixture library.
3. Make groups. Each group is a grid.
4. Build cues in the programmer. Play them as cue stacks, with chase timing or cue timing. Use palettes for position and colour.
5. Play cue stacks in Execute: pages of buttons and faders, a Grand Master, group masters, Blackout.
6. Follow the music: a BPM number, the beat from VirtualDJ, the beat from audio. Run audio-reactive 2D FX.
7. Operate the desk from an APC mini mk2, with LED feedback.
8. See the rig live in the visualizer and each channel in the DMX monitor.
9. Open, save and recover the show file.
10. Record what you busk, and play it on a timeline.

## Songs

- SONG mode: the list of the songs that the desk knows, play a song with its show, and follow the song that VirtualDJ plays.
- Mix the light shows of 2 songs: a cue stack for each song, and the crossfader of the DJ software sets the level of each show.

## In the plan, with no place in the order yet

- An Art-Net output, and the control of a laser that follows the beat of the desk. (owner, 2026-12-24)

## Not in the plan

- Autopilot.
- sACN.
- Import of QLC+ workspaces.
- Windows and Linux.

## What stays true

- The engine is a separate process. The DMX output continues when the UI fails.
- The desk is always live. It has no edit mode.
- Each term in the UI is in `GLOSSARY.md`.

The decisions behind this page are in `DECISIONS.md` and `decisions/`. The work is in `plan/`.
