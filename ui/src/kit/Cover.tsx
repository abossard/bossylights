/**
 * The cover of Arrange on one view: the name of the view and the size of its region, for example "9 by 8". A press on it selects the region.
 * Its text gets smaller with its box until it shows in full, also in a region of 1 column or 1 row. The text needs the number of its characters for this.
 */
export function Cover(props: { name: string; columns: number; rows: number; selected: boolean; onPress: () => void }) {
  const size = () => `${props.columns} by ${props.rows}`;
  return (
    <button type="button" class="k-cover cover" aria-label={`Arrange: ${props.name}`} aria-pressed={props.selected} onClick={props.onPress}>
      <b style={{ "--chars": props.name.length }}>{props.name}</b>
      <span style={{ "--chars": size().length }}>{size()}</span>
    </button>
  );
}
