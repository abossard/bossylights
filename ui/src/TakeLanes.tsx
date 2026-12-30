import { createEffect, createMemo, Index, on, Show } from "solid-js";
import type { Engine } from "./engine";
import { coloursIn, columnsOf, DIAMOND, didText, gripAt, type Lane, lengthEdit, lineOf, stackOf, type Mark, marksOf, moveEdit, type Names, namesOf, newPoint, placesBetween, pointEdit, type Shown, STEP } from "./take";
import type { TakeHand } from "./TakeEdit";
import { type Scale, sizeOf, timeAt, xOf } from "./time-scale";
import { type Spot, TimelineRow } from "./TimelineRow";
import { type Sheet, Drawing } from "./Waveform";
import { type DragEnds, ownLook } from "./kit/index";

/** How much of its colour the bar has that shows a cue stack while it is on. */
const QUIET = 0.26;
/** How much of its colour the area below a line has. */
const AREA = 0.3;
/** The sizes of a mark, of the line of a mark and of the text beside it, in px. */
const MARGIN = 3;
const LINE = 2;
const GAP = 4;
/** The size of a point of the selected line, and the least room between 2 of them. */
const POINT = 8;
const POINT_ROOM = 14;

/** The height of a level in a row that is `height` px high, in px from its top. */
const heightAt = (level: number, height: number): number => MARGIN + (1 - level / 255) * (height - 2 * MARGIN);

/** What a row shows of the selection: the places of its selected actions in the take, whether the line of the only one shows its points, and the selected point. */
interface Selected {
  places: number[];
  points: boolean;
  point: number | undefined;
}

/** The words of an action: their left side, and the box in which they are, in the pixels of the canvas. */
interface Words {
  text: string;
  start: number;
  box: [left: number, top: number, width: number, height: number];
}

/** The same thing in the take of Compare, behind the row and not behind its `words`: an outline while it is on, a thin line for its level, and a hairline for each other action. */
function drawTrace(trace: Lane, length: number, words: Words[], { context, width, height, ratio, x, paint }: Sheet) {
  const beside = new Path2D();
  beside.rect(0, 0, width, height);
  for (const { box } of words) beside.rect(...box);
  context.save();
  context.clip(beside, "evenodd");
  const top = Math.round(MARGIN * ratio);
  const tall = height - 2 * top;
  const thin = Math.max(1, Math.round(ratio));
  const heightOf = (level: number) => top + (1 - level / 255) * tall;
  paint("--mute");
  for (const { start, end } of trace.runs) {
    const [from, to] = [x(start), x(end ?? length)];
    for (const edge of [from, to - thin]) context.fillRect(edge, top, thin, tall);
    for (const edge of [top, height - top - thin]) context.fillRect(from, edge, to - from, thin);
  }
  for (const { start, end, level } of trace.holds) context.fillRect(x(start), heightOf(level), x(end ?? length) - x(start), thin);
  for (const action of trace.actions) {
    const line = lineOf(action);
    if (!line) context.fillRect(x(action.at), top, thin, tall);
    else for (const { x: at, low, high } of columnsOf(line, action.at, x, width)) context.fillRect(at, heightOf(high), 1, heightOf(low) - heightOf(high) + thin);
  }
  context.restore();
}

/** The words of `mark`, which take only the room that is free up to the next mark at `next`. A mark of more than one action has none. */
function wordsOf({ context, scale, height, ratio }: Sheet, mark: Mark, next = scale.width): Words | undefined {
  if (mark.actions.length > 1) return undefined;
  const text = didText(mark.actions[0].did);
  const free = mark.to + GAP;
  const { width, actualBoundingBoxAscent: above, actualBoundingBoxDescent: below } = context.measureText(text);
  if (width > Math.round((next - free - GAP) * ratio)) return undefined;
  const start = Math.round(free * ratio);
  // 1 px more on each side for the soft edge of a letter
  const [left, top] = [start - 1, Math.floor(height / 2 - above) - 1];
  return { text, start, box: [left, top, Math.ceil(width) + 2, Math.ceil(height / 2 + below) + 1 - top] };
}

/**
 * One row for each thing of a take (RECORD-LIVE), as the simulation shows it: a quiet bar while a cue stack, Blackout or a value of the programmer is on, a mark for On and for Off, a full bar for a held press, a triangle for Go, for Go to cue and for Back, a diamond for a palette, and
 * a line for the level of a fader or of an intensity, which is thin while the level rests. Release all goes over all rows. The actions
 * of the pass that runs have the colour of the programmer, and the cue stack goes on up to the Playhead `now`. A selected action is paper.
 */
const laneDrawing = (lane: Lane, releases: Shown[], colour: string | undefined, now: number, length: number, selected: Selected) => (sheet: Sheet) => {
  const { context, scale, width, height, ratio, x, paint } = sheet;
  const px = (size: number) => Math.round(size * ratio);
  const top = px(MARGIN);
  const tall = height - 2 * top;
  const fill = (fresh: boolean) => {
    if (fresh) paint("--layer-manual");
    else if (colour === undefined) paint("--mute");
    else context.fillStyle = colour;
  };
  const marks = (actions: Shown[]) => marksOf(actions, (ms) => xOf(scale, ms), scale.width);
  const { fontFamily, fontSize, fontWeight } = getComputedStyle(context.canvas);
  context.font = `${fontWeight} ${Number.parseFloat(fontSize) * ratio}px ${fontFamily}`;
  context.textBaseline = "middle";
  const placed = marks(lane.actions.filter((action) => !lineOf(action))).map((mark, at, all) => ({ mark, words: wordsOf(sheet, mark, all[at + 1]?.from) }));
  if (lane.trace) drawTrace(lane.trace, length, placed.flatMap(({ words }) => words ?? []), sheet);
  const picked = ({ place }: Shown) => place !== undefined && selected.places.includes(place);
  context.globalAlpha = QUIET;
  for (const { start, end, fresh } of lane.runs) {
    fill(fresh);
    const from = Math.max(0, x(start));
    context.fillRect(from, top, Math.min(width, x(end ?? (fresh ? now : length))) - from, tall);
  }
  context.globalAlpha = 1;
  const heightOf = (level: number) => top + (1 - level / 255) * tall;
  for (const { start, end, level, fresh } of lane.holds) {
    fill(fresh);
    const from = Math.max(0, x(start));
    context.fillRect(from, heightOf(level), Math.min(width, x(end ?? (fresh ? now : length))) - from, ratio);
  }
  for (const action of lane.actions) {
    const line = lineOf(action);
    if (!line) continue;
    const columns = columnsOf(line, action.at, x, width);
    if (picked(action)) paint("--paper");
    else fill(action.fresh);
    context.globalAlpha = picked(action) ? 1 : AREA;
    for (const { x: at, high } of columns) context.fillRect(at, heightOf(high), 1, height - top - heightOf(high));
    context.globalAlpha = 1;
    if (picked(action)) paint("--ink");
    for (const { x: at, low, high } of columns) context.fillRect(at, heightOf(high), 1, heightOf(low) - heightOf(high) + px(LINE));
    if (!picked(action) || !selected.points) continue;
    let before = -Infinity;
    line.forEach(([ms, level], at) => {
      const middle = x(action.at + ms);
      const shows = at === 0 || at === line.length - 1 || at === selected.point || middle - before >= px(POINT_ROOM);
      if (!shows) return;
      before = middle;
      const [left, up] = [middle - px(POINT) / 2, heightOf(level) - px(POINT) / 2];
      paint("--ink");
      context.fillRect(left - ratio, up - ratio, px(POINT) + 2 * ratio, px(POINT) + 2 * ratio);
      paint(at === selected.point ? "--layer-manual" : "--paper");
      context.fillRect(left, up, px(POINT), px(POINT));
    });
  }
  paint("--danger");
  for (const { from } of marks(releases)) context.fillRect(px(from), 0, px(LINE), height);

  for (const { mark, words } of placed) {
    const [first] = mark.actions;
    const { did, fresh, thing } = first;
    const isPicked = mark.actions.some(picked);
    if (isPicked) paint("--paper");
    else if (thing === "All") paint("--danger");
    else fill(fresh);
    const [from, wide] = [px(mark.from), px(mark.to - mark.from)];
    const one = mark.actions.length === 1 && typeof did === "object" ? did : {};
    if ("Off" in one) {
      context.fillRect(from, top, wide + px(LINE), tall);
      context.clearRect(from + px(LINE), top + px(LINE), wide - px(LINE), tall - 2 * px(LINE));
    } else if ("Go" in one || "GoTo" in one || "Back" in one) {
      const [start, tip] = "Back" in one ? [px(STEP), 0] : [0, px(STEP)];
      context.beginPath();
      context.moveTo(from + start, top);
      context.lineTo(from + tip, height / 2);
      context.lineTo(from + start, height - top);
      context.fill();
      context.fillRect(from, top, px(LINE), tall);
    } else if ("Apply" in one) {
      const half = px(DIAMOND) / 2;
      context.beginPath();
      context.moveTo(from, height / 2);
      context.lineTo(from + half, height / 2 - half);
      context.lineTo(from + 2 * half, height / 2);
      context.lineTo(from + half, height / 2 + half);
      context.fill();
    } else context.fillRect(from, top, wide, tall);
    // a colour has a bar for each value, up to the next one
    if (mark.actions.length === 1 && !isPicked)
      coloursIn(first).forEach(([ms, value], place, values) => {
        context.fillStyle = ownLook(value).edge;
        const start = x(first.at + ms);
        context.fillRect(start, top, (values[place + 1] ? x(first.at + values[place + 1][0]) : from + wide) - start, tall);
      });
    paint(isPicked ? "--ink" : "--paper");
    // a light top says that the place has more than one action
    if (mark.actions.length > 1) context.fillRect(from, top, wide, px(GAP));
    paint("--paper");
    if (words) context.fillText(words.text, words.start, height / 2);
  }
};

/** The rows of the things of a take, below the other rows of the Timeline. */
export function TakeLanes(props: { engine: Engine; lanes: Lane[]; added: Shown | undefined; hand: TakeHand; names: Names; scale: Scale; playhead: number; length: number; onPress: (x: number) => void; onDrawn: (ms: number) => void }) {
  const rows: HTMLElement[] = [];
  // Only the row that Record live just made scrolls into view, so the operator can scroll back (TAKE-IN-VIEW).
  createEffect(on(() => props.added, (added) => added && rows[props.lanes.findIndex(({ actions }) => actions.includes(added))]?.scrollIntoView({ block: "nearest" }), { defer: true }));
  const releases = createMemo(() => props.lanes.find(({ thing }) => thing === "All")?.actions ?? []);
  const colours = createMemo(() => props.engine.picture()?.colours ?? []);
  const palettes = createMemo(() => props.engine.picture()?.palettes ?? []);
  const colourOf = ({ thing }: Lane) => {
    const palette = typeof thing === "object" && "Palette" in thing && thing.Palette.kind === "Colour" ? thing.Palette.name : undefined;
    const colour = palette === undefined ? colours().find(({ stack }) => stack === stackOf(thing))?.colour : palettes().find(({ name }) => name === palette)?.colour;
    return colour && ownLook(colour).edge;
  };
  /** The Playhead, for a row whose cue stack is on in the pass that runs. The other rows need no drawing in each frame. */
  const now = (lane: Lane) => ([...lane.runs, ...lane.holds].some(({ end, fresh }) => fresh && end === undefined) ? props.playhead : 0);
  const gone = ({ thing }: Lane) => {
    if (typeof thing === "string") return false;
    if ("Stack" in thing) return thing.Stack.stack === undefined;
    const picture = props.engine.picture();
    if ("GroupMaster" in thing) return !picture?.group_masters.some(({ group }) => group === thing.GroupMaster);
    const { target } = "Palette" in thing ? thing.Palette : thing.Programmer;
    if (target && "Group" in target && !picture?.groups.some(({ name }) => name === target.Group.group)) return true;
    return "Palette" in thing && !(thing.Palette.kind === "Colour" ? palettes() : picture?.position_palettes)?.some(({ name }) => name === thing.Palette.name);
  };
  const namesOfLane = (lane: Lane) => namesOf(lane.thing, "Release all", props.names);
  const nameOf = (lane: Lane) => namesOfLane(lane).join(" of ");
  /** The name in the narrow cell before the row, with the lights below it. A group master has the name of its group on the first line. */
  const head = (lane: Lane) => {
    const lines = () => (typeof lane.thing === "object" && "GroupMaster" in lane.thing ? [...namesOfLane(lane)].reverse() : namesOfLane(lane));
    return (
      <div aria-hidden="true">
        <strong>{lines()[0]}</strong>
        <Show when={lines()[1]}>{(line) => <small class="label">{line()}</small>}</Show>
      </div>
    );
  };

  const only = () => (props.hand.places().length === 1 ? props.hand.places()[0] : undefined);
  /** What the hand takes hold of in the row `lane`, and what its drag and its press do. */
  function grip(lane: Lane, { x, y, height, shift }: Spot): DragEnds | undefined {
    const { scale, hand } = props;
    const found = gripAt(lane.actions, only(), (ms) => xOf(scale, ms), scale.width, (level) => heightAt(level, height), x, y);
    if (!found) return undefined;
    const ms = (dx: number) => (dx / scale.width) * sizeOf(scale);
    if ("point" in found) {
      const { action, point } = found;
      const up = (dy: number) => (-dy / (height - 2 * MARGIN)) * 255;
      return { onHold: () => hand.select([action], point), ...hand.drag([action], point, (take, dx, dy) => pointEdit(take, action, point, ms(dx), up(dy))) };
    }
    if ("end" in found) return hand.drag([found.end], undefined, (take, dx) => lengthEdit(take, found.end, ms(dx)));
    const selected = found.places.every((place) => hand.places().includes(place));
    const places = selected ? hand.places() : found.places;
    return {
      onPress: () => hand.select(shift ? placesBetween(lane.actions, [...hand.places(), ...found.places]) : found.places),
      ...hand.drag(places, undefined, (take, dx) => moveEdit(take, places, ms(dx), props.length)),
    };
  }
  /** 2 fast presses on the selected line make a point. */
  function twice(lane: Lane, { x }: Spot) {
    const [take, place] = [props.hand.take(), lane.actions.find((action) => action.place !== undefined && action.place === only())?.place];
    const made = take && place !== undefined && props.hand.point() === undefined ? newPoint(take, place, timeAt(props.scale, x)) : undefined;
    if (made) props.hand.send(made.edit, made.point);
  }
  const selected = (lane: Lane): Selected => {
    const places = props.hand.places().filter((place) => lane.actions.some((action) => action.place === place));
    return { places, points: only() !== undefined, point: places.length > 0 ? props.hand.point() : undefined };
  };
  return (
    <Index each={props.lanes}>
      {(lane, at) => (
        <TimelineRow tall ref={(row) => (rows[at] = row)} name={nameOf(lane())} head={head(lane())} onPress={props.onPress} grip={(at) => grip(lane(), at)} onTwice={(at) => twice(lane(), at)}>
          <Drawing name={nameOf(lane())} scale={props.scale} draw={laneDrawing(lane(), releases(), colourOf(lane()), now(lane()), props.length, selected(lane()))} onDrawn={props.onDrawn} />
          <Show when={gone(lane())}>
            <small class="label timeline-gone">Not in the show</small>
          </Show>
        </TimelineRow>
      )}
    </Index>
  );
}
