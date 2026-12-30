import { For, Show } from "solid-js";
import { useFabric } from "../fabric/store";
import { createWaiting, fixtureOf, type Entry } from "../fabric/waiting";
import { View } from "../fabric/View";
import { Decide } from "./Decide";
import { WasNow } from "./WasNow";

/** The changes that can break the show, or that the real rig must follow. Each one stays in this list until he accepts or rejects it. All other changes need only Undo. */
export function Changes() {
  const { part, select, get } = useFabric();
  const { list, entries } = part(createWaiting);
  /** A press selects the fixtures. What he removed is not there to select. */
  const fixtures = (entry: Entry) => entry.all.flatMap((change) => { const id = fixtureOf(change); return id !== undefined && get({ kind: "Fixture", id }) ? [id] : []; });
  return (
    <View name="Changes" reading={entries().length > 0 ? `${entries().length} to review` : ""} tools={<Show when={entries().length > 1}><Decide of={list()} name="all changes" /></Show>}>
      <Show when={entries().length > 0} fallback={<p class="w-none">No changes to review. This list shows only changes that can break the show, for example a new address of a fixture or a removed group that a cue uses. Undo works for all changes.</p>}>
        <ul class="w-changes" aria-label="Changes to review">
          <For each={entries()}>
            {(entry) => (
              <li aria-label={`${entry.title} ${entry.name}`}>
                <button type="button" class="w-change-name" disabled={fixtures(entry).length === 0} onClick={() => select("Fixture", fixtures(entry))}>
                  <small>{entry.title}</small><b>{entry.name}</b><Show when={entry.used !== ""}><small>{entry.used}</small></Show>
                </button>
                <Decide of={entry.all} name={entry.name} />
                <Show when={entry.rows.length > 0}><WasNow rows={entry.rows} /></Show>
                <Show when={entry.lost !== ""}><p>{entry.lost}. The fixture has no channel for this now.</p></Show>
              </li>
            )}
          </For>
        </ul>
      </Show>
    </View>
  );
}
