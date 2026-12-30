// The words of the desk for each refusal of the engine: one table. A new reason of the engine does not compile until it has a line here.
import { LIMITS, type Refusal, type Reply } from "./engine-api";
import { rangeFault } from "./kit/number";
import type { Picture } from "./picture";

type NamesOf<R> = R extends string ? R : keyof R;
type ReasonName = NamesOf<Refusal>;
type DetailOf<N extends ReasonName> = Refusal extends infer R ? (R extends { [K in N]: infer D } ? D : never) : never;

/** What the words name beside the reason: the picture or the cue stacks of the request. */
export interface About {
  picture?: Picture | undefined;
  removed?: number[];
}
/** A sentence, or one with the details of the reason. */
type Words<N extends ReasonName> = string | ((detail: DetailOf<N>, about: About) => string);

const fixtureOf = ({ picture }: About, number: number) => picture?.patch.find(({ fixture }) => fixture === number);
const otherAddress = ({ universes }: DetailOf<"NoSuchUniverse">) => `The desk has ${universes} universes. Select another address.`;
/** The fixture whose channels or number the request would take. */
const otherFixture = (about: About, fixture: number) => fixtureOf(about, fixture)?.name ?? "Another fixture";

/** The words in each place. */
export const WORDS = {
  /** The controls make only correct values, so what is wrong is a text that is too long. A place that types no text has other words in `AT`. */
  NotACommand: "This text is too long. Type a shorter text.",
  QueueFull: "The engine is busy. Try again.",
  PlayFull: "Too many cue stacks are running. Stop one first.",
  NoNextPhase: "There is no later phase with the same name.",
  NoRoomInPhase: "The next phase with the same name is too short for this cue.",
  InvalidField: "This value is out of range.",
  NotInShow: "This is no longer in the show.",
  NoSuchStack: "This cue stack is no longer in the show.",
  NoSuchCue: "This cue is no longer in the show.",
  EmptyProgrammer: "Set a value first.",
  NothingToUndo: "Nothing to undo",
  NothingToRedo: "Nothing to redo",
  NothingToGo: "Start a cue stack first. Go then starts its next cue.",
  DoctorReads: "PERFORM is on, so Doctor only reads.",
  DoctorNeedsQuiet: "Doctor turns the fixtures on when no cue stack is running, the Grand Master is at 100%, Blackout is off and PERFORM is off.",
  LastCue: "A cue stack needs at least 1 cue. To remove the cue stack, select its button and click Remove.",
  Locked: "The pages are locked.",
  InvalidName: "Type a name that is not in use.",
  InvalidStackName: "Type a name that no other cue stack has.",
  InvalidLayoutName: "Type a name that no layout has.",
  InvalidPageName: "Type a name that no other page has.",
  NoSuchLayout: "This layout is no longer in the show file.",
  NoSuchScreen: "This layout is no longer in the show file.",
  LastPage: "You cannot remove the only page.",
  StackCycle: "A cue stack cannot use itself.",
  /** For example "A cue of Cue stack 4 uses Cue stack 3. Remove that cue first." (A 61). */
  StackInUse: ({ stack }, { picture, removed = [] }) => {
    const cues = picture?.cues ?? [];
    const used = cues.find((each) => removed.includes(each.stack) && cues.some((user) => user.stack === stack && "cue" in user && user.cue.refers_to === each.stack));
    const user = cues.find((each) => each.stack === stack);
    return used && user ? `A cue of ${user.name} uses ${used.name}. Remove that cue first.` : "Another cue stack uses this cue stack.";
  },
  CellTaken: "Another button is on this cell. Use a free cell.",
  OutsideGrid: "The button goes past the edge of the page.",
  ControlInLastColumn: "A control is in the last column. Move it first.",
  ControlInLastRow: "A control is in the last row. Move it first.",
  Perform: "The Playhead follows VirtualDJ. Set PERFORM off to use Play, Pause and Jump.",
  Stale: "The show changed. Try again.",
  TooManyGroupMasters: ({ most }) => `The desk has at most ${most} group masters.`,
  PortInUse: "Another MIDI controller of the show has this port.",
  InvalidProfile: ({ line }) => (line === 0 ? "This MIDI profile has a number that does not fit in a MIDI message." : `This MIDI profile has an error in line ${line}.`),
  TooManyLayouts: ({ most }) => `The desk has at most ${most} saved layouts.`,
  OutsideTheRoom: ({ most }) => `The distance to the middle of the room can be ${most / 1000} m at most.`,
  OverHalfTurn: ({ most }) => `Type an angle from -${most / 10}° to ${most / 10}°.`,
  RoomLength: ({ least, most }) => `The room is from ${least / 1000} m to ${most / 1000} m wide, deep and high.`,
  NoPixels: "The selection has no LED strip and no pixel panel.",
  StripLength: ({ least, most }) => `This length of a strip or a panel is from ${least} mm to ${most / 1000} m.`,
  StripSegments: ({ most }) => `All rows of a strip or a panel have 1 to ${most} segments together.`,
  ThingLength: ({ least, most }) => `A wall or a booth is from ${least / 10} cm to ${most / 1000} m wide, high and deep.`,
  TooMuchHaze: ({ most }) => `The haze is at most ${most}%.`,
  TooManyThings: ({ most }) => `The room has at most ${most} walls and booths.`,
  NothingToSpace: "Select 3 or more fixtures, or 2 panels, on 1 truss, wall or floor.",
  NoSuchTruss: "This truss is not in the room now.",
  NoSuchThing: "This wall or booth is not in the room now.",
  NoGroupSelected: "Select a group with its button first.",
  AboveFull: "The maximum intensity can be 100% at most.",
  CannotOpen: "The desk cannot open the device of this output.",
  EmptyGroup: "Select a fixture first.",
  GridSize: ({ most }) => `A group grid has 1 to ${most} cells.`,
  NoLightsLeft: "The show has too many heads.",
  NoSuchAddress: "An address is from 1 to 512.",
  NoSuchChannel: "This fixture does not have this channel.",
  NoSuchFixture: "The fixture library does not have this fixture type.",
  NoSuchGroup: "The show does not have this group. Create the group first.",
  NoSuchLight: "This head is not in the patch.",
  NoSuchMode: "This fixture type does not have this mode.",
  NoSuchOutput: "This output is no longer in the show.",
  NoSuchPalette: "This palette is no longer in the show.",
  NoSuchUniverse: ({ universes }) => `The universes are 1 to ${universes}.`,
  NotInGroup: "This fixture is not in the group.",
  NotPatched: "This fixture is not in the patch.",
  NumberInUse: ({ fixture }, about) => { const its = fixtureOf(about, fixture); return its ? `${its.name} already has the number ${its.number}` : "Another fixture has this number."; },
  Opening: "This output is not ready yet. Try again.",
  OutsideTravel: "A pan or tilt limit is outside the range of the fixture, or the minimum is above the maximum.",
  Overlaps: ({ fixture }, about) => `${otherFixture(about, fixture)} uses these channels. Move ${fixtureOf(about, fixture)?.name ?? "that fixture"} first.`,
  PastTheEnd: ({ channels }) => `The fixture needs ${channels} channels and does not fit in the rest of the universe.`,
  TickFailed: "The engine has an error and takes no more commands. Restart Bossylights.",
  TooFast: ({ most }) => `This output sends ${most} frames per second at most.`,
  TooManyEdits: "The engine is busy. Try again.",
  TooManyUniverses: ({ most }) => `This output takes ${most} ${most === 1 ? "universe" : "universes"} at most.`,
  TooManyWaiting: "The engine is busy. Try again.",
  Unsupported: "This fixture cannot show this value.",
} satisfies { [N in ReasonName]: Words<N> };

/** The words that only one place has, because the hand did something else there. */
export const AT = {
  layout: { Locked: "The layout is locked." },
  mapping: { Locked: "The mappings are locked." },
  /** A phase or a take that is gone, or a song that closed. */
  song: { NotACommand: WORDS.Stale },
  output: {
    NoSuchOutput: "The show has the maximum number of outputs.",
  },
  removedOutput: {
    Opening: WORDS.Opening,
  },
  patch: {
    NoLightsLeft: "The show has too many heads. Use a mode with fewer heads, or fewer fixtures.",
    PastTheEnd: "The fixture does not fit in the rest of the universe. Select another address.",
    NoSuchUniverse: otherAddress,
    Unsupported: "The desk cannot set the colour of this mode. Select another mode.",
    Overlaps: ({ fixture }, about) => `${otherFixture(about, fixture)} uses these channels`,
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
    if (used > LIMITS.name_bytes) return `This ${what} is too long. The maximum is ${fits} characters`;
    fits++;
  }
}

/** Why a text is no Offset of an FX. The pattern starts again at the edge, so each whole number is good, and the reason does not name the 2 large numbers that the engine can store. */
export const offsetFault = (text: string, of: "columns" | "rows") => rangeFault(text, { least: LIMITS.fx_offset[0], most: LIMITS.fx_offset[1], whole: true }) && `Type a whole number of ${of}, for example 3 or -3`;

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
  if (!reply) return "There is no connection to the engine.";
  if (reply === "Stopping") return "The engine is stopping.";
  if (reply === "Failed") return "The engine could not apply the command.";
  if (typeof reply !== "object" || !("Refused" in reply)) return;
  return refusalWords(reply, at, about) ?? "The engine refused this command.";
}
