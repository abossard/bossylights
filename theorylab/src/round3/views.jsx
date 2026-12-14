import { createEffect, createMemo, createSignal, For, Index, onCleanup, onMount, Show } from "solid-js";
import { Dynamic } from "solid-js/web";
import { Button, Fader, Field, named, Picker, XY } from "../../../ui/src/kit/index.ts";
import { attributeOf, channelName, fixtureAt, fixtureOf, FIXTURES, GROUPS, paletteSwatch, POSITIONS } from "../concepts/engine.js";
import { StackButton, VIEWS } from "../concepts/views.jsx";
import { garageRig } from "../data/garage.js";
import { ATTRIBUTES, capabilityAt, SELECTION } from "../round2/apc.js";
import { act, BeamPane, ColourPane, drawTop, FxPane, IntensityPane, lookOf, Options, PalettesPane, PositionPane, Rail, Running, Why } from "../round2/views.jsx";
import { mountGarageStage } from "../stage/garage-stage.js";
import { fadersOf, padsOf3 } from "./apc.js";
import { faultOf, freeRegion, GRID_LIMITS, isDeskLayout, regionOf, VIEW_NAMES } from "./layouts.js";
import "./round3.css";

const LAB = "Not in the Lab";
const pct = (v) => `${Math.round(v * 100)}%`;
const groupOf = (name) => GROUPS.find((g) => g.name === name);
const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;

// Columns and Rows with one button for each step, as in the Cue stack options.
function Steps(props) {
  return (
    <div class="v-steps">
      <span class="v-label">Columns</span>
      <Button size="small" glyph="−" label={`Fewer columns of ${props.of}`} onPress={() => props.onStep(0, -1)} />
      <b>{props.columns}</b>
      <Button size="small" glyph="+" label={`More columns of ${props.of}`} onPress={() => props.onStep(0, 1)} />
      <span class="v-label">Rows</span>
      <Button size="small" glyph="−" label={`Fewer rows of ${props.of}`} onPress={() => props.onStep(1, -1)} />
      <b>{props.rows}</b>
      <Button size="small" glyph="+" label={`More rows of ${props.of}`} onPress={() => props.onStep(1, 1)} />
    </div>
  );
}

// ---- Execute: a page has its own grid, and Go has one row for each cue stack in a cue stack
function ToolCover(props) {
  const d = props.ctx.desk;
  const press = () => {
    const cell = props.cell;
    if (d.state.tool === "Move") return void d.set("moving", d.keyOf(cell));
    if (d.state.tool === "Cue stack options") return cell.stack ? void d.set("optionsOf", cell.stack) : d.refuse("This control has no cue stack.");
    if (d.state.tool === "Remove") return cell.stack ? d.down(cell.stack) : d.refuse("Remove takes a cue stack.");
  };
  return <Show when={d.state.tool && d.state.tool !== "Page options"}><button type="button" class="r2-cover" aria-label={`${d.state.tool}: this control`} onClick={press} /></Show>;
}

function GoRows(props) {
  const d = props.ctx.desk;
  const stack = () => d.state.stacks[props.id];
  const cue = (i) => stack().cues[i];
  const inner = () => (stack().at >= 0 ? cue(stack().at).refs.filter((ref) => d.state.stacks[ref]?.cues) : []);
  return (
    <>
      <div class="r3-go-row" data-depth={props.depth} data-on={d.state.running[props.id] ? "" : undefined} aria-label={`Go and Back of ${stack().name}`} role="group">
        <span class="r3-go-text">
          <b>{stack().name}</b>
          <span>{stack().at < 0 ? "No cue" : `Cue ${stack().at + 1} ${cue(stack().at).name}`}</span>
          <span class="v-sub">Next: {stack().at + 1 < stack().cues.length ? `Cue ${stack().at + 2} ${cue(stack().at + 1).name}` : "no cue"}</span>
        </span>
        <Button label="Back" onPress={() => d.go(props.id, -1)} />
        <Button label="Go" filled fires="down" onPress={() => d.go(props.id, 1)} />
      </div>
      <For each={inner()}>{(ref) => <GoRows id={ref} depth={props.depth + 1} ctx={props.ctx} />}</For>
    </>
  );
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
    if (c.kind === "go") return <div class="r3-go"><GoRows id={c.stack} depth={0} ctx={props.ctx} /></div>;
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
      return <div class="r2-xy"><XY label={`Position of ${c.group}`} across={Math.round(at().pan * 100)} up={Math.round(at().tilt * 100)} held={d.state.programmer[ids[0]]?.position !== undefined} onChange={(x, y) => act(d).position(x / 100, y / 100, ids)} /></div>;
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
  const grid = () => d.gridOf(d.state.page);
  const cells = createMemo(() => Array.from({ length: grid()[0] * grid()[1] }, (_, i) => ({ col: 1 + (i % grid()[0]), row: 1 + Math.floor(i / grid()[0]) })));
  const tool = (name) => <Button kind="toggle" size="small" label={name} colour={name === "Remove" ? "danger" : "plain"} state={d.state.tool === name ? "on" : "off"} onPress={() => d.tool(name)} />;
  return (
    <div class="v-execute" data-size={props.size}>
      <Show when={props.size === "full"}>
        <div class="v-bar">
          <Picker kind="tabs" label="Page" options={named(d.state.pages.map((p) => p.name))} picked={page().name} onPick={(name) => d.set("page", d.state.pages.findIndex((p) => p.name === name))} />
          <Button size="small" label="Add page" onPress={d.addPage} />
          <span class="v-gap" />
          {tool("Page options")}
          {tool("Cue stack options")}
          {tool("Move")}
          {tool("Remove")}
        </div>
      </Show>
      <div class="x-wrap">
        <div class="x-grid" style={{ "grid-template-columns": `repeat(${grid()[0]}, minmax(0, 1fr))`, "grid-template-rows": `repeat(${grid()[1]}, minmax(0, 1fr))` }}>
          <For each={cells()}>{(c) => <button type="button" class="x-cell" tabindex="-1" aria-label={`Column ${c.col}, row ${c.row}`} style={{ "grid-column": c.col, "grid-row": c.row }} onClick={() => d.pressCell(c.col, c.row)} />}</For>
          <For each={page().cells}>{(cell) => <Cell cell={cell} ctx={props.ctx} />}</For>
        </div>
      </div>
    </div>
  );
}

// The options of a page of Execute: its grid. 8 by 8 mirrors the MIDI controller one to one.
const PAGE_LIMITS = [4, 12];
export function PageOptions(props) {
  const d = props.ctx.desk;
  const page = () => d.state.pages[d.state.page];
  const grid = () => d.gridOf(d.state.page);
  const step = (axis, by) => {
    if (d.state.lock) return d.refuse("Execute is locked.");
    const to = grid()[axis] + by;
    const word = axis === 0 ? "column" : "row";
    if (to < PAGE_LIMITS[0] || to > PAGE_LIMITS[1]) return d.refuse(`A page has ${PAGE_LIMITS[0]} to ${PAGE_LIMITS[1]} ${word}s.`);
    if (by < 0 && page().cells.some((c) => (axis === 0 ? c.col + c.cols : c.row + c.rows) - 1 > to)) return d.refuse(`A control is in the last ${word}. Move it first.`);
    d.set("pages", d.state.page, axis === 0 ? "cols" : "rows", to);
  };
  return (
    <div class="v-options">
      <p class="v-title">Options of {page().name}</p>
      <Steps of={page().name} columns={grid()[0]} rows={grid()[1]} onStep={step} />
      <p class="v-note">{grid()[0] === 8 && grid()[1] === 8 ? "A page of 8 by 8 mirrors the pads of the MIDI controller one to one." : "Only a page of 8 by 8 mirrors the pads of the MIDI controller one to one."}</p>
    </div>
  );
}

// ---- the fixture selection: groups, then fixtures, and a search by name
const PICKS = [
  ["Groups", GROUPS.map((g) => ({ name: g.name, ids: g.fixtures, group: count(g.fixtures.length, "fixture", "fixtures") }))],
  ["Fixtures", FIXTURES.map((f) => ({ name: f.name.replace("LED Matrix line", "Line"), ids: [f.id] }))],
];
const holds = (d, ids) => ids.some((id) => Object.keys(d.state.programmer[id] ?? {}).length);

function Selection(props) {
  const d = props.ctx.desk;
  const [search, setSearch] = createSignal("");
  const found = (list) => list.filter((s) => s.name.toLowerCase().includes(search().trim().toLowerCase()));
  const pick = (s) => {
    d.select(s.ids);
    const f = fixtureOf(s.ids[0]);
    if (d.state.selection.includes(f.id)) {
      d.set("channel", { universe: f.universe, address: f.address });
      d.set("fixture", f.id);
    }
  };
  return (
    <div class="r3-selection" role="group" aria-label="Fixture selection">
      <input class="r3-search" type="search" placeholder="Search" aria-label="Search a group or a fixture" value={search()} onInput={(e) => setSearch(e.currentTarget.value)} />
      <div class="r3-pick-lists">
      <For each={PICKS}>
        {([kind, list]) => (
          <div class="r3-picks" role="group" aria-label={kind}>
            <span class="r3-picks-name">{kind}</span>
            <For each={found(list)} fallback={<span class="v-sub">None</span>}>
              {(s) => {
                const look = () => lookOf(s.ids[0], d.frame().universes);
                const on = () => s.ids.every((id) => d.state.selection.includes(id));
                return (
                  <button type="button" class="r2-pick" aria-pressed={on() ? "true" : "false"} data-hand={holds(d, s.ids) ? "" : undefined} onClick={() => pick(s)}>
                    <i class="r2-look" style={{ background: look().colour, opacity: 0.15 + 0.85 * look().level }} />
                    <span class="r2-pick-name">{s.name}</span>
                    <span class="r2-pick-sub">{s.group ?? pct(look().level)}</span>
                  </button>
                );
              }}
            </For>
          </div>
        )}
      </For>
      </div>
    </div>
  );
}

// ---- the attribute Channels: select more than one channel, type a value, type a range
const PER_PAGE = 12;
// "1 to 4, 7" or "1-4, 7" gives the channel numbers. Null when the text is not a list of channels.
export function channelsIn(text, most) {
  const out = new Set();
  for (const part of text.split(",").map((p) => p.trim()).filter(Boolean)) {
    const range = /^(\d+)\s*(?:to|-)\s*(\d+)$/.exec(part);
    const one = /^(\d+)$/.exec(part);
    const [from, to] = range ? [Number(range[1]), Number(range[2])] : one ? [Number(one[1]), Number(one[1])] : [0, 0];
    if (from < 1 || to < from || to > most) return null;
    for (let n = from; n <= to; n += 1) out.add(n - 1);
  }
  return out.size ? [...out].sort((a, b) => a - b) : null;
}

function ChannelsPane(props) {
  const d = props.ctx.desk;
  const a = act(d);
  const f = () => fixtureOf(d.state.selection[0]);
  // The fixtures of the selection with the type of the first one: a value goes to each of them.
  const same = () => d.state.selection.filter((id) => fixtureOf(id).type === f().type);
  const pages = () => (f() ? Math.ceil(f().channels / PER_PAGE) : 0);
  const [page, setPage] = createSignal(0);
  const [picked, setPicked] = createSignal([]);
  createEffect(() => { f(); setPage(0); setPicked([]); });
  createEffect(() => a.setChannelPage(Math.floor((page() * PER_PAGE) / 8)));
  const offsets = () => (f() ? Array.from({ length: Math.min(PER_PAGE, f().channels - page() * PER_PAGE) }, (_, i) => page() * PER_PAGE + i) : []);
  const live = (offset) => d.frame().universes.get(f().universe)[f().address - 1 + offset];
  const toggle = (offset) => setPicked(picked().includes(offset) ? picked().filter((o) => o !== offset) : [...picked(), offset]);
  const put = (offset, value) => { for (const o of picked().includes(offset) ? picked() : [offset]) for (const id of same()) a.channel(id, o, value); };
  const putAll = (value) => (picked().length ? picked().forEach((o) => same().forEach((id) => a.channel(id, o, value))) : d.refuse("Select a channel first."));
  const release = () => {
    if (!picked().length) return d.refuse("Select a channel first.");
    for (const id of same()) {
      const left = Object.fromEntries(Object.entries(d.state.programmer[id]?.channels ?? {}).filter(([o]) => !picked().includes(Number(o))));
      d.setValue("channels", Object.keys(left).length ? left : undefined, [id]);
    }
  };
  const typed = (text) => { const list = channelsIn(text, f().channels); if (list) { setPicked(list); setPage(Math.floor(list[0] / PER_PAGE)); } };
  return (
    <Show when={f()} fallback={<p class="v-note">Select a fixture. Each channel of the first selected fixture shows here.</p>}>
      <div class="r2-pane r2-channels">
        <div class="v-bar r3-ch-bar">
          <Field kind="text" label="Channels" value="" placeholder="1 to 4, 7" saves="enter or leave" refuse={(t) => (!t.trim() || channelsIn(t, f().channels) ? undefined : `Type channels from 1 to ${f().channels}, for example 1 to 4, 7`)} onText={typed} />
          <Field kind="text" label="Value" value="" placeholder="0 to 255" saves="enter or leave" refuse={(t) => (!t.trim() || (/^\d+$/.test(t.trim()) && Number(t) <= 255) ? undefined : "Type a value from 0 to 255")} onText={(t) => t.trim() && putAll(Number(t))} />
          <Button size="small" label="All" onPress={() => setPicked(Array.from({ length: f().channels }, (_, i) => i))} />
          <Button size="small" label="None" onPress={() => setPicked([])} />
          <Button size="small" label="Full" onPress={() => putAll(255)} />
          <Button size="small" label="Zero" onPress={() => putAll(0)} />
          <Button size="small" colour="manual" label="Release channels" onPress={release} />
          <span class="v-gap" />
          <Show when={pages() > 1}>
            <Button size="small" glyph="‹" label="Channels before" onPress={() => setPage(Math.max(0, page() - 1))} />
            <span class="v-sub">{page() * PER_PAGE + 1} to {Math.min(f().channels, (page() + 1) * PER_PAGE)}</span>
            <Button size="small" glyph="›" label="Channels after" onPress={() => setPage(Math.min(pages() - 1, page() + 1))} />
          </Show>
        </div>
        <p class="v-sub">{f().name}: {count(f().channels, "channel", "channels")}, universe {f().universe}, address {f().address}. {count(picked().length, "channel", "channels")} selected{same().length > 1 ? `, on ${same().length} fixtures` : ""}. A selected fader moves each selected channel. A channel value by hand comes last, after each cue stack.</p>
        <div class="r2-channel-faders">
          <Index each={offsets()}>
            {(offset) => {
              const held = () => d.state.programmer[f().id]?.channels?.[offset()];
              const value = () => held() ?? live(offset());
              return (
                <div class="r2-channel" data-picked={picked().includes(offset()) ? "" : undefined}>
                  <button type="button" class="r3-ch-pick" aria-pressed={picked().includes(offset()) ? "true" : "false"} aria-label={`Select channel ${offset() + 1}`} onClick={() => toggle(offset())}>{offset() + 1}</button>
                  <Fader label={channelName(f(), offset())} most={255} value={value()} held={held() !== undefined} onChange={(v) => put(offset(), v)} />
                  <span class="r2-cap" title={capabilityAt(f().id, offset(), value())}>{capabilityAt(f().id, offset(), value()) || attributeOf(f(), offset()) || "No attribute"}</span>
                </div>
              );
            }}
          </Index>
        </div>
      </div>
    </Show>
  );
}

const PANES = { Intensity: IntensityPane, Colour: ColourPane, Position: PositionPane, Beam: BeamPane, FX: FxPane, Channels: ChannelsPane, Palettes: PalettesPane };

// The APC mini mk2 as the screen shows it. The faders set the linear values of the attribute that shows.
function Apc(props) {
  const d = props.ctx.desk;
  const a = act(d);
  const attribute = () => d.state.attribute ?? "Intensity";
  const pads = createMemo(() => padsOf3(attribute(), d, a));
  const faders = createMemo(() => fadersOf(attribute(), d, a));
  const held = () => Object.keys(d.state.programmer).length > 0;
  return (
    <figure class="r2-apc" aria-label="APC mini mk2, simulated">
      <figcaption><b>APC mini mk2</b> <span class="v-sub">Simulated. A press here is a press on the hardware.</span></figcaption>
      <div class="r2-apc-grid">
        <For each={pads()}>
          {(pad) => (
            <button type="button" class="r2-pad" style={{ "grid-column": pad.col + 1, "grid-row": pad.row + 1, "--led": pad.led }} data-ring={d.state.ring === pad.key ? "" : undefined} data-empty={pad.press ? undefined : ""} disabled={!pad.press} onClick={() => pad.press?.()} title={pad.name} aria-label={pad.name || `Pad column ${pad.col + 1}, row ${pad.row + 1}`}>
              <span>{pad.name}</span>
            </button>
          )}
        </For>
        <For each={ATTRIBUTES}>{(name, i) => <button type="button" class="r2-apc-side" style={{ "grid-column": 9, "grid-row": i() + 1 }} data-on={attribute() === name ? "" : undefined} onClick={() => d.set("attribute", name)}>{name}</button>}</For>
        <button type="button" class="r2-apc-side r3-apc-record" style={{ "grid-column": 9, "grid-row": 8 }} disabled={!held()} onClick={d.record}>Record</button>
        <For each={SELECTION.slice(0, 8)}>{(s, i) => <button type="button" class="r2-apc-low" style={{ "grid-column": i() + 1, "grid-row": 9 }} data-on={s.ids.every((id) => d.state.selection.includes(id)) ? "" : undefined} onClick={() => d.select(s.ids)}>{s.name}</button>}</For>
      </div>
      <div class="r2-apc-faders">
        <For each={[0, 1, 2, 3, 4, 5, 6, 7]}>
          {(i) => (
            <label class="r2-apc-fader" data-free={faders()[i] ? undefined : ""}>
              <input type="range" min="0" max={faders()[i]?.most ?? 100} value={faders()[i]?.value ?? 0} disabled={!faders()[i]} aria-label={faders()[i] ? `Fader ${i + 1}, ${faders()[i].name}` : `Fader ${i + 1}, free`} onInput={(e) => faders()[i]?.set(Number(e.currentTarget.value))} />
              <span>{faders()[i]?.name ?? "free"}</span>
            </label>
          )}
        </For>
        <label class="r2-apc-fader">
          <input type="range" min="0" max="100" value={d.state.grand} aria-label="Fader 9, Grand Master" onInput={(e) => d.set("grand", Number(e.currentTarget.value))} />
          <span>GM</span>
        </label>
      </div>
    </figure>
  );
}

// A small 2D picture of the rig in the Programmer. It is abstract: the 4 lines of the LED Matrix as lines of pixels,
// and one disc for each other fixture. The selected fixtures have a paper edge.
const DISCS = [["hero", "Mover"], ["ball", "Ball"], ["thunder", "UV"], ["frost", "Strobe"], ["hazer", "Haze"]];
function drawPreview(canvas, universes, marked) {
  const [w, h] = [canvas.clientWidth, canvas.clientHeight];
  if (canvas.width !== w || canvas.height !== h) [canvas.width, canvas.height] = [w, h];
  const g = canvas.getContext("2d");
  g.fillStyle = "#0b0a09";
  g.fillRect(0, 0, w, h);
  g.strokeStyle = "#f4efe6";
  g.lineWidth = 2;
  const lineW = Math.floor(w * 0.48);
  const lineH = (h - 12) / 4;
  for (let n = 0; n < 4; n += 1) {
    const f = fixtureOf(`strip${n + 1}`);
    const u = universes.get(f.universe);
    const y = 6 + n * lineH;
    for (let p = 0; p < 80; p += 1) {
      const [r, gg, b, wh] = [u[p * 4], u[p * 4 + 1], u[p * 4 + 2], u[p * 4 + 3]];
      g.fillStyle = r + gg + b + wh ? `rgb(${Math.min(255, r + wh * 0.8)},${Math.min(255, gg + wh * 0.8)},${Math.min(255, b + wh * 0.75)})` : "#2b2824";
      g.fillRect(8 + (p * lineW) / 80, y + 3, Math.max(1, lineW / 80 - 0.5), lineH - 6);
    }
    if (marked.includes(f.id)) g.strokeRect(5, y + 1, lineW + 6, lineH - 2);
  }
  const left = lineW + 20;
  const each = (w - left - 4) / DISCS.length;
  const radius = Math.max(4, Math.min(each / 2 - 5, (h - 26) / 2));
  g.font = "600 10px system-ui, sans-serif";
  g.textAlign = "center";
  const names = each >= 36;
  DISCS.forEach(([id, name], i) => {
    const look = lookOf(id, universes);
    const [x, y] = [left + each * (i + 0.5), names ? (h - 14) / 2 : h / 2];
    g.globalAlpha = 0.25 + 0.75 * look.level;
    g.fillStyle = look.level > 0.01 ? look.colour : "#2b2824";
    g.beginPath();
    g.arc(x, y, radius, 0, Math.PI * 2);
    g.fill();
    g.globalAlpha = 1;
    if (marked.includes(id)) { g.beginPath(); g.arc(x, y, radius + 3, 0, Math.PI * 2); g.stroke(); }
    g.fillStyle = "#a39d92";
    if (names) g.fillText(name, x, h - 3);
  });
}
function Preview(props) {
  let canvas;
  const d = props.ctx.desk;
  createEffect(() => {
    const { universes } = d.frame();
    if (canvas?.clientWidth) drawPreview(canvas, universes, [...d.state.selection]);
  });
  return <canvas ref={canvas} class="r3-preview" aria-label="2D preview of the rig. The selected fixtures have a mark." />;
}

function Centre(props) {
  const d = props.ctx.desk;
  const values = () => Object.values(d.state.programmer).reduce((n, v) => n + Object.keys(v).length, 0);
  const attribute = () => d.state.attribute ?? "Intensity";
  const off = () => (d.state.selection.length || ["FX", "Palettes"].includes(attribute()) ? undefined : "Select a fixture");
  return (
    <div class="r2-centre" data-apc={d.state.midi ? "" : undefined}>
      <div class="r2-work">
        <div class="r2-pane-wrap"><Dynamic component={PANES[attribute()]} ctx={props.ctx} off={off()} /></div>
        <div class="v-actions r3-actions">
          <Button filled colour="manual" label="Record" off={values() ? undefined : "Set a value"} onPress={d.record} />
          <Button label="Release" onPress={d.release} />
          <p class="r3-held">
            <Show when={d.state.selection.length} fallback={<span class="v-note">Select a group or a fixture in the Fixture selection.</span>}>
              <b>{d.state.selection.map((id) => fixtureOf(id).name).join(", ")}</b>
            </Show>
            <span class="v-sub">{values() ? `The programmer holds ${count(values(), "value", "values")}. Record stores all of them, also FX and channel values.` : "The programmer holds no values."}</span>
          </p>
          <Preview ctx={props.ctx} />
        </div>
      </div>
      <Show when={d.state.midi}><Apc ctx={props.ctx} /></Show>
    </div>
  );
}

// ---- Visualizer: 2D or 3D is an option of its region, so the layout keeps it. The head shows the frames a second and the frame time.
function Visualizer(props) {
  let canvas;
  let box;
  const ctx = props.ctx;
  const mode = () => props.region?.mode ?? "2D";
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
  let frames = 0;
  let since = performance.now();
  const cost = (ms) => {
    average = average ? average * 0.9 + ms * 0.1 : ms;
    frames += 1;
    const now = performance.now();
    if (now - since < 1000) return;
    ctx.setCost({ ms: average, fps: Math.round((frames * 1000) / (now - since)) });
    [frames, since] = [0, now];
  };
  const stop3d = () => { const s = stage(); if (!s) return; ctx.stages.delete(s); s.dispose(); setStage(null); };
  createEffect(() => {
    [average, frames, since] = [0, 0, performance.now()];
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
  // 2D draws from the DMX values of each desk frame, 30 times a second at most.
  let drawn = 0;
  const top = {
    input(_, universes) {
      const now = performance.now();
      if (mode() !== "2D" || !seen() || !awake() || !canvas?.clientWidth || now - drawn < 32) return;
      drawn = now;
      drawTop(canvas, universes);
      cost(performance.now() - now);
    },
  };
  ctx.stages.add(top);
  onCleanup(() => { stop3d(); ctx.stages.delete(top); watch.disconnect(); document.removeEventListener("visibilitychange", wake); ctx.setCost(null); });
  return (
    <figure class="v-visualizer" ref={box}>
      <Show when={mode() === "3D"} fallback={<canvas ref={canvas} aria-label="2D view of the rig from the top, from the DMX values of this desk" />}>
        <canvas ref={canvas} aria-label="3D view of the garage, from the DMX values of this desk" />
      </Show>
      <Show when={failure()}><p class="v-note" role="alert">{failure()}</p></Show>
      <div class="v-cameras r2-vis-bar">
        <Picker kind="segments" size="small" label="Visualizer kind" options={named(["2D", "3D"])} picked={mode()} onPick={(m) => ctx.setOption("visualizer", "mode", m)} />
        <Show when={mode() === "3D" && props.size === "full"}>
          <Picker kind="segments" size="small" label="Camera" options={garageRig.cameras.map((c) => ({ name: c.name }))} picked={lens().name} onPick={(name) => stage()?.cameras.set(garageRig.cameras.find((c) => c.name === name))} />
        </Show>
      </div>
    </figure>
  );
}

// ---- DMX monitor: a press on a channel selects it for Why
function Monitor(props) {
  let canvas;
  const d = props.ctx.desk;
  const shape = () => {
    const wide = canvas.clientWidth > 520;
    const cell = Math.max(3, Math.floor(canvas.clientWidth / (wide ? 5 * 33 : 33)));
    return { wide, cell, w: cell * 33 * (wide ? 5 : 1), h: cell * 17 * (wide ? 1 : 5) };
  };
  const origin = (n, { wide, cell }) => (wide ? [n * cell * 33, 0] : [0, n * cell * 17]);
  createEffect(() => {
    const { universes } = d.frame();
    if (!canvas?.clientWidth) return;
    const s = shape();
    if (canvas.width !== s.w || canvas.height !== s.h) { canvas.width = s.w; canvas.height = s.h; }
    const g = canvas.getContext("2d");
    g.fillStyle = "#1c1a17";
    g.fillRect(0, 0, s.w, s.h);
    [1, 2, 3, 4, 5].forEach((u, n) => {
      const data = universes.get(u);
      const [ox, oy] = origin(n, s);
      for (let i = 0; i < 512; i += 1) {
        const v = data[i];
        g.fillStyle = v ? `rgb(${60 + v * 0.72},${56 + v * 0.7},${50 + v * 0.66})` : "#2b2824";
        g.fillRect(ox + (i % 32) * s.cell, oy + Math.floor(i / 32) * s.cell, s.cell - 1, s.cell - 1);
      }
      const c = d.state.channel;
      if (c?.universe === u) {
        g.strokeStyle = "#f4efe6";
        g.lineWidth = 2;
        g.strokeRect(ox + ((c.address - 1) % 32) * s.cell - 1, oy + Math.floor((c.address - 1) / 32) * s.cell - 1, s.cell + 1, s.cell + 1);
      }
    });
  });
  const press = (event) => {
    const s = shape();
    const box = canvas.getBoundingClientRect();
    const x = ((event.clientX - box.left) / box.width) * s.w;
    const y = ((event.clientY - box.top) / box.height) * s.h;
    const n = s.wide ? Math.floor(x / (s.cell * 33)) : Math.floor(y / (s.cell * 17));
    const [ox, oy] = origin(n, s);
    const [col, row] = [Math.floor((x - ox) / s.cell), Math.floor((y - oy) / s.cell)];
    if (n < 0 || n > 4 || col > 31 || row > 15) return;
    const channel = { universe: n + 1, address: row * 32 + col + 1 };
    d.set("channel", channel);
    d.set("fixture", fixtureAt(channel.universe, channel.address)?.id ?? null);
  };
  return <div class="v-monitor"><canvas ref={canvas} class="r3-monitor" aria-label="The value of each channel of universes 1 to 5. A press selects a channel." onClick={press} /><p class="v-sub">Universes 1 to 5. 32 channels in each row. Press a channel to select it for Why.</p></div>;
}

// ---- the layout as data: the text of the layout that shows
function LayoutData(props) {
  const c = props.ctx;
  const text = () => JSON.stringify(c.shown(), null, 1).replace(/\[\s+(\d+),\s+(\d+),\s+(\d+),\s+(\d+)\s+\]/g, "[$1, $2, $3, $4]");
  const [fault, setFault] = createSignal("");
  let area;
  const use = () => {
    try {
      const next = JSON.parse(area.value);
      const why = faultOf(next);
      if (why) return void setFault(why);
      setFault("");
      c.useLayout(next);
    } catch (error) {
      setFault(error.message);
    }
  };
  return (
    <div class="v-data">
      <p class="v-note">This text is the layout that shows. The show file keeps a stored layout as this text. Change a view or the 4 numbers of a region, then press the button.</p>
      <textarea ref={area} spellcheck={false} aria-label="Layout as data" value={text()} />
      <div class="v-bar"><Button size="small" filled label="Use this layout" onPress={use} /><Show when={fault()}><span class="v-fault" role="alert">{fault()}</span></Show></div>
    </div>
  );
}

// ---- the options of the layout: the fixed region at the right edge shows them while Arrange is on
export function LayoutOptions(props) {
  const c = props.ctx;
  const view = () => c.picked()?.view;
  const cell = () => (c.picked()?.col ? c.picked() : null);
  const region = () => view() && regionOf(c.shown(), view());
  const shows = (name) => !!regionOf(c.shown(), name);
  const hidden = () => Object.keys(VIEW_NAMES).filter((name) => !shows(name));
  const [sure, setSure] = createSignal(false);
  const remove = () => {
    if (!sure()) { setSure(true); setTimeout(() => setSure(false), 3000); return; }
    setSure(false);
    c.removeLayout();
  };
  return (
    <div class="r3-layout-options">
      <Show when={region()}>
        <section aria-label="Options of the view">
          <p class="v-title">{VIEW_NAMES[view()]}</p>
          <p class="v-sub">Column {region().at[0]}, row {region().at[1]}. Press a free cell to move it there.</p>
          <Steps of={VIEW_NAMES[view()]} columns={region().at[2]} rows={region().at[3]} onStep={(axis, by) => c.size(view(), axis, by)} />
          <Show when={view() === "visualizer"}>
            <Picker kind="segments" size="small" label="Visualizer kind" options={named(["2D", "3D"])} picked={region().mode ?? "2D"} onPick={(m) => c.setOption("visualizer", "mode", m)} />
          </Show>
          <Button label="Hide view" onPress={() => c.hide(view())} />
          <p class="v-label">View in this region</p>
          <div class="r3-view-list">
            <For each={Object.keys(VIEW_NAMES)}>
              {(name) => <button type="button" class="r3-view-pick" aria-pressed={name === view() ? "true" : "false"} onClick={() => c.swap(view(), name)}>{VIEW_NAMES[name]}<Show when={name !== view() && shows(name)}><small>shows: they change places</small></Show></button>}
            </For>
          </div>
        </section>
      </Show>
      <Show when={cell()}>
        <section aria-label="Views that do not show">
          <p class="v-title">Free cell at column {cell().col}, row {cell().row}</p>
          <p class="v-sub">The free region there has {count(freeRegion(c.shown(), cell().col, cell().row)[2], "column", "columns")} and {count(freeRegion(c.shown(), cell().col, cell().row)[3], "row", "rows")}. Press a view to show it there.</p>
          <p class="v-label">Views that do not show</p>
          <div class="r3-view-list">
            <For each={hidden()} fallback={<p class="v-note">Each view shows.</p>}>
              {(name) => <button type="button" class="r3-view-pick" onClick={() => c.place(name, cell().col, cell().row)}>{VIEW_NAMES[name]}</button>}
            </For>
          </div>
        </section>
      </Show>
      <Show when={!c.picked()}>
        <p class="v-note">Press a view to change its size, to hide it, or to put another view in its region. Press a free cell to show a view there. The output continues.</p>
      </Show>
      <section class="r3-layout-part" aria-label="Options of the layout">
        <p class="v-title">Layout {c.shown().name}{c.changed() ? ", changed" : ""}</p>
        <p class="v-sub">The grid of this layout:</p>
        <Steps of="the layout" columns={c.shown().columns} rows={c.shown().rows} onStep={(axis, by) => c.grid(axis, by)} />
        <p class="v-sub">A layout has {GRID_LIMITS[0][0]} to {GRID_LIMITS[0][1]} columns and {GRID_LIMITS[1][0]} to {GRID_LIMITS[1][1]} rows.</p>
        <Button colour="danger" label={sure() ? `Press again to remove ${c.shown().name}` : "Remove layout"} off={isDeskLayout(c.shown().name) ? `${c.shown().name} is a layout of the desk` : undefined} onPress={remove} />
      </section>
    </div>
  );
}

// ---- the bar: the layout buttons. The lit button is the layout that shows.
export function Layouts(props) {
  const c = props.ctx;
  return (
    <div class="r3-layouts" role="group" aria-label="Layouts">
      <span class="r3-layouts-name">Layouts</span>
      <div class="r3-layouts-list">
        <For each={c.names()}>
          {(name) => (
            <button type="button" class="v-switch-btn r3-layout" aria-pressed={c.shown().name === name ? "true" : "false"} data-own={isDeskLayout(name) ? undefined : ""} onClick={() => c.recall(name)}>
              {name}<Show when={c.shown().name === name && c.changed()}><i class="r3-changed" title="Changed, not stored" /></Show>
            </button>
          )}
        </For>
      </div>
    </div>
  );
}

// ---- the tool line under the bar: Arrange, Undo, Lock, Store layout, the MIDI controller, and what the desk says
export function ToolLine(props) {
  const c = props.ctx;
  const d = c.desk;
  const midi = () => (!d.state.midi ? "The Lab has no hardware. The toggle connects a simulated APC mini mk2." : regionOf(c.shown(), "centre") ? "The APC mini mk2 is the control surface of the Programmer." : `The MIDI controller mirrors ${d.state.pages[d.state.page].name} of Execute.`);
  const armed = () => {
    if (c.arrange()) return c.picked()?.view ? `Arrange: ${VIEW_NAMES[c.picked().view]}. Change it at the right, or press a free cell to move it.` : c.picked() ? "Arrange: press a view in the list at the right." : "Arrange: press a view or a free cell.";
    if (d.state.tool === "Page options") return "Page options: change the page at the right.";
    return d.state.tool ? `${d.state.tool}: ${d.state.tool === "Move" && d.state.moving ? "press a free cell" : "press a control"}` : "";
  };
  return (
    <div class="v-status r3-line">
      <Button kind="toggle" size="small" label="Arrange" state={c.arrange() ? "on" : "off"} onPress={c.toggleArrange} />
      <Button size="small" label="Undo" off={c.canUndo() ? undefined : "No change to undo"} onPress={c.undo} />
      <Button kind="toggle" size="small" label="Lock" state={d.state.lock ? "on" : "off"} onPress={() => d.tool("Lock")} />
      <span class="r2-store">
        <input type="text" placeholder="Layout name" aria-label="Layout name" value={c.nameText()} onInput={(e) => c.setNameText(e.currentTarget.value)} onKeyDown={(e) => e.key === "Enter" && c.store()} />
        <Button size="small" label="Store layout" off={c.nameText().trim() ? undefined : "Type a layout name"} onPress={c.store} />
      </span>
      <Button kind="toggle" size="small" label="MIDI controller" state={d.state.midi ? "on" : "off"} onPress={() => d.set("midi", !d.state.midi)} />
      <Button size="small" label="Learn" off={LAB} onPress={() => {}} />
      <span class="r2-midi-line">{midi()}</span>
      <span class="v-gap" />
      <Show when={d.state.refusal}><span class="v-fault" role="alert">{d.state.refusal}</span></Show>
      <Show when={!d.state.refusal && c.note()}><span class="r3-note" role="status">{c.note()}</span></Show>
      <Show when={armed()}><span class="v-armed">{armed()}</span></Show>
    </div>
  );
}

export const R3_VIEWS = {
  execute: Execute,
  running: Running,
  masters: VIEWS.masters.view,
  tempo: VIEWS.tempo.view,
  visualizer: Visualizer,
  centre: Centre,
  rail: Rail,
  selection: Selection,
  patch: VIEWS.patch.view,
  why: Why,
  monitor: Monitor,
  outputs: VIEWS.outputs.view,
  showfile: VIEWS.showfile.view,
  layoutdata: LayoutData,
};
export const PINNED = { blackout: VIEWS.blackout.view, hand: VIEWS.programmer.view, grand: VIEWS.masters.view };
export { Options };
