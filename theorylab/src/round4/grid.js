// The grid of the widgets: pure functions. A layout is { name, columns, rows, widgets: [{ widget, at: [column, row, columns, rows], closed? }] }.
// `least(widget, layout)` gives the minimum [columns, rows] of a widget in the cells of this layout.
// A function that can refuse returns { layout } or { why, widget, need }. `why`: "small" when the widget itself is below its minimum, "full" when it has no space.
const keep = (x, low, high) => Math.max(low, Math.min(high, x));
const cross = (a, b) => a[0] < b[0] + b[2] && b[0] < a[0] + a[2] && a[1] < b[1] + b[3] && b[1] < a[1] + a[3];
const large = (a, b) => b.at[2] * b.at[3] - a.at[2] * a.at[3];
const whole = ({ columns, rows }) => [0, 0, columns, rows];
export const opened = (layout) => layout.widgets.filter((x) => !x.closed);
export const find = (layout, widget) => layout.widgets.find((x) => x.widget === widget);
export const largest = (list) => [...list].sort(large)[0];
const change = (layout, widget, part) => ({ ...layout, widgets: layout.widgets.map((x) => (x.widget === widget ? { ...x, ...part } : x)) });
const put = (layout, moves) => moves.reduce((l, [widget, at]) => (find(l, widget) ? change(l, widget, { at }) : { ...l, widgets: [...l.widgets, { widget, at }] }), layout);

/** The minimum of a 12 x 8 grid in the cells of this layout. */
export const minimum = ([w, h], { columns, rows }) => [keep(Math.ceil((w * columns) / 12), 1, columns), keep(Math.ceil((h * rows) / 8), 1, rows)];
export const fits = (layout, at, widget) => at[0] >= 0 && at[1] >= 0 && at[0] + at[2] <= layout.columns && at[1] + at[3] <= layout.rows && !opened(layout).some((x) => x.widget !== widget && cross(x.at, at));

/** The free place for `old`: first the one with the most of its cells, then the nearest one. The edges of a free place are edges of other widgets. `area`: where it looks. */
function room(area, taken, old, [w, h]) {
  const edges = (i) => { const low = area[i], high = low + area[i + 2]; return [...new Set([low, high, ...taken.flatMap((t) => [t[i], t[i] + t[i + 2]])])].filter((x) => x >= low && x <= high).sort((a, b) => a - b); }, xs = edges(0), ys = edges(1); let best, most = -Infinity;
  for (const l of xs) for (const r of xs) if (r - l >= w) for (const t of ys) for (const b of ys) if (b - t >= h && !taken.some((x) => cross(x, [l, t, r - l, b - t]))) {
    const wide = Math.min(Math.max(w, old[2]), r - l), high = Math.min(Math.max(h, old[3]), b - t), at = [keep(old[0], l, r - wide), keep(old[1], t, b - high), wide, high], score = wide * high * 1000 - Math.abs(at[0] - old[0]) - Math.abs(at[1] - old[1]);
    if (score > most) [best, most] = [at, score];
  }
  return best;
}
/** Puts a widget, also a new one, at a place. Those below it go to the nearest free place, and get smaller down to their minimum when they must. With `stay`, they first try the rest of their own cells. */
export function place(layout, widget, at, least, stay) {
  const need = least(widget, layout); if (at[2] < need[0] || at[3] < need[1]) return { why: "small", widget, need };
  const w = Math.min(at[2], layout.columns), h = Math.min(at[3], layout.rows), to = [keep(at[0], 0, layout.columns - w), keep(at[1], 0, layout.rows - h), w, h], others = opened(layout).filter((x) => x.widget !== widget), below = others.filter((x) => cross(x.at, to)).sort(large);
  // The largest one goes first. When that leaves no space for a small one, the smallest one goes first.
  const lay = (list) => { const taken = [to, ...others.filter((x) => !below.includes(x)).map((x) => x.at)], moves = [[widget, to]];
    for (const x of list) { const min = least(x.widget, layout), free = (stay && room(x.at, taken, x.at, min)) || room(whole(layout), taken, x.at, min); if (!free) return { why: "full", widget: x.widget, need: min }; taken.push(free); moves.push([x.widget, free]); }
    return { layout: put(layout, moves) };
  };
  const got = lay(below); return got.layout ? got : lay([...below].reverse());
}
/** A new widget takes the largest free place, else a half of the widget that is the most above its minimum. */
export function add(layout, widget, least) {
  const need = least(widget, layout), free = room(whole(layout), opened(layout).map((x) => x.at), whole(layout), need); if (free) return place(layout, widget, free, least);
  const spare = ({ widget: x, at }) => (at[2] * at[3]) / least(x, layout).reduce((a, b) => a * b);
  for (const { at: [c, r, w, h] } of opened(layout).sort((a, b) => spare(b) - spare(a))) { const x = Math.max(need[0], w >> 1), y = Math.max(need[1], h >> 1); for (const at of [[c + w - x, r, x, h], [c, r + h - y, w, y]]) { const got = at[0] >= c && at[1] >= r && place(layout, widget, at, least); if (got.layout) return got; } }
  return { why: "full", widget, need };
}
/** The widgets on 1 side of a free place take its cells, when together they cover this full side. */
function fill(layout, hole) {
  for (const [i, after] of [[0, true], [0, false], [1, true], [1, false]]) {
    const j = 1 - i, side = opened(layout).filter(({ at }) => (after ? at[i] : at[i] + at[i + 2]) === (after ? hole[i] + hole[i + 2] : hole[i]) && at[j] >= hole[j] && at[j] + at[j + 2] <= hole[j] + hole[j + 2]);
    if (side.reduce((n, { at }) => n + at[j + 2], 0) === hole[j + 2]) return put(layout, side.map(({ widget, at }) => { const to = [...at]; to[i + 2] += hole[i + 2]; if (after) to[i] = hole[i]; return [widget, to]; }));
  }
  return layout;
}
export const remove = (layout, widget) => { const { at, closed } = find(layout, widget), rest = { ...layout, widgets: layout.widgets.filter((x) => x.widget !== widget) }; return closed ? rest : fill(rest, at); };

/** The side where a widget can collapse to a strip: "left", "right" or undefined. */
export const sideOf = ({ columns }, [c, , w]) => (w * 2 > columns ? undefined : c === 0 ? "left" : c + w === columns ? "right" : undefined);
/** Its neighbours take its cells, and it keeps its own place for later. */
export const collapse = (layout, widget) => fill(change(layout, widget, { closed: true }), find(layout, widget).at);
/** It goes back to its place. A widget at the side or at the same place that has no space left collapses in its place. */
export function expand(layout, widget, least) {
  const { at } = find(layout, widget), need = least(widget, layout), to = [at[0], at[1], Math.max(at[2], need[0]), Math.max(at[3], need[1])], now = change(layout, widget, { closed: undefined }), got = place(now, widget, to, least, true), other = got.why === "full" && find(layout, got.widget);
  return other && (sideOf(layout, other.at) || String(other.at) === String(at)) ? expand(change(layout, other.widget, { closed: true }), widget, least) : got;
}

/** The borders between widgets: { i: 0 for columns or 1 for rows, line, from, to, before, after }. Widgets that touch along 1 line are 1 border. */
export function borders(layout) {
  const out = [];
  for (const i of [0, 1]) for (const line of new Set(opened(layout).map(({ at }) => at[i]))) {
    const j = 1 - i; let now;
    for (const { widget, at } of opened(layout).filter(({ at }) => at[i] === line || at[i] + at[i + 2] === line).sort((a, b) => a.at[j] - b.at[j])) {
      if (!now || at[j] >= now.to) out.push((now = { i, line, from: at[j], to: 0, before: [], after: [] }));
      now.to = Math.max(now.to, at[j] + at[j + 2]); now[at[i] === line ? "after" : "before"].push(widget);
    }
  }
  return out.filter((b) => b.before.length && b.after.length);
}
/** Moves a border to `line`, or as near as the minimum of its widgets allows. Then the result has the layout and also the reason. */
export function moveBorder(layout, { i, line, before, after }, to, least) {
  const by = Math.sign(to - line); let got = { layout };
  for (let now = line; now !== to; ) {
    now += by; const moves = [...before, ...after].map((widget) => { const at = [...find(layout, widget).at], end = at[i] + at[i + 2]; if (after.includes(widget)) at[i] = now; at[i + 2] = after.includes(widget) ? end - now : now - at[i]; return [widget, at]; });
    const small = moves.find(([widget, at]) => at[i + 2] < least(widget, layout)[i]); if (small) return { ...got, why: "small", widget: small[0], need: least(small[0], layout) };
    const next = put(layout, moves), hit = moves.find(([widget, at]) => !fits(next, at, widget)); if (hit) return { ...got, why: "full", widget: hit[0], need: least(hit[0], layout) };
    got = { layout: next };
  }
  return got;
}
/** Another grid. Each edge goes to the nearest line of the new grid, so widgets that touch still touch. One that is then below its minimum gets it, and the others make room. */
export function regrid(layout, columns, rows, least) {
  const x = (n) => Math.round((n * columns) / layout.columns), y = (n) => Math.round((n * rows) / layout.rows); let now = { ...layout, columns, rows, widgets: layout.widgets.map((o) => { const [c, r, w, h] = o.at; return { ...o, at: [x(c), y(r), x(c + w) - x(c), y(r + h) - y(r)] }; }) };
  for (const { widget } of opened(now)) { const { at } = find(now, widget), need = least(widget, now); if (at[2] >= need[0] && at[3] >= need[1] && fits(now, at, widget)) continue; const got = place(now, widget, [at[0], at[1], Math.max(at[2], need[0]), Math.max(at[3], need[1])], least); if (got.why) return got; now = got.layout; }
  return { layout: now };
}
