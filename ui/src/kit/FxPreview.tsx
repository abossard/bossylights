import { Show } from "solid-js";
import { Note } from "./Layout.tsx";
import { LivePicture } from "./LivePicture.tsx";

/** The pixels of an image from `cells`, which have `parts` numbers for each pixel: red, green and blue, or one number for all of them. */
function pixelsOf(cells: readonly number[], parts: 1 | 3): Uint8ClampedArray<ArrayBuffer> {
  const pixels = new Uint8ClampedArray((cells.length / parts) * 4);
  for (let pixel = 0; pixel < pixels.length / 4; pixel++) {
    const [red = 0, green = red, blue = red] = cells.slice(pixel * parts, (pixel + 1) * parts);
    pixels.set([red, green, blue, 255], pixel * 4);
  }
  return pixels;
}

/**
 * The picture that a script draws now, one pixel for each light, with the white alone when lights have a white. `null` is no picture: then `empty` says why.
 * Below it are `fault`, why the script draws no new picture, and `load`, the line of its load.
 * All of it has one place with the same height in each state, and more text scrolls in it, so a picture or a fault that comes or goes moves no control.
 */
export function FxPreview(props: { picture: { columns: number; cells: readonly number[]; white: readonly number[] } | null | undefined; empty: string; fault: string | undefined; load: string | undefined }) {
  return (
    <div class="k-fx-preview">
      <Show when={props.picture !== null} fallback={<Note>{props.empty}</Note>}>
        <Show when={props.picture}>
          {(picture) => (
            <div class="k-fx-pictures">
              <LivePicture label="FX preview" pixels={pixelsOf(picture().cells, 3)} columns={picture().columns} />
              <Show when={picture().white.length > 0}>
                <LivePicture label="White" pixels={pixelsOf(picture().white, 1)} columns={picture().columns} />
              </Show>
            </div>
          )}
        </Show>
      </Show>
      <Show when={props.fault}>{(why) => <Note colour="danger" role="alert">{why()}</Note>}</Show>
      <Show when={props.load}>{(line) => <small role="group" aria-label="Load">{line()}</small>}</Show>
    </div>
  );
}
