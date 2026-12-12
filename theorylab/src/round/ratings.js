import { createSignal } from "solid-js";
import { createStore, unwrap } from "solid-js/store";

// The ratings of round 1. In the artifact they are in its database, one document for each element,
// so a new version of the Lab keeps them. With no database they stay in this browser.
const KEY = "bossylights-desk-layout-round-1";
const [ratings, setRatings] = createStore({});
const [place, setPlace] = createSignal("loading");
const dirty = {};
const queue = {};
const timers = {};
let db = null;

function keep() {
  try {
    localStorage.setItem(KEY, JSON.stringify(unwrap(ratings)));
  } catch {
    // The browser gives no storage: the database still has each rating.
  }
}

export function startRatings() {
  try {
    setRatings(JSON.parse(localStorage.getItem(KEY) ?? "{}"));
  } catch {
    // No saved copy in this browser.
  }
  const late = setTimeout(() => place() === "loading" && setPlace("browser"), 10000);
  const use = window.claude?.use;
  if (!use) return void setPlace("browser");
  use("db").then((found) => {
    if (!found) return void setPlace("browser");
    db = found;
    db.collection("ratings").onSnapshot(
      (snap) => {
        if (!snap.metadata.fromCache) {
          clearTimeout(late);
          setPlace("artifact");
        }
        for (const doc of snap.docs) if (!dirty[doc.id]) setRatings(doc.id, { ...doc.data() });
        keep();
      },
      () => setPlace("browser"),
    );
  });
}

function send(id) {
  if (!db) return;
  dirty[id] = (dirty[id] ?? 0) + 1;
  const body = { ...unwrap(ratings)[id] };
  queue[id] = (queue[id] ?? Promise.resolve())
    .then(() => db.doc(`ratings/${id}`).set(body))
    .catch(() => setPlace("browser"))
    .finally(() => { dirty[id] -= 1; });
}

export function rate(id, change) {
  setRatings(id, { score: 0, comment: "", ...unwrap(ratings)[id], ...change, at: new Date().toISOString() });
  keep();
  if ("comment" in change) {
    if (!timers[id]) dirty[id] = (dirty[id] ?? 0) + 1;
    clearTimeout(timers[id]);
    timers[id] = setTimeout(() => { timers[id] = null; dirty[id] -= 1; send(id); }, 700);
  } else send(id);
}

export { ratings, place };
