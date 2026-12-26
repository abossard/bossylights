import { createMemo, Index } from "solid-js";
import { engineGone } from "./kit/situations";
import type { Levels, ProjectOutput } from "./engine-api";
import { litChannels, sentChannels } from "./picture";

/**
 * This view shows the value on each light. It draws the frame bytes of the last picture. The outputs send these bytes (DP5.1, #634).
 * It has one grid for each universe and one cell for each channel. A higher byte gives a brighter cell.
 * A hatched cell is a channel that no output sends. The list under the grid names each sent channel that is not at 0, with its byte.
 * When no output sends a channel, the list says so and names each channel that is not at 0.
 * When the engine is not connected, the view says so and shows the last frame that the engine sent. After a quit it says only that: no output sends that frame.
 */
export function FrameView(props: { frame: Levels[]; outputs: Array<ProjectOutput | null>; connected: boolean; stopped: boolean }) {
  /** Each cell reads it, so it changes only with the numbers: else each picture draws all cells again. */
  const sent = createMemo(() => sentChannels(props.outputs, props.frame.length), [], { equals: (was, now) => was.join() === now.join() });
  const none = () => sent().every((count) => count === 0);
  const bytes = () =>
    litChannels(props.frame)
      .filter(({ universe, address }) => none() || address <= (sent()[universe - 1] ?? 0))
      .map(({ universe, address, value }) => `${universe}/${address} ${value}`)
      .join(" · ") || "Every channel at 0";
  const note = () => (none() ? "No output sends a channel. " : "");
  const text = () => {
    if (props.stopped) return engineGone(true);
    if (props.frame.length === 0) return "No frame from the engine yet";
    return props.connected ? `${note()}${bytes()}` : `${engineGone(false)}. ${note()}The last frame it sent: ${bytes()}`;
  };
  return (
    <section aria-label="Frame" class="frame" classList={{ "is-gone": !props.connected }} data-testid="frame">
      <Index each={props.frame}>
        {(levels, u) => (
          <div class="frame-universe" aria-hidden="true">
            <span class="frame-name">U{u + 1}</span>
            <div class="frame-grid">
              <Index each={levels()}>
                {(value, a) => (
                  <span class="frame-cell" data-channel={`${u + 1}/${a + 1}`} data-value={value()} data-sent={String(a < (sent()[u] ?? 0))} style={{ "--v": value() / 255 }} />
                )}
              </Index>
            </div>
          </div>
        )}
      </Index>
      <p class="frame-lit label" data-testid="frame-lit">
        {text()}
      </p>
    </section>
  );
}
