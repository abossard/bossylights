import { useSimulationStore } from "../state/store.js";

export function ModelPanel() {
  const state = useSimulationStore((store) => store.timeline.present);
  const dispatch = useSimulationStore((store) => store.dispatch);
  const selected = useSimulationStore((store) => store.selectedChannel);
  const selectChannel = useSimulationStore((store) => store.selectChannel);
  const rule = state.project.channels.find(
    (channel) => channel.channel === selected,
  );
  const pair = state.project.pairs.find(
    (candidate) => candidate.id === rule?.pair,
  );
  const winner = state.frame?.winners?.[selected];
  const offers = (state.frame?.offers ?? []).filter(
    (offer) => offer.channel === selected,
  );
  const value = state.frame?.values?.[selected] ?? rule?.rest ?? 0;
  const manualHold = state.performance.manualOffers.find(
    (offer) => offer.channel === selected,
  );
  const followers = [
    "master",
    "blackout",
    ...state.performance.modifiers.map((modifier) => modifier.id),
  ];

  function changeRule(changes) {
    if (rule) {
      dispatch({
        type: "SetChannelRule",
        channel: selected,
        rule: changes,
      });
    }
  }

  return (
    <div className="model-layout">
      <section className="panel-section channel-overview">
        <div className="section-title">
          <div>
            <span className="section-number">01</span>
            <h2>One channel space</h2>
          </div>
          <span className="capacity-pill">
            {state.project.universeCount.toLocaleString()} universes / 524,288
            bytes
          </span>
        </div>
        <div className="channel-jump">
          <label>
            Inspect channel index
            <input
              max={state.project.channelCount - 1}
              min="0"
              onChange={(event) => selectChannel(Number(event.target.value))}
              type="number"
              value={selected}
            />
          </label>
          {!rule && (
            <button
              onClick={() =>
                dispatch({
                  type: "AddChannelRule",
                  channel: selected,
                })
              }
              type="button"
            >
              Configure this channel
            </button>
          )}
        </div>
        <div className="channel-grid">
          {state.project.channels.map((channel) => (
            <button
              className={channel.channel === selected ? "is-selected" : ""}
              key={channel.channel}
              onClick={() => selectChannel(channel.channel)}
              style={{
                "--meter": `${(state.frame?.values?.[channel.channel] ?? 0) / 2.55}%`,
              }}
              type="button"
            >
              <span>{channel.channel + 1}</span>
              <strong>{channel.name}</strong>
              <b>{state.frame?.values?.[channel.channel] ?? channel.rest}</b>
            </button>
          ))}
        </div>
      </section>

      <section className="model-inspector">
        <article className="channel-hero">
          <div className="channel-byte">{String(value).padStart(3, "0")}</div>
          <div>
            <p className="eyebrow">
              universe {Math.floor(selected / 512) + 1} / address{" "}
              {(selected % 512) + 1}
            </p>
            <h2>{rule?.name ?? "Unknown channel"}</h2>
            <p>{rule?.fixture ?? "Independent channel"}</p>
            <span className="winner-chip">
              {winner?.source ?? "rest"} / {winner?.rank ?? "rest"}
            </span>
          </div>
        </article>

        {rule ? (
          <>
            <div className="rule-grid">
              <label>
                Rest
                <input
                  max="255"
                  min="0"
                  onChange={(event) =>
                    changeRule({ rest: Number(event.target.value) })
                  }
                  type="number"
                  value={rule.rest}
                />
              </label>
              <label>
                Dark
                <input
                  max="255"
                  min="0"
                  onChange={(event) =>
                    changeRule({ dark: Number(event.target.value) })
                  }
                  type="number"
                  value={rule.dark}
                />
              </label>
              <label>
                Equal rank
                <select
                  onChange={(event) => changeRule({ tie: event.target.value })}
                  value={rule.tie}
                >
                  <option value="latest">Latest</option>
                  <option value="highest">Highest distance</option>
                </select>
              </label>
              <label className="toggle-row">
                <span>Fade / jump</span>
                <input
                  checked={rule.jump}
                  onChange={(event) =>
                    changeRule({ jump: event.target.checked })
                  }
                  type="checkbox"
                />
                <small>{rule.jump ? "jump" : "fade"}</small>
              </label>
            </div>

            <fieldset className="follow-field">
              <legend>Follows</legend>
              {followers.map((follower) => (
                <label key={follower}>
                  <input
                    checked={rule.follows.includes(follower)}
                    onChange={(event) =>
                      changeRule({
                        follows: event.target.checked
                          ? [...rule.follows, follower]
                          : rule.follows.filter((item) => item !== follower),
                      })
                    }
                    type="checkbox"
                  />
                  {follower}
                </label>
              ))}
            </fieldset>
            <button
              disabled={state.performance.modifiers.length >= 6}
              onClick={() => dispatch({ type: "AddModifier" })}
              type="button"
            >
              Add virtual dimmer
            </button>
            {pair && (
              <article className="pair-editor">
                <div>
                  <span className="eyebrow">16-bit pair</span>
                  <h3>{pair.name}</h3>
                  <p>Coarse and fine stay one word until split last.</p>
                </div>
                <label>
                  Rest word
                  <input
                    max="65535"
                    min="0"
                    onChange={(event) =>
                      dispatch({
                        type: "SetPairRule",
                        pairId: pair.id,
                        rule: { rest: Number(event.target.value) },
                      })
                    }
                    type="number"
                    value={pair.rest}
                  />
                </label>
                <label>
                  Dark word
                  <input
                    max="65535"
                    min="0"
                    onChange={(event) =>
                      dispatch({
                        type: "SetPairRule",
                        pairId: pair.id,
                        rule: { dark: Number(event.target.value) },
                      })
                    }
                    type="number"
                    value={pair.dark}
                  />
                </label>
                <label>
                  Equal rank
                  <select
                    onChange={(event) =>
                      dispatch({
                        type: "SetPairRule",
                        pairId: pair.id,
                        rule: { tie: event.target.value },
                      })
                    }
                    value={pair.tie}
                  >
                    <option value="latest">Latest</option>
                    <option value="highest">Highest</option>
                  </select>
                </label>
              </article>
            )}
          </>
        ) : (
          <p className="empty-state">
            This address has the independent default rule: rest 0, dark 0,
            latest, no modifiers.
          </p>
        )}

        <article className="hold-card">
          <div>
            <span className="eyebrow">raw hold</span>
            <h3>{manualHold ? "Held by console" : "Not held"}</h3>
          </div>
          <input
            aria-label="Raw hold value"
            max="255"
            min="0"
            onChange={(event) =>
              dispatch({
                type: "HoldChannel",
                channel: selected,
                value: Number(event.target.value),
                source: "console-hold",
              })
            }
            type="range"
            value={manualHold?.value ?? value}
          />
          <button
            disabled={!manualHold}
            onClick={() =>
              dispatch({
                type: "ReleaseChannel",
                channel: selected,
                source: "console-hold",
              })
            }
            type="button"
          >
            Release
          </button>
          <button
            className={
              state.performance.identify.active ? "is-on" : "accent-button"
            }
            onClick={() =>
              dispatch({
                type: "Identify",
                active: !state.performance.identify.active,
                channels: [selected],
              })
            }
            type="button"
          >
            Identify
          </button>
        </article>

        <div className="offer-trace">
          <div className="section-title compact">
            <h3>Offer stack</h3>
            <span>top wins</span>
          </div>
          {offers.length === 0 && (
            <p className="trace-empty">Rest is the visible source.</p>
          )}
          {[...offers]
            .sort((a, b) => {
              const rank = { autopilot: 0, show: 1, manual: 2 };
              return (rank[b.rank] ?? -1) - (rank[a.rank] ?? -1);
            })
            .map((offer, index) => (
              <div
                className={
                  winner?.source === offer.source ? "is-winner" : ""
                }
                key={`${offer.source}-${offer.rank}-${index}`}
              >
                <span>{offer.rank}</span>
                <strong>{offer.look ?? offer.source}</strong>
                <b>{offer.value ?? "gap"}</b>
              </div>
            ))}
        </div>

        <div className="modifier-chain">
          <span>offers</span>
          <i />
          <span>raw hold</span>
          <i />
          <span>Master</span>
          <i />
          <span>Identify</span>
          <i />
          <span>Blackout</span>
          <i />
          <span>byte {value}</span>
        </div>
      </section>

      <section className="panel-section rig-table">
        <div className="section-title">
          <div>
            <span className="section-number">02</span>
            <h2>Rig lowered off the tick</h2>
          </div>
          <span className="hint">fixture data becomes channel rules</span>
        </div>
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Fixture</th>
                <th>Mode</th>
                <th>Channels</th>
                <th>Range</th>
              </tr>
            </thead>
            <tbody>
              {state.project.rigs.map((fixture) => (
                <tr key={fixture.id}>
                  <td>{fixture.name}</td>
                  <td>{fixture.mode}</td>
                  <td>{fixture.channels.length}</td>
                  <td>
                    {Math.min(...fixture.channels) + 1}-
                    {Math.max(...fixture.channels) + 1}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
