import { createSignal, For, Show } from "solid-js";
import {
  Button,
  Field,
  named,
  Picker,
  Status,
} from "../../../ui/src/kit/index.ts";
import { CAPABILITIES } from "../data/capabilities.js";

const KIND = {
  E: { name: "Exact", description: "Deterministic browser proof", lamp: "ok" },
  R: { name: "Reduced", description: "Browser-safe model", lamp: "warn" },
  H: { name: "External", description: "Needs a real system", lamp: "mute" },
};

const FILTERS = [
  ["All", "all"],
  ["Exact", "E"],
  ["Reduced", "R"],
  ["External", "H"],
];

export function ProofPanel() {
  const [filter, setFilter] = createSignal("all");
  const [query, setQuery] = createSignal("");
  const [open, setOpen] = createSignal(null);
  const filtered = () =>
    CAPABILITIES.filter(
      (capability) =>
        (filter() === "all" || capability.verification === filter()) &&
        `${capability.id} ${capability.group} ${capability.title} ${capability.summary}`
          .toLowerCase()
          .includes(query().toLowerCase()),
    );
  const groups = () => [
    ...new Set(filtered().map((capability) => capability.group)),
  ];

  return (
    <div class="proof-layout">
      <section class="bench-hero">
        <h1>
          Each claim has
          <br />
          a proof boundary.
        </h1>
        <p>
          The lab can prove exact mechanics and packet bytes. It marks reduced
          models and real-system tests. It does not hide the difference.
        </p>
        <div class="stat-row">
          <For each={Object.entries(KIND)}>
            {([key, kind]) => (
              <Status
                kind="value"
                name={`${kind.name}: ${kind.description}`}
                label={String(
                  CAPABILITIES.filter((item) => item.verification === key)
                    .length,
                )}
              />
            )}
          </For>
        </div>
      </section>

      <section class="bench-section proof-toolbar">
        <Field
          kind="search"
          label="Search capability"
          value={query()}
          placeholder="timecode, mixer, DDP..."
          onText={setQuery}
        />
        <Picker
          kind="segments"
          label="Proof kind"
          options={named(FILTERS.map(([name]) => name))}
          picked={FILTERS.find(([, key]) => key === filter())[0]}
          onPick={(name) => setFilter(FILTERS.find(([label]) => label === name)[1])}
        />
        <Status kind="value" name="Rows" label={String(filtered().length)} />
      </section>

      <section class="proof-groups">
        <For each={groups()}>
          {(group) => {
            const members = () =>
              filtered().filter((item) => item.group === group);
            return (
              <article class="bench-section">
                <header class="section-title">
                  <h2>{group}</h2>
                  <span>{members().length}</span>
                </header>
                <For each={members()}>
                  {(capability) => (
                    <article class="capability">
                      <Button
                        kind="toggle"
                        mark="chevron"
                        quiet
                        label={`${capability.id} ${capability.title}`}
                        state={open() === capability.id ? "on" : "off"}
                        onPress={() =>
                          setOpen((current) =>
                            current === capability.id ? null : capability.id,
                          )
                        }
                      />
                      <Status
                        kind="lamp"
                        label={KIND[capability.verification].name}
                        colour={KIND[capability.verification].lamp}
                      />
                      <Show when={open() === capability.id}>
                        <div class="capability-detail">
                          <p>{capability.summary}</p>
                          <h3>Lab check</h3>
                          <p>{capability.labTest}</p>
                          <h3>Boundary</h3>
                          <p>{capability.limitation}</p>
                          <div class="source-links">
                            <For each={capability.sourceLinks}>
                              {(source) => (
                                <a
                                  href={source.url}
                                  rel="noreferrer"
                                  target="_blank"
                                >
                                  {source.label}
                                </a>
                              )}
                            </For>
                          </div>
                          <small>{capability.productStatus}</small>
                        </div>
                      </Show>
                    </article>
                  )}
                </For>
              </article>
            );
          }}
        </For>
        <Show when={filtered().length === 0}>
          <div class="bench-section">
            <p class="empty-state">No capability matches.</p>
            <Button
              label="Clear filters"
              onPress={() => {
                setQuery("");
                setFilter("all");
              }}
            />
          </div>
        </Show>
      </section>

      <section class="bench-section">
        <h2>The browser proves the theory model.</h2>
        <p>
          Real USB, UDP, controller, audio, timecode, OS, laser and rig
          behaviour stays external. The matrix links the exact issue or product
          source for each limit.
        </p>
        <a
          class="bench-link"
          href="https://github.com/abossard/bossylights/tree/main/theorylab/TRACEABILITY.md"
        >
          Open the full traceability matrix
        </a>
      </section>
    </div>
  );
}
