/**
 * The cover of Arrange on one view: the name of the view and the size of its region, for example "9 by 8". A press on it selects the region.
 * A smaller box has a smaller name, so it shows in full also in a region of 1 column or 1 row.
 */
export function Cover(props: { name: string; columns: number; rows: number; selected: boolean; onPress: () => void }) {
  return (
    <button type="button" class="k-cover cover" aria-label={`Arrange: ${props.name}`} aria-pressed={props.selected} onClick={props.onPress}>
      <b>{props.name}</b>
      <span>{`${props.columns} by ${props.rows}`}</span>
    </button>
  );
}
