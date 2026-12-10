import { createSignal, For, Show } from "solid-js";
import type { Engine } from "./engine";
import type { Match } from "./engine-api";
import { commandError } from "./PlaybackControls";
import { Button, Field, offWith, Picker } from "./kit/index";
import { ENGINE_GONE } from "./kit/situations";

/** Why a text is not a universe number. */
export const universeFault = (text: string): string | undefined => (/^[1-9]\d*$/.test(text.trim()) ? undefined : "Type a universe number from 1");

/** Why a text is not the address of a fixture: a channel from 1 to 512. */
const addressFault = (text: string): string | undefined => (/^[1-9]\d*$/.test(text.trim()) && Number(text) <= 512 ? undefined : "Type an address from 1 to 512");

const typeName = (match: Match): string => `${match.maker} ${match.model}`;

const channelCount = (channels: number): string => (channels === 1 ? "1 channel" : `${channels} channels`);

/**
 * The patch: find a fixture type in the library, select its mode, type its universe and address, and add the fixture.
 * A fixture gets the model of its fixture type as its name (A 3). The list shows each patched fixture.
 */
export function Patch(props: { engine: Engine }) {
  const [text, setText] = createSignal("");
  const [found, setFound] = createSignal<Match[]>([]);
  const [type, setType] = createSignal<Match>();
  const [mode, setMode] = createSignal("");
  const [universe, setUniverse] = createSignal("");
  const [address, setAddress] = createSignal("");
  const [reason, setReason] = createSignal("");
  // Only the answer to the last text counts: an older one can come after it.
  let asked = 0;
  const find = (typed: string) => {
    setText(typed);
    const ask = ++asked;
    void props.engine.search(typed).then((reply) => {
      if (ask === asked && typeof reply === "object" && "Found" in reply) setFound(reply.Found.fixtures);
    });
  };
  const picked = () => {
    const match = type();
    return match && typeName(match);
  };
  const pick = (match: Match) => {
    setType(match);
    setMode(match.modes[0]?.name ?? "");
  };
  const add = async () => {
    const match = type();
    if (!match) return setReason("Select a fixture type");
    if (!universe()) return setReason("Type the universe");
    if (!address()) return setReason("Type the address");
    setReason("");
    const reply = await props.engine.command({
      Patch: { name: match.model, maker: match.maker, model: match.model, mode: mode(), at: { universe: Number(universe()), address: Number(address()) } },
    });
    setReason(typeof reply === "object" && "Patched" in reply ? "" : (commandError(reply) ?? ""));
  };
  return (
    <section aria-label="Patch" class="patch">
      <Field kind="search" label="Fixture type" value={text()} onText={find} />
      <Show when={found().length > 0}>
        <div class="patch-types" role="listbox" aria-label="Fixture types">
          <For each={found()}>
            {(match) => (
              <button type="button" class="k-list-opt" role="option" aria-selected={typeName(match) === picked()} onClick={() => pick(match)}>
                <span class="k-label">{typeName(match)}</span>
              </button>
            )}
          </For>
        </div>
      </Show>
      <Show when={type()}>
        {(match) => <Picker kind="cards" label="Mode" options={match().modes.map((m) => ({ name: m.name, sub: channelCount(m.channels) }))} picked={mode()} onPick={setMode} />}
      </Show>
      <div class="patch-at">
        <Field kind="text" label="Universe" value={universe()} placeholder="1" saves="enter or leave" refuse={universeFault} onText={(typed) => setUniverse(typed.trim())} />
        <Field kind="text" label="Address" value={address()} placeholder="1" saves="enter or leave" refuse={addressFault} onText={(typed) => setAddress(typed.trim())} />
        <Button label="Add fixture" {...offWith(props.engine.ready() ? undefined : ENGINE_GONE)} onPress={() => void add()} />
      </div>
      <Show when={reason()}>{(why) => <p class="refusal" role="alert">{why()}</p>}</Show>
      <ul class="patch-list">
        <For each={props.engine.picture()?.patch ?? []}>
          {(fixture) => (
            <li class="label">
              {`${fixture.fixture}: ${fixture.maker} ${fixture.model}, ${fixture.mode}, ${fixture.universe}/${fixture.address}`}
            </li>
          )}
        </For>
      </ul>
    </section>
  );
}
