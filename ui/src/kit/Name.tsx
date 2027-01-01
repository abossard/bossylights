import { Show } from "solid-js";

/** A name that keeps the number at its end where its place is narrower than the name: only the text before the number is cut. */
export function Name(props: { of: string }) {
  const parts = () => props.of.match(/^(.*\S)(\s+\d+)$/s);
  return <Show when={parts()} fallback={props.of}>{(found) => <span class="k-name"><span>{found()[1]}</span><span>{found()[2]}</span></span>}</Show>;
}
