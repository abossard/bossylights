import { Match, Switch } from "solid-js";
import { JOIN_HIDES } from "../engine-api";
import { useFabric } from "../fabric/store";
import { createFx } from "../fabric/today-fx";
import { View } from "../fabric/View";
import { FxChoice } from "./FxChoice";
import "./fx.css";

/** What the selected FX changes on the lights: their colour, their brightness, or where they point. */
export function FxDrives() {
  const { fx, set } = useFabric().part(createFx);
  const script = () => { const now = fx()?.kind; return now && "Script" in now ? now.Script : undefined; };
  const isMove = () => { const now = fx()?.kind; return now !== undefined && "Move" in now; };
  return (
    <View name="Drives" reading="">
      <div class="x-drives">
        <Switch>
          <Match when={script()}>
            {(now) => (<>
              <FxChoice label="The FX drives" of={{ Colour: "Colour", Dimmer: "Brightness" }} now={now().gives} onPick={(gives) => void set({ Gives: gives })} />
              {now().gives === "Colour" && JOIN_HIDES[now().join] && <FxChoice label="Colour with" of={{ RGB: "Rgb", RGBW: "Rgbw", "RGBW brighter": "RgbwBrighter" }} now={now().white} onPick={(white) => void set({ White: white })} />}
            </>)}
          </Match>
          <Match when={isMove()}><p>The FX drives pan and tilt.</p></Match>
          <Match when={fx()}><p>The FX drives the colour.</p></Match>
        </Switch>
      </div>
    </View>
  );
}
