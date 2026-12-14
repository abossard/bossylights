import { createEffect, createMemo, createSignal, For, Index, onCleanup, onMount, Show } from "solid-js";
import { Button, Fader, Field, named, Picker, XY } from "../../../ui/src/kit/index.ts";
import { channelName, attributeOf, fixtureAt, fixtureOf, GROUPS, hasColour, LEVELS, PALETTES, paletteSwatch, POSITIONS, PRESS } from "../concepts/engine.js";
import { garageRig } from "../data/garage.js";
import { Dynamic } from "solid-js/web";
import { mountGarageStage } from "../stage/garage-stage.js";
import { StackButton } from "../concepts/views.jsx";
import { ATTRIBUTES, BEAM, BEATS, capabilityAt, COLOUR_FX, padsOf, POSITION_FX, ringOf, SELECTION } from "./apc.js";
import "./round2.css";

const LAB = "Not in the Lab";
const cells = Array.from({ length: 64 }, (_, i) => ({ col: 1 + (i % 8), row: 1 + Math.floor(i / 8) }));
const pct = (v) => `${Math.round(v * 100)}%`;
const groupOf = (name) => GROUPS.find((g) => g.name === name);

// How long a value is on: "on for 1 min 12 s".
export function onFor(at, now) {
  const s = Math.max(0, Math.floor((now - at) / 1000));
  return s < 60 ? `on for ${s} s` : `on for ${Math.floor(s / 60)} min ${s % 60} s`;
}
// How a value started: by hand, or by the Go of a cue stack with cue timing.
export const startedBy = (x) => (x.by ? `by ${x.by.stack.name}, Cue ${x.by.cue + 1}` : "by hand");

// The live colour and intensity of a fixture, from its DMX values: the small picture on a selection button.
export function lookOf(id, universes) {
  const f = fixtureOf(id);
  const u = universes.get(f.universe);
  const a = f.address - 1;
  const css = (r, g, b) => `rgb(${Math.round(r)},${Math.round(g)},${Math.round(b)})`;
  if (f.line !== undefined) {
    let [r, g, b, n] = [0, 0, 0, 0];
    for (let p = 0; p < 80; p += 8) { const w = u[a + p * 4 + 3]; r += u[a + p * 4] + w * 0.8; g += u[a + p * 4 + 1] + w * 0.8; b += u[a + p * 4 + 2] + w * 0.75; n += 1; }
    const level = Math.min(255, Math.max(r, g, b) / n) / 255;
    return { colour: css(Math.min(255, r / n), Math.min(255, g / n), Math.min(255, b / n)), level };
  }
  if (id === "hero") {
    const wash = u[a + 13];
    const level = Math.max(u[a + 5], wash) / 255;
    return { colour: wash ? css(u[a + 15] + u[a + 18] * 0.8, u[a + 16] + u[a + 18] * 0.8, u[a + 17] + u[a + 18] * 0.75) : u[a + 7] >= 32 && u[a + 7] < 41 ? "rgb(255,150,40)" : u[a + 7] >= 104 && u[a + 7] < 113 ? "rgb(120,190,255)" : "rgb(240,236,225)", level };
  }
  if (id === "ball") {
    let [r, g, b] = [0, 0, 0];
    for (let h = 0; h < 10; h += 1) { const w = u[a + 7 + h * 4 + 3]; r += u[a + 7 + h * 4] + w * 0.8; g += u[a + 8 + h * 4] + w * 0.8; b += u[a + 9 + h * 4] + w * 0.75; }
    return { colour: css(Math.min(255, r / 10), Math.min(255, g / 10), Math.min(255, b / 10)), level: u[a + 5] / 255 };
  }
  if (id === "frost") return { colour: css(Math.min(255, u[a] + u[a + 3] + u[a + 4]), Math.min(255, u[a + 1] + u[a + 3] + u[a + 4]), Math.min(255, u[a + 2] + u[a + 4])), level: Math.max(u[a], u[a + 1], u[a + 2], u[a + 3], u[a + 4]) / 255 };
  if (id === "thunder") return { colour: "rgb(130,60,255)", level: u[a] / 255 };
  return { colour: "rgb(200,200,200)", level: u[a] / 255 };
}

// ---- the calls of the Programmer: the screen, the APC overlay and Execute use the same ones
const made = new WeakMap();
export function act(d) {
  if (made.has(d)) return made.get(d);
  const [fx, setFxDraft] = createSignal({ kind: "tide", a: "Sodium", b: "Steel", beats: 4, size: 0.5 });
  const [channelPage, setChannelPage] = createSignal(0);
  const ring = (attribute, data) => d.set("ring", ringOf(attribute, data));
  const need = (ids) => (ids.length ? true : d.refuse("Select a fixture"));
  const moving = (ids) => ids.filter((id) => fixtureOf(id).pan);
  const a = {
    fx, channelPage, setChannelPage,
    intensity(level, ids = d.state.selection) {
      if (!need(ids)) return;
      d.setValue("intensity", level, ids);
      ring("Intensity", { id: ids[0], value: level });
    },
    colour(rgbw) {
      const ids = d.state.selection.filter((id) => hasColour(fixtureOf(id)));
      if (!ids.length) return d.refuse("Select a fixture with colour");
      d.setValue("colour", rgbw, ids);
      d.set("ring", "");
    },
    palette(name, ids = d.state.selection, index) {
      const coloured = ids.filter((id) => hasColour(fixtureOf(id)));
      if (!coloured.length) return d.refuse(ids.length ? "Select a fixture with colour" : "Select a fixture");
      d.setValue("colour", { palette: name }, coloured);
      ring(index === undefined ? "Colour" : "Palettes", { id: ids[0], palette: name, index });
    },
    position(pan, tilt, ids = d.state.selection) {
      const own = moving(ids);
      if (!own.length) return d.refuse("Select a fixture with pan and tilt");
      d.setValue("position", { pan: Math.max(0, Math.min(1, pan)), tilt: Math.max(0, Math.min(1, tilt)) }, own);
      ring("Position", { pan, tilt });
    },
    positionPalette(name, index) {
      const own = moving(d.state.selection);
      if (!own.length) return d.refuse("Select a fixture with pan and tilt");
      d.setValue("position", { palette: name }, own);
      ring("Palettes", { index });
    },
    beam(key, value, col, row) {
      if (!d.state.selection.includes("hero")) return d.refuse("Select the Mover");
      d.setValue("beam", { ...(d.state.programmer.hero?.beam ?? {}), [key]: value }, ["hero"]);
      ring("Beam", { col, row });
    },
    setFx(change, col, row) {
      const next = { ...fx(), ...change };
      setFxDraft(next);
      if (col !== undefined) ring("FX", { col, row });
      const ids = d.state.selection;
      if (!ids.length) return;
      if (next.kind === "Off") {
        for (const id of ids) {
          if (d.state.programmer[id]?.colour?.fx) d.setValue("colour", undefined, [id]);
          if (d.state.programmer[id]?.position?.fx) d.setValue("position", undefined, [id]);
        }
        return;
      }
      if (COLOUR_FX.includes(next.kind)) {
        const coloured = ids.filter((id) => hasColour(fixtureOf(id)));
        if (!coloured.length) return d.refuse("Select a fixture with colour");
        d.setValue("colour", { fx: next.kind, a: next.a, b: next.b, beats: next.beats, size: Math.max(0.05, next.size) }, coloured);
      } else {
        const own = moving(ids);
        if (!own.length) return d.refuse("Select a fixture with pan and tilt");
        for (const id of own) {
          const at = d.state.programmer[id]?.position;
          const base = at?.palette ? POSITIONS[at.palette] : at ?? { pan: 0.5, tilt: id === "ball" ? 0.42 : 0.3 };
          d.setValue("position", { pan: base.pan, tilt: base.tilt, fx: next.kind, size: [next.size * 0.25, next.kind === "eight" ? next.size * 0.12 : 0], beats: next.beats }, [id]);
        }
      }
    },
    channel(id, offset, value) {
      d.setChannel(id, offset, value);
      ring("Channels", { offset, value });
    },
  };
  made.set(d, a);
  return a;
}

// ---- Execute: a cell holds a button, a fader, Go, Tap tempo, an XY pad, colour palettes or a group master
function ToolCover(props) {
  const d = props.ctx.desk;
  const press = () => {
    const cell = props.cell;
    if (d.state.tool === "Move") return void d.set("moving", d.keyOf(cell));
    if (d.state.tool === "Cue stack options") return cell.stack ? void d.set("optionsOf", cell.stack) : d.refuse("This control has no cue stack.");
    if (d.state.tool === "Remove") return cell.stack ? d.down(cell.stack) : d.refuse("Remove takes a cue stack.");
  };
  return <Show when={d.state.tool}><button type="button" class="r2-cover" aria-label={`${d.state.tool}: this control`} onClick={press} /></Show>;
}

function Cell(props) {
  const d = props.ctx.desk;
  const c = props.cell;
  const picked = () => (d.state.moving === d.keyOf(c) || (d.state.tool === "Cue stack options" && c.stack && d.state.optionsOf === c.stack) ? "" : undefined);
  const stack = () => d.state.stacks[c.stack];
  const body = () => {
    if (c.kind === "fader")
      return (
        <div class="r2-fader" data-on={d.state.running[c.stack] ? "" : undefined} style={{ "--own": paletteSwatch(stack().colour) }}>
          <Fader label={stack().name} most={100} value={stack().fader ?? 0} onChange={(v) => d.fade(c.stack, v)} />
        </div>
      );
    if (c.kind === "master") {
      const i = () => d.state.masters.findIndex((m) => m.group === c.group);
      return <div class="r2-fader r2-master"><Fader label={`Group master ${c.group}`} most={100} value={d.state.masters[i()].level} onChange={(v) => d.set("masters", i(), "level", v)} /></div>;
    }
    if (c.kind === "go") {
      const cue = (i) => stack().cues[i];
      return (
        <div class="r2-go" data-on={d.state.running[c.stack] ? "" : undefined}>
          <span class="r2-go-name">{stack().name}</span>
          <span class="r2-go-cue"><b>{stack().at < 0 ? "No cue" : `Cue ${stack().at + 1} ${cue(stack().at).name}`}</b></span>
          <span class="v-sub">Next: {stack().at + 1 < stack().cues.length ? `Cue ${stack().at + 2} ${cue(stack().at + 1).name}` : "no cue"}</span>
          <div class="r2-go-keys">
            <Button label="Back" onPress={() => d.go(c.stack, -1)} />
            <Button label="Go" filled fires="down" onPress={() => d.go(c.stack, 1)} />
          </div>
        </div>
      );
    }
    if (c.kind === "tap") {
      const beat = () => Math.floor(d.frame().beat) % 4;
      return (
        <div class="r2-tap">
          <span class="v-bpm">{d.state.bpm}<small> BPM</small></span>
          <span class="v-beats" aria-hidden="true"><For each={[0, 1, 2, 3]}>{(n) => <i data-on={beat() === n ? "" : undefined} />}</For></span>
          <Button label="Tap tempo" fires="down" onPress={d.tap} />
        </div>
      );
    }
    if (c.kind === "xy") {
      const ids = groupOf(c.group).fixtures;
      const at = () => { const p = d.state.programmer[ids[0]]?.position; return p?.palette ? POSITIONS[p.palette] : p ?? { pan: 0.5, tilt: 0.3 }; };
      return (
        <div class="r2-xy">
          <XY label={`Position of ${c.group}`} across={Math.round(at().pan * 100)} up={Math.round(at().tilt * 100)} held={d.state.programmer[ids[0]]?.position !== undefined} onChange={(x, y) => act(d).position(x / 100, y / 100, ids)} />
        </div>
      );
    }
    if (c.kind === "colour") {
      const ids = groupOf(c.group).fixtures;
      const now = () => d.state.programmer[ids[0]]?.colour?.palette;
      return (
        <div class="r2-colours">
          <span class="v-label">Colour of {c.group}</span>
          <div class="r2-chips">
            <For each={d.state.palettes.slice(0, 8)}>{(name) => <button type="button" class="r2-chip" data-on={now() === name ? "" : undefined} style={{ "--own": paletteSwatch(name) }} onClick={() => act(d).palette(name, ids)}>{name}</button>}</For>
          </div>
        </div>
      );
    }
    return <StackButton cell={c} ctx={props.ctx} />;
  };
  return (
    <Show when={c.kind} fallback={body()}>
      <div class="r2-cell" data-kind={c.kind} data-picked={picked()} style={{ "grid-column": `${c.col} / span ${c.cols}`, "grid-row": `${c.row} / span ${c.rows}` }}>
        {body()}
        <ToolCover cell={c} ctx={props.ctx} />
      </div>
    </Show>
  );
}

function Execute(props) {
  const d = props.ctx.desk;
  const page = () => d.state.pages[d.state.page];
  const tool = (name) => <Button kind="toggle" size="small" label={name} colour={name === "Remove" ? "danger" : "plain"} state={d.state.tool === name ? "on" : "off"} onPress={() => d.tool(name)} />;
  return (
    <div class="v-execute" data-size={props.size}>
      <Show when={props.size === "full"}>
        <div class="v-bar">
          <Picker kind="tabs" label="Page" options={named(d.state.pages.map((p) => p.name))} picked={page().name} onPick={(name) => d.set("page", d.state.pages.findIndex((p) => p.name === name))} />
          <Button size="small" label="Add page" onPress={d.addPage} />
          <span class="v-gap" />
          {tool("Cue stack options")}
          {tool("Move")}
          {tool("Remove")}
        </div>
      </Show>
      <div class="x-wrap">
        <div class="x-grid">
          <For each={cells}>{(c) => <button type="button" class="x-cell" tabindex="-1" aria-label={`Column ${c.col}, row ${c.row}`} style={{ "grid-column": c.col, "grid-row": c.row }} onClick={() => d.pressCell(c.col, c.row)} />}</For>
          <For each={page().cells}>{(cell) => <Cell cell={cell} ctx={props.ctx} />}</For>
        </div>
      </div>
    </div>
  );
}

// ---- the fixed region at the right edge: Running, or the Cue stack options when that tool is on
export function Running(props) {
  const d = props.ctx.desk;
  const now = () => (d.frame(), Date.now());
  const list = createMemo(() => Object.keys(d.state.running).map((id) => d.state.stacks[id]).filter(Boolean).sort((x, y) => d.state.running[y.id].since - d.state.running[x.id].since));
  return (
    <div class="v-running">
      <div class="v-bar">
        <span class="v-count">{list().length} {list().length === 1 ? "cue stack" : "cue stacks"}</span>
        <span class="v-gap" />
        <Button size="small" filled label="Release all" onPress={d.releaseAll} />
      </div>
      <ul class="v-list r2-running">
        <For each={list()} fallback={<li class="v-note">No cue stack plays.</li>}>
          {(stack) => {
            const run = () => d.state.running[stack.id];
            return (
              <li>
                <i class="v-swatch" style={{ background: paletteSwatch(stack.colour) }} />
                <span class="r2-run-text">
                  <span class="v-name">{stack.name}</span>
                  <span class="v-sub">{stack.cues && stack.at >= 0 ? `Cue ${stack.at + 1} ${stack.cues[stack.at].name} · ` : ""}{stack.level} · {run() ? `${onFor(run().at, now())}, ${startedBy({ by: run().by && { stack: d.state.stacks[run().by.stack], cue: run().by.cue } })}` : ""}{stack.fader !== undefined ? ` · fader ${stack.fader}%` : ""}</span>
                </span>
                <Button size="small" label="Stop" onPress={() => (stack.fader !== undefined ? d.fade(stack.id, 0) : d.stop(stack.id))} />
              </li>
            );
          }}
        </For>
      </ul>
    </div>
  );
}

export function Options(props) {
  const d = props.ctx.desk;
  const stack = () => d.state.stacks[d.state.optionsOf];
  const cell = () => { for (const [page, p] of d.state.pages.entries()) { const c = p.cells.find((x) => x.stack === d.state.optionsOf); if (c) return { ...c, page }; } return null; };
  const step = (cols, rows) => d.size(d.keyOf(cell()), Math.max(1, cols), Math.max(1, rows));
  return (
    <Show when={stack()} fallback={<p class="v-note">Press a button or a fader of a cue stack. Its options show here.</p>}>
      <div class="v-options">
        <Field kind="text" label="Name" value={stack().name} saves="enter or leave" refuse={(t) => (t.trim() ? undefined : "Give a name.")} onText={(t) => d.set("stacks", stack().id, "name", t.trim())} />
        <Picker kind="segments" size="small" label="Priority level" options={named(LEVELS)} picked={stack().level} onPick={(level) => d.set("stacks", stack().id, "level", level)} />
        <Show when={cell() && !cell().kind}>
          <Picker kind="segments" size="small" label="Press" options={named(PRESS)} picked={stack().press} onPick={(press) => (d.state.lock ? d.refuse("Execute is locked.") : d.set("stacks", stack().id, "press", press))} />
        </Show>
        <Show when={stack().cues}>
          <p class="v-label">Cue timing. {stack().cues.length} cues</p>
          <ol class="r2-cues"><For each={stack().cues}>{(cue, i) => <li data-on={stack().at === i() ? "" : undefined}>{cue.name}</li>}</For></ol>
        </Show>
        <Show when={cell()}>
          <div class="v-steps">
            <span class="v-label">Columns</span>
            <Button size="small" glyph="−" label="Fewer columns" onPress={() => step(cell().cols - 1, cell().rows)} />
            <b>{cell().cols}</b>
            <Button size="small" glyph="+" label="More columns" onPress={() => step(cell().cols + 1, cell().rows)} />
            <span class="v-label">Rows</span>
            <Button size="small" glyph="−" label="Fewer rows" onPress={() => step(cell().cols, cell().rows - 1)} />
            <b>{cell().rows}</b>
            <Button size="small" glyph="+" label="More rows" onPress={() => step(cell().cols, cell().rows + 1)} />
          </div>
        </Show>
      </div>
    </Show>
  );
}

function Side(props) {
  return <Show when={props.ctx.desk.state.tool === "Cue stack options"} fallback={<Running {...props} />}><Options {...props} /></Show>;
}

// ---- the Programmer: the fixture selection at the bottom, the attribute rail at the right, one attribute in the centre
const holds = (d, ids, attribute) => ids.some((id) => (attribute ? d.state.programmer[id]?.[attribute] !== undefined : Object.keys(d.state.programmer[id] ?? {}).length));

function Selection(props) {
  const d = props.ctx.desk;
  const pick = (s) => {
    d.select(s.ids);
    const f = fixtureOf(s.ids[0]);
    if (d.state.selection.includes(f.id)) {
      d.set("channel", { universe: f.universe, address: f.address });
      d.set("fixture", f.id);
    }
  };
  return (
    <div class="r2-selection" role="group" aria-label="Fixture selection">
      <For each={SELECTION}>
        {(s, i) => {
          const look = () => lookOf(s.ids[0], d.frame().universes);
          const on = () => s.ids.every((id) => d.state.selection.includes(id));
          return (
            <button type="button" class="r2-pick" aria-pressed={on() ? "true" : "false"} data-hand={holds(d, s.ids) ? "" : undefined} onClick={() => pick(s)}>
              <i class="r2-look" style={{ background: look().colour, opacity: 0.15 + 0.85 * look().level }} />
              <span class="r2-pick-name">{s.name}</span>
              <span class="r2-pick-sub">{pct(look().level)}{i() < 8 && d.state.midi ? ` · APC ${i() + 1}` : ""}</span>
            </button>
          );
        }}
      </For>
    </div>
  );
}

export function Rail(props) {
  const d = props.ctx.desk;
  const key = { Intensity: "intensity", Colour: "colour", Position: "position", Beam: "beam", Channels: "channels" };
  return (
    <div class="r2-rail" role="tablist" aria-label="Attribute">
      <For each={ATTRIBUTES}>
        {(name, i) => (
          <button type="button" role="tab" class="r2-attr" aria-selected={(d.state.attribute ?? "Intensity") === name ? "true" : "false"} data-hand={key[name] && holds(d, d.state.selection, key[name]) ? "" : undefined} onClick={() => d.set("attribute", name)}>
            {name}<Show when={d.state.midi}><small>APC right {i() + 1}</small></Show>
          </button>
        )}
      </For>
    </div>
  );
}

export function rgbToHs([r, g, b]) {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const s = max ? (max - min) / max : 0;
  let h = 0;
  if (max !== min) h = max === r ? (g - b) / (max - min) + (g < b ? 6 : 0) : max === g ? (b - r) / (max - min) + 2 : (r - g) / (max - min) + 4;
  return [(h / 6) * 100, s * 100];
}
export function hsToRgb(h, s) {
  const f = (n) => { const k = (n + (h / 100) * 6) % 6; return 1 - s * Math.max(0, Math.min(k, 4 - k, 1)); };
  return [f(5), f(3), f(1)];
}

export function IntensityPane(props) {
  const d = props.ctx.desk;
  const a = act(d);
  const value = (attribute) => d.programmed(attribute);
  return (
    <div class="r2-pane r2-intensity">
      <Fader label="Intensity" most={100} value={Math.round(100 * (value("intensity") ?? 0))} held={value("intensity") !== undefined} off={props.off} onChange={(v) => a.intensity(v / 100)} />
      <Fader label="Strobe" most={100} value={Math.round(100 * (value("strobe") ?? 0))} held={value("strobe") !== undefined} off={props.off} onChange={(v) => d.setValue("strobe", v / 100)} />
      <div class="r2-quick">
        <span class="v-label">Intensity in steps</span>
        <For each={[1, 0.75, 0.5, 0.25, 0]}>{(v) => <Button size="small" label={pct(v)} onPress={() => a.intensity(v)} />}</For>
      </div>
    </div>
  );
}

export function ColourPane(props) {
  const d = props.ctx.desk;
  const a = act(d);
  const colour = () => { const c = d.programmed("colour"); return Array.isArray(c) ? c : c?.palette ? PALETTES[c.palette] : [0, 0, 0, 0]; };
  const hs = () => rgbToHs(colour());
  const part = (i, v) => a.colour(colour().map((x, j) => (j === i ? v / 100 : x)));
  const store = () => {
    const c = d.programmed("colour");
    if (!c) return d.refuse("Set a colour first.");
    const value = Array.isArray(c) ? c : c.palette ? PALETTES[c.palette] : null;
    if (!value) return d.refuse("An FX is not a colour palette.");
    const name = `Colour palette ${d.state.palettes.length + 1}`;
    d.storePalette(name, [...value]);
    a.palette(name);
  };
  return (
    <div class="r2-pane r2-colour">
      <XY kind="colour" label="Colour" across={Math.round(hs()[0])} up={Math.round(hs()[1])} held={d.programmed("colour") !== undefined} off={props.off} onChange={(h, s) => a.colour([...hsToRgb(h, s / 100), colour()[3]])} />
      <div class="r2-faders">
        <For each={["Red", "Green", "Blue", "White"]}>{(name, i) => <Fader label={name} most={100} value={Math.round(100 * colour()[i()])} held={d.programmed("colour") !== undefined} off={props.off} onChange={(v) => part(i(), v)} />}</For>
      </div>
      <div class="r2-palettes">
        <span class="v-label">Colour palettes</span>
        <div class="r2-chips">
          <For each={d.state.palettes}>{(name) => <button type="button" class="r2-chip" data-on={d.programmed("colour")?.palette === name ? "" : undefined} style={{ "--own": paletteSwatch(name) }} onClick={() => a.palette(name)}>{name}</button>}</For>
        </div>
        <Button size="small" label="Store colour palette" off={props.off} onPress={store} />
      </div>
    </div>
  );
}

export function PositionPane(props) {
  const d = props.ctx.desk;
  const a = act(d);
  const [fine, setFine] = createSignal(null);
  const f = () => d.state.selection.map(fixtureOf).find((x) => x.pan);
  const at = () => { const p = f() && d.state.programmer[f().id]?.position; return p?.palette ? POSITIONS[p.palette] : p ?? { pan: 0.5, tilt: f()?.id === "ball" ? 0.42 : 0.3 }; };
  // Fine: the pad covers one tenth of the range around the place where Fine went on.
  const across = () => (fine() ? 50 + ((at().pan - fine().pan) / 0.1) * 100 : at().pan * 100);
  const up = () => (fine() ? 50 + ((at().tilt - fine().tilt) / 0.1) * 100 : at().tilt * 100);
  const move = (x, y) => (fine() ? a.position(fine().pan + ((x - 50) / 100) * 0.1, fine().tilt + ((y - 50) / 100) * 0.1) : a.position(x / 100, y / 100));
  const off = () => props.off ?? (f() ? undefined : "Select a fixture with pan and tilt");
  return (
    <div class="r2-pane r2-position">
      <XY label="Position" across={Math.round(Math.max(0, Math.min(100, across())))} up={Math.round(Math.max(0, Math.min(100, up())))} held={f() && d.state.programmer[f().id]?.position !== undefined} off={off()} onChange={move} />
      <div class="r2-faders">
        <Fader label="Pan in degrees" most={f()?.pan ?? 540} value={Math.round(at().pan * (f()?.pan ?? 540))} held={f() && d.state.programmer[f().id]?.position !== undefined} off={off()} onChange={(v) => a.position(v / f().pan, at().tilt)} />
        <Fader label="Tilt in degrees" most={f()?.tilt ?? 190} value={Math.round(at().tilt * (f()?.tilt ?? 190))} held={f() && d.state.programmer[f().id]?.position !== undefined} off={off()} onChange={(v) => a.position(at().pan, v / f().tilt)} />
      </div>
      <div class="r2-quick">
        <Button kind="toggle" size="small" label="Fine" off={off()} state={fine() ? "on" : "off"} onPress={() => setFine(fine() ? null : { ...at() })} />
        <span class="v-note">{fine() ? `Fine: a drag is 10 times finer. The pad covers ${Math.round(0.1 * (f()?.pan ?? 540))} degrees of pan.` : "Fine makes a drag 10 times finer."}</span>
        <span class="v-sub">{f() ? `${f().name}: pan ${Math.round(at().pan * f().pan)}°, tilt ${Math.round(at().tilt * f().tilt)}°` : ""}</span>
      </div>
    </div>
  );
}

export function BeamPane(props) {
  const d = props.ctx.desk;
  const a = act(d);
  const beam = () => d.state.programmer.hero?.beam ?? {};
  const off = () => props.off ?? (d.state.selection.includes("hero") ? undefined : "Select the Mover");
  return (
    <div class="r2-pane r2-beam">
      <Show when={off()}><p class="v-note">Only the Mover has a beam. Select the Mover.</p></Show>
      <For each={BEAM}>
        {(b, col) => (
          <div class="r2-beam-row">
            <span class="v-label">{b.name} <span class="v-sub">channel {b.offset + 1}, value {beam()[b.key] ?? 0}: {capabilityAt("hero", b.offset, beam()[b.key] ?? 0)}</span></span>
            <div class="r2-chips">
              <For each={b.choices()}>{(choice, row) => <button type="button" class="r2-chip r2-plain" disabled={!!off()} data-on={beam()[b.key] === choice.value ? "" : undefined} onClick={() => a.beam(b.key, choice.value, col(), row())}>{choice.name}</button>}</For>
            </div>
          </div>
        )}
      </For>
    </div>
  );
}

export function FxPane(props) {
  const d = props.ctx.desk;
  const a = act(d);
  const fx = a.fx;
  const kinds = [...COLOUR_FX, ...POSITION_FX, "Off"];
  return (
    <div class="r2-pane r2-fx">
      <span class="v-label">Kind of FX</span>
      <Picker kind="segments" size="small" label="Kind of FX" options={named(kinds)} picked={fx().kind} onPick={(kind) => a.setFx({ kind }, 0, kinds.indexOf(kind))} />
      <p class="v-note">Tide, run, sparkle and split change the colour. Eight and sweep change the position. Off removes the FX from the selection.</p>
      <For each={[["a", "First colour", 1], ["b", "Second colour", 2]]}>
        {([key, label, col]) => (
          <div class="r2-palettes">
            <span class="v-label">{label}</span>
            <div class="r2-chips">
              <For each={d.state.palettes.slice(0, 8)}>{(name, row) => <button type="button" class="r2-chip" data-on={fx()[key] === name ? "" : undefined} style={{ "--own": paletteSwatch(name) }} onClick={() => a.setFx({ [key]: name }, col, row())}>{name}</button>}</For>
            </div>
          </div>
        )}
      </For>
      <div class="r2-fx-row">
        <span class="r2-labelled"><span class="v-label">Time in beats</span><Picker kind="segments" size="small" label="Time in beats" options={named(BEATS.map((b) => `${b}`))} picked={`${fx().beats}`} onPick={(b) => a.setFx({ beats: Number(b) }, 3, BEATS.indexOf(Number(b)))} /></span>
        <Fader label="Size" most={100} value={Math.round(fx().size * 100)} onChange={(v) => a.setFx({ size: Math.max(5, v) / 100 }, 4, Math.round((1 - v / 100) * 7))} />
      </div>
      <p class="v-sub">{d.state.selection.length ? `The FX goes to ${d.state.selection.length} selected fixtures. Press Record to store it as a cue stack.` : "Select a fixture. Then the FX goes to it."}</p>
    </div>
  );
}

const PER_PAGE = 12;
function ChannelsPane(props) {
  const d = props.ctx.desk;
  const a = act(d);
  const f = () => fixtureOf(d.state.selection[0]);
  const pages = () => (f() ? Math.ceil(f().channels / PER_PAGE) : 0);
  const [page, setPage] = createSignal(0);
  createEffect(() => { f(); setPage(0); });
  createEffect(() => a.setChannelPage(Math.floor((page() * PER_PAGE) / 8)));
  const offsets = () => (f() ? Array.from({ length: Math.min(PER_PAGE, f().channels - page() * PER_PAGE) }, (_, i) => page() * PER_PAGE + i) : []);
  const live = (offset) => d.frame().universes.get(f().universe)[f().address - 1 + offset];
  return (
    <Show when={f()} fallback={<p class="v-note">Select a fixture. Each channel of the first selected fixture shows here.</p>}>
      <div class="r2-pane r2-channels">
        <div class="v-bar">
          <span class="v-label">{f().name}: {f().channels} channels, universe {f().universe}, address {f().address}</span>
          <span class="v-gap" />
          <Show when={pages() > 1}>
            <Button size="small" glyph="‹" label="Channels before" onPress={() => setPage(Math.max(0, page() - 1))} />
            <span class="v-sub">{page() * PER_PAGE + 1} to {Math.min(f().channels, (page() + 1) * PER_PAGE)}</span>
            <Button size="small" glyph="›" label="Channels after" onPress={() => setPage(Math.min(pages() - 1, page() + 1))} />
          </Show>
        </div>
        <div class="r2-channel-faders">
          <Index each={offsets()}>
            {(offset) => {
              const held = () => d.state.programmer[f().id]?.channels?.[offset()];
              const value = () => held() ?? live(offset());
              return (
                <div class="r2-channel">
                  <Fader label={`${offset() + 1} ${channelName(f(), offset())}`} most={255} value={value()} held={held() !== undefined} onChange={(v) => a.channel(f().id, offset(), v)} />
                  <span class="r2-cap" title={capabilityAt(f().id, offset(), value())}>{capabilityAt(f().id, offset(), value()) || attributeOf(f(), offset()) || "No attribute"}</span>
                </div>
              );
            }}
          </Index>
        </div>
        <p class="v-sub">A channel value by hand comes last, after each cue stack. Release removes it.</p>
      </div>
    </Show>
  );
}

export function PalettesPane(props) {
  const d = props.ctx.desk;
  const a = act(d);
  const [used, setUsed] = createSignal(null);
  const list = (names, apply, kind) => (
    <div class="r2-palettes">
      <span class="v-label">{kind}</span>
      <div class="r2-chips">
        <For each={names}>{(name) => <button type="button" class="r2-chip" data-on={used() === name ? "" : undefined} style={{ "--own": PALETTES[name] ? paletteSwatch(name) : "#8a8f99" }} onClick={() => apply(name)}>{name}</button>}</For>
      </div>
    </div>
  );
  return (
    <div class="r2-pane r2-palette-pane">
      <div class="v-bar"><Button kind="toggle" size="small" label="Used by" state={used() !== null ? "on" : "off"} onPress={() => setUsed(used() === null ? "" : null)} /><span class="v-note">{used() === null ? "A press applies the palette to the selection." : "Used by is on: a press shows each cue stack that refers to the palette."}</span></div>
      {list(d.state.palettes, (name) => (used() !== null ? setUsed(name) : a.palette(name, d.state.selection, d.state.palettes.indexOf(name))), "Colour palettes")}
      {list(Object.keys(POSITIONS), (name) => (used() !== null ? setUsed(name) : a.positionPalette(name, 32 + Object.keys(POSITIONS).indexOf(name))), "Position palettes")}
      <Show when={used()}>
        <ul class="v-list"><li class="v-title">Used by {used()}</li><For each={d.usedBy(used())} fallback={<li class="v-note">No cue refers to this palette.</li>}>{(s) => <li>Cue stack {s.number}, Cue 1 <span class="v-sub">{s.name}</span></li>}</For></ul>
      </Show>
    </div>
  );
}

const PANES = { Intensity: IntensityPane, Colour: ColourPane, Position: PositionPane, Beam: BeamPane, FX: FxPane, Channels: ChannelsPane, Palettes: PalettesPane };

// The APC mini mk2 as the screen shows it: the same order as the Programmer.
function Apc(props) {
  const d = props.ctx.desk;
  const a = act(d);
  const attribute = () => d.state.attribute ?? "Intensity";
  const pads = createMemo(() => padsOf(attribute(), d, a));
  const fader = (i) => (i === 8 ? d.state.grand : Math.round(100 * (d.state.programmer[SELECTION[i].ids[0]]?.intensity ?? 0)));
  const move = (i, v) => (i === 8 ? d.set("grand", v) : d.setValue("intensity", v / 100, SELECTION[i].ids));
  return (
    <figure class="r2-apc" aria-label="APC mini mk2, simulated">
      <figcaption><b>APC mini mk2</b> <span class="v-sub">Simulated. A press here is a press on the hardware.</span></figcaption>
      <div class="r2-apc-grid">
        <For each={pads()}>
          {(pad) => (
            <button type="button" class="r2-pad" style={{ "grid-column": pad.col + 1, "grid-row": pad.row + 1, "--led": pad.led }} data-ring={d.state.ring === pad.key ? "" : undefined} data-empty={pad.press ? undefined : ""} disabled={!pad.press} onClick={() => pad.press?.()} title={pad.name}>
              <span>{pad.name}</span>
            </button>
          )}
        </For>
        <For each={ATTRIBUTES}>{(name, i) => <button type="button" class="r2-apc-side" style={{ "grid-column": 9, "grid-row": i() + 1 }} data-on={attribute() === name ? "" : undefined} onClick={() => d.set("attribute", name)}>{name}</button>}</For>
        <For each={SELECTION.slice(0, 8)}>{(s, i) => <button type="button" class="r2-apc-low" style={{ "grid-column": i() + 1, "grid-row": 9 }} data-on={s.ids.every((id) => d.state.selection.includes(id)) ? "" : undefined} onClick={() => d.select(s.ids)}>{s.name}</button>}</For>
      </div>
      <div class="r2-apc-faders">
        <For each={[0, 1, 2, 3, 4, 5, 6, 7, 8]}>
          {(i) => (
            <label class="r2-apc-fader">
              <input type="range" min="0" max="100" value={fader(i)} aria-label={i === 8 ? "Fader 9, Grand Master" : `Fader ${i + 1}, intensity of ${SELECTION[i].name}`} onInput={(e) => move(i, Number(e.currentTarget.value))} />
              <span>{i === 8 ? "GM" : SELECTION[i].name.replace("LED ", "").replace(" wash", "")}</span>
            </label>
          )}
        </For>
      </div>
    </figure>
  );
}

function Centre(props) {
  const d = props.ctx.desk;
  const count = () => Object.values(d.state.programmer).reduce((n, v) => n + Object.keys(v).length, 0);
  const attribute = () => d.state.attribute ?? "Intensity";
  const off = () => (d.state.selection.length || ["FX", "Palettes"].includes(attribute()) ? undefined : "Select a fixture");
  return (
    <div class="r2-centre" data-apc={d.state.midi ? "" : undefined}>
      <div class="r2-work">
        <p class="r2-selected">
          <Show when={d.state.selection.length} fallback={<span class="v-note">Select a fixture at the bottom.</span>}>
            <b>{d.state.selection.map((id) => fixtureOf(id).name).join(", ")}</b>
          </Show>
        </p>
        <div class="r2-pane-wrap"><Dynamic component={PANES[attribute()]} ctx={props.ctx} off={off()} /></div>
        <div class="v-actions">
          <Button filled colour="manual" label="Record" off={count() ? undefined : "Set a value"} onPress={d.record} />
          <Button label="Release" onPress={d.release} />
          <span class="v-sub">{count() ? `The programmer holds ${count()} ${count() === 1 ? "value" : "values"}. Record stores all of them, also FX and channel values.` : "The programmer holds no values."}</span>
        </div>
      </div>
      <Show when={d.state.midi}><Apc ctx={props.ctx} /></Show>
    </div>
  );
}

// ---- Why: each source of the attribute, how long it is on, how it started, the masters, 60 s of the value
export function Why(props) {
  const d = props.ctx.desk;
  const now = () => (d.frame(), Date.now());
  const info = createMemo(() => {
    d.frame();
    const c = d.state.channel;
    if (!c) return null;
    const f = fixtureAt(c.universe, c.address);
    if (!f) return { none: true };
    const offset = c.address - f.address;
    const attribute = attributeOf(f, offset);
    const raw = d.state.programmer[f.id]?.channels?.[offset];
    const value = d.frame().universes.get(c.universe)[c.address - 1];
    const sources = attribute ? d.sourcesOf(f.id, attribute) : [];
    const masters = ["intensity", "colour"].includes(attribute) && !(attribute === "colour" && f.id === "hero") ? d.mastersOf(f.id) : [];
    return { f, offset, attribute, raw, value, sources, masters };
  });
  const graph = () => {
    d.frame();
    const h = d.history();
    if (h.length < 2) return "";
    const end = h[h.length - 1][0];
    return h.map(([t, v]) => `${(300 - (end - t) / 200).toFixed(1)},${(62 - (v / 255) * 60).toFixed(1)}`).join(" ");
  };
  return (
    <Show when={info()} fallback={<p class="v-note">Select a channel on the universe grid, or a fixture in the Programmer.</p>}>
      <Show when={!info().none} fallback={<p class="v-note">Channel {d.state.channel.universe}/{d.state.channel.address} has no fixture.</p>}>
        <div class="r2-why">
          <dl class="v-why">
            <dt>Channel</dt><dd>{d.state.channel.universe}/{d.state.channel.address} · {channelName(info().f, info().offset)}</dd>
            <dt>Fixture</dt><dd>{info().f.name}</dd>
            <dt>Value now</dt><dd><b class="v-value">{info().value}</b> <span class="v-sub">{capabilityAt(info().f.id, info().offset, info().value)}</span></dd>
          </dl>
          <svg class="r2-graph" viewBox="0 0 300 64" preserveAspectRatio="none" role="img" aria-label="The value of the channel over the last 60 seconds">
            <line x1="0" y1="62" x2="300" y2="62" />
            <polyline points={graph()} />
          </svg>
          <p class="v-sub r2-graph-label">The last 60 s. 255 at the top.</p>
          <h3 class="v-label">Sources of the attribute {info().attribute ?? "none"}, the source in control first</h3>
          <ol class="r2-sources">
            <Show when={info().raw !== undefined}>
              <li data-control=""><b>Programmer, channel value {info().raw}</b><span>In control. A channel value by hand comes last.</span></li>
            </Show>
            <For each={info().sources} fallback={<Show when={info().raw === undefined}><li class="v-note">No cue stack and no programmer value sets this attribute.</li></Show>}>
              {(x) => (
                <li data-control={x.control && info().raw === undefined ? "" : undefined}>
                  <b>{x.programmer ? "Programmer" : `${x.stack.name}, ${x.stack.level} priority level`}{x.value !== null && x.value !== undefined ? ` · ${pct(x.value)}` : ""}</b>
                  <span>{x.control && info().raw === undefined ? "In control" : "No control"}. {x.reason}.</span>
                  <span class="v-sub">{onFor(x.at, now())}, {x.programmer ? "by hand" : startedBy(x)}</span>
                </li>
              )}
            </For>
          </ol>
          <Show when={info().masters.length}>
            <h3 class="v-label">Masters that scale it</h3>
            <ul class="r2-masters"><For each={info().masters}>{(m) => <li><span>{m.name}</span><b>{pct(m.before)} to {pct(m.after)}</b></li>}</For></ul>
          </Show>
        </div>
      </Show>
    </Show>
  );
}

// ---- Visualizer: 2D costs almost nothing, 3D is one light renderer at 30 frames a second at most
const ROOM = garageRig.room;
export function drawTop(canvas, universes) {
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  if (canvas.width !== w || canvas.height !== h) [canvas.width, canvas.height] = [w, h];
  const g = canvas.getContext("2d");
  g.fillStyle = "#0b0a09";
  g.fillRect(0, 0, w, h);
  // The front part of the garage, from the top: x across, z down. The rig hangs at z -3.4 to -1.3.
  const [z0, z1] = [-4.4, 0.4];
  const scale = Math.min((w - 20) / ROOM.width, (h - 20) / (z1 - z0));
  const ox = w / 2;
  const oy = (h - (z1 - z0) * scale) / 2 - z0 * scale;
  const X = (x) => ox + x * scale;
  const Y = (z) => oy + z * scale;
  g.strokeStyle = "#3a3631";
  g.strokeRect(X(-ROOM.width / 2), Y(z0), ROOM.width * scale, (z1 - z0) * scale);
  for (const spec of garageRig.fixtures) {
    const [x, , z] = spec.position;
    if (spec.kind === "pixels") {
      const u = universes.get(spec.universe);
      const n = spec.pixels;
      const step = (spec.length * scale) / n;
      const left = X(x - spec.length / 2);
      for (let p = 0; p < n; p += 1) {
        const [r, gg, b, wh] = [u[p * 4], u[p * 4 + 1], u[p * 4 + 2], u[p * 4 + 3]];
        g.fillStyle = `rgb(${Math.min(255, r + wh * 0.8)},${Math.min(255, gg + wh * 0.8)},${Math.min(255, b + wh * 0.75)})`;
        g.fillRect(left + p * step, Y(z) - 4, Math.max(1, step - 1), 8);
      }
      continue;
    }
    if (!fixtureOf(spec.id)) continue;
    const look = lookOf(spec.id, universes);
    const r = Math.max(6, 0.18 * scale);
    if (look.level > 0.01) {
      const glow = g.createRadialGradient(X(x), Y(z), 0, X(x), Y(z), r * 3);
      glow.addColorStop(0, look.colour.replace("rgb", "rgba").replace(")", `,${0.55 * look.level})`));
      glow.addColorStop(1, "rgba(0,0,0,0)");
      g.fillStyle = glow;
      g.fillRect(X(x) - r * 3, Y(z) - r * 3, r * 6, r * 6);
    }
    g.fillStyle = look.level > 0.01 ? look.colour : "#2b2824";
    g.globalAlpha = 0.25 + 0.75 * look.level;
    g.beginPath();
    g.arc(X(x), Y(z), r, 0, Math.PI * 2);
    g.fill();
    g.globalAlpha = 1;
    g.fillStyle = "#a39d92";
    g.font = "600 11px system-ui, sans-serif";
    g.fillText(fixtureOf(spec.id).name, X(x) + r + 3, Y(z) + 4);
  }
}

function Visualizer(props) {
  let canvas;
  let box;
  const ctx = props.ctx;
  const [mode, setMode] = createSignal(props.region?.mode ?? (props.size === "full" ? "3D" : "2D"));
  const [stage, setStage] = createSignal(null);
  const [lens, setLens] = createSignal(garageRig.cameras[0]);
  const [failure, setFailure] = createSignal("");
  const [seen, setSeen] = createSignal(true);
  const [awake, setAwake] = createSignal(!document.hidden);
  const wake = () => setAwake(!document.hidden);
  document.addEventListener("visibilitychange", wake);
  const watch = new IntersectionObserver(([entry]) => setSeen(entry.isIntersecting));
  onMount(() => watch.observe(box));
  let average = 0;
  const cost = (ms) => { average = average ? average * 0.9 + ms * 0.1 : ms; ctx.setCost(average); };
  const stop3d = () => { const s = stage(); if (!s) return; ctx.stages.delete(s); s.dispose(); setStage(null); };
  createEffect(() => {
    if (mode() !== "3D") return stop3d();
    if (stage()) return;
    try {
      const made = mountGarageStage(canvas, garageRig, { onCamera: setLens, fps: 30, light: true, onCost: cost });
      made.setHaze(0.8);
      ctx.stages.add(made);
      setStage(made);
      setFailure("");
    } catch (error) {
      setFailure(`The 3D Visualizer cannot start: ${error.message}`);
    }
  });
  createEffect(() => stage()?.pause(!(seen() && awake())));
  createEffect(() => {
    const { universes } = ctx.desk.frame();
    if (mode() !== "2D" || !seen() || !awake() || !canvas) return;
    const start = performance.now();
    drawTop(canvas, universes);
    cost(performance.now() - start);
  });
  onCleanup(() => { stop3d(); watch.disconnect(); document.removeEventListener("visibilitychange", wake); ctx.setCost(null); });
  return (
    <figure class="v-visualizer" ref={box}>
      <Show when={mode() === "3D"} fallback={<canvas ref={canvas} aria-label="2D view of the rig from the top, from the DMX values of this desk" />}>
        <canvas ref={canvas} aria-label="3D view of the garage, from the DMX values of this desk" />
      </Show>
      <Show when={failure()}><p class="v-note" role="alert">{failure()}</p></Show>
      <div class="v-cameras r2-vis-bar">
        <Picker kind="segments" size="small" label="Visualizer kind" options={named(["2D", "3D"])} picked={mode()} onPick={(m) => { average = 0; setMode(m); }} />
        <Show when={mode() === "3D" && props.size === "full"}>
          <Picker kind="segments" size="small" label="Camera" options={garageRig.cameras.map((c) => ({ name: c.name }))} picked={lens().name} onPick={(name) => stage()?.cameras.set(garageRig.cameras.find((c) => c.name === name))} />
        </Show>
      </div>
    </figure>
  );
}

// ---- the bar and the status of the desk
function Layouts(props) {
  const c = props.ctx;
  return (
    <div class="v-switch r2-layouts" data-kind="layouts">
      <For each={c.layouts}>{(layout, i) => <button type="button" class="v-switch-btn" aria-pressed={c.current() === i() ? "true" : "false"} onClick={() => c.setCurrent(i())}>{layout.name}</button>}</For>
    </div>
  );
}

function Status(props) {
  const c = props.ctx;
  const d = c.desk;
  let field;
  const store = () => { if (c.storeLayout(field.value) === true) field.value = ""; };
  const midi = () => (!d.state.midi ? "The Lab has no hardware. The toggle connects a simulated APC mini mk2." : c.layout().name === "Programmer" ? "The APC mini mk2 is the control surface of the Programmer." : `The MIDI controller mirrors ${d.state.pages[d.state.page].name} of Execute.`);
  return (
    <div class="v-status r2-status">
      <Button kind="toggle" size="small" label="Move" state={c.arrange() ? "on" : "off"} onPress={c.toggleArrange} />
      <Button kind="toggle" size="small" label="Lock" state={d.state.lock ? "on" : "off"} onPress={() => d.tool("Lock")} />
      <span class="r2-store">
        <input ref={field} type="text" placeholder="Layout name" aria-label="Layout name" onKeyDown={(e) => e.key === "Enter" && store()} />
        <Button size="small" label="Store layout" onPress={store} />
      </span>
      <Button kind="toggle" size="small" label="MIDI controller" state={d.state.midi ? "on" : "off"} onPress={() => d.set("midi", !d.state.midi)} />
      <span class="r2-midi-line">{midi()}</span>
      <Button size="small" label="Learn" off={LAB} onPress={() => {}} />
      <span class="v-gap" />
      <Show when={d.state.refusal}><span class="v-fault" role="alert">{d.state.refusal}</span></Show>
      <Show when={d.state.tool}><span class="v-armed">{d.state.tool}: {d.state.tool === "Move" && d.state.moving ? "press a free cell" : "press a control"}</span></Show>
    </div>
  );
}

export const R2_VIEWS = {
  execute: { name: "Execute", view: Execute },
  side: { name: (ctx) => (ctx.desk.state.tool === "Cue stack options" ? "Cue stack options" : "Running"), view: Side },
  running: { name: "Running", view: Running },
  centre: { name: (ctx) => `Programmer · ${ctx.desk.state.attribute ?? "Intensity"}`, view: Centre },
  rail: { name: "Attribute", view: Rail },
  selection: { view: Selection },
  why: { name: "Why", view: Why },
  visualizer: { name: (ctx) => (ctx.cost() === null ? "Visualizer" : `Visualizer · ${ctx.cost().toFixed(1)} ms a frame`), view: Visualizer },
  layouts: { view: Layouts },
  status: { view: Status },
};
