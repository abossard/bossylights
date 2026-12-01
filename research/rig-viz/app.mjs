import * as T from 'three';
import { connectDmx } from './dmx-client.mjs';
import { createRoom } from './room.mjs';
import { createPixels } from './pixels.mjs';
import { createFixtureModel } from './fixture-model.mjs';
import { createFixtureRuntime } from './fixture-runtime.mjs';
import { createCameras } from './cameras.mjs';
import { createCameraPipeline } from './camera-pipeline.mjs';

const $ = (s) => document.querySelector(s);
const empty = new Uint8Array(512);
const fmt = (n) => Number(n.toFixed(2));
function microphoneControl() {
  const button = $('#mic'),
    label = $('#mic-status');
  let stream, context, analyser, buffer;
  function close() {
    stream?.getTracks().forEach((t) => t.stop());
    context?.close();
    stream = null;
    context = null;
    analyser = null;
    button.textContent = 'Enable microphone';
    button.setAttribute('aria-pressed', 'false');
  }
  button.onclick = async () => {
    if (stream) {
      close();
      label.textContent = '';
      return;
    }
    button.disabled = true;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: false },
        video: false,
      });
      context = new AudioContext();
      await context.resume();
      analyser = context.createAnalyser();
      analyser.fftSize = 512;
      context.createMediaStreamSource(stream).connect(analyser);
      buffer = new Float32Array(analyser.fftSize);
      button.textContent = 'Disable microphone';
      button.setAttribute('aria-pressed', 'true');
      label.textContent = '';
    } catch (e) {
      close();
      label.textContent = 'Microphone unavailable. ' + e.message;
    } finally {
      button.disabled = false;
    }
  };
  return () => {
    if (!analyser) return 0;
    analyser.getFloatTimeDomainData(buffer);
    let sum = 0;
    for (const v of buffer) sum += v * v;
    return Math.min(1, 3 * Math.sqrt(sum / buffer.length));
  };
}
function details(spec, state, bytes) {
  if (spec.kind === 'pixels') {
    let lit = 0;
    for (let pixel = 0; pixel < spec.pixels; pixel++) {
      const start = spec.address - 1 + pixel * 4;
      if (bytes.subarray(start, start + 4).some(Boolean)) lit++;
    }
    return [lit, '/', spec.pixels, 'pixels lit'].join(' ');
  }
  const percent = (value) => Math.round(100 * value) + '%';
  const level = (lamp) => percent(lamp.intensity * Math.min(1, Math.max(...lamp.rgb)));
  const angle = (radians) => T.MathUtils.radToDeg(radians).toFixed(3) + '°';
  const motion = 'Pan ' + angle(state.pan) + '   Tilt ' + angle(state.tilt);
  const strobe = (hz) => 'Strobe ' + fmt(hz) + ' Hz';
  const audio = state.soundEnabled
    ? 'Mic ' + percent(state.microphoneEnvelope) + '   Sensitivity ' + percent(state.sensitivity)
    : '';
  let lines;
  switch (spec.kind) {
    case 'mover':
      lines = [
        motion,
        'Spot ' + level(state.spot) + '   Wash ' + level(state.wash),
        'Focus ' + percent(state.focus) + '   Prism ' + (state.prism ? 'in' : 'out'),
        'Shutters   Spot ' +
          fmt(state.spot.strobeHz) +
          ' Hz   Wash ' +
          fmt(state.wash.strobeHz) +
          ' Hz',
      ];
      break;
    case 'ball': {
      const lit = state.emitters.filter(
        (lamp) => Math.max(...lamp.rgb) * lamp.intensity > 0.001,
      ).length;
      lines = [
        motion,
        [lit, '/', state.emitters.length, 'emitters lit'].join(' '),
        strobe(state.emitters[0].strobeHz),
      ];
      break;
    }
    case 'haze':
      lines = [
        'Pump ' + percent(state.haze) + '   Fan ' + percent(state.fan),
        'Room haze ' + (100 * state.density).toFixed(2) + '%',
      ];
      break;
    default:
      lines = [
        strobe(state.emitters[0].strobeHz) +
          (spec.kind === 'strobe'
            ? '   Frost ' + percent(state.frost)
            : '   Flash ' + fmt(state.flashDuration * 1000) + ' ms'),
      ];
  }
  return [...lines, audio].filter(Boolean).join('\n');
}
async function main() {
  const response = await fetch('/rig');
  if (!response.ok) throw Error('Patch unavailable (' + response.status + ')');
  const rig = await response.json(),
    room = rig.room;
  const canvas = $('#view'),
    renderer = new T.WebGLRenderer({
      canvas,
      antialias: false,
      alpha: false,
      powerPreference: 'high-performance',
    });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFShadowMap;
  const scene = new T.Scene(),
    walls = createRoom(scene, room, renderer);
  const physical = rig.fixtures.filter((f) => f.kind !== 'pixels'),
    strips = rig.fixtures.filter((f) => f.kind === 'pixels');
  const models = physical.map((spec) => createFixtureModel(spec, scene, room));
  const rows = strips.map((spec) => createPixels(spec, scene, rig.pixelOptics));
  const pipeline = createCameraPipeline(renderer, scene, room.exposure);
  const mic = microphoneControl(),
    cameraButtons = $('.cameras'),
    patchButtons = new Map();
  let inspect = null,
    framesDrawn = 0,
    nextUi = 0;
  $('#room-name').textContent = rig.name;
  $('#dimensions').textContent = [room.width, room.length, room.height].join(' × ') + ' m';
  $('#patch-count').textContent = rig.fixtures.length + ' entries';
  const slots = rig.fixtures.reduce((n, f) => n + f.channels.length, 0);
  $('#footer-patch').textContent =
    [...new Set(rig.fixtures.map((f) => f.universe))].length +
    ' universes · ' +
    slots.toLocaleString('en-US') +
    ' patched slots';
  function onCamera(lens) {
    $('#view-name').textContent = lens.name;
    $('#lens').textContent =
      lens.focalLength + ' mm   ƒ/' + lens.aperture + '   ' + lens.focusDistance.toFixed(1) + ' m';
    for (const b of cameraButtons.children)
      b.setAttribute('aria-pressed', String(b.dataset.camera === lens.id));
    for (const [id, b] of patchButtons) b.setAttribute('aria-pressed', String(inspect?.id === id));
  }
  const cameras = createCameras(rig.cameras, canvas, onCamera);
  function preset(p) {
    inspect = null;
    cameras.set(p);
    $('#detail-title').textContent = 'Room';
    $('#detail-model').textContent = 'Select a fixture to inspect its output.';
    $('#telemetry').textContent = '';
  }
  for (const [i, p] of rig.cameras.entries()) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = p.name;
    b.dataset.camera = p.id;
    b.title = p.name + ' camera (' + (i + 1) + ')';
    b.onclick = () => preset(p);
    cameraButtons.append(b);
  }
  for (const f of rig.fixtures) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'patch-row';
    b.dataset.fixture = f.id;
    b.title = 'Inspect ' + f.name + ' · ' + f.model;
    const dot = document.createElement('i');
    dot.className = 'status-dot';
    const name = document.createElement('span');
    name.textContent = f.name;
    const address = document.createElement('span');
    address.className = 'address';
    address.textContent = 'U' + f.universe + ' / ' + String(f.address).padStart(3, '0');
    b.append(dot, name, address);
    $('#patch').append(b);
    patchButtons.set(f.id, b);
    b.onclick = () => {
      inspect = f;
      cameras.inspect(f, room);
      $('#detail-title').textContent = f.name;
      $('#detail-model').textContent = f.model + ' · ' + f.mode;
      nextUi = 0;
    };
  }
  onCamera(cameras.lens);
  addEventListener('keydown', (e) => {
    if (e.altKey || e.ctrlKey || e.metaKey || /^(INPUT|SELECT|TEXTAREA)$/.test(e.target?.tagName))
      return;
    const p = rig.cameras[Number(e.key) - 1];
    if (p) preset(p);
  });
  function resize() {
    const ratio = Math.min(devicePixelRatio, 1.4, 1680 / Math.max(1, canvas.clientWidth));
    renderer.setPixelRatio(ratio);
    renderer.setSize(canvas.clientWidth, canvas.clientHeight, false);
    pipeline.resize(canvas.width, canvas.height);
    cameras.resize();
  }
  new ResizeObserver(resize).observe(canvas);
  resize();
  const dmx = connectDmx(() => {
    nextUi = 0;
  });
  const select = $('#source');
  select.onchange = () => dmx.select(select.value);
  const runtimes = new WeakMap(),
    waiting = {};
  function bank(source = waiting) {
    if (!runtimes.has(source))
      runtimes.set(
        source,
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
    return runtimes.get(source);
  }
  const shown = new Map();
  function addSource(name) {
    if (shown.has(name)) return;
    const option = new Option(name, name);
    select.add(option);
    shown.set(name, option);
  }
  for (const name of rig.desks) {
    const link = document.createElement('a');
    link.href = '/desks/' + encodeURIComponent(name) + '?dmx';
    link.target = '_blank';
    link.rel = 'noopener';
    link.textContent = 'Open ' + name + ' ↗';
    link.onclick = () => {
      addSource(name);
      select.value = name;
      dmx.select(name);
    };
    $('#desks').append(link);
  }
  function ui(now, current, states) {
    for (const [name, option] of shown)
      if (!dmx.sources.has(name) && dmx.selected !== name) {
        option.remove();
        shown.delete(name);
      }
    for (const name of dmx.sources.keys()) addSource(name);
    const socket = dmx.status === 'Listening';
    const held = current && now - current.last > 2500;
    $('#connection').textContent = socket
      ? current
        ? held
          ? 'Holding last frame'
          : 'Receiving DMX'
        : 'Waiting for DMX'
      : dmx.status;
    $('#socket-led').classList.toggle('on', socket);
    $('#monitor-source').textContent = current ? current.name : 'Waiting for DMX';
    $('#monitor-frames').textContent = current ? current.frames.size + ' universes' : '';
    $('#timecode').textContent = current
      ? 'Last frame ' + ((now - current.last) / 1000).toFixed(1) + ' s ago'
      : '';
    for (const f of rig.fixtures) {
      const bytes = current?.frames.get(f.universe) ?? empty;
      patchButtons
        .get(f.id)
        .firstChild.classList.toggle(
          'on',
          bytes.subarray(f.address - 1, f.address - 1 + f.channels.length).some(Boolean),
        );
      if (inspect === f) $('#telemetry').textContent = details(f, states[physical.indexOf(f)], bytes);
    }
  }
  let last = performance.now();
  function draw(now) {
    const dt = Math.max(0, (now - last) / 1000);
    last = now;
    const current = dmx.current,
      sound = mic();
    // Every desk owns its motor, shutter and haze history, even while the viewer is pinned to another.
    let selectedStates;
    for (const source of dmx.sources.values()) {
      const states = bank(source).map((runtime, i) =>
        runtime.step(source?.frames.get(physical[i].universe) ?? empty, dt, sound),
      );
      if (source === current) selectedStates = states;
    }
    if (!selectedStates) selectedStates = bank().map((runtime) => runtime.step(empty, dt, 0));
    const density = selectedStates.reduce((n, s) => n + s.density, 0);
    models.forEach((model, i) =>
      model.update(selectedStates[i], density, now / 1000, current?.name ?? ''),
    );
    rows.forEach((row, i) => row.update(current?.frames.get(strips[i].universe) ?? empty));
    walls.cutaway(cameras.camera);
    pipeline.draw(cameras.camera, cameras.lens);
    canvas.dataset.renderFrame = String(++framesDrawn);
    canvas.dataset.inputFrame = String(current?.count ?? 0);
    canvas.dataset.source = current?.name ?? '';
    canvas.dataset.camera = cameras.lens.id;
    if (now >= nextUi) {
      ui(now, current, selectedStates);
      nextUi = now + 180;
    }
    if (framesDrawn === 1) $('#error').hidden = true;
  }
  renderer.setAnimationLoop((now) => {
    try {
      draw(now);
    } catch (e) {
      renderer.setAnimationLoop(null);
      report(e);
    }
  });
}
function report(e) {
  const error = $('#error');
  error.hidden = false;
  error.textContent = 'Could not render the rig. ' + e.message;
  console.error(e);
}
main().catch(report);
