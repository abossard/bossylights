import { createMemo, createSignal, For, Show } from "solid-js";
import { useFabric } from "../fabric/store";
import { createStage } from "../fabric/today-stage";
import type { Things } from "../fabric/things";
import { View } from "../fabric/View";
import { Button, Field } from "../kit/index";
import "./stage.css";

type Fixture = Things["Fixture"];

/** The fixtures of the rig: those that have no place in the room yet, and those that are on the stage. A drag takes the selected ones into the room. */
export function StageFixtures() {
  const { all, hold, light, offer, part, reach, say, select, selected } = useFabric();
  const stage = part(createStage);
  const { lights } = light();
  const [text, setText] = createSignal("");
  let list: HTMLDivElement | undefined;
  const found = createMemo(() => { const typed = text().trim().toLowerCase(); return all("Fixture").filter(({ id, name }) => name.toLowerCase().includes(typed) || String(id) === typed); });
  const waiting = createMemo(() => found().filter(({ id }) => !stage.isPlaced(id)));
  const placed = createMemo(() => found().filter(({ id }) => stage.isPlaced(id)));
  const row = () => [...waiting(), ...placed()].map(({ id }) => ({ kind: "Fixture" as const, id }));
  offer({ kind: "Fixture", element: () => list, row });
  const chosen = createMemo(() => new Set(selected("Fixture").map(({ id }) => id)));
  /** The mean colour of its heads. */
  const colourOf = (id: number) => {
    const { pixels } = lights().get(id) ?? {};
    if (!pixels) return "transparent";
    const mean = [0, 1, 2].map((part) => { let sum = 0; for (let at = part; at < pixels.length; at += 4) sum += pixels[at]!; return Math.round((sum * 4) / pixels.length); });
    return `rgb(${mean.join(" ")})`;
  };
  const Row = (props: { of: Fixture }) => {
    const { id } = props.of;
    const ref = { kind: "Fixture" as const, id };
    return (
      <div class="w-placed" role="option" aria-label={props.of.name} aria-selected={chosen().has(id)} tabindex={-1} title={props.of.name} data-fixture={id} data-new={stage.isPlaced(id) ? undefined : ""}
        onPointerDown={(event) => hold(ref, event, { row: row(), grabbed: 0 })} onFocus={() => reach(ref)}>
        <i style={{ background: colourOf(id) }} /><b>{props.of.name}</b><small>No. {id}</small>
      </div>
    );
  };
  return (
    <View name="Stage fixtures" reading={all("Fixture").length > 0 ? String(all("Fixture").length) : ""}>
      <div class="w-places">
        <div data-goal="search"><Field kind="search" label="Search the stage fixtures" placeholder="Name or number  ⌘K" value={text()} onText={setText} /></div>
        <Show when={all("Group").length > 0}>
          <section>
            <header><h4>Groups</h4></header>
            <div class="w-places-list"><For each={all("Group")}>{(group) => <Button label={group.name} sub={group.fixtures.length === 0 ? "no fixtures" : group.fixtures.length === 1 ? "1 fixture" : `${group.fixtures.length} fixtures`} off={group.fixtures.length === 0 ? { by: "" } : undefined} ellipsis onPress={() => select("Fixture", group.fixtures)} />}</For></div>
          </section>
        </Show>
        <div role="listbox" aria-label="Fixtures" aria-multiselectable="true" ref={(element) => { list = element; }}>
          <Show when={waiting().length > 0}>
            <section>
              <header><h4>No place yet</h4><b>{waiting().length}</b><Button label="Place all" onPress={() => void stage.add(waiting().map(({ id }) => id)).then(say)} /></header>
              <div class="w-places-list"><For each={waiting()}>{(of) => <Row of={of} />}</For></div>
            </section>
          </Show>
          <Show when={placed().length > 0}>
            <section>
              <header><h4>On the stage</h4><b>{placed().length}</b><Show when={placed().length > 1}><Button label="Select" onPress={() => select("Fixture", placed().map(({ id }) => id))} /></Show></header>
              <div class="w-places-list"><For each={placed()}>{(of) => <Row of={of} />}</For></div>
            </section>
          </Show>
        </div>
        <Show when={found().length === 0}><p>{text().trim() === "" ? "There are no fixtures yet. Add them in the layout Patch." : `No fixture has “${text().trim()}”.`}</p></Show>
      </div>
    </View>
  );
}
