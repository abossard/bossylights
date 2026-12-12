import sceneText from "../../../research/rig-viz/scene.json?raw";
import heroText from "../../../research/rig-viz/fixtures/Varytec/Varytec-Hero-Spot-Wash-140-2in1-RGBW+W.qxf?raw";
import hazerText from "../../../research/rig-viz/fixtures/Stairville/Stairville-Hz-200-DMX.qxf?raw";
import uvText from "../../../research/rig-viz/fixtures/Cameo/Cameo-Thunderwash-600-UV.qxf?raw";
import ballText from "../../../research/rig-viz/fixtures/Stairville/Stairville-Beam-Ball-100-Quad-LED.qxf?raw";
import frostText from "../../../research/rig-viz/fixtures/Eurolite/Eurolite-LED-IP-PIX-Strobe-Frost.qxf?raw";
import { buildFixtures } from "../../../research/rig-viz/rig.mjs";
import { createGaragePatch } from "./garage-patch.js";

const fixtureText = new Map([
  [
    "fixtures/Varytec/Varytec-Hero-Spot-Wash-140-2in1-RGBW+W.qxf",
    heroText,
  ],
  ["fixtures/Stairville/Stairville-Hz-200-DMX.qxf", hazerText],
  ["fixtures/Cameo/Cameo-Thunderwash-600-UV.qxf", uvText],
  [
    "fixtures/Stairville/Stairville-Beam-Ball-100-Quad-LED.qxf",
    ballText,
  ],
  [
    "fixtures/Eurolite/Eurolite-LED-IP-PIX-Strobe-Frost.qxf",
    frostText,
  ],
]);

export { createGaragePatch };

export const garagePatch = createGaragePatch(
  JSON.parse(sceneText),
  (file) => {
    const source = fixtureText.get(file.replaceAll("\\", "/"));
    if (source === undefined) {
      throw new Error(`No bundled garage fixture source for ${file}`);
    }
    return source;
  },
);

const scene = JSON.parse(sceneText);

export const garageRig = { ...scene, fixtures: buildFixtures(scene, fixtureText) };

export const garageUniverses = [
  ...new Set(garageRig.fixtures.map((fixture) => fixture.universe)),
].sort((a, b) => a - b);
