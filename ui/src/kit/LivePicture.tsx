import { createEffect, Show, type JSX } from "solid-js";

export interface LivePictureProps {
  /** The pixels as an image has them, row by row: red, green, blue and 255 for each. */
  pixels: Uint8ClampedArray<ArrayBuffer>;
  /** The columns of a pixel panel. Without them the picture is a disc with the colour of the first pixel. */
  columns?: number | undefined;
  /** Where the picture stands alone: the name of its fixture, for a screen reader and a pointer. */
  fixture?: string;
  /** Its name for a screen reader, when it is no fixture. */
  label?: string;
  /** Its fixture is selected: a paper edge. */
  selected?: boolean;
  /** The name of the fixture shows beside the picture. */
  named?: boolean;
}

/** The light of a fixture as it is now: a pixel panel as lines of pixels, each other fixture as a disc. Never pressed. */
export function LivePicture(props: LivePictureProps) {
  const says = () => ({ "data-fixture": props.fixture, "data-selected": props.selected === true, role: (props.fixture ?? props.label) === undefined ? undefined : ("img" as const), title: props.fixture, "aria-label": props.fixture ? `${props.fixture}${props.selected === true ? ", selected" : ""}` : props.label });
  const disc = () => <i class="k-live" data-kind="disc" {...says()} style={{ background: `rgb(${props.pixels.slice(0, 3).join(" ")})` }} />;
  const lines = () => {
    const rows = () => props.pixels.length / 4 / (props.columns ?? 1);
    const canvas = (<canvas class="k-live" data-kind="lines" {...says()} style={{ "--columns": props.columns, "--rows": rows() }} />) as HTMLCanvasElement;
    createEffect(() => {
      const image = new ImageData(props.pixels, props.columns ?? 1);
      if (canvas.width !== image.width) canvas.width = image.width;
      if (canvas.height !== image.height) canvas.height = image.height;
      canvas.getContext("2d")?.putImageData(image, 0, 0);
    });
    return canvas;
  };
  return (
    <>
      {props.columns === undefined ? disc() : lines()}
      <Show when={props.named}><span aria-hidden="true">{props.fixture}</span></Show>
    </>
  );
}

/** The pictures of a rig, close together. They scroll in their place, so a large rig moves no control. A strip shows them only when they are the content of its view. */
export function LivePictures(props: { label: string; children: JSX.Element }) {
  return (
    <div class="k-lives" role="group" aria-label={props.label}>
      {props.children}
    </div>
  );
}
