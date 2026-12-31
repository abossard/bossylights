import { createEffect, createMemo, createSignal, For, on, onCleanup, Show } from "solid-js";
import { createEngineDesk } from "../fabric/engine";
import { placeIn, spotOfText, textOfSpot } from "../fabric/stage-hand";
import { useFabric } from "../fabric/store";
import { countOf, createStage } from "../fabric/today-stage";
import { refsOf } from "../fabric/things";
import type { Surface } from "../engine-api";
import { View } from "../fabric/View";
import { isPanel, sameSurface, surfacesOf } from "../stage-text";
import { createForeground } from "../engine";
import { named, Picker } from "../kit/index";
import { apart, isFull, rankOf, textOf, wideOf } from "../fabric/apart";
import { headsIn } from "./stage-actions";
import { createCarried } from "./carried";
import { trussesOf } from "../stage-scene";
import { type HandAct, type Picture3D, Visualizer3D } from "../Visualizer3D";
import "./show.css";
import "./stage.css";

const VIEWS = ["Front", "Above", "Free"] as const;
type Eye = (typeof VIEWS)[number];
type At = readonly [number, number];
const HINTS: Record<Eye, string> = { Front: "Drag a fixture or a truss to move it", Above: "Drag a fixture or a truss to move it", Free: "Drag beside the fixtures to turn the view" };

/** The room for a name in the picture, in px: also how wide a fixture is, and how far the name of a group with no fixture is below its place. */
const NAME = { letter: 7, high: 16, body: 24, below: 24 };
/** The room with each fixture that is on the stage, and its light at the output. A drag puts the selected fixtures on another place of a truss, a wall or the floor, or with none selected a truss with all that hangs on it, and a press on a wall or a booth selects it. */
export function Stage() {
  const desk = useFabric();
  const { all, get, isHeld, isOpen, light, live, named: namesOf, part, say, select, selected, target } = desk;
  const stage = part(createStage);
  const { carried, carry, land } = part(createCarried);
  const { withNoOutput } = part(createEngineDesk);
  const { bodies, lights } = light();
  const foreground = createForeground();
  const drew = stage.draws();
  const [eye, setEye] = createSignal<Eye>("Front");
  const [picture, setPicture] = createSignal<Picture3D>();
  const [box, setBox] = createSignal({ wide: 0, high: 0 });
  const [frame, setFrame] = createSignal<readonly [At, At]>();
  let element: HTMLDivElement | undefined;
  /** Shift or Command at the last press: 1 fixture more or less. */
  let more = false;
  /** The fixture was selected before the press. */
  let was = false;

  const ids = createMemo(() => selected("Fixture").map(({ id }) => id), undefined, { equals: (one, other) => one.join() === other.join() });
  const placed = createMemo(() => all("Fixture").filter(({ id }) => stage.isPlaced(id)));
  const shown = createMemo(() => { const there = new Set(placed().map(({ id }) => id)); return bodies().filter(({ fixture }) => there.has(fixture)); });
  /** The truss that the hand took. */
  const [truss, setTruss] = createSignal<number>();
  // Selected fixtures take the place of a selected wall or booth.
  createEffect(on(ids, (now) => { if (now.length > 0) stage.selectThing(undefined); }, { defer: true }));

  const pick = (view: string) => {
    if (view === "Front") picture()?.first();
    if (view === "Above") picture()?.from("Top");
    if (view === "Free") picture()?.from("Free");
    setEye(view as Eye);
  };
  const seen = (mm: readonly [number, number, number]) => {
    const at = picture()?.seenAt([mm[0] / 1000, mm[1] / 1000, mm[2] / 1000]);
    return at && { x: at[0] * box().wide, y: at[1] * box().high };
  };
  /** The fixture under the pointer. */
  const [over, setOver] = createSignal<number>();
  const pointAt = (event: PointerEvent) => {
    // The card at the pointer. No other place of the desk takes a fixture from it.
    if (goesTo() !== undefined) carry(event, { name: namesOf(ids().map((id) => ({ kind: "Fixture", id }))) }, true);
    const { left, top, width, height } = element!.getBoundingClientRect();
    setOver(event.buttons === 0 ? picture()?.fixtureAt([(event.clientX - left) / width, (event.clientY - top) / height]) : undefined);
  };
  const full = createMemo(() => isFull(placed().map(({ name }) => name), NAME.letter, box().wide));
  const names = createMemo(() => {
    const chosen = new Set(ids());
    const list = placed().flatMap(({ id, name, number }) => {
      const warns = withNoOutput().has(id);
      const isOver = id === over();
      const text = textOf({ name: warns ? `${name}, no output` : name, number }, { full: full(), isOver, chosen: chosen.has(id) });
      if (text === "" && !warns) return [];
      const place = stage.placeOf(id)!;
      const at = seen(place.at);
      // The name of a fixture that hangs is over it, and that of a fixture that stands is under it.
      return at ? [{ id, name: text, x: at.x, y: at.y + (Math.abs(place.turn[2]) > 900 ? -12 : 12), wide: text === "" ? NAME.high : wideOf(text, NAME.letter), chosen: chosen.has(id), isOver, warns }] : [];
    });
    return apart(list.sort((one, other) => rankOf(one) - rankOf(other)), NAME.high, box().high, full() ? 0 : undefined);
  });
  const sweep = (now: readonly [At, At] | undefined) => {
    setFrame(now);
    if (!now) return;
    const [[a, b], [c, d]] = now;
    const [left, right, top, bottom] = [Math.min(a, c) * box().wide, Math.max(a, c) * box().wide, Math.min(b, d) * box().high, Math.max(b, d) * box().high];
    select("Fixture", placed().filter(({ id }) => { const at = seen(stage.placeOf(id)!.at); return at && at.x > left && at.x < right && at.y > top && at.y < bottom; }).map(({ id }) => id));
  };
  /** The fixture that he took goes to the pointer, so it is the first one. */
  const [grabbed, setGrabbed] = createSignal<number>();
  /** The truss, the wall or the floor that takes the fixtures that he drags in the room. */
  const [goesTo, setGoesTo] = createSignal<Surface>();
  const letGo = () => {
    if (goesTo() === undefined) return;
    setGoesTo(undefined);
    land();
  };
  const drag = (act: HandAct | undefined) => {
    const place = act && "Place" in act ? act.Place : undefined;
    if (typeof place === "object" && "On" in place && ids().length > 0) setGoesTo(place.On.on);
    else letGo();
    stage.drag([...ids()].sort((one, other) => Number(other === grabbed()) - Number(one === grabbed())), act);
  };
  const heads = createMemo(() => headsIn(desk));
  const count = () => countOf(heads());
  /** A group stands for more than 1 head, so it can also look along a line. */
  const isRow = () => count() > 1 || heads().groups.length > 0;
  /** The groups with no fixture: 1 head stands for each of them. */
  const standIns = createMemo(() => all("Group").flatMap(({ id, name }) => { const at = stage.standInOf(id)?.at; const point = at && seen(at); return point ? [{ id, name: `${name}, no fixtures yet`, at, ...point }] : []; }));
  /** How far the name of each of these groups goes down or up, so that it covers no fixture and no other name. */
  const standInNames = createMemo(() => {
    const fixtures = placed().flatMap(({ id }) => { const at = seen(stage.placeOf(id)!.at); return at ? [{ x: at.x, y: at.y, wide: NAME.body }] : []; });
    const taken = [...names(), ...fixtures];
    const own = standIns().map(({ id, name, x, y }) => ({ id, x, y: y + NAME.below, by: y + NAME.below, wide: wideOf(name, NAME.letter) }));
    return new Map(apart(own, NAME.high, box().high, undefined, taken).map(({ id, y, by }) => [id, y - by]));
  });
  const chosenGroups = createMemo(() => new Set(selected("Group").map(({ id }) => id)));
  /** The point that the heads look at: on the floor, he can set how high it is. */
  const lightAt = (at: At) => { const point = picture()?.lightAt(at); return point && (point[1] === 0 ? ([point[0], stage.high(), point[2]] as const) : point); };
  let step = stage.newStep();
  const aim = (from: At, to?: At) => {
    const [one, other] = [lightAt(from), to && lightAt(to)];
    if (one && (!to || other)) void stage.aim(heads(), other ? [[...one], [...other]] : [[...one]], step).then(say);
  };
  /** With Fan, a press gives a line of 60 % of the width of the room, with its middle at the point. */
  const aimPress = (at: At) => {
    const point = lightAt(at);
    if (!point) return select("Fixture", []);
    step = stage.newStep();
    const wide = Math.round((stage.size().sides[1] - stage.size().sides[0]) * 0.3);
    void stage.aim(heads(), stage.how() === "Fan" && isRow() ? [[point[0] - wide, point[1], point[2]], [point[0] + wide, point[1], point[2]]] : [[...point]], step).then(say);
  };
  /** All of 1 drag is 1 step of Undo. */
  const aimDrag = (now: readonly [At, At] | undefined) => {
    if (!now) step = stage.newStep();
    else if (stage.how() === "Fan" && isRow()) aim(...now);
    else aim(now[1]);
  };
  /** With no head to aim, or from a place beside the room, a drag selects in a frame. */
  const sweeps = (from: At) => (count() > 0 && !more && lightAt(from) && (eye() !== "Free" || stage.how() === "Fan") ? aimDrag : eye() === "Free" ? undefined : sweep);
  const reading = () => {
    const { fixtures, groups } = heads();
    const who = () => (count() > 1 ? (groups.length > 0 ? "them" : `${count()} heads`) : groups[0]?.name ?? get({ kind: "Fixture", id: fixtures[0]! })?.name);
    if (live().blackout) return "Blackout";
    if (count() > 0) return isRow() && stage.how() === "Fan" ? `Drag a line in the room to aim ${who()} along it` : `Click a point in the room to aim ${who()} at it`;
    if (placed().length > 0) return HINTS[eye()];
    return standIns().length > 0 ? "Click a group to aim it" : "Drag a fixture from the list into the room";
  };
  /** The points of the last press, and the person who stands there, while the same heads are selected. */
  /** The Programmer does not have the values of this press any more: he recorded or released them. */
  const [ended, setEnded] = createSignal<ReturnType<typeof stage.aimed>>();
  createEffect(on(() => { const of = stage.aimed()?.of; return of && (of.fixtures.some((id) => isHeld({ kind: "Fixture", id })) || of.groups.some(({ id }) => isHeld({ kind: "Group", id }))); }, (now, was) => { if (was && !now) setEnded(() => stage.aimed()); }));
  const marks = createMemo(() => {
    const now = stage.aimed();
    if (!now || now === ended() || JSON.stringify(now.of) !== JSON.stringify(heads())) return undefined;
    const points = now.points.flatMap((point) => seen(point) ?? []);
    const feet = now.high > 0 && now.points[0]?.[1] === now.high ? seen([now.points[0][0], 0, now.points[0][2]]) : undefined;
    const from = standIns().filter(({ id }) => now.of.groups.some((group) => group.id === id));
    const ways = from.flatMap((group) => points.map((to) => ({ from: group, to })));
    return { points, ways, person: feet && points[0] && { ...feet, high: feet.y - points[0].y } };
  });
  const ghost = target<string>({
    place: placeIn(stage),
    element: () => element,
    spotAt: (x, y) => {
      const { left, top, width, height } = element!.getBoundingClientRect();
      const spot = picture()?.spotAt([(x - left) / width, (y - top) / height]);
      return spot && textOfSpot(spot);
    },
  });
  /** What carries the spot under the pointer: the held fixtures go there. */
  const heldOn = createMemo(() => { const now = ghost(); return now ? spotOfText(now.at).on : goesTo(); });
  const surfaceName = () => surfacesOf(stage.room()).find(([each]) => sameSurface(each, heldOn()))?.[1];
  const held = createMemo(() => { const now = ghost(); const at = now && seen(spotOfText(now.at).at); return at && { ...at, name: `${namesOf(refsOf(now.items) ?? [])}, ${surfaceName()}` }; });
  /** The 2 long tubes of the truss that takes the held fixtures, each from its end to its end. */
  const litTubes = createMemo(() => {
    const on = heldOn();
    if (typeof on !== "object" || on === null) return [];
    return trussesOf(stage.room()).filter(({ truss }) => truss === on.Truss).slice(0, 2).flatMap(({ stand: { at: [x, y, z] }, at: [, up], size: [long] }) => {
      const [from, to] = [-1, 1].map((side) => picture()?.seenAt([x + (side * long) / 2, y + up, z]));
      return from && to ? [[from, to] as const] : [];
    });
  });
  /** The wall that the held fixtures go to, else the truss that the hand took, else the selected wall or booth. */
  const marked = createMemo(() => { const [on, bar, now] = [heldOn(), truss(), stage.thing()]; return on === "Back" || on === "Left" || on === "Right" ? { side: on } : bar !== undefined ? { truss: bar } : now === undefined ? undefined : { thing: now }; });
  const listen = (room: HTMLDivElement) => {
    element = room;
    const sizes = new ResizeObserver(() => setBox({ wide: room.clientWidth, high: room.clientHeight }));
    sizes.observe(room);
    onCleanup(() => sizes.disconnect());
  };
  return (
    <View name="Stage" reading={reading()}
      tools={<Picker kind="segments" label="View" options={named(VIEWS)} picked={eye()} onPick={pick} />}>
      <div class="w-stage" ref={listen} onPointerMove={pointAt} onPointerLeave={() => setOver(undefined)} on:pointerdown={{ capture: true, handleEvent: (event: PointerEvent) => { more = event.shiftKey || event.metaKey; } }}>
        <Visualizer3D
          ref={setPicture}
          room={stage.room}
          size={stage.size}
          selected={ids}
          marked={marked}
          points={() => []}
          bodies={shown}
          lights={lights}
          shows={foreground}
          drew={drew}
          onWorks={() => undefined}
          onKey={() => undefined}
          onEye={() => setEye("Free")}
          onGrab={(on) => {
            // A panel covers much of the room, so while heads are selected a press on it aims them. The list, or Shift, selects the panel.
            if ("fixture" in on && count() > 0 && !more && !ids().includes(on.fixture) && isPanel(stage.placeOf(on.fixture)!.sort)) return "through";
            setGrabbed("fixture" in on ? on.fixture : undefined);
            was = "fixture" in on && ids().includes(on.fixture);
            setTruss("truss" in on && !more && ids().length === 0 ? on.truss : undefined);
            if ("fixture" in on && !was && !more) select("Fixture", [on.fixture]);
            return undefined;
          }}
          press={(on, _point, at) => {
            const isAim = count() > 0 && !more && !(on && "fixture" in on && ids().includes(on.fixture));
            if (isAim) aimPress(at);
            else if (on && "fixture" in on) {
              const id = on.fixture;
              if (more) select("Fixture", ids().includes(id) ? ids().filter((each) => each !== id) : [...ids(), id]);
              else if (was) select("Fixture", [id]);
            } else if (!more) {
              select("Fixture", []);
              stage.selectThing(on && "thing" in on ? on.thing : undefined);
            }
          }}
          drags={() => ({ act: "carry", axis: undefined, marked: marked(), upright: eye() === "Front" })}
          sweeps={sweeps}
          onDrag={drag}
          onDrop={() => { letGo(); void stage.drop().then(say); }}
        />
        <div class="w-stand-ins">
          <For each={standIns().map(({ id }) => id)}>{(id) => {
            const of = () => standIns().find((each) => each.id === id)!;
            return <button type="button" aria-pressed={chosenGroups().has(id)} aria-label={of().name} style={{ left: `${of().x}px`, top: `${of().y}px` }} onClick={() => select("Group", [id])}><i /><Show when={standInNames().has(id)}><span style={{ transform: `translateY(${standInNames().get(id)}px)` }}>{of().name}</span></Show></button>;
          }}</For>
        </div>
        <div class="w-stage-over" aria-hidden="true">
          <For each={names()}>{({ name, x, y, chosen, isOver, warns }) => <span data-chosen={chosen ? "" : undefined} data-over={isOver ? "" : undefined} data-warn={warns ? "" : undefined} style={{ left: `${x}px`, top: `${y}px` }}>{name}</span>}</For>
          <Show when={marks()}>{(now) => (
            <svg class="w-stage-aim">
              <Show when={now().person}>{(person) => <g data-testid="person" transform={`translate(${person().x} ${person().y}) scale(${person().high})`}><circle cx="0" cy="-1" r="0.09" /><path d="M-0.17 -0.85 L0.17 -0.85 L0.11 0 L-0.11 0 Z" /></g>}</Show>
              <For each={now().ways}>{({ from, to }) => <g class="w-stage-dark" data-testid="group-way"><line x1={from.x} y1={from.y} x2={to.x} y2={to.y} /></g>}</For>
              <Show when={now().points.length > 1}><line x1={now().points[0]!.x} y1={now().points[0]!.y} x2={now().points[1]!.x} y2={now().points[1]!.y} /></Show>
              <For each={now().points}>{({ x, y }) => <path data-testid="aim" d={`M${x - 11} ${y}h22M${x} ${y - 11}v22M${x - 7} ${y}a7 7 0 1 0 14 0a7 7 0 1 0 -14 0`} />}</For>
            </svg>
          )}</Show>
          <svg class="w-stage-aim">
            <g class="w-stage-truss" data-testid="lit-truss">
              <For each={litTubes()}>{([from, to]) => <line x1={`${from[0] * 100}%`} y1={`${from[1] * 100}%`} x2={`${to[0] * 100}%`} y2={`${to[1] * 100}%`} />}</For>
            </g>
            <For each={picture()?.darkWays()}>{([from, to]) => <g class="w-stage-dark" data-testid="dark-way"><line x1={`${from[0] * 100}%`} y1={`${from[1] * 100}%`} x2={`${to[0] * 100}%`} y2={`${to[1] * 100}%`} /><circle cx={`${to[0] * 100}%`} cy={`${to[1] * 100}%`} r="3" /></g>}</For>
          </svg>
          <Show when={held()}>{(now) => <b style={{ left: `${now().x}px`, top: `${now().y}px` }}>{now().name}</b>}</Show>
          {/* A layout with a page shows the card itself. */}
          <Show when={goesTo() !== undefined && !isOpen("page") && carried()}>{(now) => <div class="s-carried w-stage-card" style={{ left: `${now().x}px`, top: `${now().y}px` }}><b>{now().name}</b><small>{surfaceName()}</small></div>}</Show>
          <Show when={frame()}>{(now) => { const [x, y] = [() => now().map(([across]) => across * 100), () => now().map(([, down]) => down * 100)]; return <i style={{ left: `${Math.min(...x())}%`, right: `${100 - Math.max(...x())}%`, top: `${Math.min(...y())}%`, bottom: `${100 - Math.max(...y())}%` }} />; }}</Show>
        </div>
      </div>
    </View>
  );
}
