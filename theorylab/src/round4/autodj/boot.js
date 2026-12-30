// The start of the page of Auto-DJ: the Garage example, its ready rules, and a song with no light of its own, just before its Buildup.
import { openSong, play, seek, songs } from "../song-store.js";
import { forgetSteps, goTo, newGesture, open } from "../store.js";
import { timeAt } from "./plan.js";
import { planOf, setDj } from "./store.js";

export function boot() {
  open("garage"); newGesture(); goTo("Auto-DJ"); setDj("on", true);
  const song = songs().find((x) => x.title === "Cola");
  openSong(song.id); seek(timeAt(planOf(song.id).song, 36)); play(); forgetSteps();
}
