// The words for what a step of Undo did. The engine says it as data.
import type { Did } from "./things";

const ACTS: Record<Did["act"], string> = { Add: "Add", Change: "Change", Rename: "Rename", Move: "Move", Remove: "Remove", Record: "Record", Update: "Update", Edit: "Edit", Set: "Set", Release: "Release", Accept: "Accept", Reject: "Reject" };
/** 1 thing, and several of them. */
const PARTS: Record<Did["of"], readonly [string, string]> = {
  Fixture: ["fixture", "fixtures"], Type: ["fixture type", "fixture types"], Fx: ["FX", "FX"], Group: ["group", "groups"], Palette: ["palette", "palettes"], Page: ["page", "pages"], CueStack: ["cue stack", "cue stacks"], Cue: ["cue", "cues"],
  Button: ["button", "buttons"], Control: ["control", "controls"], Controller: ["MIDI controller", "MIDI controllers"], Mapping: ["mapping", "mappings"], Song: ["song", "songs"], Phase: ["phases", "phases"],
  Take: ["take", "takes"], Stage: ["stage", "stage"], Layout: ["layout", "layouts"], Output: ["output", "outputs"], Setting: ["setting", "settings"], Values: ["", "values"],
  Level: ["Intensity of", "intensities"], GroupMaster: ["Master of", "intensities"], GrandMaster: ["Grand Master", "intensities"],
};

/** A change of 1 intensity has no verb: "Intensity of Strobe". */
const isLevel = ({ of, count }: Did) => count === 1 && (of === "Level" || of === "GroupMaster" || of === "GrandMaster");

/** A change of a whole part has no name: the engine does not say what was added or removed there. */
const isWhole = ({ act, name, count }: Did) => act === "Change" && name === "" && count === 1;

/** For example "Remove cue Strobe", "Change 3 fixtures", "Edit stage" or "Accept changes to Ball". */
export const stepName = (did: Did) => {
  const { act, of, name, count } = did;
  const things = count > 1 ? [String(count), PARTS[of][1]] : act === "Accept" || act === "Reject" ? [name] : [PARTS[of][0], name];
  const verb = act === "Accept" || act === "Reject" ? `${ACTS[act]} changes to` : isWhole(did) ? ACTS.Edit : ACTS[act];
  return [...(isLevel(did) ? [] : [verb]), ...things].filter((word) => word !== "").join(" ");
};
