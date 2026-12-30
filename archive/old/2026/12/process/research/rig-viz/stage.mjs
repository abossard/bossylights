import * as T from 'three';
import { createRoom } from './room.mjs';
import { createPixels } from './pixels.mjs';
import { createFixtureModel } from './fixture-model.mjs';
import { createFixtureRuntime } from './fixture-runtime.mjs';
import { createCameras } from './cameras.mjs';
import { createCameraPipeline } from './camera-pipeline.mjs';
import { createAtmosphere } from './beams.mjs';
import { createPeople } from './people.mjs';
import { createAir } from './air.mjs';
import { createLaser } from './laser.mjs';

const empty = new Uint8Array(512);
const LASER_TIMEOUT_MS = 2000;

// Matches the hazer nozzle local offset (0, 0.236, 0.131) and -13 deg pitch in fixture-model.mjs.
function computeHazerNozzle(spec) {
  const deg = T.MathUtils.degToRad;
  const rot = spec.rotation ?? [0, 0, 0];
  const quat = new T.Quaternion().setFromEuler(new T.Euler(deg(rot[0]), deg(rot[1]), deg(rot[2])));
  const pos = new T.Vector3(0, 0.236, 0.131).applyQuaternion(quat);
  pos.x += spec.position[0];
  pos.y += spec.position[1];
  pos.z += spec.position[2];
  const tilt = new T.Quaternion().setFromAxisAngle(new T.Vector3(1, 0, 0), -deg(13));
  const dir = new T.Vector3(0, 0, 1).applyQuaternion(tilt).applyQuaternion(quat).normalize();
  return { position: [pos.x, pos.y, pos.z], direction: [dir.x, dir.y, dir.z] };
}

function fixtureHeat(spec, state) {
  if (!state) return spec.kind === 'mover' || spec.kind === 'ball' ? 0.45 : 0;
  if (spec.kind === 'mover') {
    const load = Math.min(1, (state.spot?.intensity ?? 0) * 0.7 + (state.wash?.intensity ?? 0) * 0.3);
    return 0.45 + 0.55 * load;
  }
  if (spec.kind === 'ball') {
    const emitters = state.emitters;
    let load = 0;
    if (emitters && emitters.length) {
      for (let i = 0; i < emitters.length; i++) load += emitters[i]?.intensity ?? 0;
      load = Math.min(1, load / emitters.length);
    }
    return 0.4 + 0.6 * load;
  }
  if (spec.kind === 'uv' || spec.kind === 'strobe') {
    const emitters = state.emitters;
    let load = 0;
    if (emitters && emitters.length) {
      for (let i = 0; i < emitters.length; i++) load += emitters[i]?.intensity ?? 0;
      load = Math.min(1, load / emitters.length);
    }
    return 0.08 + 0.28 * load;
  }
  return 0;
}

// The garage as a 3D picture of DMX bytes. A host gives universes; the stage keeps
// the motor, shutter and haze history of each source apart.
// `light`: pixel ratio 1, no shadows, no people and a lighter camera pipeline, for a desk that also runs a show.
const LIGHT_QUALITY = { samples: 0, volumeScale: 0.35, dofSamples: 0, bloomLevels: 3 };

export function createStage(canvas, rig, { onCamera = () => {}, light = false } = {}) {
  const room = rig.room;
  const renderer = new T.WebGLRenderer({
    canvas,
    antialias: false,
    alpha: false,
    powerPreference: 'high-performance',
  });
  renderer.shadowMap.enabled = !light;
  renderer.shadowMap.type = T.PCFShadowMap;
  const scene = new T.Scene();
  const walls = createRoom(scene, room, renderer);
  const people = createPeople(scene, light ? [] : rig.people, room);
  const physical = rig.fixtures.filter((f) => f.kind !== 'pixels');
  const strips = rig.fixtures.filter((f) => f.kind === 'pixels');
  // Lasers take IDN frames, not DMX, so they sit outside the DMX patch.
  const laserSpecs = rig.lasers ?? [];
  const models = physical.map((spec) => createFixtureModel(spec, scene, room));
  const rows = strips.map((spec) => createPixels(spec, scene, rig.pixelOptics));
  const pipeline = createCameraPipeline(renderer, scene, room.exposure, light ? LIGHT_QUALITY : {});
  const atmosphere = createAtmosphere(scene, room);
  const lasers = laserSpecs.map((spec) => createLaser(scene, spec, room, atmosphere));
  const laserFrames = new Map();
  const airSim = createAir(room);
  atmosphere.setAirField(
    airSim.texture,
    [-room.width / 2, 0, -room.length / 2],
    [room.width / 2, room.height, room.length / 2],
  );
  const hazerIndex = physical.findIndex((f) => f.kind === 'haze');
  const hazerNozzle = hazerIndex >= 0 ? computeHazerNozzle(physical[hazerIndex]) : null;
  const hazerInput = hazerNozzle
    ? { position: hazerNozzle.position, direction: hazerNozzle.direction, output: 0, fan: 0 }
    : null;
  const heaterIndices = [];
  const heaters = [];
  for (let i = 0; i < physical.length; i++) {
    const spec = physical[i];
    if (spec.kind === 'mover' || spec.kind === 'ball' || spec.kind === 'uv' || spec.kind === 'strobe') {
      heaterIndices.push(i);
      const yOffset = spec.mount === 'ceiling' ? -0.45 : 0.15;
      heaters.push({
        position: [
          spec.position[0],
          Math.max(0.15, Math.min(room.height - 0.15, spec.position[1] + yOffset)),
          spec.position[2],
        ],
        heat: 0,
      });
    }
  }
  const airInputs = { density: 0, ambient: 0, hazer: hazerInput, heaters, reset: false };
  const cameras = createCameras(rig.cameras, canvas, onCamera);
  const banks = new Map();
  let last = null;
  let air = 0;
  let framesDrawn = 0;

  // The last laser frame of each source; it fades out of use 2 s after the draw that first saw it.
  function laser(source, frame) {
    if (!source || !frame) return;
    laserFrames.set(source, { frame, at: null });
  }

  function activeLaserFrame(source, now) {
    const entry = laserFrames.get(source);
    if (!entry) return null;
    return now - entry.at <= LASER_TIMEOUT_MS ? entry.frame : null;
  }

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
    const ratio = light ? 1 : Math.min(devicePixelRatio, 1.4, 1680 / Math.max(1, canvas.clientWidth));
    renderer.setPixelRatio(ratio);
    renderer.setSize(canvas.clientWidth, canvas.clientHeight, false);
    pipeline.resize(canvas.width, canvas.height);
    cameras.resize();
  }

  // sources: iterable of [name, Map<universe, Uint8Array>]. Returns the selected states.
  function draw(now, sources, selected, sound = 0) {
    const rewound = last !== null && now < last;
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
    if (hazerInput) {
      const hs = states[hazerIndex];
      hazerInput.output = hs?.haze ?? 0;
      hazerInput.fan = hs?.fan ?? 0;
    }
    for (let i = 0; i < heaterIndices.length; i++) {
      const idx = heaterIndices[i];
      heaters[i].heat = fixtureHeat(physical[idx], states[idx]);
    }
    airInputs.density = density;
    airInputs.ambient = air;
    airInputs.reset = rewound;
    airSim.step(dt, airInputs);
    models.forEach((model, i) => model.update(states[i], density, now / 1000, selected ?? ''));
    for (const entry of laserFrames.values()) {
      if (entry.at === null || now < entry.at) entry.at = now;
    }
    const laserFrame = (selected ? activeLaserFrame(selected, now) : null) ?? activeLaserFrame('idn', now);
    lasers.forEach((unit, i) => {
      const matched =
        laserFrame && (!laserFrame.fixture || laserFrame.fixture === laserSpecs[i].id) ? laserFrame : null;
      unit.update(matched, density, now / 1000);
    });
    const airLight = [0, 0, 0];
    rows.forEach((row, i) => {
      const light = row.update(frames?.get(strips[i].universe) ?? empty);
      for (let c = 0; c < 3; c++) airLight[c] += light[c] / rows.length;
    });
    atmosphere.setAirLight(airLight);
    people.update(now / 1000, sound);
    walls.cutaway(cameras.camera);
    pipeline.draw(cameras.camera, cameras.lens, now / 1000);
    canvas.dataset.renderFrame = String(++framesDrawn);
    canvas.dataset.camera = cameras.lens.id;
    return { states, physical };
  }

  function dispose() {
    renderer.setAnimationLoop(null);
    lasers.forEach((unit) => unit.dispose());
    people.dispose();
    airSim.dispose();
    renderer.dispose();
  }

  const observer = new ResizeObserver(resize);
  observer.observe(canvas);
  resize();
  return {
    renderer,
    cameras,
    draw,
    laser,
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
