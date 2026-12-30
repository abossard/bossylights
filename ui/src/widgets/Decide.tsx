import { useFabric } from "../fabric/store";
import { createWaiting } from "../fabric/waiting";
import type { WaitingChange } from "../engine-api";
import { Button } from "../kit/index";

/** Accept and Reject for these changes. `name`: what they are about, for a list with several of them. */
export function Decide(props: { of: readonly WaitingChange[]; name: string }) {
  const { part } = useFabric();
  const { accept, reject } = part(createWaiting);
  const all = () => (props.of.length > 1 ? " all" : "");
  return (
    <span class="w-decide">
      <Button label={`Accept${all()}`} says={`Accept ${props.name}`} onPress={() => void accept(props.of)} />
      <Button label={`Reject${all()}`} says={`Reject ${props.name}`} onPress={() => void reject(props.of)} />
    </span>
  );
}
