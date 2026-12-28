// The words of the desk for each refusal of the engine: one table. A new reason of the engine does not compile until it has a line here.
import { type ChannelNumbers, LIMITS, type ProjectOutput, type Refusal, type Reply } from "./engine-api";
import { CHANNELS, flat, type Picture, sentChannels } from "./picture";

type NamesOf<R> = R extends string ? R : keyof R;
type ReasonName = NamesOf<Refusal>;
type DetailOf<N extends ReasonName> = Refusal extends infer R ? (R extends { [K in N]: infer D } ? D : never) : never;

/** What the words name beside the reason: the picture, the size of the fixture, the output or the cue stacks of the request. */
export interface About {
  picture?: Picture | undefined;
  channels?: number;
  output?: ProjectOutput;
  removed?: number[];
}
/** A sentence, or one with the details of the reason. No sentence: the words of the reason alone. */
type Words<N extends ReasonName> = string | ((detail: DetailOf<N>, about: About) => string | undefined);

/** The channels of its last universe that `output` does not send, because they make no whole pixel. RGBW sends each channel. */
const unsent = (output: ProjectOutput): ChannelNumbers[] => {
  const { first, count } = "Kind" in output ? output.Kind.universes : output.Attached.universes;
  const universe = first + count - 1;
  const sent = sentChannels([output], universe)[universe - 1] ?? CHANNELS;
  return Array.from({ length: CHANNELS - sent }, (_, at) => ({ universe, address: sent + at + 1 }));
};

/** The names of channels, for example "6/511 and 6/512". */
const channelNames = (channels: ChannelNumbers[]): string => channels.map(({ universe, address }) => `${universe}/${address}`).join(" and ");

const fixtureOf = ({ picture }: About, number: number) => picture?.patch.find(({ fixture }) => fixture === number);
const otherAddress = (_: unknown, { picture }: About) => `The desk has ${picture?.universes.length ?? 0} universes. Select another address.`;

/** The words in each place. `null`: the desk says the name of the reason. */
export const WORDS = {
  /** The controls make only correct values, so what is wrong is a text that is too long. A place that types no text has other words in `AT`. */
  NotACommand: "This text is too long. Type a shorter text.",
  QueueFull: "The engine's command queue is full.",
  PlayFull: "All playback slots are in use.",
  NoFreeFx: `${LIMITS.fx_of_a_cue} FX run at the same time. Stop a cue stack first.`,
  NoNextPhase: "The song has no later phase with this label.",
  NoRoomInPhase: "The next phase with this label is too short for this cue.",
  NoSuchStack: "This cue stack is no longer in the show.",
  WorkLimit: "This command exceeds the engine's work limit.",
  EmptyProgrammer: "The programmer holds no value.",
  NothingToUndo: "No change to undo",
  DoctorReads: "PERFORM is on, so Doctor only reads.",
  DoctorNeedsQuiet: "Doctor lights the lights when no cue stack plays, the Grand Master is at 100%, Blackout is off and PERFORM is off.",
  LastCue: "Use Remove in Execute for the full cue stack.",
  Locked: "Execute is locked.",
  InvalidName: "Type a name that is not in use.",
  InvalidStackName: "Type a name that no other cue stack has.",
  InvalidLayoutName: "Type a name that no layout has.",
  InvalidPageName: "Type a name that no other page has.",
  NoSuchLayout: "This layout is no longer in the show file.",
  LastPage: "A show keeps its last page.",
  StackCycle: "A loop of cue stacks is not possible.",
  /** For example "Cue stack 4 refers to Cue stack 3." (A 61). */
  StackInUse: ({ stack }, { picture, removed = [] }) => {
    const cues = picture?.cues ?? [];
    const used = cues.find((each) => removed.includes(each.stack) && cues.some((user) => user.stack === stack && "cue" in user && user.cue.refers_to === each.stack));
    const user = cues.find((each) => each.stack === stack);
    return used && user && `${user.name} refers to ${used.name}.`;
  },
  CellTaken: "The button covers another control.",
  OutsideGrid: "The button goes past the edge of the page.",
  ControlInLastColumn: "A control is in the last column. Move it first.",
  ControlInLastRow: "A control is in the last row. Move it first.",
  PageColumns: ({ least, most }) => `A page has ${least} to ${most} columns.`,
  PageRows: ({ least, most }) => `A page has ${least} to ${most} rows.`,
  Perform: "The Playhead follows VirtualDJ. Set PERFORM off to use Play, Pause and Jump.",
  Stale: "The show changed. Try again.",
  TooManyEntries: "The programmer holds too many different values for one cue.",
  TooManyGroupMasters: ({ most }) => `The desk has at most ${most} group masters.`,
  TooManyXyPads: ({ most }) => `Execute has at most ${most} XY pads.`,
  TooManyColourPalettes: ({ most }) => `Execute holds the colour palettes of at most ${most} groups.`,
  TooManyMappings: ({ most }) => `The desk has at most ${most} mappings.`,
  TooManyLayouts: ({ most }) => `The desk has at most ${most} stored layouts.`,
  OutsideTheRoom: ({ most }) => `A place is at most ${most / 1000} m from the middle of the room.`,
  OverHalfTurn: ({ most }) => `An angle is from -${most / 10}° to ${most / 10}°.`,
  RoomLength: ({ least, most }) => `The room is from ${least / 1000} m to ${most / 1000} m wide, deep and high.`,
  NoPixels: "The selection has no LED strip and no pixel panel.",
  StripLength: ({ least, most }) => `This length of a strip or a panel is from ${least} mm to ${most / 1000} m.`,
  StripSegments: ({ most }) => `All rows of a strip or a panel have 1 to ${most} segments together.`,
  ThingLength: ({ least, most }) => `A wall or a booth is from ${least / 10} cm to ${most / 1000} m wide, high and deep.`,
  TooMuchHaze: ({ most }) => `The haze is at most ${most}%.`,
  TooManyThings: ({ most }) => `The room has at most ${most} walls and booths.`,
  NoSuchThing: "This wall or booth is not in the room now.",
  NoGroupSelected: "Select a group with its button first.",
  VisualizerIsOpen: "The Visualizer is open in another window.",
  AboveFull: null,
  CannotOpen: null,
  EmptyGroup: null,
  GrabFull: null,
  GridSize: null,
  NoLightsLeft: null,
  NoSuchAddress: null,
  NoSuchChannel: null,
  NoSuchFixture: null,
  NoSuchGroup: null,
  NoSuchLight: null,
  NoSuchMode: null,
  NoSuchOutput: null,
  NoSuchPalette: null,
  NoSuchUniverse: null,
  NotInGroup: null,
  NotPatched: null,
  NotSent: null,
  NotStreamed: null,
  Opening: null,
  OutsideTravel: null,
  Overlaps: null,
  PastTheEnd: null,
  ShowFileFull: null,
  StreamsFixture: null,
  TickFailed: null,
  TooFast: null,
  TooManyEdits: null,
  TooManyCues: null,
  TooManyMembers: null,
  TooManyUniverses: null,
  TooManyWaiting: null,
  Unsupported: null,
} satisfies { [N in ReasonName]: Words<N> | null };

/** A change that would give a cue more values than it holds. */
const CUE_FULL = "A cue has too many different values for this change";

/** The words that only one place has, because the hand did something else there. */
export const AT = {
  layout: { Locked: "The layout is locked." },
  mapping: { Locked: "The mappings are locked." },
  cues: { TooManyEntries: CUE_FULL },
  /** A phase or a take that is gone, or a song that closed. */
  song: { NotACommand: WORDS.Stale },
  output: {
    NoSuchOutput: "Each output number is in use",
    StreamsFixture: ({ fixture }, about) => {
      const its = fixtureOf(about, fixture);
      const lost = about.output ? unsent(about.output) : [];
      if (its && lost.some((at) => flat(its) <= flat(at) && flat(at) < flat(its) + its.channels)) return `RGB does not send ${channelNames(lost)}. ${its.name} uses a channel there. Select RGBW, or move ${its.name}.`;
    },
  },
  removedOutput: {
    Opening: "The desk still opens this output. Try again.",
    StreamsFixture: ({ fixture }, about) => {
      const its = fixtureOf(about, fixture);
      return its && `${its.name} needs this output. Add an output for its universes, or remove the fixture.`;
    },
  },
  patch: {
    NoLightsLeft: "The desk has too few free heads. Use a mode with fewer heads, or fewer fixtures.",
    PastTheEnd: otherAddress,
    NoSuchUniverse: otherAddress,
    NotStreamed: ({ first, last }, { channels = 0 }) =>
      channels > CHANNELS ? `One output must send universes ${first} to ${last} for this fixture` : `The fixture does not fit in the rest of universe ${first}. Select another address.`,
    Unsupported: "The desk cannot set the colour of this mode. Select another mode.",
    TooManyEntries: CUE_FULL,
    NotSent: ({ output }, { picture }) => {
      const its = picture?.project.outputs[output - 1];
      return its ? `The RGB output does not send ${channelNames(unsent(its))}. Select another address.` : undefined;
    },
    Overlaps: ({ fixture }, about) => {
      const its = fixtureOf(about, fixture);
      return its && `${its.name} uses these channels`;
    },
  },
} satisfies Record<string, { [N in ReasonName]?: Words<N> }>;
export type RefusedAt = keyof typeof AT;

/** Why the engine refused a request, in the words of the place `at`. Nothing when the reply is no refusal, or when the desk has no words for the reason. */
export function refusalWords(reply: Reply | undefined, at?: RefusedAt, about: About = {}): string | undefined {
  if (typeof reply !== "object" || !("Refused" in reply)) return;
  const { reason } = reply.Refused;
  const [name, detail]: [string, unknown] = typeof reason === "string" ? [reason, undefined] : (Object.entries(reason) as [string, unknown][])[0]!;
  type Table = Record<string, string | null | ((detail: unknown, about: About) => string | undefined)>;
  const words = ((at && (AT[at] as Table)[name]) ?? (WORDS as Table)[name]) ?? null;
  return (typeof words === "function" ? words(detail, about) : words) ?? undefined;
}

/** Why the engine did not take a request. Nothing when it did. */
export function commandError(reply: Reply | undefined, at?: RefusedAt, about?: About): string | undefined {
  if (!reply) return "The engine disconnected before answering.";
  if (reply === "Stopping") return "The engine is stopping.";
  if (reply === "Failed") return "The engine could not apply the command.";
  if (typeof reply !== "object" || !("Refused" in reply)) return;
  const { reason } = reply.Refused;
  return refusalWords(reply, at, about) ?? `The engine refused this command (${typeof reason === "string" ? reason : Object.keys(reason)[0]}).`;
}
