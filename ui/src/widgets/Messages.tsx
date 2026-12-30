import { Index, Show } from "solid-js";
import { useFabric } from "../fabric/store";
import { View } from "../fabric/View";

/** What the MIDI controller sent, the newest first, and what each message did. A press on a row selects its control. */
export function MessageTable() {
  const { io } = useFabric();
  const choose = (control: string | undefined) => { if (control !== undefined) io.chooseControl(control); };
  return (
    <table class="f-table w-messages" aria-label="Messages">
      <thead><tr><th>Control</th><th>Message</th><th>Value</th><th>Function</th></tr></thead>
      <tbody>
        <Index each={io.heard.rows()} fallback={<tr role="presentation"><td colspan="4">No message yet</td></tr>}>
          {(row) => <tr aria-selected={row().control !== undefined && io.control() === row().control} onPointerDown={() => choose(row().control)}><td>{row().control ?? "Not in the profile"}</td><td>{row().sends}</td><td>{row().value}</td><td>{row().did}</td></tr>}
        </Index>
      </tbody>
    </table>
  );
}

/** The messages of the MIDI controller, while it shows. */
export function Messages() {
  const { io } = useFabric();
  io.listen();
  return (
    <View name="Messages" reading={io.profile() ?? ""} tools={<Show when={io.profile() !== undefined && !io.isPlugged()}><small>Not connected</small></Show>}>
      <MessageTable />
    </View>
  );
}
