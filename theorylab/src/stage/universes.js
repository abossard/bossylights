import { gatherRoute } from "../outputs/route.js";

// The bytes each patched universe sends, read through the Lab's own output route.
export function frameUniverses(frame, universes) {
  return new Map(
    universes.map((universe) => [
      universe,
      gatherRoute(frame, [{ universe, address: 1, length: 512 }]),
    ]),
  );
}
