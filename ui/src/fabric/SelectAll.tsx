import { For, Show } from "solid-js";
import { Button, named, Picker, type PickerKind } from "../kit/index";
import { useFabric } from "./store";
import { ALL } from "./things";

/** While nothing is selected, a widget for values has this in its heading. So it also works alone in a layout. */
export function SelectAll() {
  const { select, targets } = useFabric();
  return <Show when={targets().length === 0}><Button local label="Select All" onPress={() => select("Group", [ALL.id])} /></Show>;
}

/** A choice with a button for each option, and with a list where the widget has no room for the buttons. The styles of `name` show 1 of them. */
export function ButtonsOrList(props: { name: string; kind: PickerKind; label: string; of: readonly string[]; picked: string; onPick: (name: string) => void }) {
  return <For each={[props.kind, "list"] as const}>{(kind) => <span class={`${props.name}-${kind === "list" ? "list" : "buttons"}`}><Picker kind={kind} label={props.label} options={named(props.of)} picked={props.picked} onPick={props.onPick} /></span>}</For>;
}

/** The choice of the attribute in the heading of a widget, and Select All. Beside Select All, a narrow heading has no room for a button for each attribute, so it has a list. */
export function Attributes(props: { label: string; of: readonly string[]; picked: string; onPick: (name: string) => void }) {
  return (
    <>
      <ButtonsOrList name="f-attributes" kind="segments" {...props} />
      <SelectAll />
    </>
  );
}
