import { createMemo, Show } from "solid-js";
import { useFabric } from "../fabric/store";
import { named, Picker } from "../kit/index";
import "./audio.css";

const NO_INPUT = "No input";

/** The device that the desk hears, the level of its sound, and what to do while no sound arrives. It is the same in each place that needs the sound. */
export function AudioInput() {
  const { io } = useFabric();
  const devices = createMemo(() => { const now = io.audio(); return [...new Set([...(now?.devices ?? []), ...(now?.chosen ? [now.chosen] : [])])]; });
  const level = () => io.audio()?.level ?? io.SILENT_DB;
  return (
    <div class="w-audio">
      <Picker kind="list" label="Device" options={named([NO_INPUT, ...devices()])} picked={io.audio()?.chosen ?? NO_INPUT} onPick={(name) => io.listenTo(name === NO_INPUT ? null : name)} />
      <Show when={io.audio()?.chosen}>
        <div class="w-level" role="meter" aria-label="Sound level" aria-valuemin={io.SILENT_DB} aria-valuemax={0} aria-valuenow={io.soundLevel()} aria-valuetext={`${io.soundLevel()} dB`} data-lamp={io.sound().lamp}>
          <i style={{ transform: `scaleX(${1 - level() / io.SILENT_DB})` }} />
        </div>
      </Show>
      <Show when={io.sound().help}>{(help) => <p>{help()}</p>}</Show>
    </div>
  );
}
