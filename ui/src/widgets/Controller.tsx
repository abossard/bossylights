import { createSignal, For, onCleanup, Show } from "solid-js";
import { useInside } from "../fabric/store";
import type { Control } from "../fabric/today-io";
import { View } from "../fabric/View";
import { createCarried, type Taker } from "./carried";

/** The MIDI controller as its profile draws it. A press selects a control, and I/O details then has its function. A control that the operator uses on the controller is also selected. */
export function Controller() {
  const { io, part } = useInside();
  io.listen();
  /** The control under the cue stack that the operator drags from the Library. */
  const [over, setOver] = createSignal<{ control: Control; stack: number }>();
  const { takers } = part(createCarried);
  const taker: Taker = {
    over: (stack, { clientX, clientY }) => {
      const name = document.elementFromPoint(clientX, clientY)?.closest<HTMLElement>("[data-control]")?.dataset.control;
      const control = io.controls().find((each) => each.name === name && each.kind !== "Shift");
      setOver(control && { control, stack });
    },
    end: (isDrop) => {
      const at = over();
      setOver(undefined);
      if (!isDrop || !at) return false;
      const { control: { kind, name }, stack } = at;
      io.chooseControl(name);
      io.learn(name, kind === "Fader" ? { Level: { Stack: { stack } } } : { Stack: { stack } });
      return true;
    },
  };
  takers.add(taker);
  onCleanup(() => takers.delete(taker));
  const rows = () => io.controls().map(({ place }) => place[1]);
  const top = () => Math.min(...rows());
  const mapping = (control: Control) => io.mappings().find((each) => each.control === control.name && each.shift === io.shift());
  const does = (control: Control) => mapping(control)?.does ?? control.first;
  /** The last value of a fader, in percent. */
  const level = (control: Control) => { const last = io.heard.rows().find((row) => row.control === control.name); return last ? (Number(last.value) / 127) * 100 : 0; };
  return (
    <View name="Controller" reading={io.profile() ?? ""}>
      <Show when={io.controls().length > 0} fallback={<p class="w-none w-inset">{io.profile() === undefined ? "No controller is connected. Connect one, and the desk shows it here." : "The desk has no drawing of this controller."}</p>}>
        <div class="w-controller" data-gone={io.isPlugged() ? undefined : ""}>
          <Show when={!io.isPlugged()}><p><b>Not connected</b> The mappings stay, and work again when it comes back.</p></Show>
          <div role="listbox" aria-label="Controls of the controller" style={{ "grid-template-columns": `repeat(${Math.max(...io.controls().map(({ place }) => place[0]))}, minmax(0, 1fr))`, "grid-template-rows": [...new Set(rows())].sort((a, b) => a - b).map((row) => (io.controls().some(({ kind, place }) => kind === "Fader" && place[1] === row) ? "minmax(0, 2.4fr)" : "minmax(0, 1fr)")).join(" ") }}>
            <For each={io.controls()}>
              {(control) => (
                <div role="option" tabindex={-1} aria-label={control.name} title={`${control.name}: ${does(control) ?? "No mapping"}`} aria-selected={io.input()?.id === "controller" && io.control() === control.name} data-control={control.name} data-kind={control.kind} data-over={over()?.control === control ? "" : undefined} data-mapped={mapping(control) ? "" : undefined} data-arrived={io.heard.arrived().has(control.name) ? "" : undefined}
                  style={{ "grid-area": `${control.place[1] - top() + 1} / ${control.place[0]}`, "--own": mapping(control)?.colour, "--at": control.kind === "Fader" ? `${level(control)}%` : undefined }} onFocus={() => io.chooseControl(control.name)} onPointerDown={() => io.chooseControl(control.name)}>
                  <b>{control.kind === "Shift" ? "Shift" : does(control)}</b>
                </div>
              )}
            </For>
          </div>
        </div>
      </Show>
    </View>
  );
}
