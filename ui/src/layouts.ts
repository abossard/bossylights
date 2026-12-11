/** The layouts of the desk, in the order of their buttons in the bar. The desk starts in the first one (A 66). */
export const LAYOUTS = ["Show", "Programmer", "Patch", "Outputs", "Stage"] as const;

export type Layout = (typeof LAYOUTS)[number];

/** The views of the desk. Outputs is the output list with its setup, the show file controls and the frame. */
export type View = "Execute" | "Playback" | "Running" | "Programmer" | "Patch" | "Outputs";

/** The views that each layout shows, and no other view (A 67). */
const SHOWN: Record<Layout, readonly View[]> = {
  Show: ["Execute", "Playback", "Running"],
  Programmer: ["Programmer"],
  Patch: ["Patch"],
  Outputs: ["Outputs"],
  Stage: ["Execute", "Running"],
};

/** True when the layout `layout` shows the view `view`. */
export const shows = (layout: Layout, view: View): boolean => SHOWN[layout].includes(view);
