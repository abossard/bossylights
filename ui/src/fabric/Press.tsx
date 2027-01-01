import { mergeProps } from "solid-js";
import { Button, type ButtonProps, type Colour } from "../kit/index";

/** The id of the line that shows what the window says. */
export const SAID = "said";

/** A button of the desk. With `on` it is a switch. `says` is its name when it is longer than the label. While it is off, a press on it also comes to `onPress`, so that the window says why. `by`: the id of the line that says it. Left out: the line of the window. `keyOff`: its key does nothing now, so the line with the key does not show. */
export function Press(props: { label: string; says?: string; glyph?: string; sub?: string | undefined; title?: string | undefined; by?: string; keyOff?: boolean; colour?: Colour; filled?: boolean; off?: string | undefined; on?: boolean | undefined; onPress: () => void }) {
  const button = mergeProps(props, {
    // The name of the button is its label alone, without its key.
    get says() { return props.says ?? props.label; },
    get off() { return props.off === undefined ? undefined : { by: props.by ?? SAID }; },
    get kind() { return props.on === undefined ? "action" : "toggle"; },
    get state() { return props.on ? "on" : "off"; },
  }) as ButtonProps;
  /** It hears the press before the button, because the press can turn the button off. */
  const whileOff = { capture: true, handleEvent: () => { if (props.off !== undefined) props.onPress(); } };
  return (
    <span class="f-press" data-key-off={props.keyOff ? "" : undefined} on:click={whileOff}>
      <Button {...button} />
    </span>
  );
}
