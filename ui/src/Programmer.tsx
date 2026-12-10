import { createResource, createSignal, For, Show } from "solid-js";
import type { Engine } from "./engine";
import type { Command, Grouped, HeldLight, Patched, Position, Target } from "./engine-api";
import { travelOf } from "./Patch";
import { commandError } from "./PlaybackControls";
import { Button, Fader, Field, offWith } from "./kit/index";
import { ENGINE_GONE } from "./kit/situations";

/** The 16-bit intensity that `SetIntensity` sends for a fader at `percent`. */
const intensityOf = (percent: number): number => Math.round((percent * 65535) / 100);

/** The intensity in percent that the programmer holds for a fixture: the value of its first light, 0 when it holds none. */
function heldPercent(lights: readonly HeldLight[], fixture: Patched): number {
  const held = lights.find((light) => light.light === fixture.first)?.intensity ?? 0;
  return Math.round((held * 100) / 65535);
}

/** The 16-bit word that `SetProperty` sends for a fader at `degrees` on a travel of `of` degrees. */
const wordOf = (degrees: number, of: number): number => Math.round((degrees * 65535) / of);

/** The degrees of a 16-bit word on a travel of `of` degrees. */
const degreesOf = (word: number, of: number): number => Math.round((word * of) / 65535);

/**
 * The fixtures that the values of the programmer go to, in the order of selection. `group` names the group when its button selected them.
 * `applied` is true after a value is set: then the next press on a fixture starts a new selection, as in MagicQ.
 */
interface Selection {
  fixtures: number[];
  group?: string;
  applied: boolean;
}

const NONE: Selection = { fixtures: [], applied: false };

/** A press on a fixture: it adds the fixture to the selection, and a second press removes it. After a value is set, it starts a new selection. */
function pressFixture(selection: Selection, fixture: number): Selection {
  if (selection.applied) return { fixtures: [fixture], applied: false };
  const fixtures = selection.fixtures.includes(fixture) ? selection.fixtures.filter((each) => each !== fixture) : [...selection.fixtures, fixture];
  return { fixtures, applied: false };
}

/** The patched fixtures of a group, in its order: a light member gives the fixture that has the light. */
function fixturesOf(group: Grouped, patch: readonly Patched[]): number[] {
  const fixtures = group.members.flatMap((member) =>
    "Fixture" in member ? [member.Fixture.fixture] : patch.filter((each) => member.Light.light >= each.first && member.Light.light < each.first + each.lights).map((each) => each.fixture),
  );
  return [...new Set(fixtures)];
}

/** A press on a group button selects the fixtures of the group. A second press clears the selection. */
function pressGroup(selection: Selection, group: Grouped, patch: readonly Patched[]): Selection {
  return selection.group === group.name ? NONE : { fixtures: fixturesOf(group, patch), group: group.name, applied: false };
}

/** What a value of the programmer goes to: the group when a group button made the selection, else each selected fixture. */
const targetsOf = (selection: Selection): Target[] =>
  selection.group !== undefined ? [{ Group: { group: selection.group } }] : selection.fixtures.map((fixture) => ({ Fixture: { fixture } }));

/** The programmer: select fixtures or a group, then set their intensity by hand. A press on a fixture adds it to the selection; "Store group" keeps the selection as a group with the name in "Group name". When the first selected fixture has pan and tilt, a Pan and a Tilt fader in degrees show. Each fader shows the value that the engine holds for the first selected fixture. Release removes the values of the selection from the programmer. */
export function Programmer(props: { engine: Engine }) {
  const [selection, setSelection] = createSignal<Selection>(NONE);
  const [name, setName] = createSignal("");
  const [reason, setReason] = createSignal("");
  const patch = () => props.engine.picture()?.patch ?? [];
  const groups = () => props.engine.picture()?.groups ?? [];
  const fixture = () => patch().find((each) => each.fixture === selection().fixtures[0]);
  const off = () => (!props.engine.ready() ? ENGINE_GONE : fixture() === undefined ? "Select a fixture" : undefined);
  const storeOff = () => off() ?? (name().trim() === "" ? "Type a group name" : undefined);
  const shown = () => {
    const each = fixture();
    return each ? heldPercent(props.engine.picture()?.lights ?? [], each) : 0;
  };
  const [controls] = createResource(() => fixture()?.fixture, (each) => props.engine.controls(each));
  const held = (): Position => props.engine.picture()?.lights.find((light) => light.light === fixture()?.first)?.position ?? { pan: 0, tilt: 0 };
  /** Sends `command` for each target of the selection. The next press on a fixture then starts a new selection. */
  const apply = async (command: (target: Target) => Command) => {
    const targets = targetsOf(selection());
    setSelection({ ...selection(), applied: true });
    const replies = await Promise.all(targets.map((target) => props.engine.command(command(target))));
    setReason(replies.map(commandError).find((why) => why !== undefined) ?? "");
  };
  const store = async () => {
    const reply = await props.engine.command({ SetGroup: { name: name().trim(), members: selection().fixtures.map((each) => ({ Fixture: { fixture: each } })) } });
    setReason(commandError(reply) ?? "");
  };
  return (
    <section aria-label="Programmer" class="programmer">
      <div class="programmer-fixtures">
        <For each={patch()}>
          {(each) => (
            <Button kind="toggle" size="small" label={each.name} state={selection().fixtures.includes(each.fixture) ? "on" : "off"} onPress={() => setSelection(pressFixture(selection(), each.fixture))} />
          )}
        </For>
      </div>
      <div class="programmer-groups">
        <For each={groups()}>
          {(group) => (
            <Button kind="toggle" size="small" label={group.name} state={selection().group === group.name ? "on" : "off"} onPress={() => setSelection(pressGroup(selection(), group, patch()))} />
          )}
        </For>
        <Field kind="text" label="Group name" value={name()} saves="each letter" onText={setName} />
        <Button label="Store group" {...offWith(storeOff())} onPress={() => void store()} />
      </div>
      <Fader label="Intensity" most={100} value={shown()} off={off()} onChange={(percent) => void apply((target) => ({ SetIntensity: { target, intensity: intensityOf(percent) } }))} />
      <Show when={fixture() && travelOf(controls())}>
        {(travel) => (
          <>
            <Fader label="Pan" most={travel().pan} value={degreesOf(held().pan, travel().pan)} off={off()} onChange={(degrees) => void apply((target) => ({ SetProperty: { target, value: { Position: { ...held(), pan: wordOf(degrees, travel().pan) } } } }))} />
            <Fader label="Tilt" most={travel().tilt} value={degreesOf(held().tilt, travel().tilt)} off={off()} onChange={(degrees) => void apply((target) => ({ SetProperty: { target, value: { Position: { ...held(), tilt: wordOf(degrees, travel().tilt) } } } }))} />
          </>
        )}
      </Show>
      <Button label="Release" {...offWith(off())} onPress={() => void apply((target) => ({ ReleaseIntensity: { target } }))} />
      <Show when={reason()}>{(why) => <p class="refusal" role="alert">{why()}</p>}</Show>
    </section>
  );
}
