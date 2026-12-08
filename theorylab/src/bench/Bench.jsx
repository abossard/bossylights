import { createEffect, Match, onCleanup, Show, Switch } from "solid-js";
import { Picker } from "../../../ui/src/kit/index.ts";
import { useLab } from "../state/solid.js";
import { labStore } from "../state/store.js";
import { BuildPanel } from "./BuildPanel.jsx";
import { HistoryPanel } from "./HistoryPanel.jsx";
import { ModelPanel } from "./ModelPanel.jsx";
import { ProofPanel } from "./ProofPanel.jsx";
import { RunPanel } from "./RunPanel.jsx";
import { TransportDock } from "./TransportDock.jsx";
import { WirePanel } from "./WirePanel.jsx";
import "./bench.css";

const PANELS = [
  ["console", "Run"],
  ["model", "Model"],
  ["build", "Build"],
  ["wire", "Wire"],
  ["history", "History"],
  ["proof", "Proof"],
];

export function Bench() {
  const panel = useLab(labStore, (s) => s.panel);
  const running = useLab(labStore, (s) => s.running);
  const autoDelayMs = useLab(labStore, (s) => s.autoDelayMs);
  const notice = useLab(labStore, (s) => s.notice);

  createEffect(() => {
    if (!running()) return;
    const timer = window.setInterval(
      () => labStore.getState().stepForward(),
      autoDelayMs(),
    );
    onCleanup(() => window.clearInterval(timer));
  });

  createEffect(() => {
    if (!notice()) return;
    const timer = window.setTimeout(labStore.getState().clearNotice, 1_600);
    onCleanup(() => window.clearTimeout(timer));
  });

  createEffect(() => {
    panel();
    window.scrollTo({ top: 0, left: 0, behavior: "instant" });
  });

  onCleanup(() => labStore.getState().stop());

  return (
    <div class="bench">
      <nav class="bench-tabs">
        <Picker
          kind="tabs"
          label="Lab workspace"
          options={PANELS.map(([, name]) => ({ name }))}
          picked={PANELS.find(([id]) => id === panel())[1]}
          onPick={(name) =>
            labStore
              .getState()
              .setPanel(PANELS.find(([, label]) => label === name)[0])
          }
        />
      </nav>

      <main class="bench-panel">
        <Switch>
          <Match when={panel() === "console"}>
            <RunPanel />
          </Match>
          <Match when={panel() === "model"}>
            <ModelPanel />
          </Match>
          <Match when={panel() === "build"}>
            <BuildPanel />
          </Match>
          <Match when={panel() === "wire"}>
            <WirePanel />
          </Match>
          <Match when={panel() === "history"}>
            <HistoryPanel />
          </Match>
          <Match when={panel() === "proof"}>
            <ProofPanel />
          </Match>
        </Switch>
      </main>

      <Show when={notice()}>
        {(shown) => (
          <div
            class="toast"
            classList={{ "is-refused": shown().kind === "refused" }}
            role="status"
            data-testid="toast"
          >
            {shown().text}
          </div>
        )}
      </Show>
      <TransportDock />
    </div>
  );
}
