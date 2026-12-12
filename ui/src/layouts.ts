import type { StoredLayout, View } from "./engine-api";

/** The layouts of the desk, in the order of their buttons in the bar. The desk starts in the first one (A 66). */
export const LAYOUTS = ["Show", "Programmer", "Patch", "Outputs", "Stage"] as const;

/** The views that each layout shows, and no other view (A 67). Outputs is the output list with its setup, the show file controls and the frame. */
const SHOWN: Record<(typeof LAYOUTS)[number], readonly View[]> = {
  Show: ["Execute", "Playback", "Running"],
  Programmer: ["Programmer"],
  Patch: ["Patch"],
  Outputs: ["Outputs"],
  Stage: ["Execute", "Running"],
};

/** The layouts of the bar, in the order of their buttons: the layouts of the desk, then the layouts that the operator stored. A stored layout with the name of a button that is there adds no button (A 72). */
export function layoutsOf(stored: readonly StoredLayout[]): StoredLayout[] {
  const own = LAYOUTS.map((name) => ({ name, views: [...SHOWN[name]] }));
  return [...own, ...stored.filter((each) => !own.some((layout) => layout.name === each.name))];
}

/** True when the layout `name` shows the view `view`. */
export const shows = (stored: readonly StoredLayout[], name: string, view: View): boolean =>
  layoutsOf(stored).some((layout) => layout.name === name && layout.views.includes(view));
