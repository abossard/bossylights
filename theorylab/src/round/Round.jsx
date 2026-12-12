import { createMemo, For, Show } from "solid-js";
import { Button } from "../../../ui/src/kit/index.ts";
import { place, rate, ratings } from "./ratings.js";
import "./round.css";

// One element that the owner rates: 5 pads and a comment. `ends` names the two ends of the scale.
export function Rate(props) {
  const mine = () => ratings[props.id] ?? { score: 0, comment: "" };
  const ends = () => props.ends ?? ["Poor", "Good"];
  return (
    <div class="rate" data-compact={props.compact ? "" : undefined} data-rated={mine().score ? "" : undefined}>
      <div class="rate-pads" role="radiogroup" aria-label={`Rating of ${props.label}`}>
        <span class="rate-end">{ends()[0]}</span>
        <For each={[1, 2, 3, 4, 5]}>
          {(n) => (
            <button type="button" role="radio" class="rate-pad" aria-checked={mine().score === n ? "true" : "false"} data-lit={mine().score >= n && !props.ends ? "" : undefined} onClick={() => rate(props.id, { score: mine().score === n ? 0 : n })}>{n}</button>
          )}
        </For>
        <span class="rate-end">{ends()[1]}</span>
      </div>
      <textarea id={`comment-${props.id}`} class="rate-comment" rows="1" placeholder="Comment" aria-label={`Comment on ${props.label}`} value={mine().comment ?? ""} onInput={(e) => rate(props.id, { comment: e.currentTarget.value })} />
    </div>
  );
}

function Element(props) {
  return (
    <li class="element">
      <div class="element-text">
        <h4>{props.title}</h4>
        <p>{props.children}</p>
      </div>
      <Rate id={props.id} label={props.title} ends={props.ends} />
    </li>
  );
}

const SCREENS = [
  ["busk", "Busk a show", "A: the view Execute. B: the layout Show. Start 3 cue stacks, move a group master, tap Blackout, hold Blackout."],
  ["programmer", "Programmer", "A: the view Programmer. B: the layout Program. Select LED Matrix, set the intensity, press a colour palette, press Record."],
  ["patch", "Patch", "A: the view Patch. B: the layout Patch. Look at each universe. Press a fixture in the list."],
  ["outputs", "Outputs", "A: the view Outputs. B: the layout Outputs. Set Debug mode to on, then start a cue stack."],
  ["why", "Why", "Start Sodium tide. In the Patch, select universe 2 and press a channel. Then set a programmer value on the same group."],
  ["visualizer", "Visualizer", "A: the view Visualizer. B: the layout Stage. Change the camera. Busk from the small Execute in B."],
];
const IDS = [
  "desk-fable", "desk-gemini", "desk-a", "desk-b",
  ...SCREENS.flatMap(([id]) => [`a-${id}`, `b-${id}`]),
  "lang-colour", "lang-size", "lang-region", "lang-sizes", "lang-data", "lang-pin", "lang-edge", "lang-fault", "lang-selection",
  "word-layout", "word-view", "word-masters", "word-outputs",
  "axis-place", "axis-density", "axis-input", "axis-options",
  "q-names", "q-store", "q-input", "q-midi",
];

export function Round(props) {
  const done = createMemo(() => IDS.filter((id) => ratings[id]?.score).length);
  const open = (source) => <Button label={`Open ${source[1]}`} filled onPress={() => props.onOpen(source[0])} />;
  return (
    <article class="round">
      <header class="round-top">
        <h2>Desk layout round 1</h2>
        <p>Try 4 desks on the same garage rig. Rate each element from 1 to 5 and write a comment. A press on the same number removes the rating.</p>
        <p class="round-state" data-place={place()}>
          <i class="k-lamp" data-colour={place() === "artifact" ? "ok" : place() === "browser" ? "warn" : "plain"} />
          {place() === "artifact" ? "Each rating is saved in the artifact." : place() === "browser" ? "Each rating is saved in this browser only." : "Loading the saved ratings."}
          <b>{done()} of {IDS.length} rated</b>
        </p>
      </header>

      <section>
        <h3><span class="step">1</span>The rig and the show</h3>
        <p>Open the Stage. Press Play show. The show "Sodium and steel" plays 10 minutes on the garage rig: a mover, a ball, a UV wash, a strobe, haze and the LED Matrix. Change the camera. This is what each desk must be able to play.</p>
        <div class="round-go"><Button label="Open the Stage" onPress={() => props.onTab("Stage")} /></div>
      </section>

      <section>
        <h3><span class="step">2</span>The bake-off: Fable and Gemini</h3>
        <p>Two desks for the APC mini mk2 from issue 386. The screen shows the controller. Look for: how fast you find a control, how the desk shows what your hand holds, and how it teaches itself.</p>
        <ul class="elements">
          <li class="element">
            <div class="element-text">
              <h4>Fable: "White is you"</h4>
              <p>A column is one fixture. Follow the ringed pad of the guide. Press "Show me" for one step, or "Watch it all". Then press "Example show" and play. The pads above a fader show your hand in white.</p>
              {open(["fable", "the Fable desk"])}
            </div>
            <Rate id="desk-fable" label="the Fable desk" />
          </li>
          <li class="element">
            <div class="element-text">
              <h4>Gemini: "The Magnetic Matrix"</h4>
              <p>Press the jobs 1 to 7 above the grid, in order: Lock fixture, Tune + Catch, Save setup, Build look, Manage look, Beat & timeline, Run Go / Back. Each job shows the pads that you need. Then press Play.</p>
              {open(["gemini", "the Gemini desk"])}
            </div>
            <Rate id="desk-gemini" label="the Gemini desk" />
          </li>
        </ul>
      </section>

      <section>
        <h3><span class="step">3</span>Concept A and concept B</h3>
        <p>Two opposite layouts of the full desk, made from one layout language. Each has its own Visualizer, so the 3D stage is part of the layout. The cue stacks are the parts of "Sodium and steel".</p>
        <ul class="elements">
          <li class="element">
            <div class="element-text">
              <h4>Concept A: Fixed desk</h4>
              <p>Each thing has one place. The status line, the view buttons, the Visualizer, the Masters, Running and Blackout do not move. Only the main region changes. It is dense. The faders are below the columns of Execute, as on the APC mini mk2.</p>
              {open(["concept-a", "concept A"])}
            </div>
            <Rate id="desk-a" label="concept A" />
          </li>
          <li class="element">
            <div class="element-text">
              <h4>Concept B: Free workspace</h4>
              <p>The desk is a grid of 12 by 8 cells. A layout puts views on the cells. Layout buttons recall a layout. Press Move, a view, then a second view: they change places. The layout Data shows the layout as text that you can change. It is sparse, with large targets.</p>
              {open(["concept-b", "concept B"])}
            </div>
            <Rate id="desk-b" label="concept B" />
          </li>
        </ul>
        <h4 class="round-sub">The same 6 screens in each concept</h4>
        <ul class="screens">
          <For each={SCREENS}>
            {([id, name, text]) => (
              <li>
                <div class="element-text"><h4>{name}</h4><p>{text}</p></div>
                <div class="pair"><span class="tag">A</span><Rate id={`a-${id}`} label={`${name} in concept A`} /></div>
                <div class="pair"><span class="tag">B</span><Rate id={`b-${id}`} label={`${name} in concept B`} /></div>
              </li>
            )}
          </For>
        </ul>
      </section>

      <section>
        <h3><span class="step">4</span>The layout language</h3>
        <p>Concept A and concept B use the same parts. Only the layout data and the density are different.</p>
        <div class="swatches" aria-hidden="true">
          <span style={{ background: "#0f0e0c" }}>Room</span><span style={{ background: "var(--bg)" }}>Region</span><span style={{ background: "var(--s2)" }}>Control</span>
          <span style={{ background: "var(--paper)", color: "var(--ink)" }}>Selected</span><span style={{ background: "var(--layer-manual)", color: "var(--ink)" }}>By hand</span>
          <span style={{ background: "var(--danger)", color: "var(--ink)" }}>Blackout</span><span style={{ background: "#e08a14", color: "var(--ink)" }}>Colour of a cue stack</span>
        </div>
        <ul class="elements">
          <Element id="lang-colour" title="Colour has one job each">Paper shows what is selected. Pink shows what the programmer holds. Red is Blackout, Remove and a refusal. A cue stack that plays fills its button with its own colour. A cue stack that is ready shows a thin bar of that colour. The screen stays dark for a dark room.</Element>
          <Element id="lang-size" title="Two densities from one set of sizes">Dense: targets of 30 px, text of 13 px, gaps of 2 px. Sparse: targets of 52 px, text of 15 px, gaps of 8 px. One setting on the desk changes each view.</Element>
          <Element id="lang-region" title="Desk, region, view">The desk is a grid. A region is a place on the grid: column, row, columns, rows, as a control on a page of Execute. A view fills one region. A view head gives the name of the view.</Element>
          <Element id="lang-sizes" title="A view has three sizes">Strip is one line. Compact shows the controls for a show. Full shows all. Example: the Programmer is a strip in the bar of B, compact beside Execute in A, and full in its own view.</Element>
          <Element id="lang-data" title="A layout is data">A layout is a short text: the columns and rows of the desk, then one line for each region. The desk reads it. Change the text in the view Layout (A: Show file, B: Data) and the desk changes.</Element>
          <Element id="lang-pin" title="Pinned regions">Blackout, the Grand Master, the state of the programmer and the switch of views are in each layout, at the same place. Move does not take them.</Element>
          <Element id="lang-edge" title="The edge of the desk shows a state">A latched tool (Move, Remove, Cue stack options) gives the desk a paper edge and a line in the status. Blackout gives a red edge. You see it from each view.</Element>
          <Element id="lang-fault" title="A fault shows on its view only">When one view has no data, that view says so. The other views continue. This follows the review of the UI picture.</Element>
          <Element id="lang-selection" title="One selection for the desk">The selected fixtures and the selected channel belong to the desk, not to a view. The Patch sets the channel. Why and the DMX monitor read it. This follows the review of the Patch fields.</Element>
        </ul>
        <h4 class="round-sub">New words for the glossary</h4>
        <ul class="elements">
          <Element id="word-layout" title="Layout">A saved set of regions with their views. You recall it with a layout button. MagicQ word: Layout.</Element>
          <Element id="word-view" title="View">One part of the desk with one job, for example Execute or Patch. The glossary uses the word in its text, but it is not a term.</Element>
          <Element id="word-masters" title="Masters">The view with the Grand Master and the group masters. Today the UI calls this part Playback, which the glossary does not permit for a view.</Element>
          <Element id="word-outputs" title="Outputs">The view where you add an output and see each output.</Element>
        </ul>
      </section>

      <section>
        <h3><span class="step">5</span>Where the theories disagree</h3>
        <p>For each axis, select the side that you want. 1 is fully A, 5 is fully B, 3 is a mix.</p>
        <ul class="elements">
          <Element id="axis-place" title="Fixed places or free places" ends={["A", "B"]}>A: a control never moves, so the hand learns its place (Fitts, motor memory). B: you arrange the desk for each show (the window model of MagicQ). The risk of B: the same view at 2 places gives slips (Norman). MagicQ itself mixes the two: the hardware is fixed, the screen is free.</Element>
          <Element id="axis-density" title="Dense or sparse" ends={["A", "B"]}>A: all that plays is in one look of the eye (Tufte). B: fewer choices on the screen make each choice faster (Hick-Hyman), but a change of layout is one more step. In a dark room, small text is hard to read at arm length.</Element>
          <Element id="axis-input" title="Hardware first or screen first" ends={["A", "B"]}>A: the MIDI controller is the instrument and the screen gives the names and the state. Small targets are acceptable. B: the screen is the instrument, so each target is large (Fitts). A MacBook has no touch screen.</Element>
          <Element id="axis-options" title="Options in a fixed region or at the control" ends={["A", "B"]}>A: Cue stack options show in the region beside Execute, always at the same place. B: they open on the grid, next to the button. Both keep the latched tools of the decisions (A 23, A 27, A 31).</Element>
        </ul>
      </section>

      <section>
        <h3><span class="step">6</span>Open questions</h3>
        <p>Write your answer as a comment. The rating shows how much you agree with the recommendation.</p>
        <ul class="elements">
          <Element id="q-names" title="Can you name a cue stack?">The concepts show names such as "Sodium tide". Today Record gives "Cue stack 5" (A 18) and no rename. Recommendation: add a name field to the Cue stack options.</Element>
          <Element id="q-store" title="Where does a layout live?">Recommendation: the desk has its own layouts, and a show file can hold layouts that replace them, as in MagicQ.</Element>
          <Element id="q-input" title="Which input do you use at the night?">Trackpad, a touch screen, or only the MIDI controller? Recommendation: decide this first. It selects the density.</Element>
          <Element id="q-midi" title="What do the 9 faders of the APC mini mk2 control?">Concept A assumes 5 group masters, the Haze fader, 2 free faders and the Grand Master. Recommendation: keep this, and let Learn change it.</Element>
        </ul>
      </section>
    </article>
  );
}
