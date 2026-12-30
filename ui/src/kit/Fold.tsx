/** The heading of a part that opens and closes in a long list, with how many things it has. */
export function Fold(props: { label: string; count: number; open: boolean; onPress: () => void }) {
  return <button type="button" class="k-fold" aria-expanded={props.open} onClick={props.onPress}><b>{props.label}</b> <span>{props.count}</span></button>;
}
