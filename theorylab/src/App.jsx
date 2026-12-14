import { createSignal, Show } from "solid-js";
import { Button, Fader, named, Picker } from "../../ui/src/kit/index.ts";
import { Bench } from "./bench/Bench.jsx";
import { garagePatch } from "./data/garage.js";
import { DESKS, DeskView } from "./desk/DeskView.jsx";
import { LookStack } from "./look/LookStack.jsx";
import { startRatings } from "./round/ratings.js";
import { Round } from "./round/Round.jsx";
import { Guide, guideEdge } from "./round2/Guide.jsx";
import { RoundThree } from "./round3/RoundThree.jsx";
import { guide3 } from "./round3/path.js";
import { RoundTwo } from "./round2/RoundTwo.jsx";
import { createLabShow } from "./show/lab-show.js";
import { LabPads } from "./show/LabPads.jsx";
import { Timetable } from "./show/Timetable.jsx";
import { Transport } from "./show/Transport.jsx";
import { PatchList } from "./stage/PatchList.jsx";
import { createSources, LAB_SOURCE } from "./stage/sources.js";
import { StageView } from "./stage/StageView.jsx";

const TABS = ["Round 3", "Round 2", "Round 1", "Stage", "Desk", "Look stack", "Bench"];
const SOURCES = [{ source: LAB_SOURCE, name: "Lab show" }, ...DESKS];

export function App() {
  const show = createLabShow(garagePatch);
  const sources = createSources(show);
  const [tab, setTab] = createSignal("Round 3");
  startRatings();
  const [source, setSource] = createSignal(LAB_SOURCE);
  const [desk, setDesk] = createSignal(null);
  const [fixture, setFixture] = createSignal("strip1");
  const [inspect, setInspect] = createSignal(null);
  const [haze, setHaze] = createSignal(80);
  const [roomLight, setRoomLight] = createSignal(0);
  const state = show.state;

  function chooseSource(next) {
    setSource(next);
    if (next !== LAB_SOURCE) setDesk(next);
  }

  function openDesk(next) {
    chooseSource(next);
    setTab("Desk");
  }
  const guided = () => tab() === "Desk" && ["round-2", "round-3"].includes(desk());
  const ownStage = () => tab() === "Desk" && DESKS.find((d) => d.source === desk())?.own;

  function selectFixture(id) {
    setFixture(id);
    setInspect(id);
  }

  return (
    <div class="lab" data-tab={tab().toLowerCase().replace(" ", "-")} data-own={ownStage() ? "" : undefined} data-guide={guided() ? guideEdge() : undefined}>
      <header class="lab-top">
        <h1 class="lab-name">Theory Lab</h1>
        <Picker
          kind="segments"
          size="small"
          label="Source"
          options={SOURCES.map((s) => ({ name: s.name }))}
          picked={SOURCES.find((s) => s.source === source()).name}
          onPick={(name) => chooseSource(SOURCES.find((s) => s.name === name).source)}
        />
        <Transport show={show} />
        <Button
          kind="toggle"
          label="Blackout"
          colour="danger"
          state={state().frame.blackout ? "on" : "off"}
          onPress={() =>
            show.dispatch({ type: "SetBlackoutLatch", on: !state().performance.blackout.latched })
          }
        />
      </header>
      <nav class="lab-tabs">
        <Picker kind="tabs" label="Lab workspace" options={named(TABS)} picked={tab()} onPick={setTab} />
      </nav>
      <main class="lab-main">
        <div class="lab-stage">
          <StageView sources={sources} source={source()} inspect={inspect()} haze={haze()} roomLight={roomLight()} paused={tab().startsWith("Round") || !!ownStage()} />
        </div>
        <Show when={tab() === "Stage"}>
          <aside class="lab-rail" aria-label="Garage output">
            <LabPads show={show} />
            <Fader
              label="Master"
              most={255}
              value={state().performance.master}
              onChange={(value) => show.dispatch({ type: "SetMaster", value })}
            />
            <Fader label="Haze" most={100} value={haze()} onChange={setHaze} />
            <Fader label="Room light" most={100} value={roomLight()} onChange={setRoomLight} />
            <PatchList universes={sources.of(source())} selected={fixture()} onSelect={selectFixture} />
          </aside>
          <div class="lab-time">
            <Timetable show={show} />
          </div>
        </Show>
        <div class="lab-desk" hidden={tab() !== "Desk"}>
          <DeskView desk={desk()} onSource={chooseSource} />
        </div>
        <Show when={tab() === "Round 3"}>
          <div class="lab-round">
            <RoundThree onOpen={openDesk} onTab={setTab} />
          </div>
        </Show>
        <Show when={tab() === "Round 2"}>
          <div class="lab-round">
            <RoundTwo onOpen={openDesk} onTab={setTab} />
          </div>
        </Show>
        <Show when={tab() === "Round 1"}>
          <div class="lab-round">
            <Round onOpen={openDesk} onTab={setTab} />
          </div>
        </Show>
        <Show when={tab() === "Look stack"}>
          <div class="lab-look">
            <LookStack
              state={state()}
              dispatch={show.dispatch}
              patch={garagePatch}
              selectedFixtureId={fixture()}
              onSelectFixture={selectFixture}
            />
          </div>
        </Show>
        <Show when={tab() === "Bench"}>
          <div class="lab-bench">
            <Bench />
          </div>
        </Show>
      </main>
      <Show when={guided()}>
        <Show when={desk() === "round-3"} fallback={<Guide />}><guide3.Guide /></Show>
      </Show>
      <Show when={show.refusal()}>
        <p class="lab-refusal" role="alert">{show.refusal()}</p>
      </Show>
    </div>
  );
}
