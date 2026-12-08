import { Button } from "../../../ui/src/kit/index.ts";
import { BEATS_PER_BAR, DEMO_BPM, DEMO_DURATION_MS } from "../engine/demo-show.js";
import { barText, formatElapsed } from "./time.js";

export function Transport(props) {
  const timeMs = () => props.show.state().performance.timeMs;
  return (
    <div class="lab-transport">
      <Button
        label={props.show.playing() ? "Pause show" : "Play show"}
        filled={!props.show.playing()}
        colour="paper"
        onPress={props.show.toggle}
      />
      <span class="lab-clock">
        <strong data-testid="show-elapsed">{formatElapsed(timeMs())}</strong>
        <small> / {formatElapsed(DEMO_DURATION_MS)}</small>
        <span data-testid="show-bar">{barText(timeMs())}</span>
      </span>
      <span class="lab-tempo">
        <strong>{DEMO_BPM}</strong>
        <small>BPM {BEATS_PER_BAR}/4</small>
      </span>
    </div>
  );
}
