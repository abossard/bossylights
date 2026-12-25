import { createEffect } from "solid-js";
import { Button } from "./Button.tsx";
import { keepInStrip } from "./strip.ts";

/**
 * The button of one layout in the bar: lit while the layout shows. A layout that the operator stored has a dashed edge while it does not show, so it reads as theirs.
 * A layout of the desk has a solid edge. It is never off. The lit one stays in view when the line of layout buttons scrolls. The mark in its corner is pink while the lit layout has a change that is not stored.
 */
export function LayoutButton(props: { name: string; lit: boolean; stored: boolean; changed: boolean; learn: string; onPress: () => void }) {
  return <Button local ref={(button) => createEffect(() => props.lit && keepInStrip(button))} kind="toggle" label={props.name} state={props.lit ? "on" : "off"} dashed={props.stored && !props.lit} unstored={props.lit && props.changed ? "layout-changed" : undefined} learn={props.learn} onPress={props.onPress} />;
}
