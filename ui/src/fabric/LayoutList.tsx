import { createMemo, createSignal, For, Show } from "solid-js";
import { Button, Field } from "../kit/index";
import { nameFault } from "../refusals";
import type { LayoutRow } from "./layouts";
import { useInside } from "./store";

/** Makes, renames, copies, removes and resets a layout. It stands over the button +. */
export function LayoutList() {
  const { edit, failed, layouts } = useInside();
  const { list, now } = layouts;
  const [typed, setTyped] = createSignal("");
  const at = createMemo<number>((was) => { const mode = edit.mode(); return mode.is === "menu" ? mode.at : was; }, 0);
  const isUsed = (name: string) => (list().some((each) => each.name === name) ? `There is already a screen ${name}` : nameFault(name));
  const reset = (row: LayoutRow) => {
    edit.close();
    layouts.reset(row).catch(failed);
  };
  // A row stays while its layout stays, so another change does not take the text out of its field.
  const keys = createMemo(() => list().map(({ key }) => key), [], { equals: (was, next) => was.join() === next.join() });
  const Row = (props: { of: LayoutRow; reset: string }) => (
    <div role="group" aria-label={props.of.name}>
      <Show when={props.of.role ? undefined : props.of.screen} fallback={<><b>{props.of.name}</b><Button label={props.reset} onPress={() => reset(props.of)} /></>}>
        {(screen) => (
          <>
            <Field kind="text" saves="enter or leave" label="Name of the screen" value={props.of.name} refuse={isUsed} onText={(name) => { layouts.rename(screen(), name).catch(failed); }} />
            <Button colour="danger" label="Remove" onPress={() => { layouts.remove(screen()).catch(failed); }} />
          </>
        )}
      </Show>
    </div>
  );
  return (
    <div class="f-over f-list" role="dialog" aria-label="Screens" style={{ "--at": at() }}>
      <h3>Screens</h3>
      <For each={keys()}>
        {(key) => {
          const row = createMemo<LayoutRow | undefined>((was) => list().find((each) => each.key === key) ?? was);
          return <Row of={row()!} reset="Reset screen" />;
        }}
      </For>
      <Row of={layouts.dock()} reset="Reset the dock" />
      <form onSubmit={(event) => { event.preventDefault(); edit.make(typed(), false); }}>
        <Field kind="text" saves="each letter" clears label="Name of the new screen" placeholder={layouts.nameFor("")} value={typed()} fault={nameFault(typed())} onText={setTyped} />
        <Button filled ellipsis label={`Copy ${now().name}`} onPress={() => edit.make(typed(), false)} />
        <Button label="Empty screen" onPress={() => edit.make(typed(), true)} />
      </form>
    </div>
  );
}
