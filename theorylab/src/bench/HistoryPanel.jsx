import { createEffect, For, Show } from "solid-js";
import {
  Button,
  Fader,
  Item,
  named,
  Picker,
  Status,
} from "../../../ui/src/kit/index.ts";
import { frameTimecode } from "../engine/clock.js";
import { useLab } from "../state/solid.js";
import { labStore } from "../state/store.js";

export function HistoryPanel() {
  const timeline = useLab(labStore, (s) => s.timeline);
  const lab = labStore.getState;
  const state = () => timeline().present;
  const previous = () =>
    timeline().snapshots[Math.max(0, timeline().cursor - 1)]?.state ?? state();
  const changes = () => {
    const before = previous().frame?.values ?? {};
    const after = state().frame?.values ?? {};
    return [...new Set([...Object.keys(before), ...Object.keys(after)])]
      .filter((key) => before[key] !== after[key])
      .slice(0, 120)
      .map((key) => ({
        channel: Number(key),
        before: before[key] ?? 0,
        after: after[key] ?? 0,
      }));
  };
  let fileInput;
  let rail;

  createEffect(() => {
    timeline().cursor;
    timeline().snapshots.length;
    rail
      ?.querySelector('[data-standing="picked"]')
      ?.scrollIntoView({ block: "nearest", inline: "nearest" });
  });

  function exportState() {
    const payload = {
      schemaVersion: 1,
      label: "Bossylights theory lab snapshot",
      state: state(),
    };
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(payload, null, 2)], {
        type: "application/json",
      }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = `bossylights-tick-${state().performance.tick}.json`;
    link.click();
    URL.revokeObjectURL(url);
  }

  async function readFile(event) {
    const file = event.target.files?.[0];
    if (file) lab().importState(await file.text());
    event.target.value = "";
  }

  return (
    <div class="history-layout">
      <section class="bench-hero">
        <h1>
          Go forward.
          <br />
          Go backward.
        </h1>
        <p>
          A snapshot keeps commands, project, performance, frame and packet
          decisions together.
        </p>
        <div class="stat-row">
          <Status
            kind="value"
            name="Tick"
            label={String(state().performance.tick).padStart(4, "0")}
          />
          <Status
            kind="value"
            name="Timecode"
            label={frameTimecode(
              state().performance.timeMs +
                (state().performance.timecodeOffsetMs ?? 0),
              state().performance.timecodeFps,
            )}
          />
        </div>
      </section>

      <section class="bench-section">
        <header class="section-title">
          <h2>Snapshots</h2>
          <span>{timeline().snapshots.length} kept</span>
        </header>
        <div class="history-timeline">
          <Fader
            label="History position"
            most={Math.max(0, timeline().snapshots.length - 1)}
            value={timeline().cursor}
            onChange={(cursor) => lab().travel(cursor)}
          />
          <div class="snapshot-rail" ref={rail}>
            <For each={timeline().snapshots}>
              {(snapshot, index) => (
                <Item
                  kind="row"
                  title={snapshot.label}
                  sub={`Tick ${snapshot.state.performance.tick}, beat ${snapshot.state.performance.beat.toFixed(3)}`}
                  standing={index() === timeline().cursor ? "picked" : "plain"}
                  onPress={() => lab().travel(index())}
                />
              )}
            </For>
          </div>
        </div>
        <div class="field-grid">
          <div class="k-field">
            <span class="k-field-label" aria-hidden="true">
              Keep snapshots
            </span>
            <Picker
              kind="segments"
              label="Keep snapshots"
              options={named(["100", "250", "500", "1000"])}
              picked={String(timeline().limit)}
              onPick={(limit) => lab().setHistoryLimit(Number(limit))}
            />
          </div>
          <Button label="Export state" onPress={exportState} />
          <Button label="Import state" onPress={() => fileInput.click()} />
          <input
            accept="application/json"
            class="file-input"
            onChange={readFile}
            ref={fileInput}
            type="file"
          />
          <Button label="Reset lab" onPress={() => lab().reset()} />
        </div>
      </section>

      <section class="history-diff-grid">
        <article class="bench-section">
          <header class="section-title">
            <h2>Frame diff</h2>
            <span>{changes().length} changed bytes</span>
          </header>
          <table class="bench-table">
            <thead>
              <tr>
                <th>Channel</th>
                <th>Before</th>
                <th>After</th>
              </tr>
            </thead>
            <tbody>
              <For each={changes()}>
                {(change) => (
                  <tr>
                    <td>{change.channel + 1}</td>
                    <td>{change.before}</td>
                    <td>{change.after}</td>
                  </tr>
                )}
              </For>
            </tbody>
          </table>
          <Show when={changes().length === 0}>
            <p class="empty-state">This state has the same frame.</p>
          </Show>
        </article>
        <article class="bench-section">
          <header class="section-title">
            <h2>Commands</h2>
            <span>{state().performance.commandLog.length}</span>
          </header>
          <div class="command-list">
            <For each={[...(state().performance.commandLog ?? [])].reverse()}>
              {(entry) => (
                <div>
                  <small>{Number(entry.atMs).toFixed(0)} ms</small>
                  <strong>{entry.command.type}</strong>
                  <code>{JSON.stringify(entry.command)}</code>
                </div>
              )}
            </For>
          </div>
        </article>
      </section>

      <details class="bench-details">
        <summary>See and copy the full global state</summary>
        <pre class="code-text">{JSON.stringify(state(), null, 2)}</pre>
      </details>
    </div>
  );
}
