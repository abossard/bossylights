import { createEffect, createMemo, createSignal, For, Index, on, Show, untrack, type Accessor, type Signal } from "solid-js";
import { Portal } from "solid-js/web";
import type { Engine } from "./engine";
import { JOIN_HIDES, LIMITS, VALUES } from "./engine-api";
import type { Button as Placed, ChaseOrder, Command, Cue as StoredCue, GridCell, HeldPress, Play, PlayId, Property, Reading as Clock, Reply, Speed, StackTiming } from "./engine-api";
import { inputTarget, masterLevel, masterPercent, playOf, stackLevel } from "./PlaybackControls";
import { commandError, WORDS } from "./refusals";
import { giveStack, type PhaseTool } from "./Phases";
import type { TakeEdit } from "./take";
import { beatsFault, cellName, percentOf, sameCell, secondsFault, sizeFault, usedBy, wordOf } from "./Programmer";
import { createLiveReply } from "./fixture-controls";
import { fixturesOf } from "./selection";
import { timeText } from "./incidents";
import { fxFaultText, fxLoadLine, loadPart, shownPage, stacksOf, type ExecuteControl, type ExecutePage, type KeptPage, type StackColour } from "./picture";
import { Steps } from "./Arrange";
import { learnText, masterName, pageNames, pageNumber } from "./mapping";
import type { Axis } from "./layouts";
import { Button, Confirm, Fader, Field, FxPreview, keepInStrip, keepPlace, keepRoomy, List, ListRow, named, Note, offWith, ownLook, Picker, Reading, Row, Stack, View, XY, type Colour, type OwnColour } from "./kit/index";

/** The size of a new page, and of a page that the desk has not reported: 8 columns and 8 rows (A 149). */
const NEW_PAGE: ExecutePage = [8, 8, 1];

/** The cells of a page of `columns` by `rows`, row by row. */
const cellsOf = ([columns, rows]: ExecutePage): GridCell[][] => Array.from({ length: rows }, (_, row) => Array.from({ length: columns }, (_, column): GridCell => [column + 1, row + 1]));

const LEVELS = VALUES.PriorityLevel;

const PRESSES = VALUES.Press;

/** The name of each setting of "Held press" in the options of a cue stack (A 42). */
const HELD: Record<HeldPress, string> = { AtOnce: "At once", FadeTimes: "Fade times" };

const PLAYBACKS = VALUES.Playback;

/** The setting "Start" of a button in the options of a cue stack (A 134): Now, Beat and Bar, in this order. */
const STARTS = VALUES.When;

/** The choice "Tempo source" beside the field "Tempo" (A 136): Number, Audio and VirtualDJ, in this order. */
const TEMPO_SOURCES = VALUES.TempoSource;

/** What each Tap says while the Tempo source is not Number (BEAT-MARKS). */
const NUMBER_ONLY = "Number only";

/** The beats of a bar, one for each of the Beat marks (BEAT-MARKS). */
const BEATS = [0, 1, 2, 3];

/** The name of each setting of the choice "BPM range" after the choice "Tempo source" (A 178): 72 to 144 and 100 to 200, in this order. */
const BPM_RANGES: Record<Clock["bpm_range"], string> = { From72To144: "72 to 144", From100To200: "100 to 200" };
/** The first option of the choice Audio input: the desk opens no device. */
const NO_INPUT = "No input";
/** The texts beside the choice Audio input, by the state of the input. */
const INPUT_TEXTS = { Lost: "Input lost", Silent: "No sound" } as const;

/** The name of each setting of "Timing" in the options of a cue stack (A 54). */
const TIMINGS: Record<StackTiming, string> = { Chase: "Chase timing", Cue: "Cue timing" };

/** The name of each setting of "Order" in the options of a cue stack (A 52). */
const ORDERS: Record<ChaseOrder, string> = { Loop: "Loop", OneTime: "One time", PingPong: "Ping-pong", Random: "Random" };

/** The setting "Speed" in the options of a cue stack (A 132): Half, Normal and Double, in this order. */
const SPEEDS = VALUES.Speed;

/** The setting "Time unit" in the options of a cue stack (CHASE-BEATS): Seconds and Beats, in this order. */
const TIME_UNITS = VALUES.TimeUnit;

/** The first setting of "Colour" in the options of a cue stack: the colour comes from its Cue 1 (A 242). */
const FROM_CUE = "From Cue 1";

/** The colours of the setting "Colour" in the options of a cue stack (A 242), each part from 0 to 65535. */
export const COLOURS: Record<string, OwnColour> = {
  Red: { red: 65535, green: 0, blue: 0 },
  Orange: { red: 65535, green: 32768, blue: 0 },
  Yellow: { red: 65535, green: 65535, blue: 0 },
  Green: { red: 0, green: 65535, blue: 0 },
  Cyan: { red: 0, green: 65535, blue: 65535 },
  Blue: { red: 0, green: 0, blue: 65535 },
  Violet: { red: 32768, green: 0, blue: 65535 },
  Pink: { red: 65535, green: 26214, blue: 45875 },
  White: { red: 65535, green: 65535, blue: 65535 },
};

/** The name of `colour` in the list of the colours: empty for a colour that is not in the list, and nothing for no colour. */
export const colourNamed = (colour: OwnColour | null): string | undefined =>
  colour === null ? undefined : (Object.keys(COLOURS).find((name) => COLOURS[name]?.red === colour.red && COLOURS[name].green === colour.green && COLOURS[name].blue === colour.blue) ?? "");

/** The name of the colour of a cue stack in the setting "Colour". */
const colourName = (own: StackColour | undefined): string => colourNamed(own?.set === true ? own.colour : null) ?? FROM_CUE;

/**
 * The blink of a cue stack with the play `play` at `beat` of the tempo, as an LED of a controller: `undefined` while it does not wait. While it waits, its edge shows (true) in the first half of each beat,
 * and not (false) in the second half. The beat can be negative.
 */
export const blinkOf = (play: Play | undefined, beat: number): boolean | undefined => (play?.waits ? beat - Math.floor(beat) < 0.5 : undefined);

/** The colour of a text that lies on the button of a cue stack while it is filled with its own colour `own`. A button with a fill of paper has ink (A 242, A 243). */
const fillText = (own: StackColour | undefined) => (own === undefined ? {} : { "--fill-text": ownLook(own.colour).text });

const { Locked: LOCKED } = WORDS;

/** The size of a button in columns and rows, for the style of the button on its cell. */
const spanOf = (button: Placed | undefined) => ({ "--span-columns": button?.columns ?? 1, "--span-rows": button?.rows ?? 1 });

/** Whether the button fills `cell` of its page: its cell, or a cell to its right or below it (A 33). */
const fills = (button: Placed, cell: GridCell): boolean =>
  button.cell[0] <= cell[0] && cell[0] < button.cell[0] + button.columns && button.cell[1] <= cell[1] && cell[1] < button.cell[1] + button.rows;

/**
 * The fader of a cue stack (A 44, A 45). It shows the level `level` of the play that runs, else 0%. Each move sends one command with the cue stack and the level,
 * and the engine starts, sets or stops the cue stack. After a move, the fader shows the level that it sent until the first picture after the reply,
 * so a fast next move starts from it. While Move, Cue stack options or Remove is on, a move does not change the level: the press on its cell selects the cue stack.
 */
function StackFader(props: { engine: Engine; session: Accessor<symbol | undefined>; stack: number; name: string; own: OwnColour | undefined; level: number; selects: boolean; send: (commands: Command[]) => Promise<(Reply | undefined)[]> }) {
  const level = inputTarget<number>(props);
  const change = (percent: number) => {
    if (props.selects) return;
    const settle = level.expect(percent);
    void props.send([{ SetFader: { stack: props.stack, level: masterLevel(percent) } }]).then(([reply]) => settle(commandError(reply) === undefined));
  };
  return <Fader label={props.name} learn={learnText({ Level: { Stack: { stack: props.stack } } })} own={props.own} most={100} value={level.read(masterPercent(props.level))} onChange={change} />;
}

/** An FX of a cue. */
type Fx = NonNullable<StoredCue["fx"]>[number];
/** One setting of an FX, as the hand changes it. */
type FxChange = Extract<Command, { SetFx: unknown }>["SetFx"]["change"];

type FxColour = Extract<Fx["kind"], { Colour: unknown }>["Colour"];
type FxMove = Extract<Fx["kind"], { Move: unknown }>["Move"];
type FxScript = Extract<Fx["kind"], { Script: unknown }>["Script"];
/** A script as the script folders have it: its file, its name, how many colours it takes and its settings. */
type ScriptOfFolder = Extract<Reply, { FxScripts: unknown }>["FxScripts"]["scripts"][number];
type ScriptSetting = ScriptOfFolder["properties"][number];
/** Where an FX is: its cue stack, and its cue and its number, each from 1. */
type FxAt = { stack: number; cue: number; at: number };

/** The Shape of an FX that gives a colour and no movement. */
export const ONE_COLOUR = "One colour";
/** The Shapes of a movement FX (FX-MOVE), by their names in the list. */
export const SHAPES: Record<string, FxMove["shape"]> = {
  Circle: "Circle", Eight: "Eight", Line: "Line", "Line 2": "Line2", Diamond: "Diamond", Square: "Square", "Square choppy": "SquareChoppy", "Square true": "SquareTrue", Leaf: "Leaf",
};
/** The Shape of an FX that draws a picture with a script (SCRIPT-FX). */
export const SCRIPT = "Script";
/** The fields of a movement, each with its label, its most (degrees, and the Spread in percent) and the change that it sends. */
const MOVE_FIELDS: ReadonlyArray<[field: "width" | "height" | "turn" | "spread", label: string, most: number, changeTo: (value: number) => FxChange]> = [
  ["width", "Width", 720, (Width) => ({ Width })], ["height", "Height", 720, (Height) => ({ Height })], ["turn", "Turn", 360, (Turn) => ({ Turn })], ["spread", "Spread", 100, (Spread) => ({ Spread })],
];

/** The names of the groups with a light that can take `property`: only these have the controls of it. */
const groupsWith = (engine: Engine, property: Property) => (engine.picture()?.group_properties ?? []).filter((each) => each.properties.includes(property)).map((each) => each.group);

/** Why Layer down and Layer up are off. */
const LOWEST_LAYER = "This is the lowest layer";
const HIGHEST_LAYER = "This is the highest layer";

/** What the button FX of a cue says: how many FX the cue has. */
const FX_COUNTS = Array.from({ length: LIMITS.fx_of_a_cue + 1 }, (_, count) => `${count} of ${LIMITS.fx_of_a_cue}`);

/** The name in the list of the colours of `colour`, a colour of a cue in percent. */
const fxColourName = ({ red, green, blue }: FxColour): string => colourNamed({ red: wordOf(red, 100), green: wordOf(green, 100), blue: wordOf(blue, 100) }) ?? "";
/** The colour `own` as a cue holds it, each part in percent. */
const cueColour = ({ red, green, blue }: OwnColour): FxColour => ({ red: percentOf(red), green: percentOf(green), blue: percentOf(blue) });

/** The colours of a list Colour of a script: a script also draws with Black. */
const SCRIPT_COLOURS: Record<string, OwnColour> = { ...COLOURS, Black: { red: 0, green: 0, blue: 0 } };
const scriptColourName = (colour: FxColour): string => (colour.red + colour.green + colour.blue === 0 ? "Black" : fxColourName(colour));

/** The lists of an FX with a script: the value of each name. */
const TURNS: Record<string, FxScript["turn"]> = { "0°": "None", "90°": "Quarter", "180°": "Half", "270°": "ThreeQuarters" };
/** A mirror as 1 number: 1 is the left and the right half, 2 is the top and the bottom half. */
const MIRRORS: Record<string, number> = { Off: 0, "Left and right": 1, "Top and bottom": 2, Both: 3 };
/** The place in `before` of each of the FX `now`, both as text: the same FX, else the one FX that a control changed. `undefined` for an FX that is new. */
function placesBefore(before: readonly string[], now: readonly string[]): (number | undefined)[] {
  const free = new Set(before.keys());
  const take = (at: number | undefined) => (at !== undefined && free.delete(at) ? at : undefined);
  const stay = now.map((fx, at) => (before[at] === fx ? take(at) : undefined));
  const moved = now.map((fx, at) => stay[at] ?? take([...free].find((from) => before[from] === fx)));
  return moved.map((from, at) => from ?? take(at) ?? take([...free][0]));
}

/** A row for each FX of `fx`. The row goes with its FX to another place, so its controls keep what the hand did in them. */
function createFxRows(fx: Accessor<readonly Fx[]>) {
  const newRow = (first: Fx) => {
    const [now, tell] = createSignal(first);
    return { fx: now, tell };
  };
  return createMemo<ReturnType<typeof newRow>[]>((before) => {
    const now = fx();
    const places = placesBefore(untrack(() => before.map((row) => JSON.stringify(row.fx()))), now.map((each) => JSON.stringify(each)));
    return now.map((each, at) => {
      const row = before[places[at] ?? -1];
      row?.tell(() => each);
      return row ?? newRow(each);
    });
  }, []);
}

/** What the picture of a script gives its lights, and how it joins the layers below it (FX-LAYERS). */
const GIVES: Record<string, FxScript["gives"]> = { Colour: "Colour", Brightness: "Brightness" };
export const LAYERS: Record<string, FxScript["join"]> = { Normal: "Normal", Mask: "Mask", Add: "Add", Subtract: "Subtract" };
const BLENDS: Record<string, FxScript["mirror"]["blend"]> = { Flip: "Flip", Highest: "Max", Average: "Average", Add: "Add" };
type OnBeat = NonNullable<FxScript["on_beat"]>;
const CHANGES_ON_BEAT: Record<string, OnBeat["effect"] | null> = { Off: null, Mirror: "Mirror", Invert: "Invert", Blackout: "Blackout", Whiteout: "Whiteout" };
const BEAT_PARTS: Record<string, OnBeat["selection"]> = { "Once each bar": "Downbeat", "In turn": "Walk", Random: "Random" };
const ALONG: Record<string, OnBeat["along"]> = { Rows: "Rows", Columns: "Columns" };
const WHITES: Record<string, FxScript["white"]> = { RGB: "Rgb", RGBW: "Rgbw", "RGBW brighter": "RgbwBrighter" };

/** The scripts of the script folders, as the list Script has them: each one by its name. */
type Scripts = ReadonlyMap<string, ScriptOfFolder>;

/** The list Script of `scripts`. A second script with the same name has its file in the name. */
function scriptsByName(scripts: readonly ScriptOfFolder[]): Scripts {
  const byName = new Map<string, ScriptOfFolder>();
  for (const script of scripts) byName.set(byName.has(script.name) ? `${script.name} (${script.file})` : script.name, script);
  return byName;
}

/**
 * The scripts that the page has: `all` is `undefined` before the first answer of the engine, and `first` waits for it. `read` asks the engine again.
 * The last scripts stay until its answer, and an answer with the same scripts changes nothing, so a text that the operator types stays.
 */
function createScripts(engine: Engine) {
  const textOf = (scripts: Scripts | undefined) => scripts && JSON.stringify([...scripts]);
  const [all, setAll] = createSignal<Scripts | undefined>(undefined, { equals: (one, other) => textOf(one) === textOf(other) });
  const answer = async (): Promise<Scripts> => {
    const reply = await engine.fxScripts();
    const now = typeof reply === "object" && "FxScripts" in reply ? scriptsByName(reply.FxScripts.scripts) : all() ?? scriptsByName([]);
    setAll(now);
    return now;
  };
  let reading: Promise<Scripts> | undefined;
  const read = () => (reading = answer());
  return { all, read, first: async () => all() ?? (await (reading ?? read())) };
}

/** A list of the values of `of`, by their names. It shows the name of the value `now`. */
function Choice<T>(props: { label: string; of: Record<string, T>; now: T; onPick: (value: T) => void }) {
  const picked = () => Object.keys(props.of).find((name) => props.of[name] === props.now) ?? "";
  const pick = (name: string) => {
    const value = props.of[name];
    if (value !== undefined) props.onPick(value);
  };
  return <Picker kind="list" label={props.label} options={named(Object.keys(props.of))} picked={picked()} onPick={pick} />;
}

/** The control of one setting of a script itself, by the kind that the script gives it. It shows `value`. */
function ScriptSettingControl(props: { setting: ScriptSetting; value: string; onValue: (value: string) => void }) {
  const { display, kind } = props.setting;
  const field = (more: { kind: "text" | "number"; least?: number; most?: number; decimals?: boolean }) => (
    <Field {...more} label={display} value={props.value} saves="enter or leave" onText={props.onValue} />
  );
  if (kind === "Text") return field({ kind: "text" });
  if ("List" in kind) return <Picker kind="list" label={display} options={named(kind.List)} picked={props.value} onPick={props.onValue} />;
  if ("Range" in kind) return field({ kind: "number", least: kind.Range.min, most: kind.Range.max });
  const limits = kind.Float.limits;
  return field({ kind: "number", decimals: true, ...(limits && { least: limits[0], most: limits[1] }) });
}

/**
 * The settings of an FX with a script, below its preview: what it gives and how it joins the layers below, its colours, what changes its picture, its white, and behind the button Settings the settings of the script itself.
 * A list that does nothing now does not show. White shows only for a script that gives its colour and hides the layers below, and then for each group: a list that came or went when the FX starts would move the controls below it.
 */
function ScriptSettings(props: { held: FxScript; folder: ScriptOfFolder | undefined; change: (change: FxChange) => void }) {
  const [open, setOpen] = createSignal(false);
  const mirror = () => Number(props.held.mirror.horizontal) + 2 * Number(props.held.mirror.vertical);
  return (
    <>
      <Row>
        <Choice label="Gives" of={GIVES} now={props.held.gives} onPick={(gives) => props.change({ Gives: gives })} />
        <Choice label="Layer" of={LAYERS} now={props.held.join} onPick={(join) => props.change({ Join: join })} />
      </Row>
      <Row>
        <Index each={props.held.colours.slice(0, props.folder?.colours ?? 0)}>
          {(held, at) => (
            <Picker kind="list" label={`Colour ${at + 1}`} options={named(Object.keys(SCRIPT_COLOURS))} picked={scriptColourName(held())}
              onPick={(name) => { const colour = SCRIPT_COLOURS[name]; if (colour) props.change({ ScriptColour: { at: at + 1, colour: cueColour(colour) } }); }} />
          )}
        </Index>
      </Row>
      <Row>
        <Choice label="Turn" of={TURNS} now={props.held.turn} onPick={(turn) => props.change({ ScriptTurn: turn })} />
        <Choice label="Mirror" of={MIRRORS} now={mirror()} onPick={(to) => props.change({ Mirror: { horizontal: to % 2 === 1, vertical: to > 1 } })} />
        <Show when={mirror() > 0}>
          <Choice label="Blend" of={BLENDS} now={props.held.mirror.blend} onPick={(blend) => props.change({ Blend: blend })} />
        </Show>
      </Row>
      <Row>
        <Choice label="On the beat" of={CHANGES_ON_BEAT} now={props.held.on_beat?.effect ?? null} onPick={(effect) => props.change({ OnBeat: effect })} />
        <Show when={props.held.on_beat}>
          {(onBeat) => (
            <>
              <Choice label="Beat parts" of={BEAT_PARTS} now={onBeat().selection} onPick={(selection) => props.change({ BeatParts: selection })} />
              <Choice label="Along" of={ALONG} now={onBeat().along} onPick={(along) => props.change({ Along: along })} />
            </>
          )}
        </Show>
      </Row>
      <Show when={props.held.gives === "Colour" && JOIN_HIDES[props.held.join]}>
        <Choice label="White" of={WHITES} now={props.held.white} onPick={(white) => props.change({ White: white })} />
      </Show>
      <Show when={props.folder?.properties.length}>
        <Button kind="toggle" local label="Settings" state={open() ? "on" : "off"} onPress={() => setOpen(!open())} />
        <Show when={open()}>
          <Stack label="Settings" opens>
            <For each={props.folder?.properties}>
              {(setting) => (
                <ScriptSettingControl setting={setting} value={props.held.settings[setting.name] ?? setting.value}
                  onValue={(value) => props.change({ Setting: { name: setting.name, value } })} />
              )}
            </For>
          </Stack>
        </Show>
      </Show>
    </>
  );
}

/**
 * The group of FX `at` of a cue in the options of a cue stack (FX-ITEM): its group, its Shape, the settings of its colour, of its movement or of its script, its size, its place in the `layers` FX of the cue and Remove.
 * Each control sends the one setting that the hand changed. One drag of a fader is one change for Undo.
 */
function FxControls(props: { engine: Engine; session: Accessor<symbol | undefined>; at: FxAt; scripts: Scripts | undefined; firstScripts: () => Promise<Scripts>; opens: boolean; fx: Fx; change: (change: FxChange, step?: number) => Promise<boolean>; layers: number; moveTo: (at: number) => Promise<boolean>; onAsk: () => void; remove: () => void }) {
  const change = (change: FxChange) => void props.change(change);
  let step = props.engine.newStep();
  const nextStep = () => { step = props.engine.newStep(); };
  /** The value of a fader: what the hand set, until the picture of the engine has it. */
  const level = (reported: () => number, changeTo: (value: number) => FxChange) => {
    const target = inputTarget<number>(props);
    return { value: () => target.read(reported()), set: (value: number) => void props.change(changeTo(value), step).then(target.expect(value)) };
  };
  const speed = level(() => props.fx.speed, (value) => ({ Speed: value }));
  const size = level(() => props.fx.size, (value) => ({ Size: value }));
  const colour = () => { const { kind } = props.fx; return "Colour" in kind ? kind.Colour : undefined; };
  const move = () => { const { kind } = props.fx; return "Move" in kind ? kind.Move : undefined; };
  const script = () => { const { kind } = props.fx; return "Script" in kind ? kind.Script : undefined; };
  const shapeName = () => (script() ? SCRIPT : Object.keys(SHAPES).find((name) => SHAPES[name] === move()?.shape) ?? ONE_COLOUR);
  /** The movement shapes are for a group with a light that turns. The list still says the shape that the FX has. */
  const movements = () => (groupsWith(props.engine, "Position").includes(props.fx.group) ? Object.keys(SHAPES) : []);
  const inFolder = () => [...(props.scripts ?? [])].find(([, { file }]) => file === script()?.file);
  const scriptName = () => inFolder()?.[0] ?? script()?.file ?? "";
  const reply = createLiveReply(props.engine, () => (script() ? props.at : undefined), props.engine.fxPicture);
  /** The picture that the script draws now (FX-PREVIEW). */
  const drawn = () => { const now = reply(); return typeof now === "object" && "FxPicture" in now ? now.FxPicture : undefined; };
  const faultText = () => { const fault = drawn()?.fault; return fault ? fxFaultText(fault) : undefined; };
  const loadLine = () => { const now = drawn(); return now ? fxLoadLine(props.at.at, now, timeText) : undefined; };
  const pickScript = (file: string | undefined) => {
    if (file !== undefined) change({ Script: file });
  };
  const pickShape = (name: string) => {
    const shape = SHAPES[name];
    if (shape !== undefined) change({ Shape: shape });
    else if (name === SCRIPT) {
      const inPress = props.engine.keepPress();
      void props.firstScripts().then((all) => {
        inPress();
        if (script() === undefined) pickScript([...all.values()][0]?.file);
      });
    }
    else change("OneColour");
  };
  const pickColour = (name: string) => {
    const own = COLOURS[name];
    if (own !== undefined) change({ Colour: cueColour(own) });
  };
  /** The end of the controls: the buttons of the layer are below it. */
  let end: HTMLDivElement | undefined;
  /** Puts the controls back under the finger after a press on Layer down or Layer up. */
  let putBack: (() => void) | undefined;
  const place = createMemo(() => props.at.at);
  createEffect(on(place, () => { putBack?.(); putBack = undefined; }, { defer: true }));
  const moveTo = async (at: number) => {
    putBack = end && keepPlace(end);
    if (!(await props.moveTo(at))) putBack = undefined;
  };
  return (
    <Stack group title={`FX ${props.at.at}`} opens={props.opens}>
      <Note>{props.fx.group}</Note>
      <Picker kind="list" label="Shape" options={named([ONE_COLOUR, ...movements(), SCRIPT])} picked={shapeName()} onPick={pickShape} />
      <Show when={colour()}>
        {(held) => <Picker kind="list" label="Colour" options={named(Object.keys(COLOURS))} picked={fxColourName(held())} onPick={pickColour} />}
      </Show>
      <Show when={move()}>
        {(held) => (
          <Row>
            <For each={MOVE_FIELDS}>
              {([field, label, most, changeTo]) => <Field kind="number" label={label} least={0} most={most} value={String(held()[field])} saves="enter or leave" onText={(text) => change(changeTo(Number(text)))} />}
            </For>
          </Row>
        )}
      </Show>
      <Show when={script()}>
        {(held) => (
          <>
            <Picker kind="list" label={SCRIPT} options={named([...(props.scripts?.keys() ?? [])])} picked={scriptName()} onPick={(name) => pickScript(props.scripts?.get(name)?.file)} />
            <Note>A script starts again with its cue and after a jump in the song.</Note>
            <FxPreview picture={drawn()} empty="Start the cue stack to see the FX." fault={faultText()} load={loadLine()} />
            <ScriptSettings held={held()} folder={inFolder()?.[1]} change={change} />
          </>
        )}
      </Show>
      {/* A drag or a held key ends here: the next one is another change for Undo. */}
      <div ref={(element) => (end = element)} onPointerUp={nextStep} onPointerCancel={nextStep} onKeyUp={nextStep} onWheel={nextStep}>
        <Row>
          <Show when={!colour()}><Fader label="Speed" most={LIMITS.fx_speed[1]} value={speed.value()} onChange={speed.set} /></Show>
          <Fader label="Size" most={100} value={size.value()} onChange={size.set} />
        </Row>
      </div>
      <Row>
        <Button label="Layer down" reasons={[LOWEST_LAYER]} {...offWith(props.at.at > 1 ? undefined : LOWEST_LAYER)} onPress={() => void moveTo(props.at.at - 1)} />
        <Button label="Layer up" reasons={[HIGHEST_LAYER]} {...offWith(props.at.at < props.layers ? undefined : HIGHEST_LAYER)} onPress={() => void moveTo(props.at.at + 1)} />
      </Row>
      <Confirm colour="danger" label={`Remove FX ${props.at.at}`} again={`Press again to remove FX ${props.at.at}`} onAsk={props.onAsk} onPress={props.remove} />
    </Stack>
  );
}

/**
 * The fader of the group master of `group` in its cell (A 138). It has the name of the fader in Masters and shows and sets the same level: 50% is 128 (A 37).
 * After a move, the fader shows the level that it sent until the first picture after the reply, so a fast next move starts from it.
 */
function GroupMasterFader(props: { engine: Engine; session: Accessor<symbol | undefined>; group: string; send: (commands: Command[]) => Promise<(Reply | undefined)[]> }) {
  const level = inputTarget<number>(props);
  const reported = () => props.engine.picture()?.group_masters.find((master) => master.group === props.group)?.level ?? 255;
  const change = (percent: number) => {
    const settle = level.expect(percent);
    void props.send([{ SetGroupMaster: { group: props.group, level: masterLevel(percent) } }]).then(([reply]) => settle(commandError(reply) === undefined));
  };
  return <Fader label={masterName(props.group)} learn={learnText({ Level: { GroupMaster: { group: props.group } } })} most={100} value={level.read(masterPercent(reported()))} onChange={change} />;
}

/** A cue of a cue stack with Cue timing, by its number from 1, with its note. */
type Cue = { cue: number; note: string };

/**
 * The text of a cue in its cell: "Cue 2: Chorus", or "Cue 2" when the note is empty (A 58). The number and the note are two parts:
 * in a narrow cell only the note gets shorter, so that the cue number shows in full (A 146).
 */
function CueText(props: Cue) {
  return (
    <>
      <span class="execute-cue-number">{`Cue ${props.cue}`}</span>
      <Show when={props.note !== ""}>
        <span class="execute-cue-note">{`: ${props.note}`}</span>
      </Show>
    </>
  );
}

/** The groups "Active cue" and "Next cue" of a row of Go and Back, on one line: the next cue only when Go starts a cue (A 58, A 146). In the row of the cue stack of a button, the line lies on the lower part of the button (A 243). */
function CueLine(props: { active: Cue; next: Cue | undefined }) {
  return (
    <div class="execute-cues">
      <div class="execute-active" role="group" aria-label="Active cue">
        <CueText {...props.active} />
      </div>
      <Show when={props.next}>
        {(next) => (
          <div class="execute-next" role="group" aria-label="Next cue">
            <CueText {...next()} />
          </div>
        )}
      </Show>
    </div>
  );
}

/** A tool in the line at the top of Execute. While it is on, it stays in the part of the line that shows, so a second press can turn it off. */
function LineTool(props: { label: string; sub?: string; colour?: Colour; on: boolean; onPress: () => void }) {
  return <Button ref={(button) => createEffect(() => props.on && keepInStrip(button))} kind="toggle" {...props} state={props.on ? "on" : "off"} />;
}

/** A row of Go and Back of a play (A 147): its play, its level, 0 for the row of the cue stack of the play, the cue stack that it steps and its name, its active cue and its next cue. */
type ActiveRowCues = { play: PlayId; level: number; stack: number; name: string; active: Cue; next: Cue | undefined };

/** The tools of the desk: Arrange, Learn, and the tools of Execute: Move, as the MOVE key of MagicQ, Cue stack options, as SET in MagicQ (A 27), Page options (A 149), Remove and Used by (A 62). */
type Tool = "arrange" | "learn" | "move" | "options" | "page" | "remove" | "usedBy";

/** The tool that is on, with the cue stack of the selected button when it has one, or with the selected cell of the view Phases. Only one tool is on at a time, Arrange and Learn too. The desk keeps it, so that it stays on in each layout. */
export type Mode = { tool: Tool; stack?: number } | PhaseTool | TakeTool | CueTool;

/** Give another cue stack, a tool of the Timeline: the next press on a cue stack gives it to the cue stack `thing` of the take `take`, which is not in the show (RECORD-LIVE). */
type TakeTool = { tool: "take"; take: number; thing: number };

/** Add a cue, a tool of the Timeline: each press on a cue stack selects it, or takes it out of the selection `stacks` (SONG-CUES). */
type CueTool = { tool: "cue"; stacks: number[] };

/** The name of the options of each new cue stack: a view of its own, and a part of the options of a cue stack. */
const NEW_STACKS = "Options of a new cue stack";

/** The colour of the edge of the desk while the tool is on: red for Remove, paper for each other tool, and none with no tool on (A 108). */
export const edgeOf = (mode: Mode | undefined): "paper" | "danger" | undefined => (mode === undefined ? undefined : mode.tool === "remove" ? "danger" : "paper");

/** A field of the options. The fields of a cue have the number of the cue, for example "hold 2". */
type OptionField = "name" | "columns" | "rows" | "fadeOut" | "soloGroup" | "defaultFadeOut" | `fadeIn ${number}` | `hold ${number}` | `note ${number}`;
type Texts = Partial<Record<OptionField, string>>;
/** The fields with another text in `now` than in `before`. */
const otherFields = (before: Texts, now: Texts) => (Object.keys({ ...before, ...now }) as OptionField[]).filter((field) => before[field] !== now[field]);

/**
 * Execute: pages of a grid, 8 columns and 8 rows at first, with the button of each cue stack in its cell. The tabs "Page" show one page at a time,
 * and "Add page" adds an empty page after the last page and shows it (A 32). A cue stack keeps its output on each page.
 * The tools and the pages are in one line at the top. The tools are first, so a second press at the same place turns a tool off, also when the region at the right edge opens and Execute gets narrower. In a narrow region the tools scroll to the side.
 * The columns and the rows of the page share the rest of the view, so a cell grows with the display. When a row has less than 58 px, the view scrolls. A refusal lies over the last row and takes no press (A 243).
 * A place where press places share one cell has the mark `data-compact`: Go and Back with their name, the palettes of a group, and the speeds.
 * A button fills its cell and the cells to its right and below it, as its size in columns and rows gives (A 33).
 * The button is pressed while its cue stack runs, and filled. While the cue stack waits for its beat or its bar, the button is not filled and its edge blinks on the beat. A cue stack in its Fade out is stopped (A 40). Its setting "Press" gives what a press does: Hybrid, Toggle or Flash (A 35).
 * The setting "Held press" of the button applies to a Flash press and to a long Hybrid press: At once or Fade times (A 42).
 * The setting "Start" of the button gives when a press that starts the cue stack plays it: Now, or on the next beat or bar of the tempo. A new button has Now (A 134).
 * The button sends only the press and the release to the engine. The engine starts or stops the cue stack with these settings,
 * and it makes a press of 350 ms or more a long press on its own clock.
 * The choice "Playback" puts a button or a fader with the name of the cue stack in its cell (A 44). The fader shows the level of the cue stack that runs, else 0%.
 * When the fader leaves 0%, the cue stack starts as the latest with the level of the fader, as the Grand Master: 50% is 128.
 * While it runs, a move of the fader sets its level. At 0% the cue stack stops with its Fade out (A 45).
 * While Move, Cue stack options or Remove is pressed, a press on a fader is a press on a button, and the fader does not change the level.
 * While Move is pressed, a press on a button selects its cell and does not start or stop its cue stack. A press on a tab shows that page,
 * and Move stays on. A press on a free cell then moves the button there, and Move ends (A 34).
 * While Cue stack options is pressed, a press on a button opens the options of its cue stack and does not start or stop it.
 * The options open in the region at the right edge of the desk, in the element `optionsIn`, and not on the grid (A 70, A 80). So do the controls of the tempo, the list "Control in this cell" and the Used by list (A 243). `needsOptions` tells the desk when Execute uses this region.
 * The options set the priority level of the cue stack, its setting "Press" and its choice "Playback".
 * They also set the size of its button, its Fade out (A 40) and its solo group (A 48). When a cue stack of a solo group starts, each other cue stack of the group stops with its Fade out.
 * After "Rows", the options show one group for each cue: "Cue 1", "Cue 2" and more. Each group sets the Fade in (A 39), the Hold (A 49) and the Note of its cue (A 57).
 * "Record" after the last cue stores the values of the programmer as a new cue after the last cue. A new cue has the Fade in 0 s and the Hold 1 s.
 * Then the programmer releases its values and its selection clears. The cue stack does not start or stop.
 * The list "Refer to cue stack" after "Record" has each other cue stack. A pick adds a cue after the last cue that refers to that cue stack and plays it (A 59, A 60).
 * The group of this cue shows the name of that cue stack. The desk refuses a loop of references (A 61).
 * The group of a cue also shows the name of each group that the cue has a group entry for, one time (A 128).
 * The setting "Timing" gives Chase timing or Cue timing (A 54). A new cue stack has Chase timing.
 * With Cue timing, the cell of the cue stack also has "Go" and "Back": Go starts the next cue and Back the cue before (A 55, A 56).
 * Go starts a cue stack that is stopped with Cue 1. Back does nothing then.
 * Go is filled and has two thirds of the width, so a small miss does not press Back. On a button of more rows, the name keeps its height, and Go and Back take the rest (A 244).
 * While the cue stack runs, the cell also has the group "Active cue" with the cue that the last Go or Back started and its note (A 58),
 * and beside it the group "Next cue" with the cue that Go starts next and its note. After the last cue the next cue is Cue 1 (A 146).
 * Each row of Go and Back is a group with the name of the cue stack that it steps: first the row of the cue stack of the cell. While the cue stack runs, one row follows
 * for each level of reference to a cue stack with Cue timing whose cue is active, with its own Go, Back, "Active cue" and "Next cue". Go and Back of a row step only its cue stack (A 147).
 * The button has an edge in the colour of its cue stack while it is off, and is filled with it while the cue stack runs. The track of a fader has the same edge and fill. The setting "Colour" gives this colour:
 * From Cue 1, or one of 9 colours. A new cue stack has From Cue 1: the first colour of its Cue 1 that gives light. A cue stack with no colour has a plain edge and a fill of paper (A 242).
 * The setting "Order" gives the sequence of the cues: Loop, One time, Ping-pong or Random (A 52). A new cue stack has Loop.
 * The setting "Speed" gives Half, Normal or Double (A 132). A new cue stack has Normal. At Half the Fade in and the Hold of each cue take twice as long, at Double half as long. The fields of the cues keep the times that you typed.
 * The setting "Time unit" gives Seconds or Beats (CHASE-BEATS). A new cue stack has Seconds. With Beats the Fade in and the Hold of each cue count beats of the tempo in charge, and the fields keep the numbers that you typed.
 * The field "Default Fade out" gives the Fade out of each new cue stack (A 41). It is in the region at the right edge while Cue stack options is on, also with no cue stack selected (A 243).
 * The button "Tempo" in the line at the top shows the tempo in charge. A press on it shows the controls of the tempo in the region at the right edge, and a second press hides them. It is not a tool: the tool that is on stays on, and the region shows both (A 243).
 * The field "Tempo" shows the tempo in charge, in whole beats per minute. A number sets the tempo, and ends the taps: a number outside 30 to 300 takes the nearest end. The button "Tap" sets the tempo on each beat (A 131).
 * The choice "Tempo source" gives Number, Audio or VirtualDJ. A new desk has Number. A tap has an effect only while the source is Number, and a tap does not select Number (A 136).
 * With another source each Tap says "Number only". The text "No beat" beside the choice shows while the source sends no beat. The 4 Beat marks beside each Tap show the current beat of the bar (BEAT-MARKS).
 * The field "Beat offset" gives the ms that moves the beats of the source Audio in time, from -200 to 200 and 0 at first: a number outside this range takes the nearest end, and a change moves the beats at once (A 153).
 * The choice "BPM range" after the choice "Tempo source" gives 72 to 144 or 100 to 200 for the tempo of the source Audio. A new desk has 72 to 144. It does not change the tempo of Number or VirtualDJ (A 178).
 * The switch "Start on audio beats" is a toggle button after the field "Beat offset", pressed while it is on. It is off at first. While it is off, a button with Start Beat or Bar starts at once while the source is Audio (A 177).
 * Page options, a tool beside Cue stack options, shows "Columns" and "Rows" of the page that shows in the region at the right edge, with 1 press for each column or row more or fewer:
 * 4 to 12 columns and 4 to 12 rows. The desk refuses a step past a limit, and a step that leaves a button or a control in the column or row that goes: the refusal shows above the steps, in the region at the right edge,
 * so that a tall page does not push it out of sight. While it is on, a press on a button plays it (A 149).
 * While Lock is on (the line under the bar has it), the desk refuses Move, Add page, a step of Page options, the removal of a cue stack, and a change of the size, of the setting "Press", of the setting "Held press", of the setting "Start" or of the choice "Playback" (A 36, A 43, A 134).
 * The other presses and the faders still work.
 * While Remove is pressed, a press on a button removes its cue stack, and Remove ends (A 31). The engine stops each play of a cue stack that runs or fades out at once.
 * The desk refuses the removal of a cue stack that a cue refers to: the cue stack stays, and keeps on when it runs (A 61).
 * While "Used by" is pressed, a press on a button shows the Used by list of its cue stack: each cue that refers to it (A 62). The press does not start or stop the cue stack.
 * With no tool on, a press on a free cell selects it, and a second press on it ends the selection. While Lock is on, a press on a free cell selects nothing, because the desk refuses each control for it (A 243).
 * Execute shows the list "Control in this cell" for the selected cell in place of the controls of the tempo:
 * one button for each group master in Masters, then "Tap tempo", then one button "XY pad of" and the group for each group, then one button "Colour palettes of" and the group for each group.
 * A press on one puts its control in the cell, and the list closes (A 138, A 140, A 142, A 144).
 * The fader of a group master sets the same level as the fader in Masters. The cell of "Tap tempo" holds the button "Tap" and the tempo in charge as text.
 * Its "Tap" sends the same tap as the "Tap" of the controls of the tempo. The XY pad of a group sets Pan and Tilt of each fixture of the group, as a value of the programmer: left to right is Pan and bottom to top is Tilt.
 * It shows the position that the programmer holds for the first fixture of the group that has one.
 * The colour palettes of a group show as one button for each colour palette of the desk, in the order that the operator made them. A press on one applies the palette to each fixture of the group
 * with the Fade of the programmer, and changes no other fixture and not the selection (A 144). A group master, "Tap tempo", the XY pad of a group and the colour palettes of a group have one cell at most: a control that has a cell leaves it.
 */
export function Execute(props: { engine: Engine; mode: Signal<Mode | undefined>; page: Signal<KeptPage>; fade: Accessor<number>; optionsIn: Accessor<HTMLElement | undefined>; needsOptions: (on: boolean) => void }) {
  const session = createMemo(() => props.engine.ready() ? Symbol() : undefined);
  const [reason, setReason] = createSignal("");
  const [mode, setMode] = props.mode;
  const [page, setPage] = props.page;
  /** Whether the controls of the tempo show (A 243). */
  const [tempoShows, setTempoShows] = createSignal(false);
  /** What the operator typed in the fields of the options, until the desk has it or refuses it: then the fields show the values of the desk again. */
  const [typed, setTyped] = createSignal<Texts>({});
  const pages = createMemo(() => props.engine.picture()?.pages.length ?? 1);
  /** The number of the page that shows. */
  const shown = createMemo(() => shownPage(page(), props.engine.picture()?.pages ?? []));
  /** The id of the page with the number `number`. */
  const idOf = (number: number) => props.engine.picture()?.pages[number - 1]?.[2];
  /** The columns and the rows of the page that shows (A 149): the grid is made again only when they change. */
  const size = createMemo((): ExecutePage => props.engine.picture()?.pages[shown() - 1] ?? NEW_PAGE, NEW_PAGE, { equals: (before, now) => before[0] === now[0] && before[1] === now[1] });
  const cells = createMemo(() => cellsOf(size()));
  /** The text on the tab of each page, its name or its number (PAGE-NAMES): the tabs are made again only when it changes. */
  const tabNames = createMemo(() => pageNames(props.engine.picture()?.pages ?? [NEW_PAGE]), [], {
    equals: (before, now) => before.length === now.length && before.every((name, at) => name === now[at]),
  });
  const tabs = createMemo(() => tabNames().map((name, at) => ({ name, learn: learnText({ Page: { page: at + 1 } }) })));
  /** The text on the tab of the page that shows. */
  const pageName = (): string => tabNames()[shown() - 1] ?? "";
  /** The name that the operator typed for the page that shows, until the desk shows it or refuses it. */
  const [typedPage, setTypedPage] = createSignal<string>();
  createEffect(() => {
    tabNames();
    shown();
    setTypedPage(undefined);
  });
  const buttonOn = (cell: GridCell) => props.engine.picture()?.buttons.find((each) => each.page === shown() && sameCell(each.cell, cell));
  /** The control that is not a cue stack on `cell` of the page that shows (A 138). */
  const controlOn = (cell: GridCell) => props.engine.picture()?.controls.find((each) => each.page === shown() && sameCell(each.cell, cell));
  /** The group master that `cell` of the page that shows holds: `undefined` when the cell holds another control or none (A 138). */
  const groupMasterOn = (cell: GridCell) => {
    const control = controlOn(cell)?.control;
    return typeof control === "object" && "GroupMaster" in control ? control.GroupMaster : undefined;
  };
  /** The XY pad that `cell` of the page that shows holds: `undefined` when the cell holds another control or none (A 142). */
  const xyPadOn = (cell: GridCell) => {
    const control = controlOn(cell)?.control;
    return typeof control === "object" && "XyPad" in control ? control.XyPad : undefined;
  };
  /** The group whose colour palettes `cell` of the page that shows holds: `undefined` when the cell holds another control or none (A 144). */
  const palettesOn = (cell: GridCell) => {
    const control = controlOn(cell)?.control;
    return typeof control === "object" && "ColourPalettes" in control ? control.ColourPalettes : undefined;
  };
  const paletteNames = createMemo(() => (props.engine.picture()?.palettes ?? []).map(({ name }) => name).join("\n"));
  /** The cue stack whose speed `cell` of the page that shows holds: `undefined` when the cell holds another control or none (CELL-SPEED). */
  const speedOn = (cell: GridCell) => {
    const control = controlOn(cell)?.control;
    return typeof control === "object" && "Speed" in control ? control.Speed : undefined;
  };
  /** Whether `cell` of the page that shows holds the Tap of the tempo (A 140). */
  const tapOn = (cell: GridCell): boolean => controlOn(cell)?.control === "TapTempo";
  /** Whether a button or a control fills `cell` of the page that shows (A 33, A 138). */
  const filled = (cell: GridCell): boolean => (props.engine.picture()?.buttons ?? []).some((each) => each.page === shown() && fills(each, cell)) || controlOn(cell) !== undefined;
  /** The free cell that a press with no tool on selected, with the id of its page (A 138). */
  const [chosen, setChosen] = createSignal<{ page: number | undefined; cell: GridCell }>();
  const stackOn = (cell: GridCell) => {
    const stack = buttonOn(cell)?.stack;
    return props.engine.picture()?.cues.find((each) => each.stack === stack);
  };
  /** The colour of the cue stack `stack`: `undefined` when it has none (A 242). */
  const colourOf = (stack: number) => props.engine.picture()?.colours.find((each) => each.stack === stack);
  const runs = (stack: number) => playOf(props.engine, stack);
  const locked = () => props.engine.picture()?.locked ?? false;
  const send = async (commands: Command[]) => {
    const replies = await Promise.all(commands.map((command) => props.engine.command(command)));
    setReason(replies.map((reply) => commandError(reply)).find((why) => why !== undefined) ?? "");
    return replies;
  };
  /** The show of the buttons whose press went to the engine and did not come up. */
  const down = new Set<number>();
  /** The press on the button of `stack` goes down. The engine starts or stops the cue stack with the settings "Press" and "Held press" of the button (A 35, A 42). */
  const playDown = (stack: number) => {
    down.add(stack);
    void send([{ PressButton: { stack } }]);
  };
  /** The press on the button of `stack` comes up, after a tap or a long press, or the system took the touch. A refusal of the release shows, and a refusal of the press stays. */
  const playUp = async (stack: number) => {
    if (!down.delete(stack)) return;
    const why = commandError(await props.engine.command({ ReleaseButton: { stack } }));
    if (why !== undefined) setReason(why);
  };
  /** Whether the cue stack `stack` has Cue timing: its cell has Go and Back (A 54). */
  const waitsForGo = (stack: number) => props.engine.picture()?.timings.find((each) => each.stack === stack)?.timing === "Cue";
  /**
   * The rows of Go and Back of the cue stack `stack` while it runs, as the engine reports them for its play: the row of the cue stack first, then the row of each level of reference
   * to a cue stack with Cue timing whose cue is active (A 147). Each row has the cue of the groups "Active cue" and "Next cue" with its note: the cue of its play (A 58), and
   * the cue that the engine reports as next, the cue that Go starts (A 146). A row has no next cue when Go starts no cue, for example while the play waits for its Start.
   * The list is empty when the cell has no such groups.
   */
  const rowsOf = (stack: number): ActiveRowCues[] => {
    const play = runs(stack);
    if (play === undefined || !waitsForGo(stack)) return [];
    const all = props.engine.picture()?.cues ?? [];
    return play.rows.map((row, level) => {
      const cues = all.filter((each) => each.stack === row.stack);
      const cueAt = (cue: number): Cue => {
        const saved = cues[cue - 1];
        return { cue, note: saved !== undefined && "cue" in saved ? saved.cue.note : "" };
      };
      return { play: play.play, level, stack: row.stack, name: nameOf(row.stack) ?? "", active: cueAt(row.cue), next: row.next === null ? undefined : cueAt(row.next) };
    });
  };
  /** Go: the engine starts the next cue of the cue stack `stack`. A cue stack that is stopped, or in its Fade out, starts with Cue 1 (A 56). */
  const go = (stack: number) => void send([{ Go: { stack } }]);
  /** Back: the cue stack `stack` starts the cue before, if it runs (A 56). */
  const back = (stack: number) => {
    const running = runs(stack);
    if (running) void send([{ Back: { play: running.play } }]);
  };
  /** Go and Back in the row of a level of reference: only its cue stack starts its next cue or the cue before, and each row below it starts again with Cue 1 (A 147). */
  const goRow = (row: ActiveRowCues) => void send([{ GoRow: { play: row.play, level: row.level, stack: row.stack } }]);
  const backRow = (row: ActiveRowCues) => void send([{ BackRow: { play: row.play, level: row.level, stack: row.stack } }]);
  /** Changes an FX of a cue (FX-ITEM): whether the desk took the change. */
  const changeFx = async (command: Command, step?: number): Promise<boolean> => {
    const why = commandError(await props.engine.command(command, step));
    setReason(why ?? "");
    return why === undefined;
  };
  /** The name of the cue stack `stack`. */
  const nameOf = (stack: number | undefined): string | undefined => props.engine.picture()?.cues.find((each) => each.stack === stack)?.name;
  /**
   * Removes the cue stack `stack` with one command. The engine stops each play of the cue stack at once, also a play in its Fade out, so that its channels go to the value below,
   * and removes the cue stack in the same frame. The engine refuses it while a cue refers to the cue stack: then the cue stack stays, and keeps on when it runs (A 61).
   */
  const remove = async (stack: number) => {
    setMode(undefined);
    setReason(commandError(await props.engine.command({ RemoveStack: { stack } }), undefined, { picture: props.engine.picture(), removed: [stack] }) ?? "");
  };
  /** Whether the tool `tool` is on. */
  const active = (tool: Tool): boolean => mode()?.tool === tool;
  /** The cue stack of the button that the tool `tool` has selected: `undefined` when the tool is off or has no button. */
  const pickedBy = (tool: Tool): number | undefined => {
    const current = mode();
    return current?.tool === tool ? current.stack : undefined;
  };
  /** The tool of Execute that is on and selects a cue stack. Arrange and Learn are tools of the desk and Page options sets only the page: the view Execute works as with no tool while one of them is on. */
  const own = (): Mode | undefined => {
    const current = mode();
    return current?.tool === "arrange" || current?.tool === "learn" || current?.tool === "page" ? undefined : current;
  };
  const pressButton = (stack: number) => {
    const current = own();
    if (current === undefined) playDown(stack);
    else if (current.tool === "remove") void remove(stack);
    else if (current.tool === "phase") void give(current, stack);
    else if (current.tool === "take") void giveTake(current, stack);
    else if (current.tool === "cue") setMode({ ...current, stacks: current.stacks.includes(stack) ? current.stacks.filter((each) => each !== stack) : [...current.stacks, stack] });
    else {
      if (current.tool === "options") forget();
      setMode({ tool: current.tool, stack });
    }
  };
  /** The hold of the button of `stack`: its release is for this cue stack, also when the page changed under the finger. */
  const heldButton = (stack: number) => ({ onDown: () => pressButton(stack), onUp: () => void playUp(stack), onLost: () => void playUp(stack) });
  /** The selected cell of the view Phases takes the cue stack `stack`, and the cue stack does not start. */
  const give = async (tool: PhaseTool, stack: number) => {
    const stacks = props.engine.picture()?.phase_stacks;
    if (stacks === undefined) return;
    setMode({ ...tool, adds: true });
    setReason(commandError(await props.engine.command(giveStack(tool, stacks, stack))) ?? "");
  };
  /** The actions of the take get the cue stack `stack`, which does not start. */
  const giveTake = async ({ take, thing }: TakeTool, stack: number) => {
    setMode(undefined);
    const edit: TakeEdit = { Give: { thing, stack } };
    setReason(commandError(await props.engine.command({ EditTake: { take, edit } }), "song") ?? "");
  };
  /** While Move, Cue stack options, Remove, Used by, a cell of Phases, Give another cue stack or Add a cue is on, a press selects a cue stack. */
  const selecting = () => own() !== undefined;
  /** The selected free cell, while no tool is on and it is on the page that shows and free: Execute shows the list "Control in this cell" for it (A 138). */
  const choosing = createMemo((): GridCell | undefined => {
    const at = chosen();
    return at !== undefined && !selecting() && at.page === idOf(shown()) && !filled(at.cell) ? at.cell : undefined;
  });
  /** A cell is selected when Move, Cue stack options or Add a cue has its button, or when it is the free cell of the list "Control in this cell". Used by and Remove select no cell. */
  const selected = (cell: GridCell): boolean => {
    const current = mode();
    const stacks = current?.tool === "cue" ? current.stacks : [pickedBy("move") ?? pickedBy("options")];
    const stack = buttonOn(cell)?.stack;
    const free = choosing();
    return (stack !== undefined && stacks.includes(stack)) || (free !== undefined && sameCell(free, cell));
  };
  /** Turns the tool `tool` on, or off when it is on. Move is refused while Lock is on, and then the tool that is on stays on. */
  const toggle = (tool: Tool) => {
    if (tool === "move" && !active("move") && locked()) {
      setReason(LOCKED);
      return;
    }
    if (tool === "options") forget();
    setChosen(undefined);
    setMode(active(tool) ? undefined : { tool });
  };
  /** The cue stack whose Used by list shows, with the list: one line for each cue that refers to it (A 62). */
  const shownUse = () => {
    const stack = pickedBy("usedBy");
    if (stack === undefined) return undefined;
    const cues = props.engine.picture()?.cues ?? [];
    const name = nameOf(stack);
    return name === undefined ? undefined : { name, lines: usedBy(cues, (cue) => cue.refers_to === stack) };
  };
  /** Each cue stack of the show, in the order of the cue stacks. */
  const stacks = () => stacksOf(props.engine.picture()?.cues ?? []);
  /** Each other cue stack of the show: a cue of the cue stack `stack` can refer to it (A 59). */
  const othersOf = (stack: number) => stacks().filter((each) => each.stack !== stack);
  /** The Speed of the cue stack `stack` (A 132). */
  const speedOf = (stack: number): Speed => props.engine.picture()?.speeds.find((each) => each.stack === stack)?.speed ?? "Normal";
  /** The name of the control that sets the Speed of the cue stack `stack` in a cell, for example "Speed of Cue stack 1" (CELL-SPEED). */
  const speedName = (stack: number): string => `Speed of ${nameOf(stack) ?? ""}`;
  /** The cue stack whose options are open, with its priority level, its Fade out, its solo group, its timing, its order, its Speed, its Time unit, its colour, its button and its cues: the n-th row of the cue stack is Cue n. */
  const opened = () => {
    const number = pickedBy("options");
    if (number === undefined) return undefined;
    const picture = props.engine.picture();
    const rows = picture?.cues.filter((each) => each.stack === number) ?? [];
    const stack = rows[0];
    const level = picture?.priorities.find((each) => each.stack === number);
    const fadeOut = picture?.fade_outs.find((each) => each.stack === number);
    const soloGroup = picture?.solo_groups.find((each) => each.stack === number)?.group ?? "";
    const timing = picture?.timings.find((each) => each.stack === number)?.timing ?? "Chase";
    const order = picture?.chase_orders.find((each) => each.stack === number)?.order ?? "Loop";
    const speed = speedOf(number);
    const unit = picture?.time_units.find((each) => each.stack === number)?.unit ?? "Seconds";
    const button = picture?.buttons.find((each) => each.stack === number);
    return stack && level && fadeOut && button ? { stack: stack.stack, name: stack.name, priority: level.priority, fadeOut: fadeOut.seconds, soloGroup, timing, order, speed, unit, colour: colourName(colourOf(stack.stack)), button, cues: rows.flatMap((each) => ("cue" in each ? [each.cue] : [])) } : undefined;
  };
  /** The cue whose FX the operator picked in the options, and the one whose FX show: a cue that refers to a cue stack has none. */
  const [pickedCue, setPickedCue] = createSignal<number>();
  const scripts = createScripts(props.engine);
  const fxCue = createMemo((): number | undefined => {
    const number = pickedCue();
    const cue = number === undefined ? undefined : opened()?.cues[number - 1];
    return cue === undefined || cue.refers_to !== undefined ? undefined : number;
  });
  /** What the operator typed and the cue that he picked belong to the cues at their places: they go when other options open, and when a cue moves or goes. */
  const forget = () => {
    setTyped({});
    setPickedCue(undefined);
  };
  /** The text of the desk for each field of the options. */
  const kept = createMemo((): Texts => {
    const texts: Texts = { defaultFadeOut: String(props.engine.picture()?.default_fade_out ?? 0) };
    const stack = opened();
    if (stack === undefined) return texts;
    for (const [at, cue] of stack.cues.entries()) Object.assign(texts, { [`fadeIn ${at + 1}`]: String(cue.fade_in), [`hold ${at + 1}`]: String(cue.hold), [`note ${at + 1}`]: cue.note });
    return { ...texts, name: stack.name, columns: String(stack.button.columns), rows: String(stack.button.rows), fadeOut: String(stack.fadeOut), soloGroup: stack.soloGroup };
  }, {}, { equals: (before, now) => otherFields(before, now).length === 0 });
  createEffect(on(kept, (now, before) => {
    const texts = { ...typed() };
    for (const field of otherFields(before ?? {}, now)) delete texts[field];
    setTyped(texts);
  }, { defer: true }));
  /** The text that the field `field` of the options shows. */
  const textOf = (field: OptionField): string => typed()[field] ?? kept()[field] ?? "";
  /** Sets the Name of the cue stack `stack` to `text` (A 151). */
  const setName = async (stack: number, text: string) => {
    setTyped({ ...typed(), name: text });
    const why = commandError(await props.engine.command({ SetName: { stack, name: text } }));
    if (why !== undefined) setTyped({});
    setReason(why ?? "");
  };
  /** Sets the number of columns or rows of the button of the cue stack `stack`. The other number stays. */
  const setSize = async (stack: number, size: { columns?: string; rows?: string }) => {
    setTyped({ ...typed(), ...size });
    const columns = size.columns === undefined ? null : Number(size.columns);
    const rows = size.rows === undefined ? null : Number(size.rows);
    const why = commandError(await props.engine.command({ SetButtonSize: { stack, columns, rows } }));
    if (why !== undefined) setTyped({});
    setReason(why ?? "");
  };
  /** Sets the Fade in of the cue `cue` of the cue stack `stack` to the seconds in `text` (A 39). */
  const setFadeIn = async (stack: number, cue: number, text: string) => {
    setTyped({ ...typed(), [`fadeIn ${cue}`]: text });
    const why = commandError(await props.engine.command({ SetFadeIn: { stack, cue, seconds: Number(text) } }));
    if (why !== undefined) setTyped({});
    setReason(why ?? "");
  };
  /** Sets the Hold of the cue `cue` of the cue stack `stack` to the seconds in `text` (A 49). */
  const setHold = async (stack: number, cue: number, text: string) => {
    setTyped({ ...typed(), [`hold ${cue}`]: text });
    const why = commandError(await props.engine.command({ SetHold: { stack, cue, seconds: Number(text) } }));
    if (why !== undefined) setTyped({});
    setReason(why ?? "");
  };
  /** Sets the Note of the cue `cue` of the cue stack `stack` to `text` (A 57). */
  const setNote = async (stack: number, cue: number, text: string) => {
    setTyped({ ...typed(), [`note ${cue}`]: text });
    const why = commandError(await props.engine.command({ SetNote: { stack, cue, note: text } }));
    if (why !== undefined) setTyped({});
    setReason(why ?? "");
  };
  /** Stores the values of the programmer as a new cue after the last cue of the cue stack `stack` (A 49). Then the selection of the programmer clears. */
  const recordCue = async (stack: number) => setReason(commandError(await props.engine.command({ RecordCue: { stack } })) ?? "");
  /** Moves the cue `cue` of the cue stack `stack` to the place `to` (CUE-ORDER). */
  const moveCue = async (stack: number, cue: number, to: number) => {
    forget();
    setReason(commandError(await props.engine.command({ MoveCue: { stack, cue, to } })) ?? "");
  };
  /** Takes the cue `cue` out of the cue stack `stack` (CUE-REMOVE). The desk refuses it while Lock is on. */
  const removeCue = async (stack: number, cue: number) => {
    forget();
    setReason(commandError(await props.engine.command({ RemoveCue: { stack, cue } })) ?? "");
  };
  /** Adds a cue after the last cue of the cue stack `stack` that refers to the cue stack with the name `name` (A 59). The engine refuses a loop of references (A 61). */
  const referTo = async (stack: number, name: string) => {
    const to = othersOf(stack).find((each) => each.name === name)?.stack;
    if (to === undefined) return;
    setReason(commandError(await props.engine.command({ ReferCue: { stack, to } })) ?? "");
  };
  /** Sets the Fade out of the cue stack `stack` to the seconds in `text` (A 40). */
  const setFadeOut = async (stack: number, text: string) => {
    setTyped({ ...typed(), fadeOut: text });
    const why = commandError(await props.engine.command({ SetFadeOut: { stack, seconds: Number(text) } }));
    if (why !== undefined) setTyped({});
    setReason(why ?? "");
  };
  /** Puts the cue stack `stack` in the solo group with the name in `text` (A 48). */
  const setSoloGroup = async (stack: number, text: string) => {
    setTyped({ ...typed(), soloGroup: text });
    const why = commandError(await props.engine.command({ SetSoloGroup: { stack, group: text } }));
    if (why !== undefined) setTyped({});
    setReason(why ?? "");
  };
  /** Sets the timing of the cue stack `stack`: Chase timing or Cue timing (A 54). */
  const setTiming = async (stack: number, name: string) => {
    const timing = (Object.keys(TIMINGS) as StackTiming[]).find((each) => TIMINGS[each] === name);
    if (timing === undefined) return;
    setReason(commandError(await props.engine.command({ SetTiming: { stack, timing } })) ?? "");
  };
  /** Sets the order of the cue stack `stack`: Loop, One time, Ping-pong or Random (A 52). */
  const setOrder = async (stack: number, name: string) => {
    const order = (Object.keys(ORDERS) as ChaseOrder[]).find((each) => ORDERS[each] === name);
    if (order === undefined) return;
    setReason(commandError(await props.engine.command({ SetChaseOrder: { stack, order } })) ?? "");
  };
  /** Sets the Speed of the cue stack `stack`: Half, Normal or Double (A 132). While it runs, it goes on from its place in the cue (CELL-SPEED). */
  const setSpeed = async (stack: number, name: string) => {
    const speed = SPEEDS.find((each) => each === name);
    if (speed === undefined) return;
    setReason(commandError(await props.engine.command({ SetSpeed: { stack, speed } })) ?? "");
  };
  /** Sets the Time unit of the cue stack `stack`: Seconds or Beats (CHASE-BEATS). */
  const setTimeUnit = async (stack: number, name: string) => {
    const unit = TIME_UNITS.find((each) => each === name);
    if (unit === undefined) return;
    setReason(commandError(await props.engine.command({ SetTimeUnit: { stack, unit } })) ?? "");
  };
  /** Sets the colour of the cue stack `stack`: a colour of the list, or the colour of its Cue 1 (A 242). */
  const setColour = async (stack: number, name: string) => {
    setReason(commandError(await props.engine.command({ SetStackColour: { stack, colour: COLOURS[name] ?? null } })) ?? "");
  };
  /** Sets the Default Fade out, the Fade out of each new cue stack, to the seconds in `text` (A 41). */
  const setDefaultFadeOut = async (text: string) => {
    setTyped({ ...typed(), defaultFadeOut: text });
    const why = commandError(await props.engine.command({ SetDefaultFadeOut: { seconds: Number(text) } }));
    if (why !== undefined) setTyped({});
    setReason(why ?? "");
  };
  const DefaultFadeOut = () => <Field kind="text" label="Default Fade out" value={textOf("defaultFadeOut")} saves="enter or leave" refuse={secondsFault} onText={(text) => void setDefaultFadeOut(text)} />;
  const clock = () => props.engine.picture()?.state.clock;
  /** The Load line of the Link (A 186): the Count, the Median, the 95th percentile and the Worst of its latency, while the Tempo source is VirtualDJ. `undefined` before the first message of VirtualDJ, and with another Tempo source. */
  const link = () => {
    const load = props.engine.picture()?.load;
    return clock()?.selected === "VirtualDJ" && load !== undefined ? loadPart("Link", load.link.latency) : undefined;
  };
  /** The tempo in charge, in whole beats per minute: empty while the desk has no picture (A 131). */
  const tempo = () => {
    const bpm = clock()?.bpm;
    return bpm === undefined ? "" : String(Math.round(bpm));
  };
  /** Sets the tempo of the number to the beats per minute in `text`. It ends the taps (A 131). */
  const setTempo = (text: string) => {
    void send([{ SetInternalTempo: { bpm: Number(text) } }]);
  };
  /** Sets the Beat offset to the ms in `text`: the grid of the source Audio moves at once, and the tempo stays (A 153). */
  const setBeatOffset = (text: string) => void send([{ SetBeatOffset: { offset: Number(text) } }]);
  /** Turns the switch Start on audio beats on or off: with the source Audio, a button with Start Beat or Bar waits for the beats of Audio only while it is on (A 177). */
  const setStartOnAudio = (on: boolean) => void send([{ SetStartOnAudio: { on } }]);
  /** The Tap of the controls of the tempo and the Tap in a cell: a press on each beat sets the tempo, and both send the same tap (A 131, A 140). A tap has no effect while the source is not Number, and the button says so (BEAT-MARKS). */
  const Tap = () => (
    <Button label="Tap" says="Tap" learn={learnText("TapTempo")} sub={(clock()?.selected ?? "Number") === "Number" ? undefined : NUMBER_ONLY} holds={[NUMBER_ONLY]} onPress={() => void send(["TapTempo"])} />
  );
  /** The current beat of the bar on the beat clock of the engine, from 0 to 3 (BEAT-MARKS). */
  const beatOfBar = createMemo(() => {
    const beat = clock()?.beat;
    return beat === undefined ? undefined : Math.floor(beat) % BEATS.length;
  });
  /** The Beat marks: 1 mark for each beat of a bar, and the mark of the current beat is lit. */
  const BeatMarks = () => (
    <span class="execute-beats" role="img" aria-label={beatOfBar() === undefined ? "Beat marks" : `Beat ${beatOfBar()! + 1} of ${BEATS.length}`}>
      <For each={BEATS}>{(beat) => <i data-on={beatOfBar() === beat ? "" : undefined} />}</For>
    </span>
  );
  /** Selects the BPM range of the source Audio: with 100 to 200, fast music gives its full tempo (A 178). */
  const setBpmRange = (name: string) => {
    const range = (Object.keys(BPM_RANGES) as Clock["bpm_range"][]).find((each) => BPM_RANGES[each] === name);
    if (range === undefined) return;
    void send([{ SetBpmRange: { range } }]);
  };
  const chosenInput = () => props.engine.picture()?.audio_input.chosen ?? undefined;
  /** What is wrong with the selected audio input: the engine does not find it, or it gives no sound. */
  const inputFault = () => {
    const state = props.engine.picture()?.audio_input.state;
    return state === "Lost" || state === "Silent" ? INPUT_TEXTS[state] : undefined;
  };
  /** The options of the choice Audio input: "No input", the devices, and the selected device also while the engine does not find it. */
  const inputs = () => {
    const devices = props.engine.picture()?.audio_input.devices ?? [];
    const chosen = chosenInput();
    return [NO_INPUT, ...devices, ...(chosen === undefined || devices.includes(chosen) ? [] : [chosen])];
  };
  /** Selects the audio input that the desk hears (AUDIO-INPUT-DEVICE). */
  const setAudioInput = (name: string) => void send([{ SetAudioInput: { input: name === NO_INPUT ? null : name } }]);
  /** Selects the source of the tempo: Number, Audio or VirtualDJ (A 136). */
  const setTempoSource = (name: string) => {
    const source = TEMPO_SOURCES.find((each) => each === name);
    if (source === undefined) return;
    void send([{ SetTempoSource: { source } }]);
  };
  /** Gives the page that shows 1 column or 1 row more or fewer. The engine refuses a step past 4 to 12, and a step that cuts a button or a control (A 149). */
  const stepPage = async (axis: Axis, by: 1 | -1) => {
    const [columns, rows] = size();
    const reply = await props.engine.command({ SetPageSize: { page: shown(), columns: axis === 0 ? columns + by : columns, rows: axis === 1 ? rows + by : rows } });
    setReason(commandError(reply) ?? "");
  };
  const addPage = async () => {
    const above = idOf(pages());
    const why = commandError(await props.engine.command("AddPage"));
    // The reply has no id, and it can come before the picture with the new page.
    if (why === undefined) setPage((now) => ("id" in now ? { ...now, above } : now));
    setReason(why ?? "");
  };
  /** Sets the Name of the page that shows to `text` (PAGE-NAMES). An empty text takes the name away, and so does the number of the page. */
  const setPageName = async (text: string) => {
    const page = shown();
    setTypedPage(text);
    const why = commandError(await props.engine.command({ SetPageName: { page, name: text } }));
    if (why !== undefined || text === pageNumber(page)) setTypedPage(undefined);
    setReason(why ?? "");
  };
  /** The cue stacks on the page that shows. */
  const stacksHere = () => props.engine.picture()?.buttons.filter((each) => each.page === shown()).map((each) => each.stack) ?? [];
  /** What goes with the page that shows, for example "2 cue stacks and 1 control go with it": a speed on another page goes with its cue stack. Undefined for a page with nothing on it. */
  const goesWithPage = () => {
    const gone = stacksHere();
    const controls = props.engine.picture()?.controls.filter(({ page, control }) => page === shown() || (typeof control === "object" && "Speed" in control && gone.includes(control.Speed.stack))) ?? [];
    const count = (number: number, word: string) => (number === 0 ? [] : [`${number} ${word}${number === 1 ? "" : "s"}`]);
    const parts = [...count(gone.length, "cue stack"), ...count(controls.length, "control")];
    return parts.length === 0 ? undefined : `${parts.join(" and ")} ${gone.length + controls.length === 1 ? "goes" : "go"} with it`;
  };
  /**
   * Removes the page that shows with its cue stacks and its controls (CELL-REMOVE). The next page shows, and after the last page the one before it.
   * The desk refuses it while a cue on another page refers to a cue stack of the page: then the reason names both.
   */
  const removePage = async () => {
    const page = shown();
    setChosen(undefined);
    const next = idOf(page + 1);
    const reply = await props.engine.command({ RemovePage: { page } });
    const why = commandError(reply, undefined, { picture: props.engine.picture(), removed: stacksHere() });
    if (why === undefined && next !== undefined) setPage({ id: next });
    setReason(why ?? "");
  };
  const setPriority = async (stack: number, name: string) => {
    const priority = LEVELS.find((level) => level === name);
    if (priority === undefined) return;
    const reply = await props.engine.command({ SetPriorityLevel: { stack, priority } });
    setReason(commandError(reply) ?? "");
  };
  const setPress = async (stack: number, name: string) => {
    const press = PRESSES.find((each) => each === name);
    if (press === undefined) return;
    setReason(commandError(await props.engine.command({ SetButtonPress: { stack, press } })) ?? "");
  };
  /** Sets the setting "Held press" of the button of the cue stack `stack` (A 42). */
  const setHeld = async (stack: number, name: string) => {
    const held: HeldPress = name === HELD.FadeTimes ? "FadeTimes" : "AtOnce";
    setReason(commandError(await props.engine.command({ SetHeldPress: { stack, held } })) ?? "");
  };
  /** Sets the setting "Start" of the button of the cue stack `stack`: Now, Beat or Bar (A 134). */
  const setStart = async (stack: number, name: string) => {
    const start = STARTS.find((each) => each === name);
    if (start === undefined) return;
    setReason(commandError(await props.engine.command({ SetButtonStart: { stack, start } })) ?? "");
  };
  /** Sets the choice "Playback" of the cue stack `stack`: a button or a fader (A 44). */
  const setPlayback = async (stack: number, name: string) => {
    const playback = PLAYBACKS.find((each) => each === name);
    if (playback === undefined) return;
    setReason(commandError(await props.engine.command({ SetPlayback: { stack, playback } })) ?? "");
  };
  /**
   * The position that the programmer holds for the first fixture of `group` that has one, as percents of its travel (A 142): `undefined` when it holds none.
   * The pad shows what the engine holds, so after Release all or Open it shows no held position.
   */
  const padHeld = (group: string) => {
    const picture = props.engine.picture();
    const grouped = picture?.groups.find((each) => each.name === group);
    if (picture === undefined || grouped === undefined) return undefined;
    const lights = fixturesOf(grouped, picture.patch).flatMap((fixture) => picture.patch.find((each) => each.fixture === fixture)?.first ?? []);
    const position = lights.flatMap((first) => picture.lights.find((light) => light.light === first)?.position ?? []).at(0);
    return position === undefined ? undefined : { across: percentOf(position.pan), up: percentOf(position.tilt) };
  };
  /** Sets Pan and Tilt of each fixture of `group` to the pad position `across` and `up`, in percents of the travel of each fixture (A 142). The selection of the programmer stays as it is. */
  const setPad = (group: string, across: number, up: number) =>
    void send([{ SetProperty: { target: { Group: { group } }, value: { Position: { pan: wordOf(across, 100), tilt: wordOf(up, 100) } } } }]);
  /** Applies the colour palette `palette` to each fixture of `group`, with the Fade of the programmer. The selection of the programmer stays as it is (A 144). */
  const applyPalette = (group: string, palette: string) => void send([{ ApplyPalette: { target: { Group: { group } }, palette, fade: props.fade() } }]);
  /**
   * Puts `control` in the free cell `cell` of the page that shows. The list "Control in this cell" closes, and no cell is selected, when the cell holds the control (A 138, A 140):
   * the list and the control change in one step. A refusal closes the list at once.
   */
  const putControl = async (cell: GridCell, control: ExecuteControl["control"]) => {
    const page = shown();
    const why = commandError(await props.engine.command({ PutControl: { page, cell, control } }));
    setReason(why ?? "");
    if (why !== undefined) setChosen(undefined);
  };
  /** Takes the control on `cell` of the page that shows off its cell with one command. The output stays the same, and a group master stays in Masters. Lock refuses it (CELL-REMOVE). */
  const removeControl = async (cell: GridCell) => {
    setMode(undefined);
    setReason(commandError(await props.engine.command({ RemoveControl: { page: shown(), cell } })) ?? "");
  };
  /** The selection of a cell ends when the cell holds a control: it does not come back when the cell is free again. It ends with the connection too, because the next engine can give the pages other ids. */
  createEffect(() => {
    const at = chosen();
    if (at !== undefined && (!props.engine.ready() || (at.page === idOf(shown()) && filled(at.cell)))) setChosen(undefined);
  });
  // A refusal is about a press with the tool that is on, or in the controls of the tempo. It goes when they go.
  createEffect(on(() => [mode()?.tool, tempoShows()], () => setReason(""), { defer: true }));
  createEffect(() => props.needsOptions(active("options") || active("page") || active("usedBy") || tempoShows() || choosing() !== undefined));
  /**
   * A press on a free cell moves the selected button there. With no tool on, it selects the free cell, or ends the selection of the cell (A 138). While Lock is on, it only ends the selection.
   * A press on a cell with a button is the press of the button. A press on a cell with a fader selects its cue stack while Move, Cue stack options or Remove is on.
   * While Remove is on, a press on a control that is not a cue stack takes it off its cell and does nothing else.
   */
  const pressCell = async (cell: GridCell) => {
    if (active("remove") && controlOn(cell) !== undefined) return void removeControl(cell);
    const placed = buttonOn(cell);
    if (placed?.playback === "Fader" && selecting()) pressButton(placed.stack);
    if (!selecting() && !filled(cell)) {
      const at = choosing();
      setChosen(locked() || (at !== undefined && sameCell(at, cell)) ? undefined : { page: idOf(shown()), cell });
      return;
    }
    const moving = pickedBy("move");
    if (moving === undefined || placed !== undefined) return;
    const reply = await props.engine.command({ MoveButton: { stack: moving, page: shown(), cell } });
    setMode((now) => (now?.tool === "move" ? undefined : now));
    setReason(commandError(reply) ?? "");
  };
  return (
    <>
      <View canvas name="Execute" refused={active("page") ? undefined : reason()} tools={
        <div class="execute-line">
          <Row kind="line">
            <LineTool label="Move" on={active("move")} onPress={() => toggle("move")} />
            <LineTool label="Cue stack options" on={active("options")} onPress={() => toggle("options")} />
            <LineTool label="Page options" on={active("page")} onPress={() => toggle("page")} />
            <LineTool colour="danger" label="Remove" on={active("remove")} onPress={() => toggle("remove")} />
            <LineTool label="Used by" on={active("usedBy")} onPress={() => toggle("usedBy")} />
            <LineTool label="Tempo" sub={tempo()} on={tempoShows()} onPress={() => setTempoShows(!tempoShows())} />
          </Row>
          <Picker
            kind="tabs"
            label="Page"
            options={tabs()}
            picked={pageName()}
            after={{ label: "Add page", onPress: () => void addPage() }}
            onPick={(name) => {
              setChosen(undefined);
              setPage({ number: tabNames().indexOf(name) + 1 });
            }}
          />
        </div>
      }>
        <div class="execute-grid" role="grid" style={{ "--columns": size()[0] }}>
          <For each={cells()}>
            {(row) => (
              <div class="execute-row" role="row">
                <For each={row}>
                  {(cell) => (
                    <div class="execute-cell" role="gridcell" aria-label={cellName(cell)} aria-selected={selected(cell)} onClick={() => void pressCell(cell)}>
                      <Show when={stackOn(cell)}>
                        {(stack) => (
                          <div class="execute-button" data-compact={waitsForGo(stack().stack) ? "" : undefined} style={spanOf(buttonOn(cell))}>
                            <Show
                              when={buttonOn(cell)?.playback === "Fader"}
                              fallback={
                                <Button
                                  kind="toggle"
                                  label={stack().name}
                                  learn={learnText({ Stack: { stack: stack().stack } })}
                                  own={colourOf(stack().stack)?.colour}
                                  state={stackLevel(props.engine, stack().stack) !== undefined ? "on" : "off"}
                                  blink={blinkOf(runs(stack().stack), clock()?.beat ?? 0)}
                                  held={heldButton(stack().stack)}
                                  onPress={() => {}}
                                />
                              }
                            >
                              <StackFader engine={props.engine} session={session} stack={stack().stack} name={stack().name} own={colourOf(stack().stack)?.colour} level={stackLevel(props.engine, stack().stack) ?? 0} selects={selecting()} send={send} />
                            </Show>
                            <Show when={waitsForGo(stack().stack)}>
                              <div class="execute-own" role="group" aria-label={stack().name} style={fillText(colourOf(stack().stack))}>
                                <div class="execute-steps">
                                  <Button filled label="Go" onPress={() => go(stack().stack)} />
                                  <Button label="Back" onPress={() => back(stack().stack)} />
                                </div>
                                <Show when={rowsOf(stack().stack)[0]}>{(row) => <CueLine active={row().active} next={row().next} />}</Show>
                              </div>
                              <Index each={rowsOf(stack().stack).slice(1)}>
                                {(row) => (
                                  <div class="execute-level" role="group" aria-label={row().name}>
                                    <CueLine active={row().active} next={row().next} />
                                    <div class="execute-steps">
                                      <Button filled label="Go" onPress={() => goRow(row())} />
                                      <Button label="Back" onPress={() => backRow(row())} />
                                    </div>
                                  </div>
                                )}
                              </Index>
                            </Show>
                          </div>
                        )}
                      </Show>
                      <Show when={groupMasterOn(cell)}>
                        {(master) => (
                          <div class="execute-button execute-master" style={spanOf(undefined)} inert={active("remove")}>
                            <GroupMasterFader engine={props.engine} session={session} group={master().group} send={send} />
                          </div>
                        )}
                      </Show>
                      <Show when={tapOn(cell)}>
                        <div class="execute-button" style={spanOf(undefined)} inert={active("remove")}>
                          <Tap />
                          <div class="execute-tempo">
                            <span><span class="execute-tempo-name">Tempo </span>{tempo()}</span>
                            <BeatMarks />
                          </div>
                        </div>
                      </Show>
                      <Show when={xyPadOn(cell)}>
                        {(pad) => {
                          const held = createMemo(() => padHeld(pad().group));
                          return (
                            <div class="execute-button execute-pad" style={spanOf(undefined)} inert={active("remove")}>
                              <XY label={`XY pad of ${pad().group}`} across={held()?.across ?? 0} up={held()?.up ?? 0} held={held() !== undefined} onChange={(across, up) => setPad(pad().group, across, up)} />
                            </div>
                          );
                        }}
                      </Show>
                      <Show when={palettesOn(cell)}>
                        {(palettes) => (
                          <div class="execute-button execute-palettes" data-compact style={spanOf(undefined)} inert={active("remove")}>
                            <div role="group" aria-label={`Colour palettes of ${palettes().group}`} ref={(group) => keepRoomy(group, paletteNames)}>
                              <For each={props.engine.picture()?.palettes ?? []}>
                                {(palette) => <Button label={palette.name} onPress={() => applyPalette(palettes().group, palette.name)} />}
                              </For>
                            </div>
                          </div>
                        )}
                      </Show>
                      <Show when={speedOn(cell)}>
                        {(speed) => (
                          <div class="execute-button execute-speed" data-compact style={spanOf(undefined)} inert={active("remove")}>
                            <div role="group" aria-label={speedName(speed().stack)}>
                              <span class="execute-speed-name">{nameOf(speed().stack)}</span>
                              <div class="execute-speeds">
                                <For each={SPEEDS}>
                                  {(each) => <Button kind="toggle" label={each} state={speedOf(speed().stack) === each ? "on" : "off"} onPress={() => void setSpeed(speed().stack, each)} />}
                                </For>
                              </div>
                            </div>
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
      </View>
      <Show when={props.optionsIn()}>
        {(mount) => (
          <Portal mount={mount()}>
            <Show when={!active("arrange") && !active("learn")}>
              <Show when={shownUse()}>
                {(use) => (
                  <View name={`Used by ${use().name}`}>
                    <List label="Cues" empty="No cue refers to it.">
                      <For each={use().lines}>{(line) => <ListRow name={line} />}</For>
                    </List>
                  </View>
                )}
              </Show>
              <Show
                when={choosing()}
                fallback={
                  <Show when={tempoShows()}>
                    <View name="Tempo">
                      <Stack group label="Tempo">
                        <Field kind="number" label="Tempo" least={LIMITS.tempo[0]} most={LIMITS.tempo[1]} value={tempo()} saves="enter or leave" onText={setTempo} />
                        <Row>
                          <Tap />
                          <BeatMarks />
                        </Row>
                        <Row>
                          <Picker kind="segments" label="Tempo source" options={named(TEMPO_SOURCES)} picked={clock()?.selected ?? "Number"} onPick={setTempoSource} />
                          <Note shows={clock()?.no_beat === true}>No beat</Note>
                        </Row>
                        <Picker kind="segments" label="BPM range" options={named(Object.values(BPM_RANGES))} picked={BPM_RANGES[clock()?.bpm_range ?? "From72To144"]} onPick={setBpmRange} />
                        <Field kind="number" label="Beat offset" least={LIMITS.beat_offset[0]} most={LIMITS.beat_offset[1]} value={String(clock()?.beat_offset ?? 0)} saves="enter or leave" onText={setBeatOffset} />
                        <Button kind="toggle" label="Start on audio beats" state={clock()?.start_on_audio ? "on" : "off"} onPress={() => setStartOnAudio(!clock()?.start_on_audio)} />
                        <Picker kind="list" label="Audio input" options={named(inputs())} picked={chosenInput() ?? NO_INPUT} onPick={setAudioInput} />
                        <Note shows={inputFault() !== undefined}>{inputFault() ?? INPUT_TEXTS.Lost}</Note>
                        <Show when={link()}>
                          {(report) => (
                            <Reading>
                              <small aria-hidden="true">Load </small>
                              <span role="group" aria-label="Load">{report()}</span>
                            </Reading>
                          )}
                        </Show>
                      </Stack>
                    </View>
                  </Show>
                }
              >
                {(cell) => (
                  <View name="Control in this cell">
                    <Row label="Control in this cell">
                      <For each={(props.engine.picture()?.group_masters ?? []).map((master) => master.group)}>
                        {(group) => <Button label={masterName(group)} onPress={() => void putControl(cell(), { GroupMaster: { group } })} />}
                      </For>
                      <Button label="Tap tempo" onPress={() => void putControl(cell(), "TapTempo")} />
                      <For each={groupsWith(props.engine, "Position")}>
                        {(group) => <Button label={`XY pad of ${group}`} onPress={() => void putControl(cell(), { XyPad: { group } })} />}
                      </For>
                      <For each={groupsWith(props.engine, "Colour")}>
                        {(group) => <Button label={`Colour palettes of ${group}`} onPress={() => void putControl(cell(), { ColourPalettes: { group } })} />}
                      </For>
                      <For each={stacks().map((stack) => stack.stack)}>
                        {(stack) => <Button label={speedName(stack)} onPress={() => void putControl(cell(), { Speed: { stack } })} />}
                      </For>
                    </Row>
                  </View>
                )}
              </Show>
            </Show>
            {/* The options of a tool are the last view of the region, so a refusal in them moves no other view. */}
            <Show when={active("page")}>
              <View name={`Options of ${pageName()}`} refused={reason()}>
                <Field kind="text" label="Name" clears value={typedPage() ?? props.engine.picture()?.pages[shown() - 1]?.[3] ?? ""} saves="enter or leave" onText={(text) => void setPageName(text)} />
                <Steps of={pageName()} columns={size()[0]} rows={size()[1]} step={(axis, by) => void stepPage(axis, by)} />
                {/* A page with nothing on it goes at the first press. */}
                <Confirm colour="danger" label="Remove page" again={goesWithPage() === undefined ? undefined : `Press again to remove ${pageName()}`} says={goesWithPage()} off={pages() === 1 ? WORDS.LastPage : undefined} onAsk={() => setReason("")} onPress={() => void removePage()} />
              </View>
            </Show>
            <Show when={active("options")}>
              <Show when={opened()} fallback={<View name={NEW_STACKS}><DefaultFadeOut /></View>}>
                {(stack) => (
                  <View
                    name={`Options of ${stack().name}`}
                    foot={<Button filled colour="manual" label={`Record Cue ${stack().cues.length + 1}`} onPress={() => void recordCue(stack().stack)} />}
                  >
                    <Field kind="text" label="Name" value={textOf("name")} saves="enter or leave" onText={(text) => void setName(stack().stack, text)} />
                    <Picker kind="segments" label="Priority level" options={named(LEVELS)} picked={stack().priority} onPick={(name) => void setPriority(stack().stack, name)} />
                    <Picker kind="segments" label="Press" options={named(PRESSES)} picked={stack().button.press} onPick={(name) => void setPress(stack().stack, name)} />
                    <Picker kind="segments" label="Held press" options={named(Object.values(HELD))} picked={HELD[stack().button.held]} onPick={(name) => void setHeld(stack().stack, name)} />
                    <Picker kind="segments" label="Start" options={named(STARTS)} picked={stack().button.start} onPick={(name) => void setStart(stack().stack, name)} />
                    <Picker kind="segments" label="Playback" options={named(PLAYBACKS)} picked={stack().button.playback} onPick={(name) => void setPlayback(stack().stack, name)} />
                    <Picker kind="list" label="Colour" options={named([FROM_CUE, ...Object.keys(COLOURS)])} picked={stack().colour} onPick={(name) => void setColour(stack().stack, name)} />
                    <Row>
                      <Field kind="text" label="Columns" value={textOf("columns")} saves="enter or leave" refuse={sizeFault} onText={(text) => void setSize(stack().stack, { columns: text })} />
                      <Field kind="text" label="Rows" value={textOf("rows")} saves="enter or leave" refuse={sizeFault} onText={(text) => void setSize(stack().stack, { rows: text })} />
                    </Row>
                    <Picker kind="segments" label="Time unit" options={named(TIME_UNITS)} picked={stack().unit} onPick={(name) => void setTimeUnit(stack().stack, name)} />
                    <Index each={stack().cues}>
                      {(cue, at) => {
                        const number = at + 1;
                        const timeFault = () => (stack().unit === "Beats" ? beatsFault : secondsFault);
                        return (
                          <Stack group title={`Cue ${number}`}>
                            <Show when={nameOf(cue().refers_to)}>{(name) => <Note>{name()}</Note>}</Show>
                            <For each={cue().groups ?? []}>{(entry) => <Note>{entry.group}</Note>}</For>
                            <Row>
                              <Field kind="text" label="Fade in" value={textOf(`fadeIn ${number}`)} saves="enter or leave" refuse={timeFault()} onText={(text) => void setFadeIn(stack().stack, number, text)} />
                              <Field kind="text" label="Hold" value={textOf(`hold ${number}`)} saves="enter or leave" refuse={timeFault()} onText={(text) => void setHold(stack().stack, number, text)} />
                            </Row>
                            <Field kind="text" label="Note" clears value={textOf(`note ${number}`)} saves="enter or leave" onText={(text) => void setNote(stack().stack, number, text)} />
                            <Row>
                              <Show when={cue().refers_to === undefined}>
                                <Button kind="toggle" label="FX" sub={FX_COUNTS[cue().fx?.length ?? 0] ?? ""} holds={FX_COUNTS} state={fxCue() === number ? "on" : "off"} onPress={() => setPickedCue(fxCue() === number ? undefined : number)} />
                              </Show>
                              <Show when={at > 0}><Button label="Earlier" onPress={() => void moveCue(stack().stack, number, number - 1)} /></Show>
                              <Show when={number < stack().cues.length}><Button label="Later" onPress={() => void moveCue(stack().stack, number, number + 1)} /></Show>
                              <Confirm colour="danger" label="Remove" again={`Press again to remove Cue ${number}`} off={stack().cues.length === 1 ? WORDS.LastCue : undefined} onAsk={() => setReason("")} onPress={() => void removeCue(stack().stack, number)} />
                            </Row>
                          </Stack>
                        );
                      }}
                    </Index>
                    <Picker kind="list" label="Refer to cue stack" options={named(othersOf(stack().stack).map((each) => each.name))} picked="" onPick={(name) => void referTo(stack().stack, name)} />
                    <Picker kind="segments" label="Timing" options={named(Object.values(TIMINGS))} picked={TIMINGS[stack().timing]} onPick={(name) => void setTiming(stack().stack, name)} />
                    <Picker kind="segments" label="Order" options={named(Object.values(ORDERS))} picked={ORDERS[stack().order]} onPick={(name) => void setOrder(stack().stack, name)} />
                    <Picker kind="segments" label="Speed" options={named(SPEEDS)} picked={stack().speed} onPick={(name) => void setSpeed(stack().stack, name)} />
                    <Field kind="text" label="Fade out" value={textOf("fadeOut")} saves="enter or leave" refuse={secondsFault} onText={(text) => void setFadeOut(stack().stack, text)} />
                    <Field kind="text" label="Solo group" value={textOf("soloGroup")} saves="enter or leave" onText={(text) => void setSoloGroup(stack().stack, text)} />
                    <Stack title={NEW_STACKS}>
                      <DefaultFadeOut />
                    </Stack>
                    {/* The FX of a cue are the last part, so an FX that comes or goes moves no other control. */}
                    <Show keyed when={fxCue()}>
                      {(number) => {
                        const fx = () => stack().cues[number - 1]?.fx ?? [];
                        const rows = createFxRows(fx);
                        void scripts.read();
                        /** The FX that the operator added last: the options scroll to it. */
                        let added = 0;
                        const add = (group: string) => {
                          added = fx().length + 1;
                          void changeFx({ AddFx: { stack: stack().stack, cue: number, group } });
                        };
                        return (
                          <Stack title={`FX of Cue ${number}`} opens>
                            <Picker kind="list" label="Add FX" options={named((props.engine.picture()?.groups ?? []).map((group) => group.name))} picked=""
                              {...offWith(fx().length < LIMITS.fx_of_a_cue ? undefined : `A cue has at most ${LIMITS.fx_of_a_cue} FX.`)}
                              onPick={add} />
                            {/* The controls of a script need the list of the scripts: they all come with it, so none of them moves. */}
                            <Show when={scripts.all() !== undefined || !fx().some(({ kind }) => "Script" in kind)}>
                              <For each={rows()}>
                                {(row, place) => (
                                  <FxControls engine={props.engine} session={session} at={{ stack: stack().stack, cue: number, at: place() + 1 }} scripts={scripts.all()} firstScripts={scripts.first} opens={place() + 1 === added} fx={row.fx()}
                                    change={(change, step) => changeFx({ SetFx: { stack: stack().stack, cue: number, at: place() + 1, change } }, step)}
                                    layers={fx().length} moveTo={(to) => changeFx({ MoveFx: { stack: stack().stack, cue: number, at: place() + 1, to } })}
                                    onAsk={() => setReason("")} remove={() => void changeFx({ RemoveFx: { stack: stack().stack, cue: number, at: place() + 1 } })} />
                                )}
                              </For>
                            </Show>
                          </Stack>
                        );
                      }}
                    </Show>
                  </View>
                )}
              </Show>
            </Show>
          </Portal>
        )}
      </Show>
    </>
  );
}
