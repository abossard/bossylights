import { onCleanup } from "solid-js";
import { dragHandlers } from "./dragging.ts";

/** A place in the picture, as a part of its width and of its height: from 0 at the left and the top to 1. */
type At = readonly [x: number, y: number];

/** The keys that the operator holds during a gesture. */
export interface Held {
  shift: boolean;
  alt: boolean;
}

/** What the owner of the room can do with it. */
export interface LiveRoomKeys {
  /** The keys go to the room. */
  focus: () => void;
  /** Stops a drag, as Escape does. */
  stop: () => void;
}

export interface LiveRoomProps {
  /** Its name for a screen reader. */
  label: string;
  /** The picture. Its owner draws on it, and it gets the size of its place. */
  canvas: HTMLCanvasElement;
  ref: (room: LiveRoomKeys) => void;
  onPress: (at: At) => void;
  /** A key, while the room has the focus. Escape comes only while nothing is dragged. */
  onKey: (e: KeyboardEvent) => void;
  /** The pointer went down. A press, a drop or a cancel comes after it. True: a drag moves a thing of the room, so it acts only inside the picture. */
  onHold: (at: At, held: Held) => boolean;
  /** Where the pointer of a drag is, and how far it is from where it went down, in px. */
  onDrag: (at: At, dx: number, dy: number) => void;
  onDrop: () => void;
  /** Escape, or the pointer was lost: the drag goes back. */
  onCancel: () => void;
  /** A swipe with 2 fingers, or the wheel: how far the picture goes with it, in px. */
  onSwipe: (at: At, dx: number, dy: number, held: Held) => void;
  /** A pinch: at `scale` 2 the picture is 2 times as large. */
  onPinch: (at: At, scale: number) => void;
}

/** A pinch in Safari and in the app. `scale` is from its start. */
interface Gesture extends Event {
  scale: number;
  clientX: number;
  clientY: number;
}

/** The most that 1 step of the wheel with Control makes the picture larger. A pinch has many small steps. */
const PINCH_STEP = 30;

/** The light of a rig as it is now, in a room. Its owner says what a gesture moves: no gesture changes a light. A press gives it the focus, so its keys work, and Escape stops a drag. It takes the height that its view has. */
export function LiveRoom(props: LiveRoomProps) {
  const placeOf = (e: { clientX: number; clientY: number }): At => {
    const { left, top, width, height } = props.canvas.getBoundingClientRect();
    return [(e.clientX - left) / width, (e.clientY - top) / height];
  };
  /** Where the pointer is in the picture. */
  let at: At = [0, 0];
  let held: Held = { shift: false, alt: false };
  let area: HTMLElement | undefined;
  let moves = false;
  /** While the pointer is down on the room, Escape is for the room: the window reads `data-holds` and leaves the key. */
  const end = (how: () => void) => {
    delete area!.dataset.holds;
    how();
  };
  const drag = dragHandlers(() => ({
    onHold: () => { area!.dataset.holds = ""; moves = props.onHold(at, held); },
    within: () => (moves ? area : undefined),
    onOut: () => props.onCancel(),
    onPress: () => end(() => props.onPress(at)),
    onMove: (dx, dy) => props.onDrag(at, dx, dy),
    onDrop: () => end(() => props.onDrop()),
    onCancel: () => end(() => props.onCancel()),
    onEscape: (e) => props.onKey(e),
  }));
  const down = (e: PointerEvent & { currentTarget: HTMLElement }) => {
    at = placeOf(e);
    held = { shift: e.shiftKey, alt: e.altKey };
    area = e.currentTarget;
    e.currentTarget.focus({ preventScroll: true });
    drag.onPointerDown(e);
  };
  const move = (e: PointerEvent) => {
    at = placeOf(e);
    drag.onPointerMove(e);
  };
  const key = (e: KeyboardEvent) => {
    if (e.key === "Escape") drag.onKeyDown(e);
    else props.onKey(e);
  };
  // Chromium sends a pinch as the wheel with Control, and Safari and the app send gestures.
  const wheel = (e: WheelEvent) => {
    e.preventDefault();
    if (e.ctrlKey) props.onPinch(placeOf(e), Math.exp(Math.min(PINCH_STEP, Math.max(-PINCH_STEP, -e.deltaY)) / 100));
    else props.onSwipe(placeOf(e), -e.deltaX, -e.deltaY, { shift: e.shiftKey, alt: e.altKey });
  };
  let scale = 1;
  const gestures = {
    gesturestart: (e: Event) => {
      e.preventDefault();
      scale = 1;
    },
    gesturechange: (e: Event) => {
      e.preventDefault();
      const now = e as Gesture;
      props.onPinch(placeOf(now), now.scale / scale);
      scale = now.scale;
    },
    gestureend: (e: Event) => e.preventDefault(),
  };
  const listen = (room: HTMLElement) => {
    for (const [name, heard] of Object.entries(gestures)) room.addEventListener(name, heard);
    onCleanup(() => {
      for (const [name, heard] of Object.entries(gestures)) room.removeEventListener(name, heard);
    });
    props.ref({ focus: () => room.focus({ preventScroll: true }), stop: drag.onPointerCancel });
  };
  return (
    <div class="k-scene" role="img" aria-label={props.label} tabindex={0} ref={listen} onWheel={wheel} {...drag} onPointerDown={down} onPointerMove={move} onKeyDown={key}>
      {props.canvas}
    </div>
  );
}
