import { Show } from "solid-js";
import { Button } from "../../../ui/src/kit/index.ts";

export const DESKS = [
  { source: "fable", name: "Fable", note: "White is you: the pads above a fader show your hand in white." },
  { source: "gemini", name: "Gemini", note: "Magnetic matrix: a red track key opens that fixture on the grid." },
];

// A desk of the #386 bake-off in its own page. Its frames come back to the stage by postMessage.
export function DeskView(props) {
  const desk = () => DESKS.find((d) => d.source === props.desk);
  return (
    <section class="desk" aria-label="Desk">
      <Show
        when={desk()}
        fallback={
          <div class="desk-choose">
            <p>A desk sends its own DMX to the stage. Choose one. The Lab show continues in the background.</p>
            <div class="desk-choices">
              {DESKS.map((d) => (
                <Button label={`Play ${d.name}`} sub={d.note} onPress={() => props.onSource(d.source)} />
              ))}
            </div>
          </div>
        }
      >
        <iframe
          class="desk-frame"
          title={`${desk().name} desk`}
          src={`./desks/${desk().source}.html?dmx`}
        />
      </Show>
    </section>
  );
}
