import { Match, Show, Switch } from "solid-js";
import { useFabric } from "../fabric/store";
import { View } from "../fabric/View";
import { named, Picker } from "../kit/index";
import { AudioInput } from "./AudioInput";
import "./audio.css";

const SOURCES = { Tap: "Number", VirtualDJ: "VirtualDJ", Audio: "Audio" } as const;
const NAMES = Object.keys(SOURCES) as (keyof typeof SOURCES)[];

/** Where the tempo comes from, with the audio input while the desk takes the tempo from the sound. */
export function Tempo() {
  const { io, live } = useFabric();
  const source = () => io.clock()?.selected ?? "Number";
  return (
    <View name="Tempo" reading={`${live().tempo} BPM`}>
      <div class="w-tempo">
        <Picker kind="segments" label="Tempo source" options={named(NAMES)} picked={NAMES.find((name) => SOURCES[name] === source())!} onPick={(name) => io.source(SOURCES[name as keyof typeof SOURCES])} />
        <Switch>
          <Match when={source() === "Audio"}><AudioInput /></Match>
          <Match when={source() === "VirtualDJ" && !io.decks()}><p>VirtualDJ is not connected.</p></Match>
        </Switch>
        <Show when={source() !== "Number" && io.clock()?.no_beat}><p>No beat. The desk continues at {live().tempo} BPM.</p></Show>
      </div>
    </View>
  );
}
