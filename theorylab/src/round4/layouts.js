// The layouts that come with the desk, and the dock. Only data: no other file has the name of a layout.
const layout = (name, columns, rows, widgets) => ({ name, columns, rows, widgets: Object.entries(widgets).map(([widget, [c, r, w, h, closed]]) => ({ widget, at: [c, r, w, h], ...(closed ? { closed: true } : {}) })) });
export const LAYOUTS = [
  layout("Show", 24, 16, { page: [0, 0, 15, 16], rig: [15, 0, 9, 5], cues: [15, 5, 9, 5], button: [15, 10, 9, 4], running: [15, 14, 9, 2] }),
  layout("Programmer", 24, 16, { rig: [0, 0, 18, 4], channels: [0, 4, 18, 8], selection: [0, 12, 18, 4], hand: [18, 0, 6, 3], cues: [18, 3, 6, 6], palettes: [18, 9, 6, 7], fx: [18, 9, 6, 7, true] }),
  layout("Patch", 24, 16, { library: [0, 0, 4, 16], map: [4, 0, 16, 16], details: [20, 0, 4, 16] }),
  layout("I/O", 24, 16, { inputs: [0, 0, 4, 16], connections: [4, 0, 14, 16], device: [18, 0, 6, 16] }),
  layout("Stage", 24, 16, { stageFixtures: [0, 0, 4, 16], stage: [4, 0, 15, 12], fx: [4, 12, 7, 4], palettes: [11, 12, 8, 4], stageDetails: [19, 0, 5, 16] }),
];
export const DOCK = layout("Dock", 48, 2, { actions: [0, 0, 48, 1], blackout: [0, 1, 4, 1], layouts: [4, 1, 18, 1], tempo: [22, 1, 3, 1], undo: [25, 1, 7, 1], state: [32, 1, 5, 1], stopAll: [37, 1, 3, 1], release: [40, 1, 3, 1], master: [43, 1, 5, 1] });
