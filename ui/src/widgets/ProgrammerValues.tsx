import { createMemo, For, Show, untrack } from "solid-js";
import { useFabric } from "../fabric/store";
import type { Control } from "../fabric/things";
import { createProgrammerRows, type HeldRow } from "../fabric/today-cues";
import { rangeNow, wordsOf } from "../fabric/value-words";
import { View } from "../fabric/View";
import { Button } from "../kit/index";
import "./cues.css";

/** The colour of a wheel in the Programmer. */
const slotOf = (controls: readonly Control[]) => controls.flatMap(({ held, mixed, now, ranges }) => (held && !mixed && now ? (rangeNow(ranges, now)?.colours ?? []) : [])).map((rgb) => `rgb(${rgb.join(" ")})`)[0];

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
    const controls = createMemo(() => { const now = answer(); return now && "Choices" in now ? now.Choices.controls.filter(({ held }) => held) : []; });
    const words = createMemo(() => [...controls().map((control) => wordsOf(control, control.now)), ...row().fx].join(", "));
    const name = () => `${first?.kind === "Group" && refs.length === 1 ? "Group " : ""}${named(refs)}`;
    return (
      <li aria-label={name()}>
        <button type="button" class="c-held" title={`${name()}: ${words()}`} onClick={() => first && select(first.kind, refs.map(({ id }) => id))}>
          <i style={{ background: row().colour ?? slotOf(controls()) }} /><b>{name()}</b><small>{words()}</small>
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
