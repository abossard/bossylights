import { createEffect, createMemo, createSignal, For, on, onCleanup, Show } from "solid-js";
import { placeIn, pointOfSpot, spotOfPoint } from "../fabric/stage-hand";
import { useFabric } from "../fabric/store";
import { createStage } from "../fabric/today-stage";
import { refsOf } from "../fabric/things";
import { View } from "../fabric/View";
import { createForeground } from "../engine";
import { named, Picker } from "../kit/index";
import { type HandAct, type Picture3D, Visualizer3D } from "../Visualizer3D";
import "./stage.css";

const VIEWS = ["Front", "Above", "Free"] as const;
type Eye = (typeof VIEWS)[number];
type At = readonly [number, number];
const HINTS: Record<Eye, string> = { Front: "Drag a fixture or a truss to move it", Above: "Drag a fixture or a truss to move it", Free: "Drag beside the fixtures to turn the view" };

/** The room for a name in the picture, in px. */
const NAME = { letter: 7, high: 16 };
/** The names that fit: a name that covers one before it does not show. */
function fitting<T extends { name: string; x: number; y: number }>(names: readonly T[]): T[] {
  const shown: (T & { half: number })[] = [];
  for (const each of names) {
    const half = (each.name.length * NAME.letter) / 2;
    if (shown.every((other) => Math.abs(other.x - each.x) > half + other.half || Math.abs(other.y - each.y) > NAME.high)) shown.push({ ...each, half });
  }
  return shown;
}

/** The room with each fixture that is on the stage, and its light at the output. A drag moves the selected fixtures, or with none selected a truss with all that hangs on it, and a press on a wall or a booth selects it. */
export function Stage() {
  const { all, get, light, live, part, say, select, selected, target } = useFabric();
  const stage = part(createStage);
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
  const marked = createMemo(() => { const [bar, now] = [truss(), stage.thing()]; return bar !== undefined ? { truss: bar } : now === undefined ? undefined : { thing: now }; });
  // Selected fixtures take the place of a selected wall or booth.
  createEffect(on(ids, (now) => { if (now.length > 0) stage.selectThing(undefined); }, { defer: true }));

  const pick = (view: string) => {
    if (view === "Front") picture()?.first();
    if (view === "Above") picture()?.from("Top");
    setEye(view as Eye);
  };
  const seen = (mm: readonly [number, number, number]) => {
    const at = picture()?.seenAt([mm[0] / 1000, mm[1] / 1000, mm[2] / 1000]);
    return at && { x: at[0] * box().wide, y: at[1] * box().high };
  };
  const names = createMemo(() => {
    const chosen = new Set(ids());
    const list = placed().flatMap(({ id, name }) => {
      const place = stage.placeOf(id)!;
      const at = seen(place.at);
      // The name of a fixture that hangs is over it, and that of a fixture that stands is under it.
      return at ? [{ id, name, x: at.x, y: at.y + (Math.abs(place.turn[2]) > 900 ? -12 : 12), chosen: chosen.has(id) }] : [];
    });
    return fitting([...list.filter(({ chosen }) => chosen), ...list.filter(({ chosen }) => !chosen)]);
  });
  const sweep = (now: readonly [At, At] | undefined) => {
    setFrame(now);
    if (!now) return;
    const [[a, b], [c, d]] = now;
    const [left, right, top, bottom] = [Math.min(a, c) * box().wide, Math.max(a, c) * box().wide, Math.min(b, d) * box().high, Math.max(b, d) * box().high];
    select("Fixture", placed().filter(({ id }) => { const at = seen(stage.placeOf(id)!.at); return at && at.x > left && at.x < right && at.y > top && at.y < bottom; }).map(({ id }) => id));
  };
  const drag = (act: HandAct | undefined) => {
    if (!act || !("Place" in act) || typeof act.Place === "string" || !("By" in act.Place)) return stage.drag(ids(), act);
    // The lowest one stops at the floor.
    stage.drag(ids(), undefined);
    const [x, y, z] = act.Place.By.by;
    const lowest = Math.max(0, Math.min(...ids().map((id) => stage.placeOf(id)?.at[1] ?? 0)));
    stage.drag(ids(), { Place: { By: { by: [x, Math.max(-lowest, y), z] } } });
  };
  const ghost = target<string>({
    place: placeIn(stage),
    element: () => element,
    spotAt: (x, y) => {
      const { left, top, width, height } = element!.getBoundingClientRect();
      const point = picture()?.pointAt([(x - left) / width, (y - top) / height]);
      return point && spotOfPoint([point[0], Math.max(0, point[1]), point[2]]);
    },
  });
  const held = createMemo(() => { const now = ghost(); const at = now && seen(pointOfSpot(now.at)); return at && { ...at, name: (refsOf(now.items) ?? []).map((ref) => get(ref)?.name).join(", ") }; });
  const listen = (room: HTMLDivElement) => {
    element = room;
    const sizes = new ResizeObserver(() => setBox({ wide: room.clientWidth, high: room.clientHeight }));
    sizes.observe(room);
    onCleanup(() => sizes.disconnect());
  };
  return (
    <View name="Stage" reading={live().blackout ? "Blackout" : placed().length > 0 ? HINTS[eye()] : "Drag a fixture from the list into the room"}
      tools={<Picker kind="segments" label="View" options={named(VIEWS)} picked={eye()} onPick={pick} />}>
      <div class="w-stage" ref={listen} on:pointerdown={{ capture: true, handleEvent: (event: PointerEvent) => { more = event.shiftKey || event.metaKey; } }}>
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
            was = "fixture" in on && ids().includes(on.fixture);
            setTruss("truss" in on && !more && ids().length === 0 ? on.truss : undefined);
            if ("fixture" in on && !was && !more) select("Fixture", [on.fixture]);
          }}
          press={(on) => {
            if (on && "fixture" in on) {
              const id = on.fixture;
              if (more) select("Fixture", ids().includes(id) ? ids().filter((each) => each !== id) : [...ids(), id]);
              else if (was) select("Fixture", [id]);
            } else if (!more) {
              select("Fixture", []);
              stage.selectThing(on && "thing" in on ? on.thing : undefined);
            }
          }}
          drags={() => ({ act: "place", axis: undefined, marked: marked(), upright: eye() === "Front" })}
          sweeps={() => (eye() === "Free" ? undefined : sweep)}
          onDrag={drag}
          onDrop={() => void stage.drop().then(say)}
        />
        <div class="w-stage-over" aria-hidden="true">
          <For each={names()}>{({ name, x, y, chosen }) => <span data-chosen={chosen ? "" : undefined} style={{ left: `${x}px`, top: `${y}px` }}>{name}</span>}</For>
          <Show when={held()}>{(now) => <b style={{ left: `${now().x}px`, top: `${now().y}px` }}>{now().name}</b>}</Show>
          <Show when={frame()}>{(now) => { const [x, y] = [() => now().map(([across]) => across * 100), () => now().map(([, down]) => down * 100)]; return <i style={{ left: `${Math.min(...x())}%`, right: `${100 - Math.max(...x())}%`, top: `${Math.min(...y())}%`, bottom: `${100 - Math.max(...y())}%` }} />; }}</Show>
        </div>
      </div>
    </View>
  );
}
