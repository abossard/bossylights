/** The name of a view, in a bar at the top of its pane. Read only: it is never pressed. */
export function ViewHead(props: { name: string }) {
  return (
    <div class="k-view-head">
      <h2>{props.name}</h2>
    </div>
  );
}
