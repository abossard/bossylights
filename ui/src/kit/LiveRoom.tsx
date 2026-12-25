import { dragHandlers } from "./dragging.ts";

export interface LiveRoomProps {
  /** Its name for a screen reader. */
  label: string;
  /** The picture. Its owner draws on it, and it gets the size of its place. */
  canvas: HTMLCanvasElement;
  /** A drag starts. */
  onHold: () => void;
  /** How far the pointer is from where the drag started, in px. Escape puts it back to 0. */
  onTurn: (dx: number, dy: number) => void;
  /** The wheel moved by `dy` px. */
  onWheel: (dy: number) => void;
}

/** The light of a rig as it is now, in a room: a drag and the wheel move the eye and never a light. It takes the height that its view has. */
export function LiveRoom(props: LiveRoomProps) {
  const drag = dragHandlers(() => ({ onHold: () => props.onHold(), onMove: (dx, dy) => props.onTurn(dx, dy), onCancel: () => props.onTurn(0, 0) }));
  const wheel = (e: WheelEvent) => {
    e.preventDefault();
    props.onWheel(e.deltaY);
  };
  return (
    <div class="k-scene" role="img" aria-label={props.label} onWheel={wheel} {...drag}>
      {props.canvas}
    </div>
  );
}
