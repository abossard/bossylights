// The presses of `npm run compare -- OLD NEW --rig theatre` (ALL-FADERS). The old engine makes a show with a zoom, an amber from Channels and a take, and saves it.
// Then both engines open this show and get the same presses. An act has the forms of presses.mjs.
import { ask, back, fixture, ms, part, send, stop, tap } from "./presses.mjs";

const [SPOT, STALLS, PROFILE, CYC] = [21, 7, 34, 12];
const PAR = "Amber PAR";
/** The last thing in the show: with it in the file, the file has all of it. */
export const LAST = "The show is complete";

/** Commands for the amber PAR. The old engine gives it its number. */
const onPar = (command) => send(({ patch }) => command(fixture(patch.find(({ name }) => name === PAR).fixture)));
const amber = (value) => onPar((target) => ({ SetChannels: { target, channels: [[5, 5]], value } }));
const intensity = (target, intensity) => ({ SetIntensity: { target, intensity } });
const colour = (target, red, green, blue) => ({ SetColour: { target, red, green, blue } });
/** The zoom of a fixture, in the form of the new engine and in the one of the old engine. */
const zoom = (n, amount) => send([{ Control: { control: 18, setting: { Amount: amount } } }, { Zoom: amount }].map((value) => ({ SetProperty: { target: fixture(n), value } })));
const release = (fade) => send({ Release: { target: null, fade } });

/** 4 cue stacks: 1 with 2 cues and a Fade from zoom to zoom, 2 with an amber from Channels over a colour, 3 with an amber from Channels alone, 4 with a colour for the same fixture. Then a take with a zoom, a colour, an amber and the first cue stack. */
export const makesOldShow = () => [
  part("the old engine makes the show"), send({ Patch: { name: PAR, maker: "Showtec", model: "Spectral 850 RGBA Tour LED Spot", mode: "8 channel", at: { universe: 1, address: 1 } } }), ms(100),
  send(intensity(fixture(SPOT), 65535)), send(intensity(fixture(PROFILE), 50000)), zoom(SPOT, 20000), zoom(PROFILE, 45000), send(colour(fixture(PROFILE), 65535, 0, 0)), send("Record"), release(0),
  zoom(SPOT, 65535), zoom(PROFILE, 0), send(intensity(fixture(CYC), 65535)), send(colour(fixture(CYC), 0, 65535, 0)), send({ RecordCue: { look: 1 } }), release(0),
  onPar((target) => intensity(target, 65535)), onPar((target) => colour(target, 65535, 20000, 0)), amber(128), send("Record"), send("ReleaseAll"),
  amber(77), send(intensity(fixture(STALLS), 40000)), send("Record"), send("ReleaseAll"),
  onPar((target) => intensity(target, 65535)), onPar((target) => colour(target, 0, 65535, 0)), send("Record"), send("ReleaseAll"), send({ SetFadeOut: { look: 4, seconds: 0 } }),
  send({ SetTiming: { look: 1, timing: "Cue" } }), send({ SetFadeIn: { look: 1, cue: 1, seconds: 0.5 } }), send({ SetFadeIn: { look: 1, cue: 2, seconds: 2 } }), ...[1, 2, 3].map((look) => send({ SetFadeOut: { look, seconds: 0.6 } })), ms(100),
  ask({ OpenSong: { song: 0 } }), ask({ RecordLive: { on: true } }), ask("PlaySong"), ms(500),
  send(intensity(fixture(SPOT), 65535)), zoom(SPOT, 12000), ms(700), zoom(SPOT, 52000), ms(400), send(intensity(fixture(PROFILE), 65535)), send(colour(fixture(PROFILE), 0, 65535, 0)), zoom(PROFILE, 30000), ms(500),
  ...tap(1), ms(900), release(0.8), ms(1200), onPar((target) => intensity(target, 65535)), amber(99), ms(400), onPar((target) => colour(target, 0, 0, 65535)), ms(300), send("ReleaseAll"), ms(500),
  ask("PauseSong"), ask({ RecordLive: { on: false } }), send({ SetColourPalette: { name: LAST, red: 0, green: 0, blue: 65535 } }), ms(100),
];

/** The presses on the old show. */
export const playsOldShow = () => [
  part("the old show opens"), ms(200),
  part("a Fade from zoom to zoom"), send({ Go: { look: 1 } }), ms(800), send({ Go: { look: 1 } }), ms(2300), send(back(1)), ms(900), send({ SetMaster: { level: 120 } }), ms(200), send({ SetMaster: { level: 255 } }), send({ Blackout: { on: true } }), ms(200), send({ Blackout: { on: false } }), ms(200), send(stop(1)), ms(900),
  part("an amber from Channels in a cue"), ...tap(2), ms(500), send({ SetMaster: { level: 120 } }), ms(200), send({ Blackout: { on: true } }), ms(200), send({ Blackout: { on: false } }), send({ SetMaster: { level: 255 } }), ms(200), send(stop(2)), ms(800), ...tap(3), ms(500), ...tap(1), ms(700), send(stop(3)), send(stop(1)), ms(900),
  // A new colour sets the amber to 0, also an amber that an earlier cue stack has from Channels.
  ...tap(3), ms(700), { part: "a later colour over the amber of an earlier cue stack", allowed: { channel: 4, was: 77, now: 0 } }, ...tap(4), ms(500), send(stop(4)), ms(200),
  part("the amber alone again"), ms(300), send(stop(3)), ms(900),
  part("the hand over the old show"), ...tap(1), ms(600), zoom(SPOT, 40000), ms(200), zoom(PROFILE, 60000), ms(200), release(0.5), ms(700), amber(50), ms(100), send("ReleaseChannels"), ms(100), zoom(SPOT, 9000), send({ RecordCue: { look: 1 } }), send("ReleaseAll"), ms(300), send({ Go: { look: 1 } }), ms(2300), send({ Go: { look: 1 } }), ms(600), send(stop(1)), ms(800),
  part("the take"), ask({ OpenSong: { song: 0 } }), ms(100), ask({ JumpSong: { at: 0 } }), ask("PlaySong"), ms(6500), ask("PauseSong"), ms(300),
  ...[900, 1500, 1950, 2800, 3700, 5100, 5500].flatMap((at) => [ask({ JumpSong: { at } }), ms(200)]), ask("PlaySong"), ms(300), zoom(SPOT, 1000), ms(300), release(0), ms(200), ask("PauseSong"), ms(200), send("ReleaseAll"), ms(300),
];
