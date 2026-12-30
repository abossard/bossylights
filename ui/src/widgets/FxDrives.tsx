import { For, Show } from "solid-js";
import { drives, DRIVES, drivesOf, toggleDrive } from "../fabric/fx";
import { useFabric } from "../fabric/store";
import { createFx } from "../fabric/today-fx";
import { View } from "../fabric/View";
import { FxChoice } from "./FxChoice";
import "./fx.css";

/** The channels that the FX controls on the selected fixtures. The others keep their values, as the title of each one says. */
export function FxDrives() {
  const { all, part, watch } = useFabric();
  const { change, fx, whom } = part(createFx);
  const answer = watch(() => ({ choices: whom() }));
  const can = () => { const now = answer(); return now && "Choices" in now ? drivesOf(now.Choices.controls) : []; };
  /** What the FX drives and the selected fixtures do not have. */
  const lacks = () => Object.keys(DRIVES).filter((name) => drives(fx(), name) && !can().includes(name));
  return (
    <View name="FX channels" reading="">
      <div class="x-drives">
        <div class="x-toggles" role="group" aria-label="The channels that the FX controls">
          <For each={[...can(), ...lacks()]}>
            {(name) => <button type="button" aria-pressed={drives(fx(), name)} data-lacks={can().includes(name) ? undefined : ""} title={can().includes(name) ? (drives(fx(), name) ? `The FX controls ${name}` : `${name} keeps its value`) : `The selection has no ${name}`} onClick={() => change((now) => toggleDrive(now, name))}>{name}</button>}
          </For>
        </div>
        <Show when={drives(fx(), "Colour") && can().some((name) => /white/i.test(name))}>
          <FxChoice label="White LEDs" of={{ Off: "Rgb", On: "Rgbw", "On (brighter)": "RgbwBrighter" }} now={fx().white} onPick={(white) => change((now) => ({ ...now, white }))} />
        </Show>
        <Show when={fx().drives.length === 0 || lacks().length > 0}><p>{fx().drives.length === 0 ? "Select 1 or more channels." : all("Fixture").length === 0 ? "The show has no fixtures." : `The selection has no ${lacks().join(", ")}.`}</p></Show>
      </div>
    </View>
  );
}
