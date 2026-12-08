import { useEffect, useMemo, useRef } from "react";
import { frameTimecode } from "../engine/clock.js";
import { useSimulationStore } from "../state/store.js";

export function HistoryPanel() {
  const timeline = useSimulationStore((store) => store.timeline);
  const state = timeline.present;
  const travel = useSimulationStore((store) => store.travel);
  const reset = useSimulationStore((store) => store.reset);
  const setHistoryLimit = useSimulationStore((store) => store.setHistoryLimit);
  const importState = useSimulationStore((store) => store.importState);
  const fileInput = useRef(null);
  const rail = useRef(null);
  const previous =
    timeline.snapshots[Math.max(0, timeline.cursor - 1)]?.state ?? state;
  const changes = useMemo(() => {
    const keys = new Set([
      ...Object.keys(previous.frame?.values ?? {}),
      ...Object.keys(state.frame?.values ?? {}),
    ]);
    return [...keys]
      .filter(
        (key) => previous.frame?.values?.[key] !== state.frame?.values?.[key],
      )
      .slice(0, 120)
      .map((key) => ({
        channel: Number(key),
        before: previous.frame?.values?.[key] ?? 0,
        after: state.frame?.values?.[key] ?? 0,
      }));
  }, [previous.frame?.values, state.frame?.values]);

  useEffect(() => {
    rail.current
      ?.querySelector(".is-current")
      ?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [timeline.cursor, timeline.snapshots.length]);

  function exportState() {
    const payload = {
      schemaVersion: 1,
      label: "Bossylights theory lab snapshot",
      state,
    };
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(payload, null, 2)], {
        type: "application/json",
      }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = `bossylights-tick-${state.performance.tick}.json`;
    link.click();
    URL.revokeObjectURL(url);
  }

  async function readFile(event) {
    const file = event.target.files?.[0];
    if (file) importState(await file.text());
    event.target.value = "";
  }

  return (
    <div className="history-layout">
      <section className="history-hero">
        <div>
          <p className="eyebrow">global immutable state</p>
          <h1>Go forward.<br />Go backward.</h1>
          <p>
            A snapshot carries commands, project, performance, frame and packet
            decisions together.
          </p>
        </div>
        <div className="history-now">
          <span>tick</span>
          <b>{String(state.performance.tick).padStart(4, "0")}</b>
          <small>
            {frameTimecode(
              state.performance.timeMs +
                (state.performance.timecodeOffsetMs ?? 0),
              state.performance.timecodeFps,
            )}
          </small>
        </div>
      </section>

      <section className="panel-section history-timeline">
        <div className="section-title">
          <div>
            <span className="section-number">01</span>
            <h2>Snapshots</h2>
          </div>
          <span className="hint">{timeline.snapshots.length} retained</span>
        </div>
        <input
          aria-label="History position"
          max={Math.max(0, timeline.snapshots.length - 1)}
          min="0"
          onChange={(event) => travel(Number(event.target.value))}
          type="range"
          value={timeline.cursor}
        />
        <div className="snapshot-rail" ref={rail}>
          {timeline.snapshots.map((snapshot, index) => (
            <button
              className={index === timeline.cursor ? "is-current" : ""}
              key={`${index}-${snapshot.state.performance.tick}-${snapshot.label}`}
              onClick={() => travel(index)}
              type="button"
            >
              <span>{snapshot.state.performance.tick}</span>
              <strong>{snapshot.label}</strong>
              <small>{snapshot.state.performance.beat.toFixed(3)} beat</small>
            </button>
          ))}
        </div>
        <div className="history-settings">
          <label>
            Keep snapshots
            <select
              onChange={(event) => setHistoryLimit(Number(event.target.value))}
              value={timeline.limit}
            >
              <option value="100">100</option>
              <option value="250">250</option>
              <option value="500">500</option>
              <option value="1000">1,000</option>
            </select>
          </label>
          <button onClick={exportState} type="button">Export state</button>
          <button onClick={() => fileInput.current?.click()} type="button">
            Import state
          </button>
          <input
            accept="application/json"
            className="visually-hidden"
            onChange={readFile}
            ref={fileInput}
            type="file"
          />
          <button className="danger-button" onClick={reset} type="button">
            Reset lab
          </button>
        </div>
      </section>

      <section className="history-diff-grid">
        <article className="panel-section frame-diff">
          <div className="section-title compact">
            <h2>Frame diff</h2>
            <span>{changes.length} changed bytes</span>
          </div>
          <div className="diff-list">
            {changes.map((change) => (
              <div key={change.channel}>
                <span>ch {change.channel + 1}</span>
                <i>{change.before}</i>
                <b>{change.after}</b>
              </div>
            ))}
            {changes.length === 0 && (
              <p className="trace-empty">This state has the same frame.</p>
            )}
          </div>
        </article>
        <article className="panel-section command-log">
          <div className="section-title compact">
            <h2>Commands</h2>
            <span>{state.performance.commandLog.length}</span>
          </div>
          <div className="command-list">
            {[...(state.performance.commandLog ?? [])].reverse().map((entry, index) => (
              <div key={`${entry.atMs}-${index}`}>
                <small>{Number(entry.atMs).toFixed(0)} ms</small>
                <strong>{entry.command.type}</strong>
                <code>{JSON.stringify(entry.command)}</code>
              </div>
            ))}
          </div>
        </article>
      </section>

      <details className="state-inspector">
        <summary>Inspect and copy the complete global state</summary>
        <pre>{JSON.stringify(state, null, 2)}</pre>
      </details>
    </div>
  );
}
