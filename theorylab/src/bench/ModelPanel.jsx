import { For, Show } from "solid-js";
import {
  Button,
  Fader,
  Field,
  Item,
  named,
  offWith,
  Picker,
  Status,
} from "../../../ui/src/kit/index.ts";
import { useLab } from "../state/solid.js";
import { labStore } from "../state/store.js";

const TIES = [
  ["Latest", "latest"],
  ["Highest", "highest"],
];

const RANK = { autopilot: 0, show: 1, manual: 2 };

export function ModelPanel() {
  const state = useLab(labStore, (s) => s.timeline.present);
  const selected = useLab(labStore, (s) => s.selectedChannel);
  const dispatch = (command) => labStore.getState().dispatch(command);
  const rule = () =>
    state().project.channels.find((channel) => channel.channel === selected());
  const pair = () =>
    state().project.pairs.find((candidate) => candidate.id === rule()?.pair);
  const winner = () => state().frame?.winners?.[selected()];
  const offers = () =>
    (state().frame?.offers ?? [])
      .filter((offer) => offer.channel === selected())
      .sort((a, b) => (RANK[b.rank] ?? -1) - (RANK[a.rank] ?? -1));
  const value = () => state().frame?.values?.[selected()] ?? rule()?.rest ?? 0;
  const manualHold = () =>
    state().performance.manualOffers.find(
      (offer) => offer.channel === selected(),
    );
  const followers = () => [
    "master",
    "blackout",
    ...state().performance.modifiers.map((modifier) => modifier.id),
  ];
  const tieName = (tie) => TIES.find(([, id]) => id === tie)?.[0] ?? "";
  const tieOf = (name) => TIES.find(([label]) => label === name)[1];

  function changeRule(changes) {
    if (rule()) {
      dispatch({ type: "SetChannelRule", channel: selected(), rule: changes });
    }
  }

  function changePair(changes) {
    dispatch({ type: "SetPairRule", pairId: pair().id, rule: changes });
  }

  return (
    <div class="model-layout">
      <section class="bench-section">
        <header class="section-title">
          <h2>One channel space</h2>
          <Status
            kind="pill"
            label={`${state().project.universeCount.toLocaleString()} universes, 524,288 bytes`}
          />
        </header>
        <div class="field-grid">
          <Field
            kind="text"
            label="Inspect channel index"
            value={String(selected())}
            saves="enter or leave"
            refuse={(text) =>
              Number.isInteger(Number(text)) &&
              Number(text) >= 0 &&
              Number(text) < state().project.channelCount
                ? undefined
                : `Use 0 to ${state().project.channelCount - 1}`
            }
            onText={(text) => labStore.getState().selectChannel(Number(text))}
          />
          <Show when={!rule()}>
            <Button
              label="Configure this channel"
              onPress={() =>
                dispatch({ type: "AddChannelRule", channel: selected() })
              }
            />
          </Show>
        </div>
        <div class="channel-grid">
          <For each={state().project.channels}>
            {(channel) => (
              <span
                class="channel-cell"
                style={{
                  "--meter": `${(state().frame?.values?.[channel.channel] ?? 0) / 2.55}%`,
                }}
              >
                <Item
                  kind="cell"
                  title={channel.name}
                  sub={String(channel.channel + 1)}
                  marks={[
                    {
                      kind: "value",
                      label: String(
                        state().frame?.values?.[channel.channel] ??
                          channel.rest,
                      ),
                    },
                  ]}
                  standing={channel.channel === selected() ? "picked" : "plain"}
                  onPress={() =>
                    labStore.getState().selectChannel(channel.channel)
                  }
                />
              </span>
            )}
          </For>
        </div>
      </section>

      <section class="bench-section model-inspector">
        <article class="channel-hero">
          <Status kind="value" label={String(value()).padStart(3, "0")} />
          <div>
            <small>
              Universe {Math.floor(selected() / 512) + 1}, address{" "}
              {(selected() % 512) + 1}
            </small>
            <h2>{rule()?.name ?? "Unknown channel"}</h2>
            <p>{rule()?.fixture ?? "Independent channel"}</p>
            <Status
              kind="pill"
              name="Winner"
              label={`${winner()?.source ?? "rest"}, ${winner()?.rank ?? "rest"}`}
              colour={RANK[winner()?.rank] === undefined ? "plain" : winner().rank}
            />
          </div>
        </article>

        <Show
          when={rule()}
          fallback={
            <p class="empty-state">
              This address has the default rule: rest 0, dark 0, latest, no
              modifiers.
            </p>
          }
        >
          {(current) => (
            <>
              <div class="field-grid">
                <Field
                  kind="text"
                  label="Rest"
                  value={String(current().rest)}
                  saves="enter or leave"
                  onText={(text) => changeRule({ rest: Number(text) })}
                />
                <Field
                  kind="text"
                  label="Dark"
                  value={String(current().dark)}
                  saves="enter or leave"
                  onText={(text) => changeRule({ dark: Number(text) })}
                />
                <div class="k-field">
                  <span class="k-field-label" aria-hidden="true">
                    Equal rank
                  </span>
                  <Picker
                    kind="segments"
                    label="Equal rank"
                    options={named(TIES.map(([name]) => name))}
                    picked={tieName(current().tie)}
                    onPick={(name) => changeRule({ tie: tieOf(name) })}
                  />
                </div>
                <div class="k-field">
                  <span class="k-field-label" aria-hidden="true">
                    Change
                  </span>
                  <Picker
                    kind="segments"
                    label="Change"
                    options={named(["Fade", "Jump"])}
                    picked={current().jump ? "Jump" : "Fade"}
                    onPick={(name) => changeRule({ jump: name === "Jump" })}
                  />
                </div>
              </div>

              <fieldset class="follow-field">
                <legend>Follows</legend>
                <For each={followers()}>
                  {(follower) => {
                    const follows = () => current().follows.includes(follower);
                    return (
                      <Button
                        kind="toggle"
                        label={follower}
                        state={follows() ? "on" : "off"}
                        onPress={() =>
                          changeRule({
                            follows: follows()
                              ? current().follows.filter(
                                  (item) => item !== follower,
                                )
                              : [...current().follows, follower],
                          })
                        }
                      />
                    );
                  }}
                </For>
              </fieldset>
              <Button
                label="Add virtual dimmer"
                {...offWith(
                  state().performance.modifiers.length >= 6
                    ? "Six is the limit"
                    : undefined,
                )}
                onPress={() => dispatch({ type: "AddModifier" })}
              />
              <Show when={pair()}>
                {(word) => (
                  <article class="pair-editor">
                    <h3>16-bit pair: {word().name}</h3>
                    <p>Coarse and fine stay one word until the last step.</p>
                    <div class="field-grid">
                      <Field
                        kind="text"
                        label="Rest word"
                        value={String(word().rest)}
                        saves="enter or leave"
                        onText={(text) => changePair({ rest: Number(text) })}
                      />
                      <Field
                        kind="text"
                        label="Dark word"
                        value={String(word().dark)}
                        saves="enter or leave"
                        onText={(text) => changePair({ dark: Number(text) })}
                      />
                      <div class="k-field">
                        <span class="k-field-label" aria-hidden="true">
                          Equal rank
                        </span>
                        <Picker
                          kind="segments"
                          label="Equal rank"
                          options={named(TIES.map(([name]) => name))}
                          picked={tieName(word().tie)}
                          onPick={(name) => changePair({ tie: tieOf(name) })}
                        />
                      </div>
                    </div>
                  </article>
                )}
              </Show>
            </>
          )}
        </Show>

        <article class="hold-card">
          <Fader
            label="Raw hold value"
            most={255}
            value={manualHold()?.value ?? value()}
            held={manualHold() !== undefined}
            onChange={(level) =>
              dispatch({
                type: "HoldChannel",
                channel: selected(),
                value: level,
                source: "console-hold",
              })
            }
          />
          <div class="button-column">
            <Status
              kind="lamp"
              label={manualHold() ? "Held by console" : "Not held"}
              colour={manualHold() ? "manual" : "mute"}
              fill={manualHold() ? "solid" : "dashed"}
            />
            <Button
              label="Release"
              {...offWith(manualHold() ? undefined : "Not held")}
              onPress={() =>
                dispatch({
                  type: "ReleaseChannel",
                  channel: selected(),
                  source: "console-hold",
                })
              }
            />
            <Button
              kind="toggle"
              label="Identify"
              state={state().performance.identify.active ? "on" : "off"}
              onPress={() =>
                dispatch({
                  type: "Identify",
                  active: !state().performance.identify.active,
                  channels: [selected()],
                })
              }
            />
          </div>
        </article>

        <div class="offer-trace">
          <header class="section-title">
            <h3>Offer stack</h3>
            <span>Top wins</span>
          </header>
          <Show when={offers().length === 0}>
            <p class="empty-state">Rest is the visible source.</p>
          </Show>
          <For each={offers()}>
            {(offer) => (
              <div
                class="trace-row"
                classList={{ "is-winner": winner()?.source === offer.source }}
              >
                <Status kind="pill" label={offer.rank} colour={offer.rank} />
                <strong>{offer.look ?? offer.source}</strong>
                <b>{offer.value ?? "gap"}</b>
              </div>
            )}
          </For>
        </div>

        <ol class="modifier-chain">
          <li>Offers</li>
          <li>Raw hold</li>
          <li>Master</li>
          <li>Identify</li>
          <li>Blackout</li>
          <li>Byte {value()}</li>
        </ol>
      </section>

      <section class="bench-section">
        <header class="section-title">
          <h2>Rig lowered off the tick</h2>
          <span>Fixture data becomes channel rules</span>
        </header>
        <div class="table-scroll">
          <table class="bench-table">
            <thead>
              <tr>
                <th>Fixture</th>
                <th>Mode</th>
                <th>Channels</th>
                <th>Range</th>
              </tr>
            </thead>
            <tbody>
              <For each={state().project.rigs}>
                {(fixture) => (
                  <tr>
                    <td>{fixture.name}</td>
                    <td>{fixture.mode}</td>
                    <td>{fixture.channels.length}</td>
                    <td>
                      {Math.min(...fixture.channels) + 1} to{" "}
                      {Math.max(...fixture.channels) + 1}
                    </td>
                  </tr>
                )}
              </For>
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
