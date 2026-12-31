import { createMemo, onCleanup } from "solid-js";
import { XY } from "../kit/index";
import { useFabric } from "./store";
import type { Control } from "./things";

/** The pad for pan and tilt. A press gives all fixtures the same place when they have the same one now. Else a drag moves each one by the same way. With Shift, only the axis that went first moves. */
export function Pad(props: { of: Control; says: string }) {
  const { shown, startTurn, turn } = useFabric().values;
  const now = createMemo(() => shown(props.of));
  const place = createMemo(() => {
    const [value, travel] = [now().now, props.of.travel];
    const { pan, tilt } = value && "Position" in value ? value.Position.Angles : { pan: 0, tilt: 0 };
    return { pan: travel?.pan ? (pan * 100) / travel.pan : 0, tilt: travel?.tilt ? (tilt * 100) / travel.tilt : 0 };
  });
  /** Where the hand started, and the axis that Shift keeps. */
  let from: { pan: number; tilt: number } | undefined;
  let kept: "pan" | "tilt" | undefined;
  let shift = false;
  const begin = () => {
    from = undefined;
    kept = undefined;
    startTurn(props.of);
  };
  const move = (event: PointerEvent) => {
    shift = event.shiftKey;
    if (!shift) kept = undefined;
  };
  window.addEventListener("pointermove", move, true);
  onCleanup(() => window.removeEventListener("pointermove", move, true));
  const go = (across: number, up: number) => {
    from ??= props.of.mixed ? { pan: across, tilt: up } : { ...place() };
    const by = { pan: (across - from.pan) / 100, tilt: (up - from.tilt) / 100 };
    if (by.pan === 0 && by.tilt === 0) return;
    if (shift) kept ??= Math.abs(by.pan) >= Math.abs(by.tilt) ? "pan" : "tilt";
    if (kept) by[kept === "pan" ? "tilt" : "pan"] = 0;
    turn(props.of, by);
  };
  return <div class="f-pad" on:pointerdown={{ capture: true, handleEvent: begin }} on:keydown={{ capture: true, handleEvent: begin }}><XY label="Pan and tilt" across={place().pan} up={place().tilt} held={now().held} says={props.says} onChange={go} /></div>;
}
