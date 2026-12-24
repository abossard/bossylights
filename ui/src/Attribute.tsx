import { ATTRIBUTES } from "./picture";
import type { ProgrammerState } from "./selection";
import { named, Picker, View } from "./kit/index";

/** The view Attribute: the attributes of the programmer. The Programmer shows the one that is selected. */
export function Attribute(props: { attribute: ProgrammerState["attribute"] }) {
  const pick = (name: string) => ATTRIBUTES.filter((each) => each === name).forEach(props.attribute[1]);
  return (
    <View name="Attribute">
      <Picker kind="tabs" label="Attribute" options={named(ATTRIBUTES)} picked={props.attribute[0]()} onPick={pick} />
    </View>
  );
}
