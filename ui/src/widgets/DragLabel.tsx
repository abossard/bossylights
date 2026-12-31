import { Show } from "solid-js";
import { useInside } from "../fabric/store";
import { createCarried } from "./carried";
import { StackPicture } from "./StackPicture";
import "./show.css";

/** The label at the pointer while he drags a thing or holds it: 1 for all screens. */
export function DragLabel() {
  const { carried } = useInside().part(createCarried);
  return (
    <Show when={carried()}>{(now) => (
      <div class="s-carried" style={{ left: `${now().x}px`, top: `${now().y}px` }}>
        <Show when={now().stack}>{(stack) => <StackPicture stack={stack()} />}</Show>
        <span><b>{now().name}</b><Show when={now().detail}>{(detail) => <small>{detail()}</small>}</Show></span>
      </div>
    )}</Show>
  );
}
