import { createMemo, createSignal, For, Show } from "solid-js";
import { createEngineDesk } from "../fabric/engine";
import { useFabric } from "../fabric/store";
import { createStage } from "../fabric/today-stage";
import type { Things } from "../fabric/things";
import { View } from "../fabric/View";
import { sameSurface, surfacesOf } from "../stage-text";
import { Button, Empty, Field, HiddenSelected, InPlace } from "../kit/index";
import { nameFault } from "../refusals";
import "./stage.css";
import { counted } from "../counted.ts";

type Fixture = Things["Fixture"];
const plural = (count: number) => counted(count, "fixture");

/** The fixtures of the rig: those that are not on the stage yet, and those that are on the stage. A drag takes the selected ones into the room. */
export function StageFixtures() {
  const { all, change, goTo, groups, hold, light, naming, offer, part, reach, say, select, selected, setNaming } = useFabric();
  const stage = part(createStage);
  const { withNoOutput } = part(createEngineDesk);
  const { lights } = light();
  /** The fixtures of All: a hazer gives no light. */
  const everyLight = createMemo(() => all("Fixture").flatMap(({ id }) => (stage.placeOf(id)?.sort === "Hazer" ? [] : [id])));
  const [text, setText] = createSignal("");
  let list: HTMLDivElement | undefined;
  const found = createMemo(() => { const typed = text().trim().toLowerCase(); return all("Fixture").filter(({ number, name }) => name.toLowerCase().includes(typed) || String(number) === typed); });
  const waiting = createMemo(() => found().filter(({ id }) => !stage.isPlaced(id)));
  /** The fixtures on each truss, on the floor and on each wall, from the left to the right. */
  const places = createMemo(() => {
    const placed = found().flatMap((of) => (stage.isPlaced(of.id) ? [{ of, place: stage.placeOf(of.id)! }] : []));
    return [...surfacesOf(stage.room()), [null, "Above the floor"] as const].flatMap(([surface, name]) => {
      const on = placed.filter(({ place }) => sameSurface(place.on, surface)).sort((one, other) => one.place.at[0] - other.place.at[0]);
      return on.length > 0 ? [{ name, fixtures: on.map(({ of }) => of) }] : [];
    });
  });
  const row = () => [...waiting(), ...places().flatMap(({ fixtures }) => fixtures)].map(({ id }) => ({ kind: "Fixture" as const, id }));
  offer({ kind: "Fixture", element: () => list, row });
  const selectFound = (event: KeyboardEvent) => { event.stopPropagation(); select("Fixture", row().map(({ id }) => id)); (event.target as HTMLElement).blur(); };
  const chosen = createMemo(() => new Set(selected("Fixture").map(({ id }) => id)));
  /** The mean colour of the heads of each fixture, and of these the highest red, green and blue. */
  const colourOf = (...ids: readonly number[]) => {
    const fixtures = ids.flatMap((id) => { const pixels = lights().get(id)?.pixels; return pixels && pixels.length > 0 ? [pixels] : []; });
    if (fixtures.length === 0) return "transparent";
    const highest = [0, 1, 2].map((part) => Math.max(...fixtures.map((pixels) => { let sum = 0; for (let at = part; at < pixels.length; at += 4) sum += pixels[at]!; return Math.round((sum * 4) / pixels.length); })));
    return `rgb(${highest.join(" ")})`;
  };
  const isNaming = (id: number) => { const open = naming(); return open?.kind === "Group" && open.id === id; };
  const Light = (props: { of: readonly number[] }) => <i class="w-group-light" aria-hidden="true" style={{ background: colourOf(...props.of) }} />;
  const Row = (props: { of: Fixture }) => {
    const { id } = props.of;
    const ref = { kind: "Fixture" as const, id };
    return (
      <div class="w-placed" role="option" aria-label={props.of.name} aria-selected={chosen().has(id)} tabindex={-1} title={props.of.name} data-fixture={id} data-new={stage.isPlaced(id) ? undefined : ""}
        onPointerDown={(event) => hold(ref, event, { row: row(), grabbed: 0 })} onFocus={() => reach(ref)}>
        <i style={{ background: colourOf(id) }} /><b>{props.of.name}</b><small data-warn={withNoOutput().has(id) ? "" : undefined}>{withNoOutput().has(id) ? "no output" : `No. ${props.of.number}`}</small>
      </div>
    );
  };
  return (
    <View name="Stage fixtures" reading={all("Fixture").length > 0 ? String(all("Fixture").length) : ""}>
      <div class="w-places">
        <div data-goal="search" onKeyDown={(event) => { if (event.key === "Enter" && text().trim() !== "") selectFound(event); }}><Field kind="search" label="Search the stage fixtures" placeholder="Name or number  ⌘K" value={text()} onText={setText} /></div>
        <HiddenSelected search={text()} selected={selected("Fixture").map(({ id }) => id)} shows={(id) => found().some((each) => each.id === id)} onClear={() => setText("")} />
        <section>
          <header><h4>Groups</h4></header>
          <div class="w-places-list">
            <Button label="All" says="All" before={<Light of={everyLight()} />} sub={plural(everyLight().length) + (everyLight().length < all("Fixture").length ? ", without hazers" : "")} off={everyLight().length === 0 ? { by: "" } : undefined} onPress={() => select("Fixture", everyLight())} />
            <For each={all("Group")}>{(group) => <Show when={isNaming(group.id)} fallback={<Button label={group.name} says={group.name} before={<Light of={group.fixtures} />} sub={group.fixtures.length === 0 ? "no fixtures yet" : plural(group.fixtures.length)} ellipsis onPress={() => (group.fixtures.length === 0 ? select("Group", [group.id]) : select("Fixture", group.fixtures))} />}>
              <InPlace label="Name of the group" value={group.name} open refuse={nameFault} onText={async (name) => (await change([{ Set: { of: { kind: "Group", id: group.id }, to: { name } } }])).why} onDone={() => { if (isNaming(group.id)) setNaming(undefined); }} />
            </Show>}</For>
            <Button label="New group" says="New group" before={<i aria-hidden="true">+</i>} onPress={groups.make} />
          </div>
        </section>
        <div role="listbox" aria-label="Fixtures" aria-multiselectable="true" ref={(element) => { list = element; }}>
          <Show when={waiting().length > 0}>
            <section>
              <header><h4>Not on the stage yet</h4><b>{waiting().length}</b><Button label="Add all" says="Add all to the stage" onPress={() => void stage.add(waiting().map(({ id }) => id)).then(say)} /></header>
              <div class="w-places-list"><For each={waiting()}>{(of) => <Row of={of} />}</For></div>
            </section>
          </Show>
          <For each={places().map(({ name }) => name)}>{(name) => {
            const fixtures = () => places().find((each) => each.name === name)?.fixtures ?? [];
            return (
              <section aria-label={name}>
                <header><h4>{name}</h4><b>{fixtures().length}</b><Show when={fixtures().length > 1}><Button label="Select" onPress={() => select("Fixture", fixtures().map(({ id }) => id))} /></Show></header>
                <div class="w-places-list"><For each={fixtures()}>{(of) => <Row of={of} />}</For></div>
              </section>
            );
          }}</For>
        </div>
        <Show when={found().length === 0}><Show when={text().trim() === ""} fallback={<p>No results: {text().trim()}</p>}><Empty words="Fixtures: none"><Button label="Open Patch" onPress={() => goTo("library")} /></Empty></Show></Show>
      </div>
    </View>
  );
}
