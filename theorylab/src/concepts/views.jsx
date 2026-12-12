import { createEffect, createMemo, createSignal, For, Index, onCleanup, onMount, Show } from "solid-js";
import { Button, Fader, named, Picker } from "../../../ui/src/kit/index.ts";
import { garageRig } from "../data/garage.js";
import { mountGarageStage } from "../stage/garage-stage.js";
import { FIXTURES, fixtureAt, fixtureOf, GROUPS, hasColour, HYBRID_MS, LEVELS, PALETTES, paletteSwatch, PRESS } from "./engine.js";

const LAB = "Not in the Lab";
const cells = Array.from({ length: 64 }, (_, i) => ({ col: 1 + (i % 8), row: 1 + Math.floor(i / 8) }));

// ---- Execute
export function StackButton(props) {
  const d = props.ctx.desk;
  const stack = () => d.state.stacks[props.cell.stack];
  const run = () => d.state.running[props.cell.stack];
  return (
    <button
      type="button"
      class="x-btn"
      style={{ "grid-column": `${props.cell.col} / span ${props.cell.cols}`, "grid-row": `${props.cell.row} / span ${props.cell.rows}`, "--own": paletteSwatch(stack().colour) }}
      data-state={run() ? (run().flash ? "flash" : "on") : "ready"}
      data-ink={["Cobalt", "Red", "Ember"].includes(stack().colour) ? "paper" : undefined}
      data-picked={d.state.moving === props.cell.stack || (d.state.tool === "Cue stack options" && d.state.optionsOf === props.cell.stack) ? "" : undefined}
      aria-pressed={run() ? "true" : "false"}
      onPointerDown={(event) => { event.currentTarget.setPointerCapture(event.pointerId); d.down(props.cell.stack); }}
      onPointerUp={() => d.up(props.cell.stack)}
      onPointerCancel={() => d.up(props.cell.stack)}
    >
      <i class="x-btn-colour" />
      <span class="x-btn-name">{stack().name}</span>
      <span class="x-btn-meta">{stack().number} · {stack().level}{stack().press === "Hybrid" ? "" : ` · ${stack().press}`}</span>
    </button>
  );
}

function StackOptions(props) {
  const d = props.ctx.desk;
  const stack = () => d.state.stacks[d.state.optionsOf];
  const cell = () => d.cellOf(d.state.optionsOf);
  const step = (cols, rows) => d.size(stack().id, Math.max(1, cols), Math.max(1, rows));
  return (
    <Show when={stack()} fallback={<p class="v-note">Press the button of a cue stack.</p>}>
      <div class="v-options">
        <p class="v-title">Options of {stack().name}</p>
        <Picker kind="segments" size="small" label="Priority level" options={named(LEVELS)} picked={stack().level} onPick={(level) => d.set("stacks", stack().id, "level", level)} />
        <Picker kind="segments" size="small" label="Press" options={named(PRESS)} picked={stack().press} onPick={(press) => (d.state.lock ? d.refuse("Execute is locked.") : d.set("stacks", stack().id, "press", press))} />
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
      </div>
    </Show>
  );
}

function Execute(props) {
  const d = props.ctx.desk;
  const page = () => d.state.pages[d.state.page];
  const tool = (name) => <Button kind="toggle" size="small" label={name} colour={name === "Remove" ? "danger" : "plain"} state={d.state.tool === name ? "on" : "off"} onPress={() => d.tool(name)} />;
  const inPlace = () => props.ctx.concept.id === "b" && d.state.tool === "Cue stack options" && d.state.optionsOf && d.cellOf(d.state.optionsOf)?.page === d.state.page;
  return (
    <div class="v-execute" data-size={props.size}>
      <Show when={props.size === "full"}>
        <div class="v-bar">
          <Show when={props.ctx.concept.id === "b"}>
            <Picker kind="tabs" label="Page" options={named(d.state.pages.map((p) => p.name))} picked={page().name} onPick={(name) => d.set("page", d.state.pages.findIndex((p) => p.name === name))} />
            <Button size="small" label="Add page" onPress={d.addPage} />
          </Show>
          <span class="v-gap" />
          {tool("Cue stack options")}
          {tool("Move")}
          {tool("Remove")}
        </div>
      </Show>
      <div class="x-wrap">
        <div class="x-grid">
          <For each={cells}>{(c) => <button type="button" class="x-cell" tabindex="-1" aria-label={`Column ${c.col}, row ${c.row}`} style={{ "grid-column": c.col, "grid-row": c.row }} onClick={() => d.pressCell(c.col, c.row)} />}</For>
          <For each={page().cells}>{(cell) => <StackButton cell={cell} ctx={props.ctx} />}</For>
          <Show when={inPlace()}>
            {(() => {
              const cell = d.cellOf(d.state.optionsOf);
              const col = Math.min(cell.col, 5);
              const row = cell.row > 4 ? cell.row - 4 : cell.row + cell.rows;
              return <div class="x-in-place" style={{ "grid-column": `${col} / span 4`, "grid-row": `${row} / span 4` }}><StackOptions ctx={props.ctx} /></div>;
            })()}
          </Show>
        </div>
        <Show when={props.ctx.concept.id === "a" && props.size === "full"}>
          <div class="x-pages" role="tablist" aria-label="Page">
            <Index each={d.state.pages}>{(p, i) => <button type="button" role="tab" class="x-page" aria-selected={d.state.page === i ? "true" : "false"} onClick={() => d.set("page", i)}>{p().name}</button>}</Index>
            <button type="button" class="x-page x-page-add" onClick={d.addPage}>Add page</button>
          </div>
        </Show>
      </div>
    </div>
  );
}

// ---- Masters, Blackout, Running, Tempo
function Masters(props) {
  const d = props.ctx.desk;
  return (
    <Show
      when={props.size !== "strip"}
      fallback={
        <label class="v-grand">
          <span class="v-label">Grand Master</span>
          <input type="range" min="0" max="100" value={d.state.grand} onInput={(e) => d.set("grand", Number(e.currentTarget.value))} />
          <b>{d.state.grand}</b>
        </label>
      }
    >
      <div class="v-masters">
        <Index each={d.state.masters}>{(m, i) => <Fader label={m().group} most={100} value={m().level} onChange={(level) => d.set("masters", i, "level", level)} />}</Index>
        <Fader label="Haze" most={100} value={d.state.haze} onChange={(v) => d.set("haze", v)} />
        <Show when={props.ctx.concept.id === "a"}>
          <span class="v-free" /><span class="v-free" />
          <Fader label="Grand Master" most={100} value={d.state.grand} onChange={(v) => d.set("grand", v)} />
        </Show>
      </div>
    </Show>
  );
}

function Blackout(props) {
  const d = props.ctx.desk;
  let downAt = 0;
  const [holding, setHolding] = createSignal(false);
  const end = (latch) => {
    if (!holding()) return;
    setHolding(false);
    d.hold(false);
    if (latch && performance.now() - downAt < HYBRID_MS) d.set("blackout", !d.state.blackout);
  };
  return (
    <button
      type="button"
      class="v-blackout"
      data-state={d.state.blackout || holding() ? "on" : "off"}
      aria-pressed={d.state.blackout ? "true" : "false"}
      onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); downAt = performance.now(); setHolding(true); d.hold(true); }}
      onPointerUp={() => end(true)}
      onPointerCancel={() => end(false)}
    >
      <b>{d.state.blackout ? "Blackout on" : "Blackout"}</b>
      <span>{d.state.blackout ? "Press to end it" : "Tap or hold"}</span>
    </button>
  );
}

function Running(props) {
  const d = props.ctx.desk;
  const list = createMemo(() => Object.keys(d.state.running).map((id) => d.state.stacks[id]).filter(Boolean).sort((x, y) => d.state.running[y.id].since - d.state.running[x.id].since));
  return (
    <div class="v-running">
      <div class="v-bar">
        <span class="v-count">{list().length} cue stacks</span>
        <span class="v-gap" />
        <Button size="small" filled label="Release all" onPress={d.releaseAll} />
      </div>
      <ul class="v-list">
        <For each={list()} fallback={<li class="v-note">No cue stack plays.</li>}>
          {(stack) => (
            <li>
              <i class="v-swatch" style={{ background: paletteSwatch(stack.colour) }} />
              <span class="v-name">{stack.name}</span>
              <span class="v-sub">{stack.level}</span>
              <Button size="small" label="Stop" onPress={() => d.stop(stack.id)} />
            </li>
          )}
        </For>
      </ul>
    </div>
  );
}

function Tempo(props) {
  const d = props.ctx.desk;
  const beatOf = () => Math.floor(props.ctx.desk.frame().beat) % 4;
  return (
    <div class="v-tempo" data-size={props.size}>
      <span class="v-bpm">{d.state.bpm}</span>
      <span class="v-beats" aria-hidden="true"><For each={[0, 1, 2, 3]}>{(n) => <i data-on={beatOf() === n ? "" : undefined} />}</For></span>
      <Button size="small" glyph="−" label="Slower" onPress={() => d.set("bpm", Math.max(40, d.state.bpm - 1))} />
      <Button size="small" glyph="+" label="Faster" onPress={() => d.set("bpm", Math.min(240, d.state.bpm + 1))} />
      <Button size="small" label="Tap tempo" fires="down" onPress={d.tap} />
      <Show when={props.size !== "strip"}>
        <Picker kind="segments" size="small" label="Tempo source" options={[{ name: "Number" }, { name: "VirtualDJ", off: LAB }, { name: "Audio", off: LAB }]} picked="Number" onPick={() => {}} />
      </Show>
    </div>
  );
}

// ---- Programmer
function Programmer(props) {
  const d = props.ctx.desk;
  const count = () => Object.values(d.state.programmer).reduce((n, v) => n + Object.keys(v).length, 0);
  const [usedBy, setUsedBy] = createSignal(false);
  const [palette, setPalette] = createSignal(null);
  const first = () => fixtureOf(d.state.selection[0]);
  const none = () => (d.state.selection.length ? undefined : "Select a fixture");
  const colour = () => { const c = d.programmed("colour"); return Array.isArray(c) ? c : c?.palette ? PALETTES[c.palette] : [0, 0, 0, 0]; };
  const position = () => d.programmed("position") ?? { pan: 0.5, tilt: 0.3 };
  const part = (i, v) => d.setValue("colour", colour().map((x, j) => (j === i ? v / 100 : x)));
  const groupOn = (g) => g.fixtures.every((id) => d.state.selection.includes(id));
  const pick = (name) => (usedBy() ? setPalette(name) : d.state.selection.length ? d.setValue("colour", { palette: name }) : d.refuse("Select a fixture"));
  if (props.size === "strip")
    return (
      <div class="v-hand" data-on={count() ? "" : undefined}>
        <span><b>Programmer</b><i>{count() ? `${count()} values` : "No values"}</i></span>
        <Button size="small" filled={count() > 0} colour="manual" label="Release" onPress={d.release} />
      </div>
    );
  return (
    <div class="v-programmer" data-size={props.size}>
      <div class="v-group">
        <span class="v-label">Groups</span>
        <div class="v-wrap"><For each={GROUPS}>{(g) => <Button kind="toggle" size="small" label={g.name} state={groupOn(g) ? "on" : "off"} onPress={() => d.select(g.fixtures)} />}</For></div>
      </div>
      <Show when={props.size === "full"}>
        <div class="v-group">
          <span class="v-label">Fixtures</span>
          <div class="v-wrap"><For each={FIXTURES}>{(f) => <Button kind="toggle" size="small" label={f.name} state={d.state.selection.includes(f.id) ? "on" : "off"} onPress={() => d.select([f.id])} />}</For></div>
        </div>
      </Show>
      <div class="v-faders">
        <Fader label="Intensity" most={100} value={Math.round(100 * (d.programmed("intensity") ?? 0))} held={d.programmed("intensity") !== undefined} off={none()} onChange={(v) => d.setValue("intensity", v / 100)} />
        <Show when={props.size === "full" && first()?.pan}>
          <Fader label="Pan" most={first().pan} value={Math.round(position().pan * first().pan)} held={d.programmed("position") !== undefined} onChange={(v) => d.setValue("position", { ...position(), pan: v / first().pan })} />
          <Fader label="Tilt" most={first().tilt} value={Math.round(position().tilt * first().tilt)} held={d.programmed("position") !== undefined} onChange={(v) => d.setValue("position", { ...position(), tilt: v / first().tilt })} />
        </Show>
        <Show when={props.size === "full" && first() && hasColour(first())}>
          <For each={["Red", "Green", "Blue"]}>{(name, i) => <Fader label={name} most={100} value={Math.round(100 * colour()[i()])} held={d.programmed("colour") !== undefined} onChange={(v) => part(i(), v)} />}</For>
        </Show>
      </div>
      <div class="v-group">
        <span class="v-label">Colour palettes</span>
        <div class="v-wrap">
          <For each={Object.keys(PALETTES)}>{(name) => <button type="button" class="v-palette" style={{ "--own": paletteSwatch(name) }} onClick={() => pick(name)}>{name}</button>}</For>
          <Show when={props.size === "full"}><Button kind="toggle" size="small" label="Used by" state={usedBy() ? "on" : "off"} onPress={() => { setUsedBy(!usedBy()); setPalette(null); }} /></Show>
        </div>
        <Show when={usedBy() && palette()}>
          <ul class="v-list v-used"><li class="v-title">Used by {palette()}</li><For each={d.usedBy(palette())} fallback={<li class="v-note">No cue refers to this palette.</li>}>{(s) => <li>Cue stack {s.number}, Cue 1 <span class="v-sub">{s.name}</span></li>}</For></ul>
        </Show>
      </div>
      <div class="v-actions">
        <Button filled colour="manual" label="Record" off={count() ? undefined : "Set a value"} onPress={d.record} />
        <Button label="Release" onPress={d.release} />
      </div>
    </div>
  );
}

// ---- Patch, Why, Outputs, DMX monitor
function Patch(props) {
  const d = props.ctx.desk;
  const [universe, setUniverse] = createSignal(1);
  const shown = () => FIXTURES.filter((f) => f.universe === universe());
  const pick = (address) => { d.set("channel", { universe: universe(), address }); d.set("fixture", fixtureAt(universe(), address)?.id ?? null); };
  const grid = createMemo(() => Array.from({ length: 512 }, (_, i) => { const f = fixtureAt(universe(), i + 1); return { address: i + 1, f, first: f && (f.address === i + 1 || i % 32 === 0) }; }));
  return (
    <div class="v-patch" data-size={props.size}>
      <div class="v-bar">
        <Picker kind="tabs" label="Universe" options={named([1, 2, 3, 4, 5].map((u) => `Universe ${u}`))} picked={`Universe ${universe()}`} onPick={(name) => setUniverse(Number(name.slice(9)))} />
        <span class="v-gap" />
        <Button size="small" label="Add fixture" off={LAB} onPress={() => {}} />
        <Button size="small" label="Move fixture" off={LAB} onPress={() => {}} />
      </div>
      <div class="p-grid" role="grid" aria-label={`Universe ${universe()}`}>
        <For each={grid()}>
          {(c) => (
            <button type="button" class="p-cell" data-fixture={c.f ? "" : undefined} data-own={c.f && d.state.fixture === c.f.id ? "" : undefined} data-picked={d.state.channel?.universe === universe() && d.state.channel.address === c.address ? "" : undefined} aria-label={`${universe()}/${c.address}`} onClick={() => pick(c.address)}>
              {c.first ? <span>{c.f.name}</span> : c.f ? "" : c.address % 32 === 1 ? c.address : ""}
            </button>
          )}
        </For>
      </div>
      <ul class="v-list p-list">
        <For each={props.size === "full" ? FIXTURES : shown()}>
          {(f, i) => (
            <li data-picked={d.state.fixture === f.id ? "" : undefined} onClick={() => { setUniverse(f.universe); d.set("fixture", f.id); d.set("channel", { universe: f.universe, address: f.address }); }}>
              <span class="v-sub">{i() + 1}</span><span class="v-name">{f.name}</span><span class="v-sub">{f.type}, {f.mode}</span><b>{f.universe}/{f.address}</b>
            </li>
          )}
        </For>
      </ul>
    </div>
  );
}

function Why(props) {
  const d = props.ctx.desk;
  const why = () => (d.state.channel ? d.whyOf(d.state.channel.universe, d.state.channel.address) : null);
  const row = (name, value) => <><dt>{name}</dt><dd>{value}</dd></>;
  return (
    <Show when={d.state.channel} fallback={<p class="v-note">Select a channel on the universe grid.</p>}>
      <Show when={why()} fallback={<p class="v-note">Channel {d.state.channel.universe}/{d.state.channel.address} has no fixture.</p>}>
        <dl class="v-why">
          {row("Channel", `${d.state.channel.universe}/${d.state.channel.address} · ${why().channel}`)}
          {row("Value", <b class="v-value">{why().value}</b>)}
          {row("Fixture", why().fixture.name)}
          <Show when={why().stack}>
            {row("Playback", why().cell ? `Button in column ${why().cell.col}, row ${why().cell.row}, Page ${why().cell.page + 1}` : "No button")}
            {row("Cue stack", `${why().stack.name} · ${why().stack.level}`)}
            {row("Cue", "Cue 1")}
            <Show when={why().palette}>{row("Palette", why().palette)}</Show>
          </Show>
        </dl>
        <Show when={why().programmer}><p class="v-note v-by-hand">The programmer gives this channel its value.</p></Show>
        <Show when={!why().programmer && !why().stack}><p class="v-note">No cue stack and no programmer value controls this channel.</p></Show>
      </Show>
    </Show>
  );
}

function Outputs(props) {
  const d = props.ctx.desk;
  const lit = (from, to) => { const out = []; for (let u = from; u <= to && out.length < 6; u += 1) d.frame().universes.get(u).forEach((v, i) => { if (v && out.length < 6) out.push(`${u}/${i + 1} ${v}`); }); return out.join(" · ") || "Each channel is at 0"; };
  const outputs = [{ name: "DDP to 192.168.1.50:4048", sub: "Universes 2 to 5, RGBW pixels", from: 2, to: 5 }, { name: "DMX USB Pro", sub: "Universe 1", from: 1, to: 1 }];
  return (
    <div class="v-outputs">
      <ul class="v-list">
        <For each={outputs}>
          {(o) => (
            <li class="o-line">
              <i class="k-lamp" data-colour="ok" />
              <span class="v-name">{o.name}<span class="v-sub">{o.sub} · running, 44 a second</span></span>
              <Show when={d.state.debug}><code>{lit(o.from, o.to)}</code></Show>
            </li>
          )}
        </For>
      </ul>
      <div class="v-bar">
        <Button kind="toggle" size="small" label="Debug mode" state={d.state.debug ? "on" : "off"} onPress={() => d.set("debug", !d.state.debug)} />
        <span class="v-gap" />
        <Button size="small" label="Add output" off={LAB} onPress={() => {}} />
      </div>
      <p class="v-note">The Lab has no hardware. The two outputs are examples. The values are the live values of this desk.</p>
    </div>
  );
}

function Monitor(props) {
  let canvas;
  const d = props.ctx.desk;
  createEffect(() => {
    const { universes } = d.frame();
    if (!canvas) return;
    const g = canvas.getContext("2d");
    const wide = canvas.clientWidth > 520;
    const cell = Math.max(3, Math.floor(canvas.clientWidth / (wide ? 5 * 33 : 33)));
    const w = cell * 33 * (wide ? 5 : 1);
    const h = cell * 17 * (wide ? 1 : 5);
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    g.fillStyle = "#1c1a17";
    g.fillRect(0, 0, w, h);
    [1, 2, 3, 4, 5].forEach((u, n) => {
      const data = universes.get(u);
      const ox = wide ? n * cell * 33 : 0;
      const oy = wide ? 0 : n * cell * 17;
      for (let i = 0; i < 512; i += 1) {
        const v = data[i];
        g.fillStyle = v ? `rgb(${60 + v * 0.72},${56 + v * 0.7},${50 + v * 0.66})` : "#2b2824";
        g.fillRect(ox + (i % 32) * cell, oy + Math.floor(i / 32) * cell, cell - 1, cell - 1);
      }
    });
  });
  return <div class="v-monitor"><canvas ref={canvas} aria-label="The value of each channel of universes 1 to 5" /><p class="v-sub">Universes 1 to 5. 32 channels in each row.</p></div>;
}

// ---- Visualizer: the 3D garage, from the DMX of this desk
function Visualizer(props) {
  let canvas;
  const [stage, setStage] = createSignal(null);
  const [lens, setLens] = createSignal(garageRig.cameras[0]);
  const [failure, setFailure] = createSignal("");
  onMount(() => {
    try {
      const made = mountGarageStage(canvas, garageRig, { onCamera: setLens });
      made.setHaze(0.8);
      setStage(made);
      props.ctx.stages.add(made);
    } catch (error) {
      setFailure(`The visualizer cannot start: ${error.message}`);
    }
  });
  onCleanup(() => { props.ctx.stages.delete(stage()); stage()?.dispose(); });
  return (
    <figure class="v-visualizer">
      <canvas ref={canvas} aria-label="3D view of the garage, from the DMX values of this desk" />
      <Show when={failure()}><p class="v-note" role="alert">{failure()}</p></Show>
      <div class="v-cameras"><Picker kind="segments" size="small" label="Camera" options={garageRig.cameras.map((c) => ({ name: c.name }))} picked={lens().name} onPick={(name) => stage()?.cameras.set(garageRig.cameras.find((c) => c.name === name))} /></div>
    </figure>
  );
}

// ---- Show file, the layout as data, the switches
function ShowFile() {
  return (
    <div class="v-showfile">
      <p class="v-title">garage.bossylights</p>
      <p class="v-sub">Autosave on</p>
      <div class="v-wrap"><Button size="small" label="Open" off={LAB} onPress={() => {}} /><Button size="small" label="New" off={LAB} onPress={() => {}} /><Button size="small" label="Save as…" off={LAB} onPress={() => {}} /></div>
    </div>
  );
}

function LayoutData(props) {
  const text = () => JSON.stringify(props.ctx.layout(), null, 1).replace(/\[\s+(\d+),\s+(\d+),\s+(\d+),\s+(\d+)\s+\]/g, "[$1, $2, $3, $4]");
  const [fault, setFault] = createSignal("");
  let area;
  const use = () => {
    try {
      const next = JSON.parse(area.value);
      if (!Array.isArray(next.regions)) throw new Error("A layout has a list of regions.");
      props.ctx.setLayout(next);
      setFault("");
    } catch (error) {
      setFault(error.message);
    }
  };
  return (
    <div class="v-data">
      <p class="v-note">This text is the layout that you see. Change a view or the 4 numbers of a region, then press the button.</p>
      <textarea ref={area} spellcheck={false} aria-label="Layout as data" value={text()} />
      <div class="v-bar"><Button size="small" filled label="Use this layout" onPress={use} /><Show when={fault()}><span class="v-fault" role="alert">{fault()}</span></Show></div>
    </div>
  );
}

function Switch(props) {
  const c = props.ctx;
  return (
    <div class="v-switch" data-kind={c.concept.switch}>
      <For each={c.layouts}>{(layout, i) => <button type="button" class="v-switch-btn" aria-pressed={c.current() === i() ? "true" : "false"} onClick={() => c.setCurrent(i())}>{layout.name}</button>}</For>
      <Show when={c.concept.id === "b"}>
        <span class="v-gap" />
        <Button kind="toggle" size="small" label="Move" state={c.arrange() ? "on" : "off"} onPress={c.toggleArrange} />
        <Button kind="toggle" size="small" label="Lock" state={c.desk.state.lock ? "on" : "off"} onPress={() => c.desk.tool("Lock")} />
      </Show>
    </div>
  );
}

function Lock(props) {
  const d = props.ctx.desk;
  return <div class="v-lock"><Button kind="toggle" size="small" label="Lock" state={d.state.lock ? "on" : "off"} onPress={() => d.tool("Lock")} /></div>;
}

function Status(props) {
  const d = props.ctx.desk;
  const count = () => Object.values(d.state.programmer).reduce((n, v) => n + Object.keys(v).length, 0);
  return (
    <div class="v-status">
      <span><b>{props.ctx.concept.name}</b> {props.ctx.concept.title}</span>
      <span>garage.bossylights · Autosave on</span>
      <span><i class="k-lamp" data-colour="ok" />DDP 192.168.1.50:4048</span>
      <span><i class="k-lamp" data-colour="ok" />DMX USB Pro</span>
      <span class="v-dashed"><i class="k-lamp" data-fill="dashed" />MIDI controller</span>
      <span class="v-gap" />
      <Show when={d.state.refusal}><span class="v-fault" role="alert">{d.state.refusal}</span></Show>
      <Show when={d.state.tool}><span class="v-armed">{d.state.tool}: {d.state.tool === "Move" && d.state.moving ? "press a free cell" : "press a button"}</span></Show>
      <span class="v-flag" data-on={count() ? "" : undefined}>Programmer {count() ? `${count()} values` : "no values"}</span>
    </div>
  );
}

function Context(props) {
  const d = props.ctx.desk;
  return <Show when={d.state.tool === "Cue stack options"} fallback={<Programmer {...props} size="compact" />}><StackOptions ctx={props.ctx} /></Show>;
}

export const VIEWS = {
  status: { view: Status },
  views: { view: Switch },
  layouts: { view: Switch },
  lock: { view: Lock },
  execute: { name: "Execute", view: Execute },
  masters: { name: "Masters", view: Masters },
  blackout: { view: Blackout },
  running: { name: "Running", view: Running },
  tempo: { name: "Tempo", view: Tempo },
  programmer: { name: "Programmer", view: Programmer },
  context: { name: (ctx) => (ctx.desk.state.tool === "Cue stack options" ? "Cue stack options" : "Programmer"), view: Context },
  patch: { name: "Patch", view: Patch },
  why: { name: "Why", view: Why },
  outputs: { name: "Outputs", view: Outputs },
  monitor: { name: "DMX monitor", view: Monitor },
  visualizer: { name: "Visualizer", view: Visualizer },
  showfile: { name: "Show file", view: ShowFile },
  layoutdata: { name: "Layout", view: LayoutData },
};
