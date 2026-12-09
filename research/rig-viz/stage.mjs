import * as T from 'three';
import { createRoom } from './room.mjs';
import { createPixels } from './pixels.mjs';
import { createFixtureModel } from './fixture-model.mjs';
import { createFixtureRuntime } from './fixture-runtime.mjs';
import { createCameras } from './cameras.mjs';
import { createCameraPipeline } from './camera-pipeline.mjs';
import { createAtmosphere } from './beams.mjs';

const empty = new Uint8Array(512);

// The garage as a 3D picture of DMX bytes. A host gives universes; the stage keeps
// the motor, shutter and haze history of each source apart.
export function createStage(canvas, rig, { onCamera = () => {} } = {}) {
  const room = rig.room;
  const renderer = new T.WebGLRenderer({
    canvas,
    antialias: false,
    alpha: false,
    powerPreference: 'high-performance',
  });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFShadowMap;
  const scene = new T.Scene();
  const walls = createRoom(scene, room, renderer);
  const physical = rig.fixtures.filter((f) => f.kind !== 'pixels');
  const strips = rig.fixtures.filter((f) => f.kind === 'pixels');
  const models = physical.map((spec) => createFixtureModel(spec, scene, room));
  const rows = strips.map((spec) => createPixels(spec, scene, rig.pixelOptics));
  const pipeline = createCameraPipeline(renderer, scene, room.exposure);
  const atmosphere = createAtmosphere(scene);
  const cameras = createCameras(rig.cameras, canvas, onCamera);
  const banks = new Map();
  let last = null;
  let air = 0;
  let framesDrawn = 0;

  function bank(name) {
    if (!banks.has(name))
      banks.set(
        name,
        physical.map((f) =>
          createFixtureRuntime({
            ...f,
            simulation: {
              roomM3: room.width * room.length * room.height,
              decaySeconds: room.airDecaySeconds,
              ...f.simulation,
            },
          }),
        ),
      );
    return banks.get(name);
  }

  function resize() {
    const ratio = Math.min(devicePixelRatio, 1.4, 1680 / Math.max(1, canvas.clientWidth));
    renderer.setPixelRatio(ratio);
    renderer.setSize(canvas.clientWidth, canvas.clientHeight, false);
    pipeline.resize(canvas.width, canvas.height);
    cameras.resize();
  }

  // sources: iterable of [name, Map<universe, Uint8Array>]. Returns the selected states.
  function draw(now, sources, selected, sound = 0) {
    const dt = last === null ? 0 : Math.max(0, (now - last) / 1000);
    last = now;
    let frames = null;
    let states = null;
    for (const [name, universes] of sources) {
      const stepped = bank(name).map((runtime, i) =>
        runtime.step(universes.get(physical[i].universe) ?? empty, dt, sound),
      );
      if (name === selected) {
        frames = universes;
        states = stepped;
      }
    }
    if (!states) states = bank('').map((runtime) => runtime.step(empty, dt, 0));
    // Haze already in the room, from 0 to 1, plus what the hazer puts in.
    const density = Math.min(1, air + states.reduce((n, s) => n + s.density, 0));
    models.forEach((model, i) => model.update(states[i], density, now / 1000, selected ?? ''));
    const airLight = [0, 0, 0];
    rows.forEach((row, i) => {
      const light = row.update(frames?.get(strips[i].universe) ?? empty);
      for (let c = 0; c < 3; c++) airLight[c] += light[c] / rows.length;
    });
    atmosphere.setAirLight(airLight);
    walls.cutaway(cameras.camera);
    pipeline.draw(cameras.camera, cameras.lens, now / 1000);
    canvas.dataset.renderFrame = String(++framesDrawn);
    canvas.dataset.camera = cameras.lens.id;
    return { states, physical };
  }

  function dispose() {
    renderer.setAnimationLoop(null);
    renderer.dispose();
  }

  const observer = new ResizeObserver(resize);
  observer.observe(canvas);
  resize();
  return {
    renderer,
    cameras,
    draw,
    resize,
    setHaze(level) {
      air = Math.max(0, Math.min(1, level));
    },
    setWorkLight(level) {
      walls.setWorkLight(Math.max(0, Math.min(1, level)));
    },
    dispose() {
      observer.disconnect();
      dispose();
    },
  };
}
