import { Button } from "./Button.tsx";

/**
 * The button of one layout in the bar: lit while the layout shows. A layout that the operator stored has a dashed edge while it does not show, so it reads as theirs.
 * A layout of the desk has a solid edge. It is never off. The mark in its corner is pink while the lit layout has a change that is not stored.
 */
export function LayoutButton(props: { name: string; lit: boolean; stored: boolean; changed: boolean; learn: string; onPress: () => void }) {
  return <Button kind="toggle" label={props.name} state={props.lit ? "on" : "off"} dashed={props.stored && !props.lit} unstored={props.lit && props.changed ? "layout-changed" : undefined} learn={props.learn} onPress={props.onPress} />;
}
