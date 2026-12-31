// The words for what a step of Undo did. The engine says it as data.
import type { Did } from "./things";

const ACTS: Record<Did["act"], string> = { Add: "Add", Change: "Change", Rename: "Rename", Move: "Move", Remove: "Remove", Record: "Record", Update: "Update", Edit: "Edit", Set: "Set", Release: "Release", Accept: "Accept", Reject: "Reject", Split: "Split", Reset: "Reset", Fill: "Fill", Discard: "Discard" };
/** 1 thing, and several of them. */
const PARTS: Record<Did["of"], readonly [string, string]> = {
  Fixture: ["fixture", "fixtures"], Type: ["fixture type", "fixture types"], Fx: ["FX", "FX"], Group: ["group", "groups"], Palette: ["palette", "palettes"], Rule: ["rule", "rules"], Page: ["page", "pages"], CueStack: ["cue stack", "cue stacks"], Cue: ["cue", "cues"],
  Button: ["button", "buttons"], Control: ["control", "controls"], Controller: ["MIDI controller", "MIDI controllers"], Mapping: ["mapping", "mappings"], Song: ["song", "songs"], Phase: ["phase", "phases"],
  Take: ["take", "takes"], Action: ["action", "actions"], Stage: ["stage", "stage"], Wall: ["wall", "walls"], Booth: ["booth", "booths"], Truss: ["truss", "trusses"], Room: ["room size", "room sizes"], Haze: ["haze", "haze"], PhaseStack: ["cue stack", "cue stacks"], Layout: ["layout", "layouts"], Output: ["output", "outputs"], Setting: ["setting", "settings"], Values: ["", "values"],
  Level: ["Intensity of", "intensities"], GroupMaster: ["Master of", "intensities"], GrandMaster: ["Grand Master", "intensities"],
};

/** A change of 1 intensity has no verb: "Intensity of Strobe". */
const isLevel = ({ of, count }: Did) => count === 1 && (of === "Level" || of === "GroupMaster" || of === "GrandMaster");

/** A change of a whole part has no name: the engine does not say what was added or removed there. */
const isWhole = ({ act, name, count }: Did) => act === "Change" && name === "" && count === 1;

/** "intensity", "intensity and colour" or "intensity, colour and zoom". "FX" stays as it is. */
const listed = (properties: readonly string[]) => {
  const words = properties.map((word) => (word === word.toUpperCase() ? word : word.charAt(0).toLowerCase() + word.slice(1)));
  return words.length < 2 ? (words[0] ?? "values") : `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`;
};

/** For example "Set intensity and colour of 8 fixtures". */
const ofValues = ({ act, count, properties }: Did) => `${ACTS[act]} ${listed(properties)}${count === 0 ? "" : ` of ${count} ${PARTS.Fixture[count === 1 ? 0 : 1]}`}`;

/** For example "Remove cue Strobe", "Move 3 fixtures", "Split phase Drop 1" or "Accept changes to Ball". */
export const stepName = (did: Did) => {
  const { act, of, name, count } = did;
  if (of === "Values") return ofValues(did);
  if (act === "Fill") return "Fill the phases";
  if (act === "Discard") return "Discard phase changes";
  if (of === "Take" && act === "Record") return `Recording of ${name}`;
  if (of === "PhaseStack") return `${ACTS[act]} ${name} ${act === "Add" ? "to" : "from"} the phases`;
  if (of === "Phase" && isWhole(did)) return "Edit phases";
  const things = count > 1 ? [String(count), PARTS[of][1]] : act === "Accept" || act === "Reject" ? [name] : [PARTS[of][0], name];
  const isAccept = act === "Accept" || act === "Reject";
  const verb = isAccept ? `${ACTS[act]} changes to` : isWhole(did) && (of === "Stage" || of === "Song") ? ACTS.Edit : ACTS[act];
  return [...(isLevel(did) ? [] : [verb]), ...things].filter((word) => word !== "").join(" ");
};
