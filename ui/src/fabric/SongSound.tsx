import { Sound } from "../Sound";
import { createSongDesk } from "./song";
import { useFabric } from "./store";

/** The sound of the song that plays. It is in no widget, so the song also sounds while another layout shows. */
export function SongSound() {
  const song = useFabric().part(createSongDesk);
  return <div class="f-sound"><Sound address={song.sound()} playhead={song.soundAt()} plays={song.sounds()} speed={song.speed()} /></div>;
}
