# Decisions

The owner made these decisions in an interview on 2026-12-09. `(Q n)` is the question number in the interview. A new decision of the owner replaces a line here.

## Rules

- One product: one coherent lighting desk. In function it is a clone of QLC+.
- Work on the elements that the operator sees and operates. Each feature works from end to end.
- Parts that do not serve the one product leave the repository.
- All text for the user follows ASD-STE100. Each thing has one precise name, the name that a lighting designer uses.
- A thin slice that works from end to end comes first, with its test. Then the feature and the test grow together.
- End-to-end and integration tests come first. Module tests at the public API of a crate are acceptable, with lower priority. No unit tests.
- One harness lets a person or an agent develop and test the software quickly.
- All work is on `main`. No worktrees.

## Product

- The user is a working operator: small clubs, mobile rigs, DJ sets. (Q1)
- Version 1 has all eight areas: patch, looks with an editor, effects, Playback, channel faders with DMX monitor, output setup, MIDI controller with LED feedback, timeline. (Q2)
- The desk does the QLC+ jobs with a better model where one exists. (Q3)
- No import of QLC+ workspaces. (Q4)
- Version 1 runs on a macOS laptop. (Q5)
- The acceptance test of version 1 is one full night that the owner busks by hand. Recording and timeline come directly after. Autopilot is version 2. (Q6, Q41, follow-up)
- The largest rig has up to 8 universes, with pixel strips. (Q7)
- One operator, plus one remote control later. No work on the code for many windows. (Q48)

## Words

- Look is the word for all things that you play. The kinds are Scene, Chaser, Effect and Cue list. (Q8)
- The view for live playback is Playback. Its controls are Button and Fader. Pad is a control on a MIDI controller. (Q9, follow-up)
- Fixture, Fixture type, Head, Attribute, Intensity, Grand Master, Priority, Visualizer: see `GLOSSARY.md`.

## Patch and fixtures

- The patch UI is a universe grid: you put a fixture on a free address. (Q10)
- Options for one fixture: pan and tilt limits, maximum intensity or dimmer curve, exclusion from Grand Master and Blackout, home position and default values. No invert. (Q11)
- Each group is a grid. A list is a grid with one row. (Q12)
- A colour on a fixture with a colour wheel: the desk selects the nearest colour of the wheel. (Q13)

## Looks and programming

- You build a look in the programmer: select fixtures, set values live, press Record. (Q14)
- You select fixtures with group buttons and with a tap in a list or a grid. (Q15)
- One scene holds many fixtures and groups, each with all its attributes. (Q16)
- Times are in seconds or in beats, selected for each look. (Q17)
- The first effects are 2D effects: the HUE Matrix scripts of the owner's QLC+ fork, ported 1 to 1, audio reactive. They run on all heads whose hue converts to RGB or RGBW. 2D includes 1D. (Q18)
- Chaser: order loop, one time, ping-pong, random. A fade time and a hold time for each step. (Q19)
- Cue list: Go, Back, a fade time and a note for each cue. No tracking. (Q20)
- Palettes for position and colour. A look refers to the palette. (Q21)
- Edits during a show: Record, Update, Undo. (Q22)

## Live playback

- No modes. The desk is always live. One Lock control protects the layout. (Q23)
- Priority: the levels stay. On one level, HTP for intensity and LTP for the other channels. (Q24)
- Blackout: a tap latches, a hold is momentary. It changes the intensity only. (Q25)
- One Grand Master, and group masters for sets of fixtures. (Q26)
- Each button has a setting: Toggle, Flash or Hybrid. The default is Hybrid. (Q27)
- Solo groups that you define: a new look stops the other looks of its group. (Q28)
- A Running list with Stop for each look, plus Release all. (Q29)
- One global tempo. A speed multiplier for each look. A speed fader and a size fader for the selected effect. (Q30)
- Strobe, fog and haze have no special controls. A fader controls a group of channels. (Q31)
- Playback is a grid with pages. A control fills one or more cells. A page can mirror the controller. (Q32)
- Controls in Playback: button for a look, fader for the intensity of a look, tap tempo and speed, XY pad, colour picker, cue list. (Q33)
- No keyboard keys and no second window. (Q34)

## Outputs, controllers and music

- Outputs: ENTTEC DMX USB Pro and DDP. No Art-Net, no sACN, no laser output in version 1. (Q35, Q42, follow-up)
- Output setup: the desk lists the interfaces that it finds. You select one and assign universes. (Q36)
- MIDI: a built-in profile for the APC mini mk2 that mirrors a page, plus Learn. The engine reads MIDI. (Q37)
- A fader with no motor uses pickup, with the fader position on the pads. (Q38)
- LED feedback: the colour of the look, bright for running and dim for ready, a blink for a look that waits for the beat, the fader position. (Q39)
- Tempo sources: a BPM number, VirtualDJ over OS2L, and beat detection from audio. The audio engine of the owner's QLC+ fork is ported in full. (Q40)

## Visualizer and show file

- The visualizer is a live monitor in the desk. It shows each patched fixture, and the engine sends DMX to it. (Q43)
- It shows beams, colours, gobos, prism, haze and pixels. Fixtures stand in rows by group with a general 3D model. No audience figures, no laser. (Q44)
- Show file: Open, New, recent files, automatic copies of the last 10 states, and the last file opens at start. (Q45)

## Repository

- Theory Lab, the mockups and the APC prototypes leave now. Each view is built new in `ui/`. (Q46)
- These parts leave now: WASM engine, simulation crate, TLA+ model, contract suite, UI specification and catalog, beat tracker crate, experiments, mutation tests, scorecard, document generators, coverage file, all old documents. (Q47)
- Specification, plan and work items are lean Markdown files in the repository. No issues. (Q49)
- The branches stay for now. The worktrees go. (follow-up)
- The Art-Net and sACN code leaves. `PLAN.md` says where to find it. (follow-up)
- `research/rig-viz` moves to `visualizer/`. (follow-up)
- The 9 open GitHub issues get the state closed. No issue is deleted. (follow-up)
- Each cut is one local commit on `main`. No push until the owner says so. (follow-up)

## Harness

- An end-to-end test goes from a press in the real UI to the DMX values at the output. Each output has a debug mode that gives the values that it sends. (Q50)
- The first slice is the first DMX output: add an output, patch one dimmer, set it to full by hand, read the DMX values. (Q51)
- One list of operator workflows. Each workflow is one end-to-end test. A feature is done when its test passes. (Q52)
- Keep a Rust test when it checks DMX output or a file through a crate API. Remove the others. (Q53)
- The full suite runs in less than 2 minutes, before each push. (Q54)
- Before a release, the owner does a rig check by hand with a real DMX interface and one fixture. (Q55)
- Agents work in parallel on `main`. The agent that writes a test does not write the implementation. (Q56)
- No CI. The local harness is the gate. (Q57)
- The tests use the garage rig only. (Q58)
- A test run gives a page with a screenshot of each step, the DMX values of each step as a file, and a long run each night. (Q59)

## Not decided

- The look model. The owner wants a dedicated design round: nodes or a graph, near ChamSys, with programming terms. (Q3)
- When you release a value, does the DMX output jump or fade to the look below? (Q3 follow-up)
- How the engine runs the 72 HUE Matrix scripts, which are JavaScript. (Q18)
