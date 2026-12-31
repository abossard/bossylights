// The layouts that come with the desk, and the dock. Only data: no other file has the name of a layout.
const layout = (name, columns, rows, widgets) => ({ name, columns, rows, widgets: Object.entries(widgets).map(([widget, [c, r, w, h, closed]]) => ({ widget, at: [c, r, w, h], ...(closed ? { closed: true } : {}) })) });
export const LAYOUTS = [
  layout("Show", 24, 16, { things: [0, 0, 4, 16], page: [4, 0, 12, 9], rig: [4, 9, 12, 2], cues: [16, 0, 8, 16], running: [4, 11, 4, 5], preview: [8, 11, 4, 5], button: [12, 11, 4, 5] }),
  layout("Programmer", 24, 16, { things: [0, 0, 4, 16, true], rig: [0, 0, 17, 4], channels: [0, 4, 12, 9], selection: [0, 13, 12, 3], hand: [12, 4, 5, 3], palettes: [12, 7, 5, 9], fx: [12, 7, 5, 9, true], cues: [17, 0, 7, 16] }),
  layout("Patch", 24, 16, { library: [0, 0, 4, 16], map: [4, 0, 16, 16], details: [20, 0, 4, 16] }),
  layout("I/O", 24, 16, { inputs: [0, 0, 4, 16], things: [0, 6, 4, 10, true], controller: [4, 0, 7, 16, true], connections: [4, 0, 15, 16], device: [19, 0, 5, 16] }),
  layout("Stage", 24, 16, { stageFixtures: [0, 0, 4, 16], stage: [4, 0, 15, 12], fx: [4, 12, 7, 4], palettes: [11, 12, 8, 4], stageDetails: [19, 0, 5, 16] }),
  layout("Song", 24, 16, { songs: [0, 0, 4, 16], things: [0, 0, 4, 16, true], timeline: [4, 0, 20, 4], phases: [4, 4, 5, 12], page: [9, 4, 9, 12], rig: [18, 4, 6, 5], songCues: [18, 9, 6, 7] }),
  layout("FX", 24, 16, { fxLibrary: [0, 0, 5, 16], fxPreview: [5, 0, 14, 9], drives: [5, 9, 14, 2], fxLayers: [5, 11, 14, 5], fxSettings: [19, 0, 5, 16] }),
  layout("Engine", 24, 16, { engine: [0, 0, 19, 11], engineDetails: [19, 0, 5, 16], log: [0, 11, 10, 5], messages: [10, 11, 9, 5] }),
  layout("Auto-DJ", 24, 16, { things: [0, 0, 4, 16], autoSong: [4, 0, 14, 5], autoRule: [4, 5, 14, 8], autoSongs: [4, 13, 14, 3], rig: [18, 0, 6, 4], autoRules: [18, 4, 6, 12] }),
];
export const DOCK = layout("Dock", 48, 2, { actions: [0, 0, 48, 1], blackout: [0, 1, 4, 1], layouts: [4, 1, 18, 1], tempo: [22, 1, 3, 1], undo: [25, 1, 7, 1], state: [32, 1, 5, 1], stopAll: [37, 1, 3, 1], release: [40, 1, 3, 1], master: [43, 1, 5, 1] });
