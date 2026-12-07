// Calculations for `npm run up` (#423, docs/history/process/plans/423.md): no files, no processes, no network.

/** Where each part answers, and what `up-run.mjs` asks it. */
export const PARTS = {
  app: { name: "Desktop app", port: 5174, probe: "http://127.0.0.1:5174/" },
  engine: { name: "Engine", port: 7744, probe: "http://127.0.0.1:7744/version" },
  rig: { name: "Garage and desks", port: 7477, probe: "http://127.0.0.1:7477/rig" },
};

const RIG = "http://127.0.0.1:7477";
export const TUTORIAL = "https://claude.ai/artifact/4neDyukfgStRVHAwoTz5Un";
const DESKS = [
  ["fable", "Fable desk"],
  ["gemini", "Gemini desk"],
];

/**
 * What answered on a part's port: "none" (nothing listens), "ours" (Bossylights) or "stranger".
 * `found` is null or { status, body, headers } with lower-case header names.
 */
export function kindOf(part, found) {
  if (found === null) return "none";
  const ok = found.status === 200;
  const ours = {
    app: () => ok && found.body.includes("<title>Bossylights</title>"),
    engine: () => ok && /^\d+$/.test(found.body.trim()),
    rig: () => ok && found.headers["x-bossylights-rig"] === "1",
  }[part]();
  return ours ? "ours" : "stranger";
}

/**
 * What to start for what answers (docs/history/process/plans/423.md, state table). The app's shell starts the engine,
 * so `up` stops the engine on Ctrl+C only when the app it starts finds none.
 */
export function plan(found) {
  const refuse = (refusal) => ({ starts: [], stopsEngine: false, refusal });
  for (const part of ["app", "engine", "rig"]) {
    if (found[part] === "stranger") {
      return refuse(`port ${PARTS[part].port} answers, but not Bossylights: close what uses it, then run up again`);
    }
  }
  if (found.app === "ours" && found.engine === "none") {
    return refuse("the dev UI runs without its engine: stop that `npm run ui` or `npm run dev`, then run up again");
  }
  const starts = ["app", "rig"].filter((part) => found[part] === "none");
  return { starts, stopsEngine: starts.includes("app") && found.engine === "none", refusal: null };
}

/** The tabs to open: each desk the rig lists, the garage, the APC tutorial. */
export function tabs(desks) {
  return [
    ...DESKS.filter(([desk]) => desks.includes(desk)).map(([desk, name]) => ({ name, url: `${RIG}/desks/${desk}` })),
    { name: "Garage", url: `${RIG}/` },
    { name: "APC tutorial", url: TUTORIAL },
  ];
}

/** The command that opens `url` in the default browser on `platform`. */
export function opener(platform, url) {
  if (platform === "darwin") return ["open", [url]];
  if (platform === "win32") return ["cmd", ["/c", "start", "", url]];
  return ["xdg-open", [url]];
}

/** The one short table `up` prints once everything answers. */
export function table(found, starts, desks) {
  const state = (part) => (starts.includes(part) ? "started" : "already running");
  const engine =
    found.engine === "none" ? "started by the app" : starts.includes("app") ? "already running, left alone" : "already running";
  const rows = [
    ["Desktop app", state("app"), "window, dev UI http://127.0.0.1:5174"],
    ["Engine", engine, "http://127.0.0.1:7744"],
    ["Garage and desks", state("rig"), RIG],
    ...tabs(desks).map((tab) => [tab.name, "tab", tab.url]),
    ...DESKS.filter(([desk]) => !desks.includes(desk)).map(([, name]) => [name, "not found", "no tab"]),
  ];
  const width = Math.max(...rows.map(([name]) => name.length));
  const lines = rows.map(([name, what, where]) => `${name.padEnd(width)}  ${what.padEnd(27)}  ${where}`);
  const end = starts.length ? "Ctrl+C stops what up started." : "up started nothing: nothing to stop.";
  return [...lines, end].join("\n");
}
