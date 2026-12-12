import { For } from "solid-js";
import { Item } from "../../../ui/src/kit/index.ts";
import { garageRig } from "../data/garage.js";

const address = (f) => `U${f.universe} / ${String(f.address).padStart(3, "0")}`;
const lines = garageRig.fixtures.filter((f) => f.kind === "pixels");

// The patch as the operator thinks of it: each fixture, and the four pixel lines as one LED Matrix.
const ENTRIES = [
  ...garageRig.fixtures
    .filter((f) => f.kind !== "pixels")
    .map((f) => ({ id: f.id, title: f.name, sub: `${address(f)} · ${f.model}`, parts: [f] })),
  {
    id: lines[0].id,
    title: "LED Matrix",
    sub: `U${lines[0].universe}–U${lines.at(-1).universe} · ${lines.length} lines × ${lines[0].pixels} RGBW pixels`,
    parts: lines,
  },
];

function lit(fixture, universes) {
  const bytes = universes?.get(fixture.universe);
  return Boolean(bytes?.subarray(fixture.address - 1, fixture.address - 1 + fixture.channels.length).some(Boolean));
}

// A lamp per entry: on while any of its bytes is above 0.
export function PatchList(props) {
  const on = (entry) => entry.parts.some((f) => lit(f, props.universes));
  return (
    <section class="patch" aria-label="Patch">
      <For each={ENTRIES}>
        {(entry) => (
          <Item
            kind="row"
            title={entry.title}
            sub={entry.sub}
            lead={{ kind: "lamp", label: on(entry) ? "On" : "Off", colour: on(entry) ? "paper" : "mute", fill: on(entry) ? "solid" : "outline" }}
            standing={entry.parts.some((f) => f.id === props.selected) ? "picked" : "plain"}
            onPress={() => props.onSelect(entry.id)}
          />
        )}
      </For>
    </section>
  );
}
