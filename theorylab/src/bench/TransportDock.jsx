import { Button, offWith } from "../../../ui/src/kit/index.ts";
import { frameTimecode } from "../engine/clock.js";
import { useLab } from "../state/solid.js";
import { labStore } from "../state/store.js";

export function TransportDock() {
  const timeline = useLab(labStore, (s) => s.timeline);
  const running = useLab(labStore, (s) => s.running);
  const lab = labStore.getState;
  const performance = () => timeline().present.performance;
  const atStart = () => (timeline().cursor === 0 ? "At start" : undefined);
  const atTail = () =>
    timeline().cursor === timeline().snapshots.length - 1 ? "At end" : undefined;

  return (
    <aside class="transport-dock" aria-label="Time travel controls">
      <div class="transport-meta">
        <span>
          <small>Timecode</small>
          <strong>
            {frameTimecode(
              performance().timeMs + (performance().timecodeOffsetMs ?? 0),
              performance().timecodeFps,
            )}
          </strong>
        </span>
        <span>
          <small>Beat</small>
          <strong>{performance().beat.toFixed(3)}</strong>
        </span>
        <span>
          <small>Snapshot</small>
          <strong>
            {timeline().cursor + 1}/{timeline().snapshots.length}
          </strong>
        </span>
      </div>

      <div class="transport-actions">
        <span data-testid="first-tick">
          <Button
            label="First snapshot"
            glyph="|<"
            {...offWith(atStart())}
            onPress={() => lab().travel(0)}
          />
        </span>
        <span data-testid="step-back">
          <Button
            label="Step backward"
            glyph="-1"
            {...offWith(atStart())}
            onPress={() => lab().stepBack()}
          />
        </span>
        <span data-testid="play-pause">
          <Button
            label={running() ? "Pause" : "Play"}
            says={running() ? "Pause ticks" : "Play ticks"}
            holds={["Pause", "Play"]}
            filled
            onPress={() => lab().toggleRunning()}
          />
        </span>
        <span data-testid="step-forward">
          <Button
            label="Step forward"
            glyph="+1"
            onPress={() => lab().stepForward()}
          />
        </span>
        <span data-testid="last-tick">
          <Button
            label="Latest snapshot"
            glyph=">|"
            {...offWith(atTail())}
            onPress={() => lab().travel(timeline().snapshots.length - 1)}
          />
        </span>
      </div>

      <div class="transport-emergency">
        <Button
          kind="toggle"
          label="Blackout"
          colour="danger"
          state={performance().blackout.latched ? "on" : "off"}
          onPress={() =>
            lab().dispatch({
              type: "SetBlackoutLatch",
              on: !performance().blackout.latched,
            })
          }
        />
        <Button
          label="Release manual"
          onPress={() => lab().dispatch({ type: "Release" })}
        />
      </div>
    </aside>
  );
}
