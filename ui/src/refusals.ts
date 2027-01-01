// The words of the desk for each refusal of the engine: one table. A new reason of the engine does not compile until it has a line here.
import { LIMITS, type Refusal, type Reply } from "./engine-api";
import { rangeFault } from "./kit/number";
import type { Picture } from "./picture";
import { counted } from "./counted.ts";

type NamesOf<R> = R extends string ? R : keyof R;
type ReasonName = NamesOf<Refusal>;
type DetailOf<N extends ReasonName> = Refusal extends infer R ? (R extends { [K in N]: infer D } ? D : never) : never;

/** What the words name beside the reason: the picture or the cue stacks of the request. */
export interface About {
  picture?: Picture | undefined;
  removed?: number[];
}
/** A text, or one with the details of the reason. */
type Words<N extends ReasonName> = string | ((detail: DetailOf<N>, about: About) => string);

const fixtureOf = ({ picture }: About, number: number) => picture?.patch.find(({ fixture }) => fixture === number);
const otherAddress = ({ universes }: DetailOf<"NoSuchUniverse">) => `Universes: 1 to ${universes} · Select another address`;
/** The fixture whose channels or number the request would take. */
const otherFixture = (about: About, fixture: number) => `Channels: used by ${fixtureOf(about, fixture)?.name ?? "another fixture"}`;

/** The words in each place. */
export const WORDS = {
  /** The controls make only correct values, so what is wrong is a text that is too long. A place that types no text has other words in `AT`. */
  NotACommand: "Text: too long",
  QueueFull: "Engine: busy",
  NoNextPhase: "Later phase with this name: none",
  NoRoomInPhase: "Next phase: too short for this cue",
  PlaysThere: "Cue stack: already here",
  InvalidField: "Value: out of range",
  NotInShow: "Removed from the show",
  NoSuchStack: "Cue stack: removed",
  NoSuchCue: "Cue: removed",
  EmptyProgrammer: "Set a value",
  NothingToUndo: "Nothing to undo",
  NothingToRedo: "Nothing to redo",
  NothingToGo: "Start or select a cue stack",
  DoctorReads: "Doctor: no check · PERFORM: on",
  DoctorNeedsQuiet: "Doctor needs: no cue stack playing, Grand Master 100%, Blackout off, PERFORM off",
  LastCue: "Last cue: stays · Remove the cue stack: right-click its button, Remove",
  Locked: "Pages: locked",
  InvalidName: "Name: in use",
  InvalidStackName: "Name: in use",
  InvalidPageName: "Name: in use",
  NoSuchScreen: "Screen: removed",
  LastPage: "Only page",
  StackCycle: "Cue stack: cannot contain itself",
  /** For example "Chase: used in a cue of Verse · Remove it from that cue" (A 61). The window knows only the first cue stack that a cue contains, so the name of the removed one comes from the request. */
  StackInUse: ({ stack }, { picture, removed = [] }) => {
    const nameOf = (number: number | undefined) => picture?.cues.find((each) => each.stack === number)?.name;
    const user = nameOf(stack);
    const used = removed.length === 1 ? nameOf(removed[0]) : undefined;
    return user && used && used !== user ? `${used}: used in a cue of ${user} · Remove it from that cue` : "Cue stack: used by another cue stack";
  },
  CellTaken: "Cell: used · Use a free cell",
  OutsideGrid: "Button: past the page edge",
  ControlInLastColumn: "Last column: used by a control · Move it",
  ControlInLastRow: "Last row: used by a control · Move it",
  Perform: "Playhead: VirtualDJ · Turn PERFORM off",
  Stale: "Show: changed, not done",
  PortInUse: "Port: used by another MIDI controller",
  InvalidProfile: ({ line }) => (line === 0 ? "MIDI profile: number too large" : `MIDI profile error: line ${line}`),
  OutsideTheRoom: ({ most }) => `Distance: ${most / 1000} m or less`,
  OverHalfTurn: ({ most }) => `Angle: -${most / 10}° to ${most / 10}°`,
  RoomLength: ({ least, most }) => `Room: ${least / 1000} m to ${most / 1000} m`,
  NoPixels: "LED strip, pixel panel: not selected",
  StripLength: ({ least, most }) => `Length: ${least} mm to ${most / 1000} m`,
  StripSegments: ({ most }) => `Segments: 1 to ${most}`,
  ThingLength: ({ least, most }) => `Wall, booth: ${least / 10} cm to ${most / 1000} m`,
  TooMuchHaze: ({ most }) => `Haze: ${most}% or less`,
  NothingToSpace: "Select 3 fixtures or 2 panels on 1 truss, wall or floor",
  NoSuchTruss: "Truss: removed",
  NoSuchThing: "Wall or booth: removed",
  AboveFull: "Maximum intensity: 100%",
  CannotOpen: "Output device: cannot open",
  EmptyGroup: "Select a fixture",
  GridSize: ({ most }) => `Group grid: 1 to ${most} cells`,
  NoLightsLeft: "Heads: too many",
  NoSuchAddress: "Address: 1 to 512",
  NoSuchChannel: "Channel: not on this fixture",
  NoSuchFixture: "Fixture type: not in the library",
  NoSuchGroup: "Group: not in the show",
  NoSuchLight: "Head: not patched",
  NoSuchMode: "Mode: not in this fixture type",
  NoSuchOutput: "Output: removed",
  NoSuchPalette: "Palette: removed",
  AlreadyStored: ({ palette }) => `Already stored: ${palette}`,
  NoSuchUniverse: ({ universes }) => `Universes: 1 to ${universes}`,
  NotInGroup: "Fixture: not in the group",
  NotPatched: "Fixture: not patched",
  NumberInUse: ({ fixture }, about) => { const its = fixtureOf(about, fixture); return its ? `Number ${its.number}: used by ${its.name}` : "Number: used by another fixture"; },
  Opening: "Output: not ready",
  OutsideTravel: "Pan or tilt limit: outside the range, or minimum above maximum",
  Overlaps: ({ fixture }, about) => `${otherFixture(about, fixture)} · Move that fixture`,
  PastTheEnd: ({ channels }) => `Universe: no room for ${counted(channels, "channel")} · Select another address`,
  TickFailed: "Engine: error, takes no commands · Restart Bossylights",
  TooFast: ({ most }) => `Maximum: ${most} frames per second`,
  TooManyUniverses: ({ most }) => `Maximum: ${counted(most, "universe")}`,
  TooManyWaiting: "Engine: busy",
  Unsupported: "Value: not possible on this fixture",
} satisfies { [N in ReasonName]: Words<N> };

/** The words that only one place has, because the hand did something else there. */
export const AT = {
  layout: { Locked: "Screen: locked" },
  mapping: { Locked: "Mappings: locked" },
  /** A phase or a take that is gone, or a song that closed. */
  song: { NotACommand: WORDS.Stale },
  output: {
    NoSuchOutput: "Outputs: maximum reached",
  },
  removedOutput: {
    Opening: WORDS.Opening,
  },
  patch: {
    NoLightsLeft: "Heads: too many · Use a mode with fewer heads, or fewer fixtures",
    PastTheEnd: "Universe: no room for this fixture · Select another address",
    NoSuchUniverse: otherAddress,
    Unsupported: "Colour: not possible in this mode · Select another mode",
    Overlaps: ({ fixture }, about) => otherFixture(about, fixture),
  },
} satisfies Record<string, { [N in ReasonName]?: Words<N> }>;
export type RefusedAt = keyof typeof AT;

/** Why a text is no time in seconds, as a Fade in. */
export const secondsFault = (text: string) => rangeFault(text, { least: LIMITS.seconds[0], most: LIMITS.seconds[1] });

/** Why a name, a note or another text is too long for the engine, which counts bytes: a letter such as é has 2. */
export function nameFault(text: string, what: "name" | "note" | "text" = "name"): string | undefined {
  const bytes = new TextEncoder();
  let [used, fits] = [0, 0];
  for (const letter of text.trim()) {
    used += bytes.encode(letter).length;
    if (used > LIMITS.name_bytes) return `${what[0]!.toUpperCase()}${what.slice(1)}: too long · Maximum: ${fits} characters`;
    fits++;
  }
}

/** Why a text is no Offset of an FX. The pattern starts again at the edge, so each whole number is good, and the reason does not name the 2 large numbers that the engine can store. */
export const offsetFault = (text: string, of: "columns" | "rows") => rangeFault(text, { least: LIMITS.fx_offset[0], most: LIMITS.fx_offset[1], whole: true }) && `${of[0]!.toUpperCase()}${of.slice(1)}: whole number, example 3 or -3`;

/** Why the engine refused a request, in the words of the place `at`. Nothing when the reply is no refusal. */
export function refusalWords(reply: Reply | undefined, at?: RefusedAt, about: About = {}): string | undefined {
  if (typeof reply !== "object" || !("Refused" in reply)) return;
  const { reason } = reply.Refused;
  const [name, detail]: [string, unknown] = typeof reason === "string" ? [reason, undefined] : (Object.entries(reason) as [string, unknown][])[0]!;
  type Table = Record<string, string | ((detail: unknown, about: About) => string)>;
  const words = (at && (AT[at] as Table)[name]) ?? (WORDS as Table)[name];
  return typeof words === "function" ? words(detail, about) : words;
}

/** Why the engine did not take a request. Nothing when it did. */
export function commandError(reply: Reply | undefined, at?: RefusedAt, about?: About): string | undefined {
  if (!reply) return "Engine: not connected";
  if (reply === "Stopping") return "Engine: stopping";
  if (reply === "Failed") return "Command: not done";
  if (typeof reply !== "object" || !("Refused" in reply)) return;
  return refusalWords(reply, at, about) ?? "Command: refused";
}
