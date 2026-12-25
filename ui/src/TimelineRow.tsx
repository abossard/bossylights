import type { JSX } from "solid-js";

/** The place of a box as CSS. */
export const place = (box: { left: number; width: number }) => ({ left: `${box.left}px`, width: `${box.width}px` });

/** One row of the Timeline: its name, and its place on the time scale. `head` takes the place of the name: `null` leaves the cell to the next name. A strip does not show a `tall` row. */
export function TimelineRow(props: { name: string; head?: JSX.Element; tall?: boolean; ref?: (lane: HTMLDivElement) => void; onPress: (x: number) => void; children: JSX.Element }) {
  // A press is for the row only when it begins and ends beside the blocks and the borders. The click alone does not tell: after a slip from one block to the next it comes to the row.
  let beside = false;
  const press = (event: MouseEvent & { currentTarget: HTMLDivElement }) => {
    beside = (beside || event.type === "pointerdown") && !(event.target as Element).closest(".k-block, .k-handle");
    if (beside && event.type === "click") props.onPress(event.clientX - event.currentTarget.getBoundingClientRect().left);
  };
  const tall = () => (props.tall ? "" : undefined);
  return (
    <>
      {props.head !== null && <div class="timeline-name" data-tall={tall()}>{props.head ?? <small class="label" aria-hidden="true">{props.name}</small>}</div>}
      <div role="group" aria-label={props.name} class="timeline-lane" data-tall={tall()} ref={(lane) => props.ref?.(lane)} onPointerDown={press} onPointerUp={press} onClick={press}>
        {props.children}
      </div>
    </>
  );
}
