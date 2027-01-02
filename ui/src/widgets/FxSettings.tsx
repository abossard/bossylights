import { createMemo, createSignal, For, Index, Show, type JSX } from "solid-js";
import { BASIC_COLOURS, type CueColour } from "../engine-api";
import { COLOURS, fileOf, isShape, moveOf, MOVEMENTS, type Layer, type Move, type OnBeat, type ScriptFile } from "../fabric/fx";
import { settingsOf } from "../fabric/fx-words";
import { useFabric } from "../fabric/store";
import { createFx, cssOf } from "../fabric/today-fx";
import { View } from "../fabric/View";
import { Fader, Field } from "../kit/index";
import { nameFault, offsetFault } from "../refusals";
import { AudioInput } from "./AudioInput";
import { FxChoice } from "./FxChoice";
import "./fx.css";
import { counted } from "../counted.ts";

type Setting = ScriptFile["properties"][number];

const BLACK: CueColour = { red: 0, green: 0, blue: 0 };
const FULL = 65535;
const hexOf = ({ red, green, blue }: CueColour) => `#${[red, green, blue].map((part) => Math.round(part * 2.55).toString(16).padStart(2, "0")).join("")}`;
const colourOf = (hex: string): CueColour => { const [red = 0, green = 0, blue = 0] = [1, 3, 5].map((at) => (parseInt(hex.slice(at, at + 2), 16) / 255) * 100); return { red, green, blue }; };
const textOf = (value: number) => String(Number(value.toFixed(3)));

const Group = (props: { name: string; children: JSX.Element }) => <details class="x-group" open><summary>{props.name}</summary><div>{props.children}</div></details>;
const Small = (props: { label: string; title?: string; isOn?: boolean; onPress: () => void }) => <button type="button" class="x-small" title={props.title} aria-pressed={props.isOn} onClick={() => props.onPress()}>{props.label}</button>;

/** An amount from 0 or more. A drag is 1 step of Undo. */
function Amount(props: { label: string; value: number; least?: number; most: number; by?: number; says?: string; onChange: (value: number) => void }) {
  return <div class="x-amount"><Fader across label={props.label} most={props.most} value={props.value} by={props.by ?? 1} says={props.says ?? textOf(props.value)} onChange={(value) => props.onChange(Math.max(props.least ?? 0, value))} /></div>;
}

/** 1 colour: a palette of the show, a basic colour, or his own. */
function Swatches(props: { value: CueColour | null; none?: string; onPick: (colour: CueColour | null) => void }) {
  const { palettes } = useFabric().part(createFx);
  const all = createMemo(() => {
    const colours = [...palettes(), ...BASIC_COLOURS].map(({ name, colour: { red, green, blue } }) => ({ name, colour: { red: (red / FULL) * 100, green: (green / FULL) * 100, blue: (blue / FULL) * 100 } }));
    // A palette with a basic colour shows 1 time.
    return [...new Map([...colours, { name: "Black", colour: BLACK }].reverse().map((each) => [hexOf(each.colour), each])).values()].reverse();
  });
  const hex = () => props.value && hexOf(props.value);
  return (
    <div class="x-swatches">
      <Show when={props.none}>{(none) => <Small label={none()} isOn={props.value === null} onPress={() => props.onPick(null)} />}</Show>
      <For each={all()}>{({ name, colour }) => <button type="button" aria-label={name} title={name} aria-pressed={hexOf(colour) === hex()} style={{ background: cssOf(colour) }} onClick={() => props.onPick(colour)} />}</For>
      <input type="color" aria-label="Another colour" title="Another colour" value={hex() ?? "#ffffff"} onChange={(event) => props.onPick(colourOf(event.currentTarget.value))} />
    </div>
  );
}

/** 1 setting that the script has itself, as the kind of the script says. */
function Own(props: { setting: Setting; name: string; value: string; onText: (value: string) => void }) {
  const { kind } = props.setting;
  const range = kind === "Text" || "List" in kind ? undefined : "Range" in kind ? { from: kind.Range.min, to: kind.Range.max, by: 1 } : kind.Float.limits && { from: kind.Float.limits[0], to: kind.Float.limits[1], by: (kind.Float.limits[1] - kind.Float.limits[0]) / 100 };
  if (kind !== "Text" && "List" in kind) return <FxChoice label={props.name} of={Object.fromEntries(kind.List.map((value) => [value, value]))} now={props.value} onPick={props.onText} />;
  // A fader starts at 0, so a setting that goes below it is a number to type.
  if (range && range.from >= 0) return <Amount label={props.name} value={Number(props.value)} least={range.from} most={range.to} by={range.by} onChange={(value) => props.onText(textOf(value))} />;
  if (kind === "Text") return <div class="x-row"><Field kind="text" label={props.name} value={props.value} saves="enter or leave" refuse={(text) => nameFault(text, "text")} onText={props.onText} /></div>;
  return <div class="x-row"><Field kind="number" decimals={"Float" in kind} label={props.name} value={props.value} saves="enter or leave" {...(range && { least: range.from, most: range.to })} onText={props.onText} /></div>;
}

const SPEEDS: Record<string, number> = { "¼": 0.25, "½": 0.5, "1 x": 1, "2 x": 2, "4 x": 4 };
const DIRECTIONS: Record<string, number> = { Forward: 0, Backward: 1 };
const FOLLOWS: Record<string, Layer["follows"]> = { Tempo: "Tempo", Seconds: "Seconds" };
const ORDERS: Record<string, Layer["order"]> = { Loop: "Loop", "Ping-pong": "PingPong", Once: "Once", Random: "Random" };
const ROUNDS = [1, 2, 4, 8, 16, 32];
const TURNS: Record<string, Layer["turn"]> = { "0°": "None", "90°": "Quarter", "180°": "Half", "270°": "ThreeQuarters" };
/** 1 is the left and the right half, 2 is the top and the bottom half. */
const MIRRORS = { Off: 0, "Left and right": 1, "Top and bottom": 2, Both: 3 };
const BLENDS: Record<string, Layer["mirror"]["blend"]> = { Flip: "Flip", Highest: "Max", Average: "Average", Add: "Add" };
const ON_BEAT: Record<string, OnBeat["effect"] | null> = { Off: null, Mirror: "Mirror", Invert: "Invert", Blackout: "Blackout", Whiteout: "Whiteout" };
const PARTS: Record<string, OnBeat["selection"]> = { "Once each bar": "Downbeat", "One after the other": "Walk", Random: "Random" };
const ALONG: Record<string, OnBeat["along"]> = { Rows: "Rows", Columns: "Columns" };
const GIVES: Record<string, Layer["gives"]> = { Colour: "Colour", Intensity: "Brightness" };

/** The settings of the selected layer, and those that its script has itself. */
export function FxSettings() {
  const { fx, layer, nameOf, scripts, set } = useFabric().part(createFx);
  const [slot, setSlot] = createSignal(0);
  const file = createMemo(() => scripts().find((script) => script.file === fileOf(layer())));
  const colours = () => (layer().draws === "Colour" ? 1 : (file()?.colours ?? 0));
  const at = () => Math.min(slot(), Math.max(0, colours() - 1));
  const colour = (to: CueColour) => set({ colours: Array.from({ length: Math.max(colours(), layer().colours.length) }, (_, each) => (each === at() ? to : (layer().colours[each] ?? BLACK))) });
  const valueOf = (setting: Setting) => layer().settings[setting.name] ?? setting.value;
  const settings = createMemo(() => settingsOf(file()?.properties ?? [], valueOf));
  const isMove = () => moveOf(layer()) !== undefined;
  const move = (part: Partial<Move>) => { const now = moveOf(layer()); if (now) set({ draws: { Move: { ...now, ...part } } }); };
  const mirror = () => Number(layer().mirror.horizontal) + 2 * Number(layer().mirror.vertical);
  const beat = (part: Partial<OnBeat>) => { const now = layer().on_beat; if (now) set({ on_beat: { ...now, ...part } }); };
  const many = (count: number) => (count === 0 ? "Off" : layer().follows === "Seconds" ? `${textOf(count)} s` : counted(count, "beat", "beats", textOf(count)));
  /** Another layer or another script has other controls. */
  const key = createMemo(() => `${layer().key} ${fileOf(layer()) ?? ""} ${scripts().length}`);
  const shown = (each: CueColour): CueColour => (layer().invert ? { red: 100 - each.red, green: 100 - each.green, blue: 100 - each.blue } : each);
  return (
    <View name="FX settings" reading={nameOf(layer().draws)}>
      <div class="x-settings">
        <Show keyed when={key()}>
          {(_key) => (<>
            <Show when={file()?.music}><Group name="Audio input"><AudioInput /></Group></Show>
            <Show when={!isMove()}>
              <Group name="Colours">
                <Show when={colours() > 0} fallback={<p>Colours: from the script</p>}>
                  <div class="x-slots">
                    <Index each={layer().colours.slice(0, colours())}>{(each, place) => <button type="button" aria-label={`Colour ${place + 1}`} aria-pressed={at() === place} style={{ background: cssOf(shown(each())) }} onClick={() => setSlot(place)}>{place + 1}</button>}</Index>
                    <Small label="Reset" onPress={() => colour(COLOURS[at()] ?? BLACK)} />
                    <Small label="Reset all" onPress={() => set({ colours: [...COLOURS], invert: false, background: null })} />
                    <Small label="Invert" isOn={layer().invert} onPress={() => set({ invert: !layer().invert })} />
                  </div>
                  <Swatches value={layer().colours[at()] ?? BLACK} onPick={(to) => to && colour(to)} />
                </Show>
                <span class="x-label">Background</span>
                <Swatches none="Off" value={layer().background} onPick={(background) => set({ background })} />
              </Group>
            </Show>
            <Show when={settings().length > 0}>
              <Group name={isShape(fileOf(layer()) ?? "") ? "Shape" : "Script"}>
                <For each={settings().map(({ setting }) => setting.name)}>
                  {(name) => <Show when={settings().find(({ setting }) => setting.name === name)}>{(now) => (
                    <div class="x-own" data-idle={now().needs ? "" : undefined}>
                      <Own setting={now().setting} name={now().name} value={valueOf(now().setting)} onText={(value) => set({ settings: { ...layer().settings, [name]: value } })} />
                      <Show when={now().needs}><small>{now().needs}</small></Show>
                    </div>
                  )}</Show>}
                </For>
                <Show when={Object.keys(layer().settings).length > 0}><Small label="Reset" onPress={() => set({ settings: {} })} /></Show>
              </Group>
            </Show>
            <Show when={file()}>
              <Group name="Intensity">
                <Amount label="Min" value={layer().least} most={100} says={`${layer().least} %`} onChange={(to) => { const least = Math.round(to); set({ least, most: Math.max(least, layer().most) }); }} />
                <Amount label="Max" value={layer().most} most={100} says={`${layer().most} %`} onChange={(to) => { const most = Math.round(to); set({ most, least: Math.min(most, layer().least) }); }} />
              </Group>
            </Show>
            <Show when={moveOf(layer())}>
              {(now) => (
                <Group name="Movement">
                  <FxChoice label="Shape" of={MOVEMENTS} now={now().shape} onPick={(shape) => move({ shape })} />
                  <FxChoice label="Beats for 1 cycle" of={Object.fromEntries(ROUNDS.map((count) => [String(count), count]))} now={layer().round} onPick={(round) => set({ round })} />
                  <Amount label="Width" value={now().width} most={720} says={`${textOf(now().width)}°`} onChange={(width) => move({ width })} />
                  <Amount label="Height" value={now().height} most={720} says={`${textOf(now().height)}°`} onChange={(height) => move({ height })} />
                  <Amount label="Turn" value={now().turn} most={360} says={`${textOf(now().turn)}°`} onChange={(turn) => move({ turn })} />
                  <Amount label="Spread" value={now().spread} most={100} says={`${textOf(now().spread)} %`} onChange={(spread) => move({ spread: Math.round(spread) })} />
                </Group>
              )}
            </Show>
            <Group name="Speed and order">
              <FxChoice label="Speed" of={SPEEDS} now={layer().speed} onPick={(speed) => set({ speed })} />
              <FxChoice label="Direction" of={DIRECTIONS} now={Number(layer().back)} onPick={(back) => set({ back: back === 1 })} />
              <Show when={!isMove()}>
                <FxChoice label="Follows" of={FOLLOWS} now={layer().follows} onPick={(follows) => set({ follows })} />
                <FxChoice label="Order" of={ORDERS} now={layer().order} onPick={(order) => set({ order })} />
                <Show when={layer().order !== "Loop" || layer().back}><FxChoice label="Cycle length" of={Object.fromEntries(ROUNDS.map((count) => [many(count), count]))} now={layer().round} onPick={(round) => set({ round })} /></Show>
                <Amount label="Fade in" value={layer().fade_in} most={4} by={0.05} says={many(layer().fade_in)} onChange={(fade_in) => set({ fade_in })} />
                <Amount label="Hold" value={layer().hold} most={4} by={0.25} says={many(layer().hold)} onChange={(hold) => set({ hold })} />
                <Amount label="Fade out" value={layer().fade_out} most={4} by={0.05} says={many(layer().fade_out)} onChange={(fade_out) => set({ fade_out })} />
              </Show>
            </Group>
            <Show when={!isMove()}>
              <Group name="Position and mirror">
                <FxChoice label="Turn" of={TURNS} now={layer().turn} onPick={(turn) => set({ turn })} />
                <FxChoice label="Mirror" of={MIRRORS} now={mirror()} onPick={(to) => set({ mirror: { ...layer().mirror, horizontal: to % 2 === 1, vertical: to > 1 } })} />
                <Show when={mirror() > 0}><FxChoice label="Blend of the mirror" of={BLENDS} now={layer().mirror.blend} onPick={(blend) => set({ mirror: { ...layer().mirror, blend } })} /></Show>
                <div class="x-row"><Field kind="number" label="Offset X" refuse={(text) => offsetFault(text, "columns")} value={`${layer().x}`} saves="enter or leave" onText={(x) => set({ x: Number(x) })} /></div>
                <div class="x-row"><Field kind="number" label="Offset Y" refuse={(text) => offsetFault(text, "rows")} value={`${layer().y}`} saves="enter or leave" onText={(y) => set({ y: Number(y) })} /></div>
              </Group>
              <Group name="On the beat">
                <FxChoice label="Each beat" of={ON_BEAT} now={layer().on_beat?.effect ?? null} onPick={(effect) => set({ on_beat: effect && { selection: "Downbeat", along: "Columns", ...layer().on_beat, effect } })} />
                <Show when={layer().on_beat}>
                  {(now) => (<>
                    <FxChoice label="Parts" of={PARTS} now={now().selection} onPick={(selection) => beat({ selection })} />
                    <FxChoice label="Split into" of={ALONG} now={now().along} onPick={(along) => beat({ along })} />
                  </>)}
                </Show>
              </Group>
              <Show when={fx().layers[0]?.key !== layer().key}><Group name="Layer"><FxChoice label="Sets" of={GIVES} now={layer().gives} onPick={(gives) => set({ gives })} /></Group></Show>
            </Show>
          </>)}
        </Show>
      </div>
    </View>
  );
}
