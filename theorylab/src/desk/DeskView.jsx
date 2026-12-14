import { Show } from "solid-js";
import { Button, Picker } from "../../../ui/src/kit/index.ts";
import { Rate } from "../round/Round.jsx";

// `own`: the desk has its own Visualizer, so the Lab gives it the full width.
export const DESKS = [
  { source: "round-3", name: "Round 3", rating: "r3-desk", own: true, note: "The final layout: you arrange each layout in the desk, store it and recall it.", tryIt: "Follow the guided path of the tab Round 3. Start with Arrange in the line under the bar." },
  { source: "round-2", name: "Round 2", rating: "r2-desk", own: true, note: "Concept B for show running: faders and Go in Execute, a full Programmer, Why with times.", tryIt: "Follow the guided path of the tab Round 2. Start with the layout Show." },
  { source: "fable", name: "Fable", rating: "desk-fable", note: "White is you: the pads above a fader show your hand in white.", tryIt: "Follow the ringed pad. Then press Example show and play." },
  { source: "gemini", name: "Gemini", rating: "desk-gemini", note: "Magnetic matrix: a red track key opens that fixture on the grid.", tryIt: "Press the jobs 1 to 7 above the grid, in order. Then press Play." },
  { source: "concept-a", name: "Concept A", rating: "desk-a", own: true, note: "Fixed desk: each thing has one place. Dense.", tryIt: "Start 3 cue stacks. Go through the view buttons on the left. Tap Blackout." },
  { source: "concept-b", name: "Concept B", rating: "desk-b", own: true, note: "Free workspace: layouts that you arrange. Sparse.", tryIt: "Go through the layout buttons. Press Move, a view, then a second view." },
];

// A test driver gets the frames only when the page asks for them. A browser of a person sends them always.
const query = navigator.webdriver ? "?dmx" : "";

// A desk in its own page. Its frames come back to the stage by postMessage.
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
        <div class="desk-bar">
          <Picker kind="segments" size="small" label="Desk" options={DESKS.map((d) => ({ name: d.name }))} picked={desk().name} onPick={(name) => props.onSource(DESKS.find((d) => d.name === name).source)} />
          <p class="desk-try"><b>Try: </b>{desk().tryIt}</p>
          <Rate compact id={desk().rating} label={`the ${desk().name} desk`} />
        </div>
        <div class="desk-pan">
          <iframe class="desk-frame" title={`${desk().name} desk`} src={`./desks/${desk().source}.html${query}`} />
        </div>
      </Show>
    </section>
  );
}
