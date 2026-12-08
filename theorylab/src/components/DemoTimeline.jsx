import {
  BEATS_PER_BAR,
  DEMO_BAR_COUNT,
  DEMO_BPM,
  DEMO_DURATION_MS,
  demoPosition,
} from "../engine/demo-show.js";

const beatMs = 60_000 / DEMO_BPM;
const ruler = Array.from({ length: 6 }, (_, i) => i * (DEMO_DURATION_MS / 5));

export function DemoTimeline({ cues, onSeek, onTogglePlayback, playing, timeMs }) {
  const { bar, beat } = demoPosition(timeMs);
  const cue = cues.findLast((item) => item.atMs <= timeMs);
  const time = formatElapsed(timeMs);
  const position = timeMs === DEMO_DURATION_MS
    ? `End · ${DEMO_BAR_COUNT} bars`
    : `Bar ${bar} · Beat ${beat}`;

  function handleScrubKey(event) {
    const steps = {
      ArrowLeft: -1,
      ArrowDown: -1,
      ArrowRight: 1,
      ArrowUp: 1,
      PageDown: -BEATS_PER_BAR,
      PageUp: BEATS_PER_BAR,
    };
    const step = steps[event.key];
    if (!step) return;
    event.preventDefault();
    const current = timeMs / beatMs;
    const edge = step < 0 ? Math.ceil(current) : Math.floor(current);
    onSeek((edge + step) * beatMs);
  }

  return (
    <section aria-label="Show timeline" className="show-timeline">
      <div className="show-transport">
        <button
          aria-label={playing ? "Pause show" : "Play show"}
          className="show-play"
          onClick={onTogglePlayback}
          type="button"
        >
          {playing ? "Pause" : "Play"}
        </button>
        <div className="show-position">
          <span className="show-time">
            <strong data-testid="show-elapsed">{time}</strong>
            <small> / {formatElapsed(DEMO_DURATION_MS)}</small>
          </span>
          <span data-testid="show-bar">{position}</span>
        </div>
        <div className="show-meter">
          <strong>{DEMO_BPM} BPM</strong>
          <span>{BEATS_PER_BAR}/4</span>
        </div>
      </div>
      <div aria-hidden="true" className="show-cue-rail">
        {cues.map((item, index) => (
          <span
            className={item === cue ? "is-current" : ""}
            key={item.id}
            style={{
              flexGrow: (cues[index + 1]?.atMs ?? DEMO_DURATION_MS) - item.atMs,
            }}
            title={item.name}
          />
        ))}
      </div>
      <input
        aria-label="Show position"
        aria-valuetext={`${time}, ${position}`}
        className="show-scrubber"
        max={DEMO_DURATION_MS}
        min="0"
        onChange={(event) => onSeek(Number(event.target.value))}
        onKeyDown={handleScrubKey}
        step="1"
        type="range"
        value={timeMs}
      />
      <div aria-hidden="true" className="show-ruler">
        {ruler.map((at) => (
          <span key={at}>
            <b>{formatElapsed(at)}</b>
            <small>{at === DEMO_DURATION_MS ? "End" : `Bar ${demoPosition(at).bar}`}</small>
          </span>
        ))}
      </div>
      <div aria-label="Jump to cue" className="show-cue-jumps" role="group">
        {cues.map((item) => (
          <button
            aria-current={item === cue ? "step" : undefined}
            key={item.id}
            onClick={() => onSeek(item.atMs)}
            title={formatElapsed(item.atMs)}
            type="button"
          >
            {item.name}
          </button>
        ))}
      </div>
    </section>
  );
}

function formatElapsed(timeMs) {
  const totalSeconds = Math.floor(timeMs / 1_000);
  return `${String(Math.floor(totalSeconds / 60)).padStart(2, "0")}:${String(totalSeconds % 60).padStart(2, "0")}`;
}
