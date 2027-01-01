import { Match, Show, Switch } from "solid-js";
import { useFabric } from "../fabric/store";
import { View } from "../fabric/View";
import { Facts } from "../kit/Facts";
import { Button, named, Picker } from "../kit/index";
import { Notice } from "../kit/Notice";
import { AudioInput } from "./AudioInput";
import "./audio.css";

const RANGES = [["From72To144", "72 to 144"], ["From100To200", "100 to 200"]] as const;

/** Where the tempo comes from now, beat 1 of the bar, and the audio input. After a tap, Automatic gives the tempo back to the song that the desk plays, to VirtualDJ or to the audio input. */
export function Tempo() {
  const { io, live } = useFabric();
  const clock = () => io.clock();
  const from = () => live().tempoFrom;
  const source = () => (from() === "Audio" ? "Audio input" : from());
  return (
    <View name="Tempo" reading={`${from() ?? "Tap"}, ${io.bpm()}`}>
      <div class="w-tempo">
        <Button label="Automatic" off={clock()?.automatic === false ? undefined : "On"} reasons={["On"]} onPress={() => io.automatic()} />
        <div class="w-tempo-from">
          <Switch>
            <Match when={clock()?.automatic === false}><Facts of={[[["Tempo source", "Your taps"]]]} /></Match>
            <Match when={live().noBeat}><Notice thing={source()!} wrong="no beat" facts={[["Tempo", `${io.bpm()}, held`]]} /></Match>
            <Match when={from() !== undefined}><Facts of={[[["Tempo source", source()!], ["Tempo", io.tempo()]]]} /></Match>
            <Match when={from() === undefined}>
              <Notice thing="VirtualDJ" wrong="not connected" facts={[["Audio input", "none"]]} />
              <p>Select a device, or click Tap on each beat</p>
            </Match>
          </Switch>
        </div>
        <Button label="Beat 1" sub="Press on beat 1" off={from() === "VirtualDJ" ? "From VirtualDJ" : from() === "Song" ? "From the song" : undefined} onPress={() => io.setDownbeat()} />
        <AudioInput />
        <Show when={io.audio()?.chosen}>
          <Picker kind="segments" label="BPM range" off={from() === "Audio" ? undefined : "Audio input only"} options={named(RANGES.map(([, words]) => words))} picked={RANGES.find(([range]) => range === clock()?.bpm_range)?.[1] ?? ""} onPick={(words) => io.setBpmRange(RANGES.find(([, each]) => each === words)![0])} />
        </Show>
      </div>
    </View>
  );
}
