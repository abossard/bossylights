import { createMemo, For } from "solid-js";
import { Button } from "../../../ui/src/kit/index.ts";
import { Rate } from "../round/Round.jsx";
import { place, ratings } from "../round/ratings.js";
import { goStep } from "./Guide.jsx";
import { ELEMENTS, PATH, QUESTIONS, RATED } from "./path.js";
const IDS = [...RATED, ...QUESTIONS];

function Element(props) {
  const [title, text] = ELEMENTS[props.id];
  return (
    <li class="element">
      <div class="element-text">
        <h4>{title}</h4>
        <p>{text}</p>
      </div>
      <Rate id={props.id} label={title} />
    </li>
  );
}

const CHANGES = [
  ["Concept B is the base", "Concept A stops. The free workspace with layout buttons stays."],
  ["Execute has more controls", "A page holds faders of cue stacks, Go and Back, Tap tempo, an XY pad, colour palettes and a group master."],
  ["The APC mini mk2 is the Programmer", "When you connect it, the Programmer shows the APC. A ring shows the pad for your last change on the screen."],
  ["The Gemini order", "The fixture selection is at the bottom. The attribute rail is at the right."],
  ["More fidelity in the Programmer", "Real units, a colour picker, Fine for position, the wheels with their QXF names, FX, and each channel."],
  ["Why shows more", "Each source with its priority level, the reason, how long it is on, and how it started. Then the masters and 60 s of the value."],
  ["A lighter Visualizer", "2D or 3D. 3D draws at 30 frames a second at most with pixel ratio 1. A Visualizer that does not show draws nothing."],
  ["MIDI first, mappable", "In the Programmer, the full controller is the control surface. In the other layouts it mirrors the page of Execute. Learn maps a control. Learn is not in the Lab."],
  ["Names and stored layouts", "A cue stack has a name. Store layout adds a layout button. The layout stays after a reload."],
  ["Options in a fixed region", "The Cue stack options show at the right edge, not on the grid."],
];

export function RoundTwo(props) {
  const done = createMemo(() => IDS.filter((id) => ratings[id]?.score).length);
  return (
    <article class="round">
      <header class="round-top">
        <h2>Desk layout round 2</h2>
        <p>Round 2 builds on concept B. Try the desk on the garage rig. Rate each element from 1 to 5 and write a comment. A press on the same number removes the rating.</p>
        <p class="round-state" data-place={place()}>
          <i class="k-lamp" data-colour={place() === "artifact" ? "ok" : place() === "browser" ? "warn" : "plain"} />
          {place() === "artifact" ? "Each rating is saved in the artifact." : place() === "browser" ? "Each rating is saved in this browser only." : "Loading the saved ratings."}
          <b>{done()} of {IDS.length} rated</b>
        </p>
      </header>

      <section>
        <h3><span class="step">1</span>What changed from round 1</h3>
        <ul class="elements">
          <For each={CHANGES}>{([title, text], i) => <li class="element r2-change"><div class="element-text"><h4>{i() + 1}. {title}</h4><p>{text}</p></div></li>}</For>
        </ul>
      </section>

      <section>
        <h3><span class="step">2</span>The guided path</h3>
        <p>Open the desk. Do the steps in this order. The tab Round 2 stays open with your ratings.</p>
        <div class="round-go"><Button label="Open the Round 2 desk" filled onPress={() => { goStep(0); props.onOpen("round-2"); }} /></div>
        <ol class="r2-path">
          <For each={PATH}>{([title, text], i) => <li><b>{title}.</b> {text} <button type="button" class="r2-step-open" onClick={() => { goStep(i()); props.onOpen("round-2"); }}>Open at this step</button></li>}</For>
        </ol>
      </section>

      <section>
        <h3><span class="step">3</span>Rate the elements</h3>
        <ul class="elements">
          <For each={RATED}>{(id) => <Element id={id} />}</For>
        </ul>
      </section>

      <section>
        <h3><span class="step">4</span>Open questions</h3>
        <p>Write your answer as a comment. The rating shows how much you agree with the recommendation.</p>
        <ul class="elements">
          <For each={QUESTIONS}>{(id) => <Element id={id} />}</For>
        </ul>
      </section>
    </article>
  );
}
