import { createEffect, createMemo, For, onCleanup, onMount, Show, type JSX } from "solid-js";
import { Entry } from "../fabric/Entry";
import { Press } from "../fabric/Press";
import { useFabric } from "../fabric/store";
import { ALL, type Ref } from "../fabric/things";
import { createLit } from "../fabric/lit";
import { beside, idsIn } from "../fabric/selection";
import { View } from "../fabric/View";
import { Button, calm, InPlace, Name } from "../kit/index";
import { nameFault } from "../refusals";
import { counted } from "../counted.ts";

type CardRef = Ref<"Fixture" | "Group">;
const ODD_OFF = "Select 2 or more fixtures";

/** The groups and the fixtures as cards with the light that they give. A press selects one, Shift and Command select more. */
export function Selection() {
  const { all, change, fixturesOf, get, groups, hold, isHeld, light, naming, offer, part, reach, say, select, selected, setNaming, target } = useFabric();
  const { lights } = light();
  let groupList: HTMLDivElement | undefined;
  let fixtureList: HTMLDivElement | undefined;
  const fixtureRow = () => all("Fixture").map(({ id }) => ({ kind: "Fixture" as const, id }));
  const groupRow = () => [ALL, ...all("Group").map(({ id }) => ({ kind: "Group" as const, id }))];
  offer({ kind: "Fixture", element: () => fixtureList, row: fixtureRow });
  target({
    place: groups.place,
    element: () => groupList,
    spotAt: (x, y) => { const id = Number(document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-id]")?.dataset.id ?? ALL.id); return id === ALL.id ? undefined : id; },
  });

  const ids = () => selected("Fixture").map(({ id }) => id);
  const everyId = () => all("Fixture").map(({ id }) => id);
  const pick = (list: readonly number[]) => select("Fixture", list);
  const step = (by: 1 | -1) => { const id = beside(ids(), everyId(), by); if (id !== undefined) { part(createLit).moveHighlight(id); pick([id]); } };
  /** A wrong text changes no selection, and it stays in the field until Escape or the next selection. */
  const pickNumbers = (text: string) => {
    const found = idsIn(text, all("Fixture"));
    if ("why" in found) { say(found.why); return found.why; }
    pick(found.ids);
    return true;
  };

  let cards: HTMLDivElement | undefined;
  /** In a low widget the fixtures go on in the line of the groups when they do not fit into a line of their own. */
  const fit = () => {
    if (!cards) return;
    delete cards.dataset.joined;
    if (cards.scrollHeight > cards.parentElement!.clientHeight) cards.dataset.joined = "";
  };
  onMount(() => {
    const resized = new ResizeObserver(fit);
    resized.observe(cards!.parentElement!);
    onCleanup(() => resized.disconnect());
    createEffect(() => { for (const { name } of [...all("Group"), ...all("Fixture")]) void name; queueMicrotask(fit); });
  });

  const reading = () => {
    const [groupCount, fixtureCount] = [selected("Group").length, ids().length];
    return [groupCount > 0 && counted(groupCount, "group"), fixtureCount > 0 && `${fixtureCount} of ${counted(all("Fixture").length, "fixture")}`].filter(Boolean).join(", ");
  };

  /** The highest red, green and blue of all heads of a fixture. */
  const colourOf = (id: number | undefined) => {
    const rgb = id === undefined ? [] : (lights().get(id)?.stage.rgb ?? []);
    const highest = [0, 0, 0];
    rgb.forEach((value, at) => { highest[at % 3] = Math.max(highest[at % 3]!, value); });
    return `rgb(${highest.join(" ")})`;
  };
  const Card = (props: { of: CardRef; name: string; sub: string; light: number | undefined; empty?: boolean; off?: boolean; waits?: boolean; children: JSX.Element }) => {
    const { of } = props;
    const isSelected = createMemo(() => selected(of.kind).some(({ id }) => id === of.id));
    const colour = createMemo(() => colourOf(props.light));
    const sub = calm(createMemo(() => props.sub));
    return (
      <div role="option" class="w-pick-card" aria-label={props.name} aria-selected={isSelected()} aria-disabled={props.off ? "true" : undefined} tabindex={-1} data-id={of.id} data-empty={props.empty ? "" : undefined} data-waits={props.waits ? "" : undefined} onFocus={() => reach(of)} onKeyDown={(event) => { if (event.key === "Enter" && event.target === event.currentTarget && props.waits) groups.into(of.id); }} onPointerDown={(event) => { if (!props.off) hold(of, event, { row: of.kind === "Group" ? groupRow() : fixtureRow() }); }}>
        <Show when={isHeld(of)}><i class="k-held" data-testid="held" /></Show>
        <i class="w-pick-light" style={{ background: colour() }} />
        <b>{props.children}</b>
        <small>{sub()}</small>
      </div>
    );
  };
  /** All has no hazer. */
  const inAll = () => {
    const [lit, haze] = [fixturesOf(ALL.id).length, all("Fixture").filter(({ form }) => form === "Hazer")];
    return haze.length === 0 ? counted(lit, "fixture") : `${counted(lit, "fixture")}, without ${haze.length === 1 ? haze[0]!.name : "hazers"}`;
  };
  const waiting = () => (groups.storing() ? ids().length : 0);
  const GroupCard = (props: { id: number }) => {
    const of = { kind: "Group" as const, id: props.id };
    const group = () => get(of);
    const isNaming = () => { const open = naming(); return open?.kind === "Group" && open.id === of.id; };
    const members = () => fixturesOf(of.id);
    const rename = async (name: string) => (await change([{ Set: { of, to: { name } } }])).why;
    return (
      <Card of={of} name={group()?.name ?? ""} light={members()[0]} empty={members().length === 0} waits={waiting() > 0} sub={waiting() > 0 ? `Add ${waiting()} here` : members().length === 0 ? "No fixtures" : counted(members().length, "fixture")}>
        <InPlace label="Name of the group" value={group()?.name ?? ""} open={isNaming()} refuse={nameFault} onText={rename} onDone={() => { if (isNaming()) setNaming(undefined); }} />
      </Card>
    );
  };

  return (
    <View name="Selection" reading={reading()} tools={
      <Show when={all("Fixture").length > 0}>
        <div class="w-pick-numbers" data-goal="search"><Entry label="Select fixtures by their numbers" placeholder="Numbers: 1 to 4, 9" onText={pickNumbers} /></div>
        <Button local label="Previous" onPress={() => step(-1)} />
        <Button local label="Next" onPress={() => step(1)} />
        <span class="w-pick-more">
          <Press label="Odd" title="Keeps: 1st, 3rd, 5th …" off={ids().length < 2 ? ODD_OFF : undefined} onPress={() => (ids().length < 2 ? say(ODD_OFF) : pick(ids().filter((_, at) => at % 2 === 0)))} />
          <Button local label="Invert" onPress={() => pick(everyId().filter((id) => !ids().includes(id)))} />
        </span>
      </Show>
    }>
      <div class="w-selection" ref={(element) => { cards = element; }}>
        <h4>Groups</h4>
        <div class="w-pick-cards">
          <div role="listbox" aria-label="Groups" aria-multiselectable="true" ref={(element) => { groupList = element; }}>
            <Card of={ALL} name="All" light={everyId()[0]} off={waiting() > 0} sub={inAll()}>All</Card>
            <For each={all("Group").map(({ id }) => id)}>{(id) => <GroupCard id={id} />}</For>
          </div>
          <span class="w-pick-new" data-waits={waiting() > 0 ? "" : undefined}><Button local label="New group" says="New group" before={<i aria-hidden="true">+</i>} onPress={groups.make} /></span>
        </div>
        <Show when={all("Fixture").length > 0}>
          <h4>Fixtures</h4>
          <div class="w-pick-cards">
            <div role="listbox" aria-label="Fixtures" aria-multiselectable="true" ref={(element) => { fixtureList = element; }}>
              <For each={all("Fixture")}>
                {(fixture) => <Card of={{ kind: "Fixture", id: fixture.id }} name={fixture.name} light={fixture.id} sub={`No. ${fixture.number} · ${lights().get(fixture.id)?.percent ?? 0}%`}><Name of={fixture.name} /></Card>}
              </For>
            </div>
          </div>
        </Show>
      </div>
    </View>
  );
}
