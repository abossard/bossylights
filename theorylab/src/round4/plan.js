// The patch as a table: out to a file or to paper, and in from a file.
import { channels, CORNERS, newPanel, ORDERS, place, refusal, SPLITS, typeName, typeOf, TYPES } from "./model.js";
import { addPlan, groupNames, modeName, rows, set, show } from "./store.js";

const HEAD = ["Number", "Name", "Address", "Maker", "Type", "Mode", "Channels", "Groups"];
/** The mode of a panel also has the way of its wire, so the table brings it back. */
const mode = (f) => (f.panel ? [modeName(f), f.panel.corner, f.panel.wire, f.panel.dir, f.panel.split].join(" / ") : f.mode);
const lines = () => rows().map((f) => [f.no, f.name, place(f.at), f.panel ? "" : typeOf(f).maker, typeName(f), mode(f), channels(f), groupNames(f)]);

export function exportPatch() {
  const cell = (x) => (/[",;\n]/.test(`${x}`) ? `"${`${x}`.replaceAll('"', '""')}"` : x), text = [HEAD, ...lines()].map((l) => l.map(cell).join(",")).join("\r\n");
  const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob(["\ufeff", text], { type: "text/csv" })); a.download = `${show.name}, patch.csv`; a.click(); URL.revokeObjectURL(a.href);
  set("say", `${a.download}: ${rows().length} fixtures, in the order of the list`);
}
export function printPatch() {
  const w = window.open("", "_blank"); if (!w) return set("say", "The browser did not open the page to print"); const d = w.document, put = (into, tag, text) => { const e = d.createElement(tag); if (text !== undefined) e.textContent = text; into.append(e); return e; };
  put(d.head, "title", `${show.name}, patch`); put(d.head, "style", "body{font:12px sans-serif;margin:24px}table{border-collapse:collapse;width:100%}th,td{text-align:left;padding:4px 8px;border-bottom:1px solid #999}thead{display:table-header-group}tr{break-inside:avoid}");
  put(d.body, "h1", show.name); const t = put(d.body, "table"), row = (into, tag, l) => { const r = put(into, "tr"); for (const x of l) put(r, tag, x); }, body = (row(put(t, "thead"), "th", HEAD), put(t, "tbody")); for (const l of lines()) row(body, "td", l); w.print();
}

/** The cells of a table in text, with a comma, a semicolon or a tab between them. */
function cells(text) {
  const by = ["\t", ";", ","].find((c) => text.split("\n")[0].includes(c)) ?? ",", out = [[""]]; let quoted = false;
  for (const c of text.replace(/^\ufeff/, "").replace(/\r/g, "")) { const row = out.at(-1); if (c === '"') { quoted = !quoted; if (quoted && row.at(-1)) row[row.length - 1] += c; } else if (quoted || (c !== by && c !== "\n")) row[row.length - 1] += c; else if (c === by) row.push(""); else out.push([""]); }
  return out.map((r) => r.map((x) => x.trim())).filter((r) => r.some(Boolean));
}
/** Each row that is right comes in. The message says which row is wrong, and why. */
export function importPatch(text) {
  const [head, ...list] = cells(text), at = Object.fromEntries(HEAD.map((h) => [h, head.findIndex((x) => x.toLowerCase() === h.toLowerCase())])), good = [], bad = [], missing = ["Name", "Address", "Type"].filter((h) => at[h] < 0);
  if (missing.length) return set("say", `The table has no column ${missing.join(", ")}`);
  const types = [...show.types, ...TYPES], taken = new Set(show.fixtures.map((f) => f.no));
  list.forEach((row, i) => {
    const get = (h) => row[at[h]] ?? "", fail = (why) => bad.push(`row ${i + 2}: ${why}`), m = get("Address").match(/^(\d+)[/.](\d+)$/), panel = get("Mode").match(/^(\d+) x (\d+) (\w+)/), low = (x) => x.toLowerCase(), f = { name: get("Name"), at: m && (m[1] - 1) * 512 + Number(m[2]) - 1 };
    if (!m || m[1] < 1 || m[2] < 1 || m[2] > 512) return fail(`${get("Address") || "no address"} is no address such as 3/100`);
    if (low(get("Type")) === "pixel panel") { if (!panel || !ORDERS.includes(panel[3])) return fail("the mode of a panel is as 80 x 4 RGBW"); const way = get("Mode").split(" / "), one = (all, old) => all.find((x) => way.includes(x)) ?? old, p = newPanel(); f.panel = { cols: Number(panel[1]), rows: Number(panel[2]), px: panel[3], corner: one(CORNERS, p.corner), wire: one(["Snake", "Zigzag"], p.wire), dir: one(["Rows", "Columns"], p.dir), split: one(SPLITS, p.split) }; }
    else {
      const t = types.find((x) => low(x.name) === low(get("Type")) && (!get("Maker") || low(x.maker) === low(get("Maker")))); if (!t) return fail(`the library has no ${get("Maker")} ${get("Type")}`.replace("  ", " "));
      const wide = Number(get("Channels")), mode = t.modes.find((x) => low(x.name) === low(get("Mode"))) ?? t.modes.find((x) => x.letters.length === wide) ?? (get("Mode") || wide ? null : t.modes.at(-1)); if (!mode) return fail(`${t.name} has no mode ${get("Mode")}`); f.type = t.key; f.mode = mode.name;
    }
    const why = refusal([{ f, at: f.at }], [...show.fixtures, ...good.map((g) => g.f)]); if (why) return fail(why); const no = Number(get("Number"));
    if (Number.isInteger(no) && no > 0 && !taken.has(no)) { f.no = no; taken.add(no); } good.push({ f, groups: get("Groups").split(",").map((x) => x.trim()).filter(Boolean) });
  });
  if (good.length) addPlan(good);
  set("say", `${good.length} of ${list.length} fixtures came in${bad.length ? `. Not in, ${bad.slice(0, 2).join("; ")}${bad.length > 2 ? `; and ${bad.length - 2} more` : ""}` : ""}`);
}
