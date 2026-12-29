// The patch as a table: out to a file or to paper, and in from a file.
import { channels, CORNERS, newPanel, ORDERS, place, refusal, SPLITS, typeBy, typeName, typeOf, TYPES } from "./model.js";
import { addPlan, groupNames, look, modeName, rows, s, set, show, wasOf } from "./store.js";

const HEAD = ["Number", "Name", "Address", "Maker", "Type", "Mode", "Channels", "Groups"];
/** The mode of a panel also has the way of its wire, so the table brings it back. */
const mode = (f) => (f.panel ? [modeName(f), f.panel.corner, f.panel.wire, f.panel.dir, f.panel.split].join(" / ") : f.mode);
const lines = () => rows().map((f) => [f.no, f.name, place(f.at), f.panel ? "" : typeOf(f).maker, typeName(f), mode(f), channels(f), groupNames(f)]);

export function exportPatch() {
  const cell = (x) => (/[",;\n]/.test(`${x}`) ? `"${`${x}`.replaceAll('"', '""')}"` : x), text = [HEAD, ...lines()].map((l) => l.map(cell).join(",")).join("\r\n");
  const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob(["\ufeff", text], { type: "text/csv" })); a.download = `${show.name}, patch.csv`; a.click(); URL.revokeObjectURL(a.href);
  set("say", `${a.download}: ${rows().length} fixtures, in the order of the list`);
}
/** What the lamp is still set to, when that is not the plan. */
const was = (f) => { const old = wasOf(f); return old ? [old.at !== f.at && place(old.at), (old.type !== f.type || old.mode !== f.mode) && old.mode].filter(Boolean).join(", ") : ""; };
export function printPatch() {
  const w = window.open("", "_blank"); if (!w) return set("say", "The browser blocked the page to print"); const d = w.document, put = (into, tag, text) => { const e = d.createElement(tag); if (text !== undefined) e.textContent = text; into.append(e); return e; };
  put(d.head, "title", `${show.name}, patch`); put(d.head, "style", "body{font:12px sans-serif;margin:24px}table{border-collapse:collapse;width:100%}th,td{text-align:left;padding:4px 8px;border-bottom:1px solid #999}thead{display:table-header-group}tr{break-inside:avoid}td:nth-child(-n+4){white-space:nowrap}@page{margin:14mm;@bottom-right{content:\"page \" counter(page) \" of \" counter(pages)}}");
  put(d.body, "h1", show.name); put(d.body, "p", new Date().toLocaleString()); const t = put(d.body, "table"), row = (into, tag, l) => { const r = put(into, "tr"); for (const x of l) put(r, tag, x); }, body = (row(put(t, "thead"), "th", [...HEAD.slice(0, 3), "Was", ...HEAD.slice(3)]), put(t, "tbody")); lines().forEach((l, i) => row(body, "td", [...l.slice(0, 3), was(rows()[i]), ...l.slice(3)])); w.print();
}

/** The cells of a table in text, with a comma, a semicolon or a tab between them. */
function cells(text) {
  const by = ["\t", ";", ","].find((c) => text.split("\n")[0].includes(c)) ?? ",", out = [[""]]; let quoted = false;
  for (const c of text.replace(/^\ufeff/, "").replace(/\r/g, "")) { const row = out.at(-1); if (c === '"') { quoted = !quoted; if (quoted && row.at(-1)) row[row.length - 1] += c; } else if (quoted || (c !== by && c !== "\n")) row[row.length - 1] += c; else if (c === by) row.push(""); else out.push([""]); }
  return out.map((r) => r.map((x) => x.trim())).filter((r) => r.some(Boolean));
}
/** The titles that other planners use for each column. The universe can have a column of its own. */
const TITLES = { Number: "number no unit id", Name: "name label", Address: "address start channel", Universe: "universe uni", Maker: "maker manufacturer brand", Type: "type fixture instrument", Mode: "mode personality", Channels: "channels ch footprint", Groups: "groups group position" };
export const FIELDS = Object.keys(TITLES);
/** Reads a table. When it does not know the columns, he picks them in Details. */
export function importPatch(text) {
  const [head, ...list] = cells(text), low = head.map((h) => h.toLowerCase()), at = {}; let free = head.map((_, i) => i);
  // The exact title wins over a title that only has the word in it.
  for (const same of [(h, f) => h === f.toLowerCase(), (h, f) => TITLES[f].split(" ").some((w) => h.split(/[^a-z]+/).includes(w))]) for (const f of FIELDS) { const i = at[f] ?? free.find((x) => same(low[x], f)); if (i !== undefined) { at[f] = i; free = free.filter((x) => x !== i); } }
  look("details", { sheet: { head, at, types: {}, notes: [], rows: list.map((row, i) => ({ n: i + 2, row })) } });
  if (at.Type !== undefined && at.Address !== undefined) readSheet(); else set("say", "Select the columns of the table in Details");
}
/** Each row that is right comes in. The others stay in the sheet, with the reason, until they are right too. */
export function readSheet() {
  const { rows: list, at, types: own } = s.sheet, good = [], bad = [], notes = [], low = (x) => x.toLowerCase(), types = [...show.types, ...TYPES], taken = new Set(show.fixtures.map((f) => f.no));
  for (const { n, row } of list) {
    const get = (h) => row[at[h]] ?? "", words = `${get("Maker")} ${get("Type")}`.trim(), fail = (why, type) => bad.push({ n, row: [...row], what: [get("Number"), get("Name") || words].filter(Boolean).join(" "), why, type }), [, u, a] = get("Address").match(/^(?:(\d+)[/.])?(\d+)$/) ?? [], first = u ?? (get("Universe") || 1), panel = get("Mode").match(/^(\d+) x (\d+) (\w+)/), f = { name: get("Name"), at: (first - 1) * 512 + Number(a) - 1 };
    if (!a || !(first >= 1) || a < 1 || (a > 512 && (u || get("Universe")))) { fail(get("Address") ? `${get("Address")} is not an address. Type it as 3/100` : "There is no address in this row"); continue; }
    if (low(get("Type")) === "pixel panel") { if (!panel || !ORDERS.includes(panel[3])) { fail("The mode of a pixel panel must have the form 80 x 4 RGBW"); continue; } const way = get("Mode").split(" / "), one = (all, old) => all.find((x) => way.includes(x)) ?? old, p = newPanel(); f.panel = { cols: Number(panel[1]), rows: Number(panel[2]), px: panel[3], corner: one(CORNERS, p.corner), wire: one(["Snake", "Zigzag"], p.wire), dir: one(["Rows", "Columns"], p.dir), split: one(SPLITS, p.split) }; }
    else {
      const t = own[words] ? typeBy(own[words]) : types.find((x) => [low(x.name), low(`${x.maker} ${x.name}`)].includes(low(get("Type"))) && (!get("Maker") || low(x.maker) === low(get("Maker")))); if (!t) { fail(words ? `The library has no ${words}` : "There is no type in this row", words); continue; }
      const wide = Number(get("Channels")), mode = t.modes.find((x) => low(x.name) === low(get("Mode"))) ?? t.modes.find((x) => x.letters.length === wide) ?? (own[words] || !(get("Mode") || wide) ? t.modes.at(-1) : null); if (!mode) { fail(`${t.name} has no mode ${get("Mode") || `with ${wide} channels`}`); continue; } f.type = t.key; f.mode = mode.name;
      if (own[words]) notes.push({ n, what: get("Name") || words, why: `Imported as ${t.name}, ${mode.name}` });
    }
    const why = refusal([{ f, at: f.at }], [...show.fixtures, ...good.map((g) => ({ ...g.f, name: g.f.name || `Row ${g.n}` }))]), no = Number(get("Number")); if (why) { fail(why); continue; }
    if (no > 0 && Number.isInteger(no) && !taken.has(no)) { f.no = no; taken.add(no); } else if (get("Number")) notes.push({ n, f, what: get("Name") || words, why: `Another fixture has the number ${get("Number")}` });
    good.push({ n, f, groups: get("Groups").split(",").map((x) => x.trim()).filter(Boolean) });
  }
  if (good.length) for (const f of addPlan(good)) { const x = notes.find((y) => y.f && y.f.at === f.at); if (x) x.why += `, so this fixture has the number ${f.no}`; }
  const all = [...s.sheet.notes, ...notes.map(({ f, ...x }) => x)];
  set({ sheet: bad.length || all.length ? { ...s.sheet, rows: bad, notes: all } : null, say: `Imported ${good.length} of ${list.length} fixtures${bad.length ? `. See Details for the other ${bad.length}` : ""}` });
}
