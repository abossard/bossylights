import { createSignal, For, onCleanup, Show } from "solid-js";
import { useInside } from "../fabric/store";
import { slides, type Control } from "../fabric/today-io";
import { named, Picker } from "../kit/index";
import { View } from "../fabric/View";
import { actionOf, masterName } from "../mapping";
import { createCarried, type Dropped, type Taker } from "./carried";
import { StackPicture } from "./StackPicture";

/** The MIDI controller as its profile draws it. A press selects a control, and I/O details then has its function. A control that the operator uses on the controller is also selected. */
export function Controller() {
  const { io, live, part } = useInside();
  /** The control under the thing that the operator drags from the Library. */
  const [over, setOver] = createSignal<Control>();
  const { carried, takers } = part(createCarried);
  const giveTo = (control: Control) => (what: Dropped) => {
    io.chooseControl(control.name);
    io.give(control, "stack" in what ? (slides(control) ? { Level: { Stack: { stack: what.stack } } } : { Stack: { stack: what.stack } }) : "action" in what ? what.action : actionOf(what.control));
  };
  const isFree = (control: Control) => control.kind !== "Shift" && does(control) === undefined;
  const taker: Taker = {
    places: ["a control of the controller"],
    over: ({ clientX, clientY }) => {
      const name = document.elementFromPoint(clientX, clientY)?.closest<HTMLElement>("[data-control]")?.dataset.control;
      setOver(io.controls().find((each) => each.name === name && each.kind !== "Shift"));
    },
    end: () => {
      const control = over();
      setOver(undefined);
      return control && giveTo(control);
    },
    place: (orNext) => {
      const picked = io.input()?.id === "controller" ? io.controls().find(({ name }) => name === io.control()) : undefined;
      const free = picked && isFree(picked) ? picked : orNext ? io.controls().find(isFree) : undefined;
      return free && giveTo(free);
    },
    controls: true,
    isOpen: () => true,
  };
  takers.add(taker);
  onCleanup(() => takers.delete(taker));
  const drawn = () => io.controls().every(({ place }) => place !== undefined);
  const rows = () => io.controls().flatMap(({ place }) => place?.[1] ?? []);
  const top = () => Math.min(...rows());
  const mapping = (control: Control) => io.mappings().find((each) => each.control === control.name && each.shift === shift());
  /** The operator holds Shift on the controller, or looks at the functions with Shift. */
  const shift = () => io.shift() || io.isShifted();
  const does = (control: Control) => io.doesOf(control, shift());
  /** A pad with a colour of the Programmer shows only the colour. */
  const isColour = (control: Control) => { const now = io.functionOf(control, shift()); return typeof now === "object" && "Colour" in now; };
  /** The last value of a fader, in percent. The Grand Master shows its value of now, because the mouse moves it too. */
  const level = (control: Control) => { if (does(control) === "Grand Master") return live().master; const last = io.heard.rows().find((row) => row.control === control.name); return last ? (Number(last.value) / 127) * 100 : 0; };
  const isFader = (control: Control) => slides(control) || (control.kind === "Any" && does(control) !== undefined && level(control) > 0);
  /** The name of a fader is small, so the part that is the same for each group master is an element of its own: a small fader leaves it out. */
  const faderName = (text: string) => {
    const [first, ...group] = text.split(masterName(""));
    return <span>{first}<Show when={group.length > 0}><i>{masterName("")}</i>{group.join("")}</Show></span>;
  };
  const Cell = (props: { of: Control; area?: string }) => {
    const control = props.of;
    const led = () => io.led(control.name);
    /** A pad with a colour shows only the colour, as the LED does. The others show the light of their cue stack. */
    const isPlain = () => new Set(led()?.colour).size <= 1;
    const text = () => (control.kind === "Shift" ? "Shift" : drawn() ? (isColour(control) ? "" : (does(control) ?? "")) : `${control.name}${does(control) ? `: ${does(control)}` : ""}`);
    return (
      <div role="option" tabindex={-1} aria-label={control.name} title={`${control.name}: ${does(control) ?? "No mapping"}`} aria-selected={io.input()?.id === "controller" && io.control() === control.name} data-control={control.name} data-kind={slides(control) ? "Fader" : control.kind === "Any" ? "Pad" : control.kind} data-over={over()?.name === control.name ? "" : undefined} data-mapped={mapping(control) ? "" : undefined} data-arrived={io.heard.arrived().has(control.name) ? "" : undefined} data-lit={led() ? "" : undefined} data-blinks={led()?.blinks ? "" : undefined}
        style={{ "grid-area": props.area, "--led": led() && `rgb(${led()!.colour.join(" ")})`, "--own": mapping(control)?.colour, "--at": isFader(control) ? `${level(control)}%` : undefined }} onFocus={() => io.chooseControl(control.name)} onPointerDown={() => io.chooseControl(control.name)}>
        <Show when={!isFader(control) && isPlain() && io.stackOf(control, shift())}>{(stack) => <StackPicture stack={stack()} />}</Show>
        <b>{slides(control) ? faderName(text()) : text()}</b>
      </div>
    );
  };
  const columns = () => Math.max(...io.controls().map(({ place }) => place?.[0] ?? 0));
  const lines = () => [...new Set(rows())].sort((a, b) => a - b).map((row) => (io.controls().some(({ kind, place }) => kind === "Fader" && place?.[1] === row) ? "minmax(0, 2.4fr)" : "minmax(0, 1fr)")).join(" ");
  /** The controls with no drawing, by their kind. */
  const KINDS = [["Pad", "Pads"], ["Key", "Buttons"], ["Fader", "Faders"], ["Knob", "Knobs"], ["Any", "Buttons and faders"]] as const;
  const groups = () => KINDS.map(([kind, name]) => ({ name, list: io.controls().filter((control) => control.kind === kind) })).filter(({ list }) => list.length > 0);
  const all = () => io.inputs().flatMap(({ controller, name }) => (controller === undefined ? [] : [{ controller, name }]));
  const none = () => (io.controller() ? "Press a pad or move a fader" : `No MIDI controller · ${io.foundControllers().length > 0 ? "Add one in Inputs" : "Plug one in"}`);
  /** The control under a drag or the selected one, with what it does, else the name of the only controller. */
  const reading = () => {
    // While he drags a thing over a control: what that control gets.
    const [target, thing] = [over(), carried()];
    if (target && thing) return `${target.name}: ${thing.name}`;
    const picked = io.input()?.id === "controller" ? io.controls().find(({ name }) => name === io.control()) : undefined;
    return picked ? `${picked.name}: ${does(picked) ?? "No mapping"}` : all().length === 1 ? all()[0]!.name : "";
  };
  return (
    <View name="Controller" reading={reading()}
      tools={<Show when={all().length > 1}><Picker kind="list" label="MIDI controller in the drawing" options={named(all().map(({ name }) => name))} picked={io.controller()?.name ?? ""} onPick={(name) => { const found = all().find((each) => each.name === name); if (found) io.chooseController(found.controller); }} /></Show>}>
      <Show when={io.controls().length > 0} fallback={<p class="w-none w-inset">{none()}</p>}>
        <div class="w-controller" data-gone={io.isPlugged() ? undefined : ""}>
          <Show when={!io.isPlugged()}><p><b>Not connected</b></p></Show>
          <Show when={drawn()} fallback={
            <div class="w-by-kind" role="listbox" aria-label="Controls of the MIDI controller">
              <For each={groups()}>{({ name, list }) => <div role="group" aria-label={name}><h4>{name}</h4><div><For each={list}>{(control) => <Cell of={control} />}</For></div></div>}</For>
            </div>
          }>
            <div role="listbox" aria-label="Controls of the MIDI controller" style={{ "grid-template-columns": `repeat(${columns()}, minmax(0, 1fr))`, "grid-template-rows": lines() }}>
              <For each={io.controls()}>{(control) => <Cell of={control} area={control.place && `${control.place[1] - top() + 1} / ${control.place[0]}`} />}</For>
            </div>
          </Show>
        </div>
      </Show>
    </View>
  );
}
