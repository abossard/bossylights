import { useEffect } from "react";
import { HistoryPanel } from "./components/HistoryPanel.jsx";
import { BuildPanel } from "./components/BuildPanel.jsx";
import { ModelPanel } from "./components/ModelPanel.jsx";
import { ProofPanel } from "./components/ProofPanel.jsx";
import { RunPanel } from "./components/RunPanel.jsx";
import { TransportDock } from "./components/TransportDock.jsx";
import { WirePanel } from "./components/WirePanel.jsx";
import { useSimulationStore } from "./state/store.js";

const PANELS = [
  ["console", "Run", "01"],
  ["model", "Model", "02"],
  ["build", "Build", "03"],
  ["wire", "Wire", "04"],
  ["history", "History", "05"],
  ["proof", "Proof", "06"],
];

export function App() {
  const panel = useSimulationStore((store) => store.panel);
  const setPanel = useSimulationStore((store) => store.setPanel);
  const running = useSimulationStore((store) => store.running);
  const autoDelayMs = useSimulationStore((store) => store.autoDelayMs);
  const notice = useSimulationStore((store) => store.notice);
  const clearNotice = useSimulationStore((store) => store.clearNotice);
  const state = useSimulationStore((store) => store.timeline.present);

  useEffect(() => {
    if (!running) return undefined;
    const timer = window.setInterval(() => {
      useSimulationStore.getState().stepForward();
    }, autoDelayMs);
    return () => window.clearInterval(timer);
  }, [autoDelayMs, running]);

  useEffect(() => {
    if (!notice) return undefined;
    const timer = window.setTimeout(clearNotice, 1_600);
    return () => window.clearTimeout(timer);
  }, [clearNotice, notice]);

  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: "instant" });
  }, [panel]);

  return (
    <div className="lab-app">
      <header className="app-header">
        <a className="brand" href="./" aria-label="Bossylights Theory Lab home">
          <span className="brand-mark" aria-hidden="true">
            BL
          </span>
          <span>
            <strong>Theory Lab</strong>
            <small>independent simulation</small>
          </span>
        </a>
        <div className="header-status">
          <span className={`status-pulse ${running ? "is-live" : ""}`} />
          <span>{running ? "running" : "paused"}</span>
          <b>{String(state.performance.tick).padStart(4, "0")}</b>
        </div>
      </header>

      <nav className="workspace-tabs" aria-label="Lab workspace">
        {PANELS.map(([id, label, number]) => (
          <button
            className={id === panel ? "is-active" : ""}
            key={id}
            onClick={() => setPanel(id)}
            type="button"
          >
            <span>{number}</span>
            {label}
          </button>
        ))}
      </nav>
      <p className="workspace-scroll-hint">
        Swipe workspaces to reach History and Proof
      </p>

      <main className={`workspace workspace-${panel}`}>
        {panel === "console" && <RunPanel />}
        {panel === "model" && <ModelPanel />}
        {panel === "build" && <BuildPanel />}
        {panel === "wire" && <WirePanel />}
        {panel === "history" && <HistoryPanel />}
        {panel === "proof" && <ProofPanel />}
      </main>

      {notice && (
        <div
          className={`toast toast-${notice.kind}`}
          role="status"
          data-testid="toast"
        >
          {notice.text}
        </div>
      )}
      <TransportDock />
    </div>
  );
}
