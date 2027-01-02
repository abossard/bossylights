import { createMemo, For, Show } from "solid-js";
import { createEngineDesk } from "../fabric/engine";
import { useFabric } from "../fabric/store";
import { View } from "../fabric/View";
import { named, Notice, Picker } from "../kit/index";
import { LOG_CHOICES, type LogChoice } from "../picture";

const CHOICES = Object.entries(LOG_CHOICES) as [LogChoice, string][];

/** Each press with its time to the light, and each error when it starts and when it ends. The newest is first. The engine can also write its load and each press to a file. */
export function SessionLog() {
  const { part } = useFabric();
  const engine = part(createEngineDesk);
  const rows = createMemo(() => new Map(engine.story().map((row) => [row.key, row])));
  return (
    <View name="Session log" reading={String(engine.story().length || "")} tools={
      <Show when={engine.log()}>{(log) => <Picker kind="segments" label="Write to a file" options={named(CHOICES.map(([, name]) => name))} picked={LOG_CHOICES[log().choice]} onPick={(name) => engine.choose({ Choice: CHOICES.find(([, each]) => each === name)![0] })} />}</Show>
    }>
      <Show when={engine.log()?.file}>{(file) => <p class="e-line">File: {file()}</p>}</Show>
      <Show when={engine.log()?.refused}><div class="e-line" data-lamp="danger"><Notice thing="Session log" wrong="stopped" facts={[["File", "not written"]]} /></div></Show>
      <table class="f-table" aria-label="Session log">
        <colgroup><col style={{ width: "5.5rem" }} /><col /><col style={{ width: "11rem" }} /></colgroup>
        <thead><tr><th>Time</th><th>What happened</th><th>Time to the DMX output</th></tr></thead>
        <tbody>
          <For each={[...rows().keys()]} fallback={<tr role="presentation"><td role="presentation" colspan="3">No events</td></tr>}>
            {(key) => {
              const lamp = createMemo(() => rows().get(key)?.lamp);
              return <Show when={rows().get(key)}>
                {(row) => <tr class="e-story" data-lamp={lamp()} onClick={() => engine.show(row().place)}><td>{engine.clock(row().at)}</td><td>{row().text}</td><td>{row().took}</td></tr>}
              </Show>;
            }}
          </For>
        </tbody>
      </table>
    </View>
  );
}
