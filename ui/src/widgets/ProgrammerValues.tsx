import { createMemo, For, Show, untrack } from "solid-js";
import { useFabric } from "../fabric/store";
import type { Control, What } from "../fabric/things";
import { createProgrammerRows, type HeldRow } from "../fabric/today-cues";
import { View } from "../fabric/View";
import { Button } from "../kit/index";
import "./cues.css";

/** The value of a control in words. A colour shows as its picture. */
const wordsOf = ({ name, unit, mixed, ranges }: Control, now: What | null) => {
  if (mixed) return `${name} mixed`;
  if (!now || "Colour" in now) return name;
  if ("Amount" in now) return `${name} ${Math.round(now.Amount.at)}${unit ?? ""}`;
  if ("Position" in now) return `Pan ${Math.round(now.Position.Angles.pan)}°, tilt ${Math.round(now.Position.Angles.tilt)}°`;
  if ("Raw" in now) return `${name} ${now.Raw.value}`;
  const { is } = now.Choice;
  return `${name}: ${ranges.find(({ what }) => "Choice" in what && JSON.stringify(what.Choice.is) === JSON.stringify(is))?.name ?? "set"}`;
};

/** What the programmer has a value for: 1 row for all fixtures with the same values. A press selects them, and Release takes their values out. */
export function ProgrammerValues() {
  const { named, part, select, watch } = useFabric();
  const { rows, release } = part(createProgrammerRows);
  const keys = createMemo(() => rows().map(({ key }) => key), [], { equals: (was, now) => was.join() === now.join() });
  const rowOf = (key: string) => rows().find((row) => row.key === key);
  const Row = (props: { of: string }) => {
    const row = createMemo<HeldRow>((was) => rowOf(props.of) ?? was, untrack(() => rowOf(props.of)!));
    const { refs } = untrack(row);
    const [first] = refs;
    const answer = watch(() => ({ choices: refs }));
    const words = createMemo(() => { const now = answer(); return now && "Choices" in now ? now.Choices.controls.filter(({ held }) => held).map((control) => wordsOf(control, control.now)).join(", ") : ""; });
    const name = () => `${first?.kind === "Group" ? "Group " : ""}${named(refs)}`;
    return (
      <li aria-label={name()}>
        <button type="button" class="c-held" title={`${name()}: ${words()}`} onClick={() => first && select(first.kind, refs.map(({ id }) => id))}>
          <i style={{ background: row().colour }} /><b>{name()}</b><small>{words()}</small>
        </button>
        <Button local label="Release" says={`Release ${name()}`} onPress={() => void release(row())} />
      </li>
    );
  };
  return (
    <View name="Programmer values" reading={rows().length > 0 ? String(rows().length) : ""}>
      <Show when={rows().length > 0} fallback={<p class="c-none">You have not set any values. Select a fixture and set a value. Then record or release it here.</p>}>
        <ul class="c-values" aria-label="Values"><For each={keys()}>{(key) => <Row of={key} />}</For></ul>
      </Show>
    </View>
  );
}
