import { createMemo, createSignal, For, Index, Show, type JSX } from "solid-js";
import { LIMITS, type CueColour } from "../engine-api";
import { useFabric } from "../fabric/store";
import { createFx, cssOf, MOVEMENTS, nameOfPattern, type FxChange, type Move, type Script, type ScriptFile } from "../fabric/today-fx";
import { View } from "../fabric/View";
import { Fader, Field } from "../kit/index";
import { FxChoice } from "./FxChoice";
import "./fx.css";

type Setting = ScriptFile["properties"][number];
type OnBeat = NonNullable<Script["on_beat"]>;

/** The colours beside the palettes of the show, each part in percent. */
const COLOURS: Record<string, CueColour> = {
  Red: { red: 100, green: 0, blue: 0 }, Orange: { red: 100, green: 50, blue: 0 }, Yellow: { red: 100, green: 100, blue: 0 }, Green: { red: 0, green: 100, blue: 0 }, Cyan: { red: 0, green: 100, blue: 100 },
  Blue: { red: 0, green: 0, blue: 100 }, Violet: { red: 50, green: 0, blue: 100 }, Pink: { red: 100, green: 40, blue: 70 }, White: { red: 100, green: 100, blue: 100 }, Black: { red: 0, green: 0, blue: 0 },
};
const FULL = 65535;
const hexOf = ({ red, green, blue }: CueColour) => `#${[red, green, blue].map((part) => Math.round(part * 2.55).toString(16).padStart(2, "0")).join("")}`;
const colourOf = (hex: string): CueColour => { const [red = 0, green = 0, blue = 0] = [1, 3, 5].map((at) => (parseInt(hex.slice(at, at + 2), 16) / 255) * 100); return { red, green, blue }; };
const textOf = (value: number) => String(Number(value.toFixed(2)));

const Group = (props: { name: string; children: JSX.Element }) => <details class="x-group" open><summary>{props.name}</summary><div>{props.children}</div></details>;

/** An amount from 0 or more. A drag is 1 step of Undo. */
function Amount(props: { label: string; key: string; value: number; least?: number; most: number; by?: number; unit?: string; change: (value: number) => FxChange }) {
  const { grab, shown, slide } = useFabric().part(createFx);
  const now = () => shown(props.key, props.value);
  const give = (value: number) => { const to = Math.max(props.least ?? 0, value); void slide(props.key, to, props.change(to)); };
  return <div class="x-amount" onPointerDown={grab}><Fader across label={props.label} most={props.most} value={now()} by={props.by ?? 1} says={`${textOf(now())}${props.unit ?? ""}`} onChange={give} /></div>;
}

function Swatches(props: { value: CueColour; onPick: (colour: CueColour) => void }) {
  const { palettes } = useFabric().part(createFx);
  const all = createMemo(() => [...palettes().map(({ name, colour: { red, green, blue } }) => ({ name, colour: { red: (red / FULL) * 100, green: (green / FULL) * 100, blue: (blue / FULL) * 100 } })), ...Object.entries(COLOURS).map(([name, colour]) => ({ name, colour }))]);
  return (
    <div class="x-swatches">
      <For each={all()}>{({ name, colour }) => <button type="button" aria-label={name} title={name} aria-pressed={hexOf(colour) === hexOf(props.value)} style={{ background: cssOf(colour) }} onClick={() => props.onPick(colour)} />}</For>
      <input type="color" aria-label="Another colour" title="Another colour" value={hexOf(props.value)} onChange={(event) => props.onPick(colourOf(event.currentTarget.value))} />
    </div>
  );
}

/** 1 setting that the script has itself, as the kind of the script says. */
function Own(props: { setting: Setting; value: string }) {
  const { set } = useFabric().part(createFx);
  const { name, display, kind } = props.setting;
  const change = (value: string): FxChange => ({ Setting: { name, value } });
  const give = (value: string) => void set(change(value));
  const range = kind === "Text" || "List" in kind ? undefined : "Range" in kind ? { from: kind.Range.min, to: kind.Range.max, by: 1 } : kind.Float.limits && { from: kind.Float.limits[0], to: kind.Float.limits[1], by: (kind.Float.limits[1] - kind.Float.limits[0]) / 100 };
  if (kind !== "Text" && "List" in kind) return <FxChoice label={display} of={Object.fromEntries(kind.List.map((value) => [value, value]))} now={props.value} onPick={give} />;
  // A fader starts at 0, so a setting that goes below it is a number to type.
  if (range && range.from >= 0) return <Amount label={display} key={name} value={Number(props.value)} least={range.from} most={range.to} by={range.by} change={(value) => change(textOf(value))} />;
  if (kind === "Text") return <div class="x-row"><Field kind="text" label={display} value={props.value} saves="enter or leave" onText={give} /></div>;
  return <div class="x-row"><Field kind="number" decimals={"Float" in kind} label={display} value={props.value} saves="enter or leave" {...(range && { least: range.from, most: range.to })} onText={give} /></div>;
}

const TURNS: Record<string, Script["turn"]> = { "0°": "None", "90°": "Quarter", "180°": "Half", "270°": "ThreeQuarters" };
/** 1 is the left and the right half, 2 is the top and the bottom half. */
const MIRRORS = { Off: 0, "Left and right": 1, "Top and bottom": 2, Both: 3 };
const BLENDS: Record<string, Script["mirror"]["blend"]> = { Flip: "Flip", Highest: "Max", Average: "Average", Add: "Add" };
const ON_BEAT: Record<string, OnBeat["effect"] | null> = { Off: null, Mirror: "Mirror", Invert: "Invert", Blackout: "Blackout", Whiteout: "Whiteout" };
const PARTS: Record<string, OnBeat["selection"]> = { "Once each bar": "Downbeat", "In turn": "Walk", Random: "Random" };
const ALONG: Record<string, OnBeat["along"]> = { Rows: "Rows", Columns: "Columns" };
const SPEEDS: Record<string, number> = { "¼": 25, "½": 50, "1 x": 100, "2 x": 200 };

function OfScript(props: { script: Script; file: ScriptFile | undefined }) {
  const { set } = useFabric().part(createFx);
  const [slot, setSlot] = createSignal(0);
  const colours = () => props.script.colours.slice(0, props.file?.colours ?? 0);
  const at = () => Math.min(slot(), colours().length - 1);
  const mirror = () => Number(props.script.mirror.horizontal) + 2 * Number(props.script.mirror.vertical);
  return (
    <>
      <Show when={colours().length > 0}>
        <Group name="Colours">
          <div class="x-slots"><Index each={colours()}>{(colour, each) => <button type="button" aria-label={`Colour ${each + 1}`} aria-pressed={at() === each} style={{ background: cssOf(colour()) }} onClick={() => setSlot(each)}>{each + 1}</button>}</Index></div>
          <Swatches value={colours()[at()]!} onPick={(colour) => void set({ ScriptColour: { at: at() + 1, colour } })} />
        </Group>
      </Show>
      <Show when={props.file?.properties.length}>
        <Group name="Script"><For each={props.file!.properties}>{(setting) => <Own setting={setting} value={props.script.settings[setting.name] ?? setting.value} />}</For></Group>
      </Show>
      <Speed />
      <Group name="Place">
        <FxChoice label="Turn" of={TURNS} now={props.script.turn} onPick={(turn) => void set({ ScriptTurn: turn })} />
        <FxChoice label="Mirror" of={MIRRORS} now={mirror()} onPick={(to) => void set({ Mirror: { horizontal: to % 2 === 1, vertical: to > 1 } })} />
        <Show when={mirror() > 0}><FxChoice label="Blend of the mirror" of={BLENDS} now={props.script.mirror.blend} onPick={(blend) => void set({ Blend: blend })} /></Show>
      </Group>
      <Group name="On the beat">
        <FxChoice label="Each beat" of={ON_BEAT} now={props.script.on_beat?.effect ?? null} onPick={(effect) => void set({ OnBeat: effect })} />
        <Show when={props.script.on_beat}>
          {(beat) => (<>
            <FxChoice label="Beat parts" of={PARTS} now={beat().selection} onPick={(parts) => void set({ BeatParts: parts })} />
            <FxChoice label="Along" of={ALONG} now={beat().along} onPick={(along) => void set({ Along: along })} />
          </>)}
        </Show>
      </Group>
    </>
  );
}

function Speed() {
  const { fx, set } = useFabric().part(createFx);
  return (
    <Group name="Speed">
      <FxChoice label="Speed" of={SPEEDS} now={fx()?.speed ?? 0} onPick={(speed) => void set({ Speed: speed })} />
      <Amount label="Speed in percent" key="Speed" value={fx()?.speed ?? 0} most={LIMITS.fx_speed[1]} unit=" %" change={(speed) => ({ Speed: speed })} />
    </Group>
  );
}

function OfMove(props: { move: Move }) {
  const { set } = useFabric().part(createFx);
  return (
    <>
      <Group name="Movement">
        <FxChoice label="Shape" of={MOVEMENTS} now={props.move.shape} onPick={(shape) => void set({ Shape: shape })} />
        <Amount label="Width" key="Width" value={props.move.width} most={720} unit="°" change={(width) => ({ Width: width })} />
        <Amount label="Height" key="Height" value={props.move.height} most={720} unit="°" change={(height) => ({ Height: height })} />
        <Amount label="Turn" key="Turn" value={props.move.turn} most={360} unit="°" change={(turn) => ({ Turn: turn })} />
        <Amount label="Spread" key="Spread" value={props.move.spread} most={100} unit=" %" change={(spread) => ({ Spread: spread })} />
      </Group>
      <Speed />
    </>
  );
}

/** The settings of the selected layer, and those that its script has itself. */
export function FxSettings() {
  const { at, fx, patternOf, place, scripts, set } = useFabric().part(createFx);
  const kind = () => fx()?.kind;
  const script = () => { const now = kind(); return now && "Script" in now ? now.Script : undefined; };
  const move = () => { const now = kind(); return now && "Move" in now ? now.Move : undefined; };
  const colour = () => { const now = kind(); return now && "Colour" in now ? now.Colour : undefined; };
  const name = () => { const now = fx(); const pattern = now && patternOf(now); return pattern ? nameOfPattern(pattern) : script()?.file ?? ""; };
  /** Another layer or another script has other controls. */
  const key = createMemo(() => JSON.stringify([place(), at(), script()?.file, scripts().length]));
  return (
    <View name="FX settings" reading={name()}>
      <div class="x-settings">
        <Show keyed when={fx() && key()}>
          {(_key) => (<>
            <Show when={script()}>{(now) => <OfScript script={now()} file={scripts().find(({ file }) => file === now().file)} />}</Show>
            <Show when={move()}>{(now) => <OfMove move={now()} />}</Show>
            <Show when={colour()}>{(now) => <Group name="Colours"><Swatches value={now()} onPick={(to) => void set({ Colour: to })} /></Group>}</Show>
          </>)}
        </Show>
      </div>
    </View>
  );
}
