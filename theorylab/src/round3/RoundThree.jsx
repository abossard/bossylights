import { createMemo, createSignal, For } from "solid-js";
import { Button, Fader, Field, named, Picker, XY } from "../../../ui/src/kit/index.ts";
import { Rate } from "../round/Round.jsx";
import { place, ratings } from "../round/ratings.js";
import { DESK_LAYOUTS, VIEW_NAMES } from "./layouts.js";
import { CHANGES, ELEMENTS, GROUPS, guide3, PATH, QUESTIONS, RATED } from "./path.js";
import "./round.css";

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

// The tokens: each colour has one job.
const COLOURS = [
  ["var(--bg)", "Ground", "The dark room. A view is a flat panel on it."],
  ["var(--paper)", "Paper", "What you selected, the layout that shows, and a tool that is on."],
  ["var(--layer-manual)", "Pink", "What the programmer holds, and a layout with a change that is not stored."],
  ["var(--danger)", "Red", "Blackout, Remove and a refusal."],
  ["var(--ok)", "Green", "An output that runs, and what the desk stored."],
  ["#e08a14", "Own colour", "A cue stack that plays fills its control with its own colour."],
];
const SIZES = [["Target", "44 px"], ["View head", "30 px"], ["Gap", "8 px"], ["Text", "15 px and 13 px"], ["Bar", "76 px"], ["Tool line", "40 px"], ["Options", "232 to 288 px"]];
const RULES = [
  "The desk is a grid of columns and rows. Each layout has its own grid: 12 by 8 at first.",
  "A region is a place on the grid: column, row, columns, rows, as a control on a page of Execute.",
  "A view fills one region. A view shows one time in a layout at most.",
  "The size of the region gives how much the view shows. One row is a strip. A small region is compact.",
  "The bar is pinned: Blackout, the layout buttons, the programmer with Release, and the Grand Master. Arrange does not take them.",
  "Options never open on the grid. One region at the right edge shows the options of the tool that is on.",
  "One tool is on at a time. The edge of the desk shows it in paper. Blackout shows in red.",
  "A layout is data: a short text in the show file. The desk reads it.",
];

// One layout of the desk as a small picture, drawn from its data.
function Thumb(props) {
  const l = props.layout;
  return (
    <figure class="r3t-thumb">
      <div class="r3t-grid" style={{ "grid-template-columns": `repeat(${l.columns}, 1fr)`, "grid-template-rows": `repeat(${l.rows}, 1fr)` }}>
        <For each={l.regions}>{(r) => <span style={{ "grid-column": `${r.at[0]} / span ${r.at[2]}`, "grid-row": `${r.at[1]} / span ${r.at[3]}` }}>{VIEW_NAMES[r.view]}</span>}</For>
      </div>
      <div class="r3t-bar"><i>Blackout</i><i>Layouts</i><i>Programmer</i><i>Grand Master</i></div>
      <figcaption>{l.name}</figcaption>
    </figure>
  );
}

function Language() {
  const [fader, setFader] = createSignal(60);
  const [toggle, setToggle] = createSignal(true);
  const [pick, setPick] = createSignal("Normal");
  const [xy, setXy] = createSignal([40, 60]);
  const text = JSON.stringify(DESK_LAYOUTS[0], null, 1).replace(/\[\s+(\d+),\s+(\d+),\s+(\d+),\s+(\d+)\s+\]/g, "[$1, $2, $3, $4]");
  return (
    <div class="r3t-lang">
      <div class="r3t-block">
        <h4>Tokens: a colour has one job</h4>
        <ul class="r3t-colours"><For each={COLOURS}>{([colour, name, job]) => <li><i style={{ background: colour }} /><b>{name}</b><span>{job}</span></li>}</For></ul>
        <p class="r3t-type"><b class="r3t-display">Big Shoulders Display</b> gives each name and each number. <span>Archivo gives the text.</span></p>
        <ul class="r3t-sizes"><For each={SIZES}>{([name, value]) => <li><span>{name}</span><b>{value}</b></li>}</For></ul>
      </div>
      <div class="r3t-block">
        <h4>Components: the kit of the real desk</h4>
        <div class="r3t-kit">
          <Button label="Button" onPress={() => {}} />
          <Button kind="toggle" label="Toggle" state={toggle() ? "on" : "off"} onPress={() => setToggle(!toggle())} />
          <Button filled colour="manual" label="Record" onPress={() => {}} />
          <Button colour="danger" label="Remove" onPress={() => {}} />
          <Button label="Off" off="A control that is off gives its reason" onPress={() => {}} />
          <Picker kind="segments" size="small" label="Priority level" options={named(["Low", "Normal", "High"])} picked={pick()} onPick={setPick} />
          <Field kind="text" label="Layout name" value="My show" saves="enter or leave" onText={() => {}} />
          <Fader label="Fader" most={100} value={fader()} onChange={setFader} />
          <XY label="XY pad" across={xy()[0]} up={xy()[1]} onChange={(x, y) => setXy([x, y])} />
        </div>
        <p>The parts of the desk: a view head with the name of the view, a layout button, a selection button with the live colour of the fixture, a palette, and the cover of Arrange.</p>
      </div>
      <div class="r3t-block">
        <h4>Layout grammar: 8 rules</h4>
        <ol class="r3t-rules"><For each={RULES}>{(rule) => <li>{rule}</li>}</For></ol>
        <pre class="r3t-data" aria-label="The layout Show as data">{text}</pre>
      </div>
      <div class="r3t-block">
        <h4>The 6 layouts of the desk, from their data</h4>
        <div class="r3t-thumbs"><For each={DESK_LAYOUTS}>{(l) => <Thumb layout={l} />}</For></div>
      </div>
    </div>
  );
}

export function RoundThree(props) {
  const done = createMemo(() => IDS.filter((id) => ratings[id]?.score).length);
  const open = (step) => { guide3.goStep(step); props.onOpen("round-3"); };
  return (
    <article class="round">
      <header class="round-top">
        <h2>Desk layout round 3</h2>
        <p>Round 3 is the last layout round. You change a layout in the desk itself. Try the desk on the garage rig. Rate each element from 1 to 5 and write a comment. A press on the same number removes the rating.</p>
        <p class="round-state" data-place={place()}>
          <i class="k-lamp" data-colour={place() === "artifact" ? "ok" : place() === "browser" ? "warn" : "plain"} />
          {place() === "artifact" ? "Each rating is saved in the artifact." : place() === "browser" ? "Each rating is saved in this browser only." : "Loading the saved ratings."}
          <b>{done()} of {IDS.length} rated</b>
        </p>
      </header>

      <section>
        <h3><span class="step">1</span>What changed from round 2, and why</h3>
        <ul class="elements">
          <For each={CHANGES}>{([title, text, why], i) => <li class="element r2-change"><div class="element-text"><h4>{i() + 1}. {title}</h4><p>{text}</p><p class="r3t-why">From: {why}</p></div></li>}</For>
        </ul>
      </section>

      <section>
        <h3><span class="step">2</span>The guided path</h3>
        <p>Open the desk. Do the steps in this order. The guide stays on the desk with the step and its ratings.</p>
        <div class="round-go"><Button label="Open the Round 3 desk" filled onPress={() => open(0)} /></div>
        <ol class="r2-path">
          <For each={PATH}>{([title, text], i) => <li><b>{title}.</b> {text} <button type="button" class="r2-step-open" onClick={() => open(i())}>Open at this step</button></li>}</For>
        </ol>
      </section>

      <section>
        <h3><span class="step">3</span>The design language</h3>
        <p>The final language of the desk: the tokens, the components and the layout grammar. The Round 3 desk uses only these.</p>
        <Language />
      </section>

      <section>
        <h3><span class="step">4</span>Rate the elements</h3>
        <For each={GROUPS}>
          {([name, ids]) => (
            <>
              <h4 class="r3t-group">{name}</h4>
              <ul class="elements"><For each={ids}>{(id) => <Element id={id} />}</For></ul>
            </>
          )}
        </For>
      </section>

      <section>
        <h3><span class="step">5</span>Open questions</h3>
        <p>Write your answer as a comment. The rating shows how much you agree with the recommendation.</p>
        <ul class="elements">
          <For each={QUESTIONS}>{(id) => <Element id={id} />}</For>
        </ul>
      </section>
    </article>
  );
}
