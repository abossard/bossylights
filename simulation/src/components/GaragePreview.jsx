import { useEffect, useId, useRef, useState } from "react";
import { createGarageRenderer } from "./GaragePreviewRenderer.js";
import "./garage-preview.css";

const EMPTY_FRAME = Object.freeze({ values: Object.freeze({}) });

function byteValue(frame, channel) {
  return Math.max(0, Math.min(255, Number(frame?.values?.[channel]) || 0));
}

function fallbackRows(patch, frame) {
  return patch.fixtures.map((fixture) => {
    const active = fixture.channels.reduce(
      (peak, channel) =>
        Math.max(peak, byteValue(frame, channel.channel) / 255),
      0,
    );
    return {
      fixture,
      active,
      swatch:
        fixture.kind === "pixels"
          ? `rgb(${byteValue(frame, fixture.channelStart)} ${byteValue(frame, fixture.channelStart + 1)} ${byteValue(frame, fixture.channelStart + 2)})`
          : fixture.kind === "uv"
            ? "rgb(117 12 255)"
            : undefined,
    };
  });
}

export function GaragePreview({
  patch,
  frame = EMPTY_FRAME,
  selectedFixtureId = null,
  onSelectFixture,
}) {
  const canvasRef = useRef(null);
  const rendererRef = useRef(null);
  const onSelectFixtureRef = useRef(onSelectFixture);
  const detailsId = useId();
  const [status, setStatus] = useState({ state: "loading", detail: "" });
  const rows = fallbackRows(patch, frame);
  const selected =
    patch.fixtures.find((fixture) => fixture.id === selectedFixtureId) ??
    patch.fixtures[0];

  useEffect(() => {
    onSelectFixtureRef.current = onSelectFixture;
  }, [onSelectFixture]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !patch) return undefined;
    let current = null;
    try {
      current = createGarageRenderer(canvas, patch, {
        onSelectFixture(fixtureId) {
          onSelectFixtureRef.current?.(fixtureId);
        },
        onStatus(state, detail) {
          setStatus({ state, detail });
        },
      });
      rendererRef.current = current;
    } catch (error) {
      setStatus({
        state: "unavailable",
        detail:
          error?.message?.startsWith("Error creating WebGL context")
            ? "WebGL is unavailable. Fixture levels and the patch remain below."
            : `Preview unavailable: ${error?.message ?? "unknown renderer error"}`,
      });
      canvas.dataset.webgl = "unavailable";
    }
    return () => {
      current?.dispose();
      rendererRef.current = null;
    };
  }, [patch]);

  useEffect(() => {
    rendererRef.current?.render({ frame, selectedFixtureId });
  }, [frame, selectedFixtureId]);

  const fallbackVisible =
    status.state === "unavailable" || status.state === "lost";
  return (
    <details
      className="garage-preview-card"
      data-selected-fixture={selected?.id ?? ""}
      open
    >
      <summary>
        <span>
          <strong>Garage preview</strong>
          <small>
            {patch.fixtures.length} fixtures · {patch.channels.length.toLocaleString()} channels
          </small>
        </span>
        <span aria-hidden="true" className="garage-preview-chevron" />
      </summary>
      <div className="garage-preview-body">
        <div className="garage-preview-stage">
          <canvas
            aria-describedby={detailsId}
            aria-label="Abstract cutaway view of the compact garage show"
            data-testid="garage-canvas"
            ref={canvasRef}
          />
          {fallbackVisible && (
            <div className="garage-preview-fallback" role="status">
              <strong>Compact fallback</strong>
              <span>{status.detail}</span>
              <div className="garage-fallback-lights">
                {rows.map(({ fixture, active, swatch }) => (
                  <button
                    aria-label={`Select ${fixture.name}`}
                    data-fixture-id={fixture.id}
                    key={fixture.id}
                    onClick={() => onSelectFixture?.(fixture.id)}
                    style={{
                      "--garage-level": active,
                      "--garage-swatch": swatch ?? "var(--cyan)",
                    }}
                    type="button"
                  >
                    <span>{fixture.name}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
          <div
            aria-hidden={!status.detail}
            className="garage-preview-status"
            data-state={status.state}
            role={status.detail ? "status" : undefined}
          >
            {status.detail}
          </div>
        </div>
        <p className="garage-preview-note" id={detailsId}>
          Abstract preview · no strobe flashes
          {selected ? ` · ${selected.name}` : ""}
        </p>
      </div>
    </details>
  );
}
