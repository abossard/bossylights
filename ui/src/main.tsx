import { createEffect, createSignal, For, Index, onCleanup, Show, untrack } from "solid-js";
import { render } from "solid-js/web";
import { FrameView } from "./FrameView";
import { PlaybackControls } from "./PlaybackControls";
import { ShowFileControls } from "./ShowFileControls";
import { connectEngine, engineAddress, type Engine } from "./engine";
import type { Reply } from "./engine-api";
import { Button } from "./kit/index";
import { outputLines, sentLevels, sentText } from "./picture";
import "./style.css";

type Sent = Extract<Reply, { Sent: unknown }>["Sent"];

/** The DMX values that one output sent: in words, and one hidden mark for each channel that is not at 0. */
function OutputDebug(props: { output: number; sent: Sent | undefined }) {
  const first = () => props.sent?.first ?? 1;
  const bytes = () => props.sent?.bytes ?? [];
  return (
    <p data-testid={`debug-${props.output}`}>
      {sentText(first(), bytes())}
      <For each={sentLevels(first(), bytes())}>{({ universe, address, value }) => <span data-channel={`${universe}/${address}`} data-value={value} aria-hidden="true" />}</For>
    </p>
  );
}

/** One line for each output. Its debug mode shows the DMX values that the output sent, asked again at each new picture. */
function Outputs(props: { engine: Engine }) {
  const [debug, setDebug] = createSignal<ReadonlyMap<number, Sent | undefined>>(new Map());
  const asking = new Set<number>();
  const ask = (output: number) => {
    if (asking.has(output)) return;
    asking.add(output);
    void props.engine.sent(output).then((reply) => {
      asking.delete(output);
      if (typeof reply === "object" && "Sent" in reply) setDebug((before) => (before.has(output) ? new Map(before).set(output, reply.Sent) : before));
    });
  };
  createEffect(() => {
    props.engine.picture();
    untrack(debug).forEach((_, output) => ask(output));
  });
  const toggle = (output: number) => {
    const next = new Map(debug());
    if (!next.delete(output)) {
      next.set(output, undefined);
      ask(output);
    }
    setDebug(next);
  };
  const lines = () => {
    const picture = props.engine.picture();
    // The last picture says where each output sends; only a connected engine says how it is now.
    return picture ? outputLines(picture, props.engine.connection() === "connected" ? "now" : "before") : [];
  };
  return (
    <ul class="outputs" data-testid="outputs">
      <Index each={lines()}>
        {(line) => (
          <li class="label">
            {line().text}
            <Button kind="toggle" size="small" label="Debug" state={debug().has(line().output) ? "on" : "off"} onPress={() => toggle(line().output)} />
            <Show when={debug().has(line().output)}>
              <OutputDebug output={line().output} sent={debug().get(line().output)} />
            </Show>
          </li>
        )}
      </Index>
    </ul>
  );
}

/** The playback controls and the engine that drives them. */
function App() {
  const address = engineAddress();
  const engine = connectEngine(address);
  onCleanup(engine.close);
  return (
    <main>
      <ShowFileControls engine={engine} />
      <PlaybackControls engine={engine} />
      <FrameView frame={engine.picture()?.frame ?? []} outputs={engine.picture()?.project.outputs ?? []} connected={engine.ready()} />
      <p class="status" data-status={engine.connection()} data-testid="status">
        {engine.connection()}
      </p>
      <p class="label" data-testid="engine">
        {"url" in address ? `engine on ${address.url.host}` : `not an engine address: ${address.unusable}`}
      </p>
      <Outputs engine={engine} />
    </main>
  );
}

render(() => <App />, document.getElementById("root")!);
