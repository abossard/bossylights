import { createUniqueId, Index, Show, type JSX } from "solid-js";

/** A name with its value. */
export type Fact = readonly [name: string, value: string];

/** The facts of 1 thing as a list of names with values. Several things with the same facts are a table with 1 row for each thing, and the row `used` is marked. */
export function Facts(props: { of: readonly (readonly Fact[])[]; used?: number }) {
  return (
    <Show when={props.of.length > 1} fallback={<dl class="k-facts"><Index each={props.of[0]}>{(fact) => <><dt>{fact()[0]}</dt><dd>{fact()[1]}</dd></>}</Index></dl>}>
      <table class="k-facts">
        <thead><tr><Index each={props.of[0]}>{(fact) => <th scope="col">{fact()[0]}</th>}</Index></tr></thead>
        <tbody><Index each={props.of}>{(facts, at) => <tr aria-current={at === props.used ? "true" : undefined}><Index each={facts()}>{(fact) => <td>{fact()[1]}</td>}</Index></tr>}</Index></tbody>
      </table>
    </Show>
  );
}

/** A small line that is a button: a press opens a panel with `children` under it. A press outside the panel or Escape closes it. `name` says what the line is. */
export function Opens(props: { label: string; name: string; children: JSX.Element }) {
  const id = createUniqueId();
  let button!: HTMLButtonElement;
  let panel!: HTMLDivElement;
  // The panel gets its place before it opens, and after that it moves left when it is wider than the room beside the line.
  const place = (event: Event) => {
    if ((event as ToggleEvent).newState !== "open") return;
    const at = button.getBoundingClientRect();
    panel.style.left = `${at.left}px`;
    panel.style.top = `${at.bottom + 4}px`;
  };
  const opened = (event: Event) => {
    if ((event as ToggleEvent).newState !== "open") return;
    panel.style.left = `${Math.max(4, Math.min(button.getBoundingClientRect().left, innerWidth - panel.offsetWidth - 4))}px`;
    panel.focus();
  };
  return (
    <>
      <button type="button" class="k-opens" ref={(element) => { button = element; }} popovertarget={id} aria-label={`${props.name}: ${props.label}`}>{props.label}</button>
      {/* It takes Escape itself, so the keys of the desk leave that key to it. */}
      <div class="k-opened" ref={(element) => { panel = element; }} id={id} popover="auto" role="group" aria-label={props.name} tabindex={-1} data-takes-arrows="" on:beforetoggle={place} on:toggle={opened}>{props.children}</div>
    </>
  );
}
