import { Match, Show, Switch } from "solid-js";
import { useFabric } from "../fabric/store";
import { View } from "../fabric/View";
import { Button, named, Picker } from "../kit/index";
import { AudioInput } from "./AudioInput";
import "./audio.css";

const RANGES = [["From72To144", "72 to 144"], ["From100To200", "100 to 200"]] as const;

/** Where the tempo and beat 1 of the bar come from now, and the audio input. After a tap or Beat 1, Automatic gives them back to VirtualDJ or to the audio input. */
export function Tempo() {
  const { io, live } = useFabric();
  const clock = () => io.clock();
  const from = () => live().tempoFrom;
  const isBeat1His = () => clock()?.downbeat === "Operator";
  return (
    <View name="Tempo" reading={`${from() ?? "Tap"}, ${io.bpm()}`}>
      <div class="w-tempo">
        <Button label="Automatic" off={clock()?.automatic === false || isBeat1His() ? undefined : "The tempo is automatic"} onPress={() => io.automatic()} />
        <Switch>
          <Match when={clock()?.automatic === false}><p>The tempo comes from your taps. Press Automatic to take it from VirtualDJ or from the audio input.</p></Match>
          <Match when={from() !== undefined && clock()?.no_beat}><p>{from()} sends no beat. The desk continues at {io.bpm()}.</p></Match>
          <Match when={from() === "VirtualDJ"}><p>The tempo comes from VirtualDJ while it is connected.</p></Match>
          <Match when={from() === "Audio"}><p>The tempo comes from the audio input.</p></Match>
          <Match when={from() === undefined}><p>VirtualDJ is not connected, and no audio input is selected. Select a device, or press Tap on each beat.</p></Match>
        </Switch>
        <Button label="Beat 1" off={from() === "VirtualDJ" ? "VirtualDJ gives beat 1" : undefined} onPress={() => io.setDownbeat()} />
        <Switch>
          <Match when={from() === "VirtualDJ"}>{undefined}</Match>
          <Match when={isBeat1His()}><p>You set beat 1 of the bar. Press Automatic to find it in the sound.</p></Match>
          <Match when={clock()?.downbeat === "Source"}><p>The desk found beat 1 of the bar in the sound. If it is wrong, press Beat 1 on the first beat of a bar.</p></Match>
          <Match when={true}><p>The desk does not know beat 1 of the bar. Press Beat 1 on the first beat of a bar.</p></Match>
        </Switch>
        <AudioInput />
        <Show when={io.audio()?.chosen}>
          <Picker kind="segments" label="BPM range" off={from() === "Audio" ? undefined : "Only for the tempo of the audio input"} options={named(RANGES.map(([, words]) => words))} picked={RANGES.find(([range]) => range === clock()?.bpm_range)?.[1] ?? ""} onPick={(words) => io.setBpmRange(RANGES.find(([, each]) => each === words)![0])} />
        </Show>
      </div>
    </View>
  );
}
