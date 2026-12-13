import { createMemo, createSignal, For, Index, Show, type Accessor } from "solid-js";
import { Portal } from "solid-js/web";
import type { Engine } from "./engine";
import type { Button as Placed, ChaseOrder, Command, GridCell, HeldPress, Play, Playback, PlayId, Press, PriorityLevel, Reply, StackTiming } from "./engine-api";
import { commandError, inputTarget, masterLevel, masterPercent } from "./PlaybackControls";
import { cellName, sameCell, secondsFault, usedBy } from "./Programmer";
import { sizeFault } from "./Patch";
import { Button, Fader, Field, named, offWith, Picker } from "./kit/index";
import { LONG_PRESS_MS, pressUp } from "./kit/machines";
import { ENGINE_GONE } from "./kit/situations";

const COLUMNS = 8;
const ROWS = 8;

/** The cells of the grid, row by row. */
const CELLS: GridCell[][] = Array.from({ length: ROWS }, (_, row) => Array.from({ length: COLUMNS }, (_, column): GridCell => [column + 1, row + 1]));

const LEVELS: PriorityLevel[] = ["Low", "Normal", "High"];

const PRESSES: Press[] = ["Hybrid", "Toggle", "Flash"];

/** The name of each setting of "Held press" in the options of a cue stack (A 42). */
const HELD: Record<HeldPress, string> = { AtOnce: "At once", FadeTimes: "Fade times" };

const PLAYBACKS: Playback[] = ["Button", "Fader"];

/** The name of each setting of "Timing" in the options of a cue stack (A 54). */
const TIMINGS: Record<StackTiming, string> = { Chase: "Chase timing", Cue: "Cue timing" };

/** The name of each setting of "Order" in the options of a cue stack (A 52). */
const ORDERS: Record<ChaseOrder, string> = { Loop: "Loop", OneTime: "One time", PingPong: "Ping-pong", Random: "Random" };

/** Why the desk refuses a change of the layout while Lock is on (A 36). */
const LOCKED = "Execute is locked.";

/** Why the desk refuses a cue that refers to a cue stack when the references make a loop (A 61). */
const LOOP = "A loop of cue stacks is not possible.";

/** Why the desk refuses a cue that refers to a cue stack: a loop of references (A 61), or another refusal. */
const referError = (reply: Reply | undefined): string | undefined =>
  typeof reply === "object" && "Refused" in reply && reply.Refused.reason === "LookCycle" ? LOOP : commandError(reply);

/** The cue stack that uses the cue stack of a refused command: with a play of it, or with a cue that refers to it (A 61). */
const inUseBy = (reply: Reply | undefined): number | undefined =>
  typeof reply === "object" && "Refused" in reply && typeof reply.Refused.reason === "object" && "LookInUse" in reply.Refused.reason ? reply.Refused.reason.LookInUse.look : undefined;

/** Toggle and Hybrid stop a cue stack that runs on the way down. Flash stops it only on the release (A 35). */
const stopsOnDown = (press: Press): boolean => press !== "Flash";

/** Flash stops its cue stack on the release, and Hybrid stops it after a long press that started it (A 35). */
const stopsOnRelease = (press: Press, started: boolean, long: boolean): boolean => press === "Flash" || (press === "Hybrid" && started && long);

/** A Flash press with At once starts the cue stack with no Fade in. Each other press starts it with its Fade in (A 42). */
const startOf = (look: number, press: Press, held: HeldPress): Command => (press === "Flash" && held === "AtOnce" ? { StartLook: { look, at_once: true } } : { StartLook: { look } });

/** A Hybrid press with At once that started the cue stack ends its Fade in when the press becomes a long press (A 42). */
const endsFadeInWhenLong = (press: Press, held: HeldPress, started: boolean): boolean => press === "Hybrid" && held === "AtOnce" && started;

/** The release stops a play at once with At once, so that each channel has the value below at once, and with its Fade out with Fade times (A 42). */
const releaseOf = (held: HeldPress, play: PlayId): Command => (held === "AtOnce" ? { ReleaseHold: { play } } : { StopLook: { play } });

/** A play runs until it stops: a play in its Fade out is stopped for the operator (A 40). */
export const runsNow = (play: Play): boolean => !(typeof play.state === "object" && "FadingOut" in play.state);

/** The plays that the replies to StartLook started. */
const startedOf = (replies: (Reply | undefined)[]): PlayId[] => replies.flatMap((reply) => (typeof reply === "object" && "Started" in reply ? [reply.Started.play] : []));

/** A move of the fader of the cue stack `look` to `level` (A 45): at 0 it stops each play that runs. Else it starts the cue stack as the latest, or sets the level of each play that runs. */
const faderCommands = (look: number, level: number, running: PlayId[]): Command[] => {
  if (level === 0) return running.map((play) => ({ StopLook: { play } }));
  if (running.length === 0) return [{ StartLook: { look, level } }];
  return running.map((play) => ({ SetPlayLevel: { play, level } }));
};

/** The name of a page of Execute, for example "Page 2". */
const pageName = (page: number): string => `Page ${page}`;

/** Why the desk refuses a move or a size of a button (A 33), a change while Lock is on (A 36), or another refusal. */
const layoutError = (reply: Reply | undefined): string | undefined => {
  if (typeof reply === "object" && "Refused" in reply && reply.Refused.reason === "Locked") return LOCKED;
  if (typeof reply === "object" && "Refused" in reply && reply.Refused.reason === "CellTaken") return "The button covers another control.";
  if (typeof reply === "object" && "Refused" in reply && reply.Refused.reason === "OutsideGrid") return "The button goes past the edge of the page.";
  return commandError(reply);
};

/** The size of a button in columns and rows, for the style of the button on its cell. */
const spanOf = (button: Placed | undefined) => ({ "--span-columns": button?.columns ?? 1, "--span-rows": button?.rows ?? 1 });

/**
 * The fader of a cue stack (A 44, A 45). It shows the level of the play that runs, else 0%. Each move sends one step, and the steps go to the engine one after the other.
 * A fast step can come before the picture shows the play that the step before it started. So a step starts from the plays after the step before it, until the first picture after that reply.
 * While Move, Cue stack options or Remove is on, a move does not change the level: the press on its cell selects the cue stack.
 */
function StackFader(props: { engine: Engine; session: Accessor<symbol | undefined>; look: number; name: string; plays: Play[]; selects: boolean; send: (commands: Command[]) => Promise<(Reply | undefined)[]> }) {
  const level = inputTarget<number>(props);
  /** The plays that run after the last step, until the first picture after its reply. */
  const running = inputTarget<PlayId[]>(props);
  let steps = Promise.resolve();
  /** Starts, sets or stops the plays that run. It tells if the engine accepted each command. */
  const step = async (percent: number): Promise<boolean> => {
    const plays = running.read(props.plays.map((each) => each.play));
    const to = masterLevel(percent);
    const replies = await props.send(faderCommands(props.look, to, plays));
    // The reply is here: the next step starts from the plays after this step, until the first picture after this reply.
    running.expect(to === 0 ? [] : plays.length > 0 ? plays : startedOf(replies))(true);
    return replies.every((reply) => commandError(reply) === undefined);
  };
  const change = (percent: number) => {
    if (props.selects) return;
    const settle = level.expect(percent);
    steps = steps.then(() => step(percent)).then(settle);
  };
  return <Fader label={props.name} most={100} value={level.read(masterPercent(props.plays[0]?.level ?? 0))} off={props.engine.ready() ? undefined : ENGINE_GONE} onChange={change} />;
}

/** The tools of Execute: Move, as the MOVE key of MagicQ, Cue stack options, as SET in MagicQ (A 27), Remove and Used by (A 62). */
type Tool = "move" | "options" | "remove" | "usedBy";

/** The tool that is on, with the look of the selected button when it has one. Only one tool is on at a time. */
type Mode = { tool: Tool; look?: number };

/** A field of the options. The fields of a cue have the number of the cue, for example "hold 2". */
type OptionField = "columns" | "rows" | "fadeOut" | "soloGroup" | `fadeIn ${number}` | `hold ${number}` | `note ${number}`;

/**
 * Execute: pages of a grid of 8 columns and 8 rows, with the button of each cue stack in its cell. The tabs "Page" show one page at a time,
 * and "Add page" adds an empty page after the last page and shows it (A 32). A cue stack keeps its output on each page.
 * A button fills its cell and the cells to its right and below it, as its size in columns and rows gives (A 33).
 * The button is pressed while its cue stack runs. A cue stack in its Fade out is stopped (A 40). Its setting "Press" gives what a press does: Hybrid, Toggle or Flash (A 35).
 * The press starts a cue stack that is stopped on the way down. Toggle and Hybrid stop a cue stack that runs on the way down.
 * The release stops the cue stack for Flash, and for Hybrid after a long press that started it.
 * The setting "Held press" of the button applies to a Flash press and to a long Hybrid press: At once or Fade times (A 42).
 * With At once, the output shows the full values of the cue during the hold, and the release gives the value below at once.
 * The choice "Playback" puts a button or a fader with the name of the cue stack in its cell (A 44). The fader shows the level of the cue stack that runs, else 0%.
 * When the fader leaves 0%, the cue stack starts as the latest with the level of the fader, as the Grand Master: 50% is 128.
 * While it runs, a move of the fader sets its level. At 0% the cue stack stops with its Fade out (A 45).
 * While Move, Cue stack options or Remove is pressed, a press on a fader is a press on a button, and the fader does not change the level.
 * While Move is pressed, a press on a button selects its cell and does not start or stop its cue stack. A press on a tab shows that page,
 * and Move stays on. A press on a free cell then moves the button there, and Move ends (A 34).
 * While Cue stack options is pressed, a press on a button opens the options of its cue stack and does not start or stop it.
 * The options open in the region at the right of the grid, in the element `optionsIn`, and not on the grid (A 70).
 * The options set the priority level of the cue stack, its setting "Press" and its choice "Playback".
 * They also set the size of its button, its Fade out (A 40) and its solo group (A 48). When a cue stack of a solo group starts, each other cue stack of the group stops with its Fade out.
 * After "Rows", the options show one group for each cue: "Cue 1", "Cue 2" and more. Each group sets the Fade in (A 39), the Hold (A 49) and the Note of its cue (A 57).
 * "Record" after the last cue stores the values of the programmer as a new cue after the last cue. A new cue has the Fade in 0 s and the Hold 1 s.
 * Then the programmer releases its values and its selection clears. The cue stack does not start or stop.
 * The list "Refer to cue stack" after "Record" has each other cue stack. A pick adds a cue after the last cue that refers to that cue stack and plays it (A 59, A 60).
 * The group of this cue shows the name of that cue stack. The desk refuses a loop of references (A 61).
 * The setting "Timing" gives Chase timing or Cue timing (A 54). A new cue stack has Chase timing.
 * With Cue timing, the cell of the cue stack also has "Go" and "Back": Go starts the next cue and Back the cue before (A 55, A 56).
 * Go starts a cue stack that is stopped with Cue 1. Back does nothing then.
 * While the cue stack runs, the cell also has the group "Active cue" with the cue that the last Go or Back started and its note (A 58).
 * The setting "Order" gives the sequence of the cues: Loop, One time, Ping-pong or Random (A 52). A new cue stack has Loop.
 * The field "Default Fade out" gives the Fade out of each new cue stack (A 41).
 * While Lock is on (the bar has it), the desk refuses Move, Add page, and a change of the size, of the setting "Press", of the setting "Held press" or of the choice "Playback" (A 36, A 43).
 * The other presses and the faders still work.
 * While Remove is pressed, a press on a button removes its cue stack, and Remove ends (A 31). A cue stack that runs stops at once first.
 * The desk refuses the removal of a cue stack that a cue refers to: the cue stack stays, and keeps on when it runs (A 61).
 * While "Used by" is pressed, a press on a button shows the Used by list of its cue stack: each cue that refers to it (A 62). The press does not start or stop the cue stack.
 */
export function Execute(props: { engine: Engine; optionsIn: Accessor<HTMLElement | undefined>; clearSelection: () => void }) {
  const session = createMemo(() => props.engine.ready() ? Symbol() : undefined);
  const [reason, setReason] = createSignal("");
  const [mode, setMode] = createSignal<Mode>();
  const [page, setPage] = createSignal(1);
  /** The size, the Fade in, the Hold and the Note of each cue, the Fade out and the solo group that the operator typed in the options, until the desk refuses it: then the fields show the values of the desk again. */
  const [typed, setTyped] = createSignal<Partial<Record<OptionField, string>>>({});
  /** The Default Fade out that the operator typed, until the desk refuses it: then the field shows the value of the desk again. */
  const [typedDefault, setTypedDefault] = createSignal<string>();
  const off = () => (props.engine.ready() ? undefined : ENGINE_GONE);
  const pages = createMemo(() => props.engine.picture()?.pages ?? 1);
  /** The page that shows: the last page when the show has fewer pages. */
  const shown = () => Math.min(page(), pages());
  /** The tabs of the pages: made again only when the number of pages changes. */
  const tabs = createMemo(() => named(Array.from({ length: pages() }, (_, at) => pageName(at + 1))));
  const buttonOn = (cell: GridCell) => props.engine.picture()?.buttons.find((each) => each.page === shown() && sameCell(each.cell, cell));
  const stackOn = (cell: GridCell) => {
    const look = buttonOn(cell)?.look;
    return props.engine.picture()?.looks.find((each) => each.look === look);
  };
  const plays = (look: number) => props.engine.picture()?.state.plays.filter((play) => play.look === look) ?? [];
  /** The plays of the cue stack `look` that run. */
  const runs = (look: number) => plays(look).filter(runsNow);
  const locked = () => props.engine.picture()?.locked ?? false;
  const pressOf = (look: number): Press => props.engine.picture()?.buttons.find((each) => each.look === look)?.press ?? "Hybrid";
  const heldOf = (look: number): HeldPress => props.engine.picture()?.buttons.find((each) => each.look === look)?.held ?? "AtOnce";
  const send = async (commands: Command[]) => {
    const replies = await Promise.all(commands.map((command) => props.engine.command(command)));
    setReason(replies.map(commandError).find((why) => why !== undefined) ?? "");
    return replies;
  };
  /** Each button that is down, by look: its settings "Press" and "Held press", whether the press started the cue stack, and the plays that the release can stop. */
  const down = new Map<number, Promise<{ press: Press; held: HeldPress; started: boolean; stops: PlayId[] }>>();
  /** The press on the button of `look` goes down: it starts the cue stack when it is stopped, and else stops it unless the setting is Flash. */
  const playDown = (look: number) => {
    const press = pressOf(look);
    const held = heldOf(look);
    const running = runs(look).map((each) => each.play);
    const started = running.length === 0;
    const commands: Command[] = started ? [startOf(look, press, held)] : stopsOnDown(press) ? running.map((play) => ({ StopLook: { play } })) : [];
    const pressed = send(commands).then((replies) => ({
      press,
      held,
      started,
      stops: started ? startedOf(replies) : running,
    }));
    down.set(look, pressed);
    if (endsFadeInWhenLong(press, held, started)) setTimeout(() => void pressBecomesLong(look, pressed), LONG_PRESS_MS);
  };
  /** The press on the button of `look` becomes a long press: while the same press is down, the plays that it started show the full values of the cue (A 42). */
  const pressBecomesLong = async (look: number, pressed: Promise<{ stops: PlayId[] }>) => {
    const { stops } = await pressed;
    if (down.get(look) === pressed) await send(stops.map((play) => ({ EndFadeIn: { play } })));
  };
  /** Whether the cue stack `look` has Cue timing: its cell has Go and Back (A 54). */
  const stepsCues = (look: number) => props.engine.picture()?.timings.find((each) => each.look === look)?.timing === "Cue";
  /** The text of the group "Active cue" of the cue stack `look`: the cue of its play and the note of the cue, for example "Cue 2: Chorus". `undefined` when the cell has no such group (A 58). */
  const activeOf = (look: number): string | undefined => {
    const play = runs(look)[0];
    if (play === undefined || !stepsCues(look)) return undefined;
    const row = props.engine.picture()?.looks.filter((each) => each.look === look)[play.cue - 1];
    const note = row !== undefined && "cue" in row ? row.cue.note : "";
    return note === "" ? `Cue ${play.cue}` : `Cue ${play.cue}: ${note}`;
  };
  /** Go: each play of the cue stack `look` that runs starts its next cue. A cue stack that is stopped starts with Cue 1 (A 56). */
  const go = (look: number) => {
    const running = runs(look).map((each) => each.play);
    void send(running.length === 0 ? [{ StartLook: { look } }] : running.map((play) => ({ Go: { play } })));
  };
  /** Back: each play of the cue stack `look` that runs starts the cue before (A 56). */
  const back = (look: number) => void send(runs(look).map((each) => ({ Back: { play: each.play } })));
  /** The press on the button of `look` comes up after a tap or a long press: it stops the cue stack when the setting "Press" asks for it. */
  const playUp = async (look: number, long: boolean) => {
    const pressed = down.get(look);
    down.delete(look);
    if (pressed === undefined) return;
    const { press, held, started, stops } = await pressed;
    if (stopsOnRelease(press, started, long)) await send(stops.map((play) => releaseOf(held, play)));
  };
  /** The name of the cue stack `look`. */
  const nameOf = (look: number | undefined): string | undefined => props.engine.picture()?.looks.find((each) => each.look === look)?.name;
  /** Why the desk refuses the removal of the cue stack `look`: a cue of another cue stack refers to it, for example "Cue stack 4 refers to Cue stack 3." (A 61), or another refusal. */
  const removeError = (reply: Reply | undefined, look: number): string | undefined => {
    const by = inUseBy(reply);
    const user = by === look ? undefined : nameOf(by);
    const name = nameOf(look);
    return user === undefined || name === undefined ? commandError(reply) : `${user} refers to ${name}.`;
  };
  /**
   * Removes the cue stack `look`. The engine refuses this while a play of the cue stack runs: then each play stops at once, so that its channels go to the value below,
   * and the desk removes the cue stack. The engine also refuses it while a cue refers to the cue stack: then the cue stack stays, and keeps on when it runs (A 61).
   */
  const remove = async (look: number) => {
    setMode(undefined);
    const first = await props.engine.command({ RemoveLook: { look } });
    const stops = inUseBy(first) === look ? plays(look) : [];
    const released = await Promise.all(stops.map((each) => props.engine.command({ ReleaseHold: { play: each.play } })));
    const replies = stops.length === 0 ? [first] : [...released, await props.engine.command({ RemoveLook: { look } })];
    setReason(replies.map((reply) => removeError(reply, look)).find((why) => why !== undefined) ?? "");
  };
  /** Whether the tool `tool` is on. */
  const active = (tool: Tool): boolean => mode()?.tool === tool;
  /** The cue stack of the button that the tool `tool` has selected: `undefined` when the tool is off or has no button. */
  const pickedBy = (tool: Tool): number | undefined => {
    const current = mode();
    return current?.tool === tool ? current.look : undefined;
  };
  const pressButton = (look: number) => {
    const current = mode();
    if (current === undefined) playDown(look);
    else if (current.tool === "remove") void remove(look);
    else {
      if (current.tool === "options") setTyped({});
      setMode({ tool: current.tool, look });
    }
  };
  /** While Move, Cue stack options, Remove or Used by is on, a press selects a cue stack. */
  const selecting = () => mode() !== undefined;
  /** A cell is selected when Move or Cue stack options has its button. Used by and Remove select no cell. */
  const selected = (cell: GridCell): boolean => {
    const look = pickedBy("move") ?? pickedBy("options");
    return look !== undefined && buttonOn(cell)?.look === look;
  };
  /** Turns the tool `tool` on, or off when it is on. Move is refused while Lock is on, and then the tool that is on stays on. */
  const toggle = (tool: Tool) => {
    if (tool === "move" && !active("move") && locked()) {
      setReason(LOCKED);
      return;
    }
    if (tool === "options") setTyped({});
    setMode(active(tool) ? undefined : { tool });
  };
  /** The cue stack whose Used by list shows, with the list: one line for each cue that refers to it (A 62). */
  const shownUse = () => {
    const look = pickedBy("usedBy");
    if (look === undefined) return undefined;
    const looks = props.engine.picture()?.looks ?? [];
    const name = nameOf(look);
    return name === undefined ? undefined : { name, lines: usedBy(looks, (cue) => cue.refers_to === look) };
  };
  /** Each other cue stack of the show, in the order of the cue stacks: a cue of the cue stack `look` can refer to it (A 59). */
  const othersOf = (look: number) => {
    const looks = props.engine.picture()?.looks ?? [];
    return looks.filter((each, at) => "cue" in each && each.look !== look && looks.findIndex((other) => other.look === each.look) === at);
  };
  /** The cue stack whose options are open, with its priority level, its Fade out, its solo group, its timing, its order, its button and its cues: the n-th row of the look is Cue n. */
  const opened = () => {
    const look = pickedBy("options");
    if (look === undefined) return undefined;
    const picture = props.engine.picture();
    const rows = picture?.looks.filter((each) => each.look === look) ?? [];
    const stack = rows[0];
    const level = picture?.priorities.find((each) => each.look === look);
    const fadeOut = picture?.fade_outs.find((each) => each.look === look);
    const soloGroup = picture?.solo_groups.find((each) => each.look === look)?.group ?? "";
    const timing = picture?.timings.find((each) => each.look === look)?.timing ?? "Chase";
    const order = picture?.chase_orders.find((each) => each.look === look)?.order ?? "Loop";
    const button = picture?.buttons.find((each) => each.look === look);
    return stack && level && fadeOut && button ? { look: stack.look, name: stack.name, priority: level.priority, fadeOut: fadeOut.seconds, soloGroup, timing, order, button, cues: rows.flatMap((each) => ("cue" in each ? [each.cue] : [])) } : undefined;
  };
  /** Sets the number of columns or rows of the button of the cue stack `look`. The other number stays. */
  const setSize = async (look: number, size: { columns?: string; rows?: string }) => {
    setTyped({ ...typed(), ...size });
    const columns = size.columns === undefined ? null : Number(size.columns);
    const rows = size.rows === undefined ? null : Number(size.rows);
    const why = layoutError(await props.engine.command({ SetButtonSize: { look, columns, rows } }));
    if (why !== undefined) setTyped({});
    setReason(why ?? "");
  };
  /** Sets the Fade in of the cue `cue` of the cue stack `look` to the seconds in `text` (A 39). */
  const setFadeIn = async (look: number, cue: number, text: string) => {
    setTyped({ ...typed(), [`fadeIn ${cue}`]: text });
    const why = commandError(await props.engine.command({ SetFadeIn: { look, cue, seconds: Number(text) } }));
    if (why !== undefined) setTyped({});
    setReason(why ?? "");
  };
  /** Sets the Hold of the cue `cue` of the cue stack `look` to the seconds in `text` (A 49). */
  const setHold = async (look: number, cue: number, text: string) => {
    setTyped({ ...typed(), [`hold ${cue}`]: text });
    const why = commandError(await props.engine.command({ SetHold: { look, cue, seconds: Number(text) } }));
    if (why !== undefined) setTyped({});
    setReason(why ?? "");
  };
  /** Sets the Note of the cue `cue` of the cue stack `look` to `text` (A 57). */
  const setNote = async (look: number, cue: number, text: string) => {
    setTyped({ ...typed(), [`note ${cue}`]: text });
    const why = commandError(await props.engine.command({ SetNote: { look, cue, note: text } }));
    if (why !== undefined) setTyped({});
    setReason(why ?? "");
  };
  /** Stores the values of the programmer as a new cue after the last cue of the cue stack `look` (A 49). Then the selection of the programmer clears. */
  const recordCue = async (look: number) => {
    const why = commandError(await props.engine.command({ RecordCue: { look } }));
    setReason(why ?? "");
    if (why === undefined) props.clearSelection();
  };
  /** Adds a cue after the last cue of the cue stack `look` that refers to the cue stack with the name `name` (A 59). The engine refuses a loop of references (A 61). */
  const referTo = async (look: number, name: string) => {
    const to = othersOf(look).find((each) => each.name === name)?.look;
    if (to === undefined) return;
    setReason(referError(await props.engine.command({ ReferCue: { look, to } })) ?? "");
  };
  /** Sets the Fade out of the cue stack `look` to the seconds in `text` (A 40). */
  const setFadeOut = async (look: number, text: string) => {
    setTyped({ ...typed(), fadeOut: text });
    const why = commandError(await props.engine.command({ SetFadeOut: { look, seconds: Number(text) } }));
    if (why !== undefined) setTyped({});
    setReason(why ?? "");
  };
  /** Puts the cue stack `look` in the solo group with the name in `text` (A 48). */
  const setSoloGroup = async (look: number, text: string) => {
    setTyped({ ...typed(), soloGroup: text });
    const why = commandError(await props.engine.command({ SetSoloGroup: { look, group: text } }));
    if (why !== undefined) setTyped({});
    setReason(why ?? "");
  };
  /** Sets the timing of the cue stack `look`: Chase timing or Cue timing (A 54). */
  const setTiming = async (look: number, name: string) => {
    const timing = (Object.keys(TIMINGS) as StackTiming[]).find((each) => TIMINGS[each] === name);
    if (timing === undefined) return;
    setReason(commandError(await props.engine.command({ SetTiming: { look, timing } })) ?? "");
  };
  /** Sets the order of the cue stack `look`: Loop, One time, Ping-pong or Random (A 52). */
  const setOrder = async (look: number, name: string) => {
    const order = (Object.keys(ORDERS) as ChaseOrder[]).find((each) => ORDERS[each] === name);
    if (order === undefined) return;
    setReason(commandError(await props.engine.command({ SetChaseOrder: { look, order } })) ?? "");
  };
  /** Sets the Default Fade out, the Fade out of each new cue stack, to the seconds in `text` (A 41). */
  const setDefaultFadeOut = async (text: string) => {
    setTypedDefault(text);
    const why = commandError(await props.engine.command({ SetDefaultFadeOut: { seconds: Number(text) } }));
    if (why !== undefined) setTypedDefault(undefined);
    setReason(why ?? "");
  };
  const addPage = async () => {
    const next = pages() + 1;
    const why = layoutError(await props.engine.command("AddPage"));
    if (why === undefined) setPage(next);
    setReason(why ?? "");
  };
  const setPriority = async (look: number, name: string) => {
    const priority = LEVELS.find((level) => level === name);
    if (priority === undefined) return;
    const reply = await props.engine.command({ SetPriorityLevel: { look, priority } });
    setReason(commandError(reply) ?? "");
  };
  const setPress = async (look: number, name: string) => {
    const press = PRESSES.find((each) => each === name);
    if (press === undefined) return;
    setReason(layoutError(await props.engine.command({ SetButtonPress: { look, press } })) ?? "");
  };
  /** Sets the setting "Held press" of the button of the cue stack `look` (A 42). */
  const setHeld = async (look: number, name: string) => {
    const held: HeldPress = name === HELD.FadeTimes ? "FadeTimes" : "AtOnce";
    setReason(layoutError(await props.engine.command({ SetHeldPress: { look, held } })) ?? "");
  };
  /** Sets the choice "Playback" of the cue stack `look`: a button or a fader (A 44). */
  const setPlayback = async (look: number, name: string) => {
    const playback = PLAYBACKS.find((each) => each === name);
    if (playback === undefined) return;
    setReason(layoutError(await props.engine.command({ SetPlayback: { look, playback } })) ?? "");
  };
  /**
   * A press on a free cell moves the selected button there. A press on a cell with a button is the press of the button.
   * A press on a cell with a fader selects its cue stack while Move, Cue stack options or Remove is on.
   */
  const pressCell = async (cell: GridCell) => {
    const placed = buttonOn(cell);
    if (placed?.playback === "Fader" && selecting()) pressButton(placed.look);
    const moving = pickedBy("move");
    if (moving === undefined || placed !== undefined) return;
    const reply = await props.engine.command({ MoveButton: { look: moving, page: shown(), cell } });
    setMode((now) => (now?.tool === "move" ? undefined : now));
    setReason(layoutError(reply) ?? "");
  };
  return (
    <section aria-label="Execute" class="execute">
      <Picker
        kind="tabs"
        label="Page"
        options={tabs()}
        picked={pageName(shown())}
        {...offWith(off())}
        after={{ label: "Add page", onPress: () => void addPage() }}
        onPick={(name) => setPage(Number(name.slice("Page ".length)))}
      />
      <div class="execute-grid" role="grid" style={{ "--columns": COLUMNS }}>
        <For each={CELLS}>
          {(row) => (
            <div class="execute-row" role="row">
              <For each={row}>
                {(cell) => (
                  <div class="execute-cell" role="gridcell" aria-label={cellName(cell)} aria-selected={selected(cell)} onClick={() => void pressCell(cell)}>
                    <Show when={stackOn(cell)}>
                      {(stack) => (
                        <div class="execute-button" style={spanOf(buttonOn(cell))}>
                          <Show
                            when={buttonOn(cell)?.playback === "Fader"}
                            fallback={
                              <Button
                                kind="toggle"
                                label={stack().name}
                                state={runs(stack().look).length > 0 ? "on" : "off"}
                                {...offWith(off())}
                                held={{ onDown: () => pressButton(stack().look), onUp: (heldMs) => void playUp(stack().look, pressUp(heldMs) === "upLong"), onLost: () => void playUp(stack().look, true) }}
                                onPress={() => {}}
                              />
                            }
                          >
                            <StackFader engine={props.engine} session={session} look={stack().look} name={stack().name} plays={runs(stack().look)} selects={selecting()} send={send} />
                          </Show>
                          <Show when={stepsCues(stack().look)}>
                            <div class="execute-steps">
                              <Button label="Go" {...offWith(off())} onPress={() => go(stack().look)} />
                              <Button label="Back" {...offWith(off())} onPress={() => back(stack().look)} />
                            </div>
                            <Show when={activeOf(stack().look)}>
                              {(text) => <div class="execute-active" role="group" aria-label="Active cue">{text()}</div>}
                            </Show>
                          </Show>
                        </div>
                      )}
                    </Show>
                  </div>
                )}
              </For>
            </div>
          )}
        </For>
      </div>
      <div class="execute-tools">
        <Button kind="toggle" label="Move" state={active("move") ? "on" : "off"} {...offWith(off())} onPress={() => toggle("move")} />
        <Button kind="toggle" label="Cue stack options" state={active("options") ? "on" : "off"} {...offWith(off())} onPress={() => toggle("options")} />
        <Field kind="text" label="Default Fade out" value={typedDefault() ?? String(props.engine.picture()?.default_fade_out ?? 0)} saves="enter or leave" refuse={secondsFault} {...offWith(off())} onText={(text) => void setDefaultFadeOut(text)} />
        <Button kind="toggle" label="Remove" state={active("remove") ? "on" : "off"} {...offWith(off())} onPress={() => toggle("remove")} />
        <Button kind="toggle" label="Used by" state={active("usedBy") ? "on" : "off"} {...offWith(off())} onPress={() => toggle("usedBy")} />
      </div>
      <Show when={props.optionsIn()}>
        {(mount) => (
          <Portal mount={mount()}>
            <Show when={opened()}>
              {(stack) => (
                <section aria-label={`Options of ${stack().name}`}>
                  <Picker kind="segments" label="Priority level" options={named(LEVELS)} picked={stack().priority} {...offWith(off())} onPick={(name) => void setPriority(stack().look, name)} />
                  <Picker kind="segments" label="Press" options={named(PRESSES)} picked={stack().button.press} {...offWith(off())} onPick={(name) => void setPress(stack().look, name)} />
                  <Picker kind="segments" label="Held press" options={named(Object.values(HELD))} picked={HELD[stack().button.held]} {...offWith(off())} onPick={(name) => void setHeld(stack().look, name)} />
                  <Picker kind="segments" label="Playback" options={named(PLAYBACKS)} picked={stack().button.playback} {...offWith(off())} onPick={(name) => void setPlayback(stack().look, name)} />
                  <Field kind="text" label="Columns" value={typed().columns ?? String(stack().button.columns)} saves="enter or leave" refuse={sizeFault} {...offWith(off())} onText={(text) => void setSize(stack().look, { columns: text })} />
                  <Field kind="text" label="Rows" value={typed().rows ?? String(stack().button.rows)} saves="enter or leave" refuse={sizeFault} {...offWith(off())} onText={(text) => void setSize(stack().look, { rows: text })} />
                  <Index each={stack().cues}>
                    {(cue, at) => {
                      const number = at + 1;
                      return (
                        <div role="group" aria-label={`Cue ${number}`}>
                          <Show when={nameOf(cue().refers_to)}>{(name) => <span>{name()}</span>}</Show>
                          <Field kind="text" label="Fade in" value={typed()[`fadeIn ${number}`] ?? String(cue().fade_in)} saves="enter or leave" refuse={secondsFault} {...offWith(off())} onText={(text) => void setFadeIn(stack().look, number, text)} />
                          <Field kind="text" label="Hold" value={typed()[`hold ${number}`] ?? String(cue().hold)} saves="enter or leave" refuse={secondsFault} {...offWith(off())} onText={(text) => void setHold(stack().look, number, text)} />
                          <Field kind="text" label="Note" clears value={typed()[`note ${number}`] ?? cue().note} saves="enter or leave" {...offWith(off())} onText={(text) => void setNote(stack().look, number, text)} />
                        </div>
                      );
                    }}
                  </Index>
                  <Button label="Record" {...offWith(off())} onPress={() => void recordCue(stack().look)} />
                  <Picker kind="list" label="Refer to cue stack" options={named(othersOf(stack().look).map((each) => each.name))} picked="" {...offWith(off())} onPick={(name) => void referTo(stack().look, name)} />
                  <Picker kind="segments" label="Timing" options={named(Object.values(TIMINGS))} picked={TIMINGS[stack().timing]} {...offWith(off())} onPick={(name) => void setTiming(stack().look, name)} />
                  <Picker kind="segments" label="Order" options={named(Object.values(ORDERS))} picked={ORDERS[stack().order]} {...offWith(off())} onPick={(name) => void setOrder(stack().look, name)} />
                  <Field kind="text" label="Fade out" value={typed().fadeOut ?? String(stack().fadeOut)} saves="enter or leave" refuse={secondsFault} {...offWith(off())} onText={(text) => void setFadeOut(stack().look, text)} />
                  <Field kind="text" label="Solo group" value={typed().soloGroup ?? stack().soloGroup} saves="enter or leave" {...offWith(off())} onText={(text) => void setSoloGroup(stack().look, text)} />
                </section>
              )}
            </Show>
          </Portal>
        )}
      </Show>
      <Show when={shownUse()}>
        {(use) => (
          <section aria-label={`Used by ${use().name}`}>
            <ul>
              <For each={use().lines}>{(line) => <li>{line}</li>}</For>
            </ul>
          </section>
        )}
      </Show>
      <Show when={reason()}>{(why) => <p class="refusal" role="alert">{why()}</p>}</Show>
    </section>
  );
}
