// The words for what a step of Undo did. The engine says it as data.
import type { Did } from "./things";

const ACTS: Record<Did["act"], string> = { Add: "Add", Change: "Change", Rename: "Rename", Move: "Move", Remove: "Remove", Record: "Record", Update: "Update", Set: "Set", Release: "Release", Accept: "Accept", Reject: "Reject" };
/** 1 thing, and several of them. */
const PARTS: Record<Did["of"], readonly [string, string]> = {
  Fixture: ["fixture", "fixtures"], Group: ["group", "groups"], Palette: ["palette", "palettes"], Page: ["page", "pages"], CueStack: ["cue stack", "cue stacks"], Cue: ["cue", "cues"],
  Button: ["button", "buttons"], Control: ["control", "controls"], Controller: ["controller", "controllers"], Mapping: ["mapping", "mappings"], Song: ["song", "songs"], Phase: ["phases", "phases"],
  Take: ["take", "takes"], Stage: ["stage", "stage"], Layout: ["layout", "layouts"], Output: ["output", "outputs"], Setting: ["setting", "settings"], Values: ["", "values"],
};

/** For example "Remove cue Strobe" or "Change 3 fixtures". */
export const stepName = ({ act, of, name, count }: Did) =>
  [ACTS[act], ...(count > 1 ? [String(count), PARTS[of][1]] : [PARTS[of][0], name])].filter((word) => word !== "").join(" ");
