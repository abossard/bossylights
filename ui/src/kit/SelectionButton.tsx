import { Show } from "solid-js";
import { Button } from "./Button.tsx";
import { offWith, type Off } from "./common.ts";
import { LivePicture, type LivePictureProps } from "./LivePicture.tsx";

/**
 * The button of one group or one fixture: a press selects it for the programmer. It shows a live picture of the light of the fixture, and its intensity in percent.
 * A pink mark is in its corner while the programmer holds a value of it. The selection and the mark are two things: a fixture that is not selected can have its mark.
 */
export function SelectionButton(props: { name: string; selected: boolean; held: boolean; light?: Pick<LivePictureProps, "pixels" | "columns"> | undefined; percent?: number | undefined; off?: Off | undefined; onPress: () => void }) {
  const before = (
    <>
      <span class="k-look" data-testid="look" aria-hidden="true">
        <Show when={props.light}>{(light) => <LivePicture {...light()} />}</Show>
      </span>
      <Show when={props.held}>
        <i class="k-held" data-testid="held" aria-hidden="true" />
      </Show>
    </>
  );
  return <Button kind="toggle" size="small" label={props.name} says={props.name} {...(props.percent === undefined ? {} : { sub: `${props.percent}%`, holds: ["100%"] })} state={props.selected ? "on" : "off"} before={before} {...offWith(props.off)} onPress={props.onPress} />;
}
