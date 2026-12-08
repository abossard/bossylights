import { useEffect, useRef, useState } from "react";
import {
  padCancelCommand,
  padPointerGestureMatches,
  padReleaseCommand,
  padStatus,
} from "./demo-pad-logic.js";
import "./DemoPads.css";

export function DemoPads({ state, dispatch }) {
  const [mode, setMode] = useState("flash");
  const [launch, setLaunch] = useState("now");
  const pads = state.project.pads ?? [];

  return (
    <section className="demo-pads" aria-label="Demo pads">
      <div className="demo-pads__controls">
        <label className="demo-pads__control">
          Pad mode
          <select
            aria-label="Pad mode"
            onChange={(event) => setMode(event.target.value)}
            value={mode}
          >
            <option value="flash">Flash</option>
            <option value="toggle">Toggle</option>
            <option value="hybrid">Hybrid</option>
          </select>
        </label>
        <label className="demo-pads__control">
          Pad launch
          <select
            aria-label="Pad launch"
            onChange={(event) => setLaunch(event.target.value)}
            value={launch}
          >
            <option value="now">Now</option>
            <option value="beat">Beat</option>
            <option value="bar">Bar</option>
          </select>
        </label>
      </div>
      <div className="demo-pads__grid">
        {pads.map((pad) => (
          <DemoPad
            dispatch={dispatch}
            key={`${pad.id}:${mode}`}
            launch={launch}
            mode={mode}
            pad={pad}
            state={state}
          />
        ))}
      </div>
    </section>
  );
}

function DemoPad({ dispatch, launch, mode, pad, state }) {
  const stateRef = useRef(state);
  const dispatchRef = useRef(dispatch);
  const ownedPlayIdRef = useRef(null);
  const interactionRef = useRef(null);
  const suppressClickRef = useRef(false);
  const [, render] = useState(0);
  const [feedback, setFeedback] = useState("");

  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  useEffect(() => {
    dispatchRef.current = dispatch;
  }, [dispatch]);

  function send(command) {
    const result = dispatchRef.current(command);
    if (result?.state) stateRef.current = result.state;
    setFeedback(result?.refused ?? "");
    render((revision) => revision + 1);
    return result;
  }

  function ownedPlay() {
    const playId = ownedPlayIdRef.current;
    if (!playId) return null;
    return (
      stateRef.current.performance.plays.find((play) => play.id === playId) ??
      null
    );
  }

  function start(kind, token) {
    if (interactionRef.current) return false;
    const current = ownedPlay();
    if (current && (mode === "toggle" || mode === "hybrid") && !current.flash) {
      const result = send({ type: "StopLook", playId: current.id });
      if (!result?.refused) ownedPlayIdRef.current = null;
      return false;
    }
    if (current) return false;

    const before = new Set(
      stateRef.current.performance.plays.map((play) => play.id),
    );
    const result = send({
      type: "StartLook",
      lookId: pad.lookId,
      rank: "manual",
      flash: mode !== "toggle",
      launch,
    });
    if (!result || result.refused) return false;

    const started = result.state.performance.plays.find(
      (play) =>
        !before.has(play.id) &&
        play.lookId === pad.lookId &&
        play.rank === "manual",
    );
    if (!started) return false;

    ownedPlayIdRef.current = started.id;
    interactionRef.current = {
      kind,
      token,
      mode,
      startedAt: monotonicNow(),
      playId: started.id,
    };
    return true;
  }

  function release(kind, token) {
    const interaction = interactionRef.current;
    if (
      !interaction ||
      interaction.kind !== kind ||
      interaction.token !== token
    ) {
      return;
    }
    interactionRef.current = null;
    if (interaction.mode === "toggle") {
      render((revision) => revision + 1);
      return;
    }

    const command = padReleaseCommand(
      interaction.mode,
      monotonicNow() - interaction.startedAt,
      interaction.playId,
    );
    if (!command) return;
    const result = send(command);
    if (!result?.refused && command.type === "EndFlash") {
      ownedPlayIdRef.current = null;
    }
  }

  function cancel() {
    const interaction = interactionRef.current;
    interactionRef.current = null;
    const play =
      stateRef.current.performance.plays.find(
        (candidate) =>
          candidate.id ===
          (interaction?.playId ?? ownedPlayIdRef.current),
      ) ?? null;
    const command = padCancelCommand(play);
    if (!command) return;
    const result = send(command);
    if (!result?.refused) ownedPlayIdRef.current = null;
  }

  function cancelPointer(event) {
    if (
      !padPointerGestureMatches(
        interactionRef.current,
        "pointer",
        event.pointerId,
      )
    ) {
      return;
    }
    cancel();
  }

  function cancelInteraction() {
    if (interactionRef.current) {
      suppressClickRef.current = false;
      cancel();
    }
  }

  function activateByClick() {
    const token = Symbol("synthetic-click");
    if (start("click", token)) {
      release("click", token);
    }
  }

  useEffect(() => {
    const handleInterruption = () => {
      if (interactionRef.current) cancel();
    };
    const handleVisibility = () => {
      if (document.visibilityState === "hidden") handleInterruption();
    };
    window.addEventListener("blur", handleInterruption);
    document.addEventListener("visibilitychange", handleVisibility);
    return () => {
      window.removeEventListener("blur", handleInterruption);
      document.removeEventListener("visibilitychange", handleVisibility);
      const playId = ownedPlayIdRef.current;
      const play = stateRef.current.performance.plays.find(
        (candidate) => candidate.id === playId,
      );
      const command = padCancelCommand(play);
      if (command) {
        dispatchRef.current(command);
      }
    };
  }, []);

  const active = ownedPlay();
  const status = padStatus(active);
  const statusId = `demo-pad-status-${pad.id}`;

  return (
    <div>
      <button
        aria-describedby={statusId}
        aria-label={pad.label}
        aria-pressed={Boolean(active)}
        className="demo-pad"
        data-active={Boolean(active)}
        data-pad-id={pad.id}
        data-play-id={active?.id ?? ""}
        data-state={status.toLowerCase()}
        onBlur={cancelInteraction}
        onClick={(event) => {
          if (event.detail !== 0) return;
          if (suppressClickRef.current) {
            suppressClickRef.current = false;
            event.preventDefault();
            return;
          }
          activateByClick();
        }}
        onKeyDown={(event) => {
          if (![" ", "Enter"].includes(event.key)) return;
          event.preventDefault();
          if (event.repeat) return;
          suppressClickRef.current = true;
          start("keyboard", event.code);
        }}
        onKeyUp={(event) => {
          if (![" ", "Enter"].includes(event.key)) return;
          event.preventDefault();
          release("keyboard", event.code);
          globalThis.setTimeout(() => {
            suppressClickRef.current = false;
          }, 0);
        }}
        onLostPointerCapture={cancelPointer}
        onPointerCancel={cancelPointer}
        onPointerDown={(event) => {
          if (event.button !== 0 || event.isPrimary === false) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          start("pointer", event.pointerId);
        }}
        onPointerUp={(event) => {
          release("pointer", event.pointerId);
          if (event.currentTarget.hasPointerCapture(event.pointerId)) {
            event.currentTarget.releasePointerCapture(event.pointerId);
          }
        }}
        style={{ "--demo-pad-color": pad.color ?? "#ff4d67" }}
        type="button"
      >
        <strong className="demo-pad__name">{pad.label}</strong>
        <span className="demo-pad__meta">
          <span
            className="demo-pad__status"
            id={statusId}
            aria-live="polite"
          >
            {status}
          </span>
          <span className="demo-pad__key" aria-hidden="true">
            Space / Enter
          </span>
        </span>
      </button>
      <p className="demo-pads__feedback" role="status" aria-live="polite">
        {feedback}
      </p>
    </div>
  );
}

function monotonicNow() {
  return globalThis.performance?.now?.() ?? Date.now();
}

