import { useMemo, useState } from "react";
import { CAPABILITIES } from "../data/capabilities.js";

const KIND = {
  E: { name: "Exact", description: "Deterministic browser proof" },
  R: { name: "Reduced", description: "Browser-safe abstraction" },
  H: { name: "External", description: "Needs a real system" },
};

export function ProofPanel() {
  const [filter, setFilter] = useState("all");
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(null);
  const filtered = useMemo(
    () =>
      CAPABILITIES.filter(
        (capability) =>
          (filter === "all" || capability.verification === filter) &&
          `${capability.id} ${capability.group} ${capability.title} ${capability.summary}`
            .toLowerCase()
            .includes(query.toLowerCase()),
      ),
    [filter, query],
  );
  const groups = [...new Set(filtered.map((capability) => capability.group))];

  return (
    <div className="proof-layout">
      <section className="proof-hero">
        <p className="eyebrow">553 issues / 85 capabilities</p>
        <h1>Every claim has<br />a proof boundary.</h1>
        <p>
          The lab can prove exact mechanics and packet bytes. It marks reduced
          models and real-system tests instead of hiding the difference.
        </p>
        <div className="proof-counts">
          {Object.entries(KIND).map(([key, kind]) => (
            <button
              className={filter === key ? "is-active" : ""}
              key={key}
              onClick={() => setFilter(key)}
              type="button"
            >
              <span>{CAPABILITIES.filter((item) => item.verification === key).length}</span>
              <strong>{kind.name}</strong>
              <small>{kind.description}</small>
            </button>
          ))}
        </div>
      </section>

      <section className="proof-toolbar panel-section">
        <label>
          Search capability
          <input
            onChange={(event) => setQuery(event.target.value)}
            placeholder="timecode, mixer, DDP..."
            type="search"
            value={query}
          />
        </label>
        <div className="proof-filters">
          {["all", "E", "R", "H"].map((key) => (
            <button
              className={filter === key ? "is-active" : ""}
              key={key}
              onClick={() => setFilter(key)}
              type="button"
            >
              {key === "all" ? "All" : KIND[key].name}
            </button>
          ))}
        </div>
        <span>{filtered.length} rows</span>
      </section>

      <section className="proof-groups">
        {groups.map((group) => (
          <article className="proof-group" key={group}>
            <div className="section-title">
              <h2>{group}</h2>
              <span>
                {filtered.filter((item) => item.group === group).length}
              </span>
            </div>
            <div className="capability-list">
              {filtered
                .filter((item) => item.group === group)
                .map((capability) => (
                  <article
                    className={`capability capability-${capability.verification}`}
                    key={capability.id}
                  >
                    <button
                      aria-expanded={open === capability.id}
                      onClick={() =>
                        setOpen((current) =>
                          current === capability.id ? null : capability.id,
                        )
                      }
                      type="button"
                    >
                      <span>{capability.id}</span>
                      <strong>{capability.title}</strong>
                      <i>{KIND[capability.verification].name}</i>
                    </button>
                    {open === capability.id && (
                      <div className="capability-detail">
                        <p>{capability.summary}</p>
                        <h3>Lab check</h3>
                        <p>{capability.labTest}</p>
                        <h3>Boundary</h3>
                        <p>{capability.limitation}</p>
                        <div className="source-links">
                          {capability.sourceLinks.map((source) => (
                            <a
                              href={source.url}
                              key={`${capability.id}-${source.url}`}
                              rel="noreferrer"
                              target="_blank"
                            >
                              {source.label}
                            </a>
                          ))}
                        </div>
                        <small>{capability.productStatus}</small>
                      </div>
                    )}
                  </article>
                ))}
            </div>
          </article>
        ))}
        {filtered.length === 0 && (
          <div className="proof-empty">
            <strong>No capability matches.</strong>
            <button
              onClick={() => {
                setQuery("");
                setFilter("all");
              }}
              type="button"
            >
              Clear filters
            </button>
          </div>
        )}
      </section>

      <section className="proof-boundary panel-section">
        <p className="eyebrow">claim boundary</p>
        <h2>The browser proves the theory model.</h2>
        <p>
          Real USB, UDP, controller, audio, timecode, OS, laser, and rig
          behavior remains external. The matrix links the exact issue or
          product source for each limit.
        </p>
        <a href="https://github.com/abossard/bossylights/tree/main/simulation/TRACEABILITY.md">
          Open full traceability matrix
        </a>
      </section>
    </div>
  );
}
