// One runtime owns the mechanical and optical history of one fixture on one source.
// step(universe, secondsSinceLastStep, microphoneEnvelope) samples the real patch.
const TAU = Math.PI * 2;
const rad = deg => deg * Math.PI / 180;
const clamp = (x, min = 0, max = 1) => Math.max(min, Math.min(max, x));
const mix = (a, b, u) => a + (b - a) * u;
const wrap = (x, size) => ((x % size) + size) % size;
const remap = (value, low, high) => clamp((value - low) / Math.max(1, high - low));
const white = [1, 1, 1];
const primary = { red: [1, 0, 0], green: [0, 1, 0], blue: [0, 0, 1], white };
const warm = [1, 0.50, 0.22];
const cold = [0.96, 0.977, 1];
const palette = [primary.red, [1, .32, 0], [1, 1, 0], primary.green, [0, 1, 1], primary.blue, [1, 0, 1], white];

function linear(value) {
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}

function hex(s) {
  return /^#[0-9a-f]{6}$/i.test(s)
    ? [1, 3, 5].map(i => linear(parseInt(s.slice(i, i + 2), 16) / 255))
    : null;
}

function blend(a, b, ratio) {
  return a.map((v, i) => mix(v, b[i], ratio));
}

function addLight(rgb, tint, amount = 1) {
  for (let i = 0; i < 3; i++) rgb[i] += tint[i] * amount;
}

function normalized(rgb) {
  const peak = Math.max(1, ...rgb);
  return rgb.map(v => v / peak);
}

export function capabilityAt(channel, byte) {
  return channel?.capabilities.find(c => byte >= c.min && byte <= c.max) ?? null;
}

// Presets identify most channels. Older QXF authoring also uses a Group,
// colour, a name or a capability description. No DMX offset identifies a function.
function roleOf(c) {
  const n = c.name.toLowerCase();
  const preset = c.preset;
  if (preset.startsWith('Position')) return preset.slice(8).replace(/^./, s => s.toLowerCase());
  if (/^(pan|tilt)$/i.test(c.group)) return c.group.toLowerCase() + (c.byte ? 'Fine' : '');
  if (preset.startsWith('SpeedPanTilt')) return 'movementSpeed';
  if (preset.startsWith('BeamFocus')) return 'focus';
  if (preset.startsWith('Shutter') || c.group === 'Shutter') return n.startsWith('spot') ? 'spotShutter' : n.startsWith('wash') ? 'washShutter' : 'shutter';
  if (/Intensity(Master)?Dimmer/.test(preset)) return n.startsWith('spot') ? 'spotDimmer' : n.startsWith('wash') ? 'washDimmer' : 'masterDimmer';
  if (/^Intensity(Red|Green|Blue|White|UV|WarmWhite|ColdWhite)$/.test(preset) || c.colour) return 'emitter';
  if (c.group === 'Prism') return 'prism';
  if (c.group === 'Gobo') {
    if (c.actsOn != null || /rotat|index/.test(n)) return 'goboSpin';
    return /static|fixed/.test(n) ? 'staticWheel' : 'goboWheel';
  }
  if (c.group === 'Colour') {
    if (/wheel/.test(n)) return 'colourWheel';
    if (/sequence/.test(n)) return 'sequence';
    return 'colourMacro';
  }
  if (/temperature/.test(n)) return 'temperature';
  if (/haze|fog output/.test(n)) return 'haze';
  if (/fan/.test(n)) return 'fan';
  if (/frost/.test(n)) return 'frost';
  if (/duration/.test(n)) return 'duration';
  if (/mic.*sensitivit/.test(n)) return 'micSensitivity';
  if (/^sound/.test(n)) return 'sound';
  if (/reset/.test(n) && !/show/.test(n)) return 'reset';
  if (/show|scenes|program/.test(n)) return 'show';
  return 'unassigned';
}

function emitterType(c) {
  if (/warm white/i.test(c.name)) return 'warm';
  if (/(cold|cool) white/i.test(c.name)) return 'cold';
  return (c.colour || c.preset.replace(/^Intensity/, '')).toLowerCase();
}

function reading(channel, frame, start, fallback = 0) {
  return channel ? frame?.[start + channel.offset] ?? channel.defaultValue ?? 0 : fallback;
}

function compile(fixture) {
  const roles = {};
  const emitters = [];
  for (const channel of fixture.channels) {
    const role = roleOf(channel);
    if (role === 'emitter') emitters.push({ channel, color: emitterType(channel) });
    else roles[role] = channel;
  }
  const whiteBank = fixture.simulation?.whiteBank ?? emitters.some(e => e.color === 'warm' || e.color === 'cold');
  const headCount = Math.max(1, ...emitters.map(e => e.channel.head + 1));
  for (const e of emitters) {
    e.bank = whiteBank && (e.color === 'warm' || e.color === 'cold') ? Math.max(1, headCount - 1) : Math.max(0, e.channel.head);
  }
  return { roles, emitters, bankCount: Math.max(headCount, whiteBank ? 2 : 1), whiteBank };
}

function rotation(cap, byte, minimum, maximum) {
  if (!cap) return 0;
  const description = cap.preset || cap.name;
  if (!/clockwise/i.test(description)) return 0;
  const sign = /counter.?clockwise/i.test(description) ? -1 : 1;
  const u = remap(byte, cap.min, cap.max);
  return sign * mix(minimum, maximum, /FastToSlow|decreasing|fast to slow/i.test(description) ? 1 - u : u);
}

function axis(previous, coarse, fine, cap, maximum, speed, dt, first, spinSpeed, endless) {
  if (!maximum || !coarse) return 0;
  if (cap?.preset === 'RotationStop') return previous;
  const spin = rotation(cap, coarse.byte, ...spinSpeed);
  if (spin) return previous + spin * dt;
  const low = cap?.min ?? 0;
  const high = cap?.max ?? 255;
  const unit = fine == null ? remap(coarse.byte, low, high)
    : (256 * (coarse.byte - low) + fine) / (256 * (high - low + 1) - 1);
  const target = rad(maximum * (unit - 0.5));
  if (first) return target;
  // Returning from endless tilt should take the nearest equivalent position.
  // A mechanical pan with end stops must travel its actual 540-degree arc.
  const delta = endless ? wrap(target - previous + Math.PI, TAU) - Math.PI : target - previous;
  if (Math.abs(delta) <= speed * dt) return target;
  return previous + clamp(delta, -speed * dt, speed * dt);
}

// Wheel position is measured in slots. Holding a stop keeps both slot and phase.
function wheel(channel, accepted, byte, position, dt, rate) {
  if (!channel) return { cap: null, position: 0, shake: 0 };
  const indexed = channel.capabilities.filter(c => accepted.includes(c.preset));
  const cap = capabilityAt(channel, byte);
  if (!cap || !indexed.length) return { cap: null, position, shake: 0 };
  let slot = indexed.indexOf(cap);
  if (cap.preset === 'GoboShakeMacro') slot = indexed.findIndex(c => c.res1 === cap.res1);
  if (slot >= 0) return {
    cap, position: slot, shake: cap.preset === 'GoboShakeMacro' ? mix(1, 13, remap(byte, cap.min, cap.max)) : 0,
  };
  const next = wrap(position + rotation(cap, byte, ...rate) * dt, indexed.length);
  return { cap: indexed[Math.floor(next)], position: next, shake: 0 };
}

function mask(cap) {
  return cap?.res1 && !/\/open\./i.test(cap.res1) ? cap.res1 : null;
}

function macroColor(cap, phase) {
  if (!cap) return null;
  if (/Colour (change|transition)/i.test(cap.name)) {
    const i = Math.floor(phase);
    return /transition/i.test(cap.name) ? blend(palette[i % palette.length], palette[(i + 1) % palette.length], phase - i) : palette[i % palette.length];
  }
  const colors = [hex(cap.res1), hex(cap.res2)].filter(Boolean);
  if (!colors.length) {
    if (/^(?:red|green|blue|white)(?:,\s*(?:red|green|blue|white))*$/i.test(cap.name)) {
      colors.push(...cap.name.toLowerCase().split(/,\s*/).map(k => primary[k]));
    } else return null;
  }
  const rgb = [0, 0, 0];
  colors.forEach(color => addLight(rgb, color));
  return normalized(rgb);
}

function shutterHz(channel, byte, config) {
  if (!channel) return 0;
  const cap = capabilityAt(channel, byte);
  if (cap) {
    if (!/strobe/i.test(cap.preset)) return 0;
    let u = remap(byte, cap.min, cap.max);
    if (/fasttoslow/i.test(cap.preset)) u = 1 - u;
    return mix(...config.strobeHz, u);
  }
  if (!/Strobe/.test(channel.preset) || byte <= config.strobeOpenThrough) return 0;
  return mix(...config.strobeHz, remap(byte, config.strobeOpenThrough + 1, 255));
}

// Integrate the pulse over one display sample. Narrow real flashes would otherwise
// vanish on many refresh rates, even when the fixture is firing at full brightness.
function pulse(phase, hz, duration, dt) {
  if (!hz) return { phase: 0, gate: 1 };
  const duty = duration == null ? 0.43 : clamp(duration * hz);
  const end = phase + hz * dt;
  const area = p => Math.floor(p) * duty + Math.min(p % 1, duty);
  const gate = end === phase ? Number(phase < duty) : clamp((area(end) - area(phase)) / (end - phase));
  return { phase: end % 1, gate };
}

function lamp(rgb, intensity, hz = 0, rgb2 = null) {
  return { rgb, intensity, strobeHz: hz, rgb2 };
}

function resetState(previous, held, delay, dt, duration) {
  if (previous.mode === 'homing') {
    const left = previous.elapsed - dt;
    return left > 0 ? { mode: 'homing', elapsed: left } : { mode: held ? 'held' : 'idle', elapsed: 0 };
  }
  if (!held) return { mode: 'idle', elapsed: 0 };
  if (previous.mode === 'held') return previous;
  const elapsed = previous.elapsed + dt;
  return elapsed < delay ? { mode: 'holding', elapsed } : { mode: 'homing', elapsed: duration };
}

function programNumber(cap) {
  return Number(/(?:sequence|show|programme?)\s+(\d+)/i.exec(cap?.name ?? '')?.[1] ?? 0);
}

function cue(number, step, index) {
  const stride = [0, 1, 3, 5, 7, 2, 3, 1, 5][number % 9] || 1;
  return palette[wrap(Math.floor(step + index * ((number - 1) % 3)) * stride + number - 1, palette.length)];
}

function createHistory() {
  return {
    first: true, time: 0, pan: 0, tilt: 0, goboAngle: 0, prismAngle: 0,
    colourPosition: 0, staticPosition: 0, goboPosition: 0, staticShake: 0, goboShake: 0,
    spotPhase: 0, washPhase: 0, shutterPhase: 0, macroPhase: 0, programPhase: 0,
    soundStep: 0, triggered: false, flashLeft: 0, density: 0, reset: { mode: 'idle', elapsed: 0 },
  };
}

export function createFixtureRuntime(fixture) {
  const { roles, emitters, bankCount, whiteBank } = compile(fixture);
  const isUv = /\bUV\b/i.test(fixture.model) || emitters.some(e => e.color === 'uv');
  const config = {
    strobeHz: isUv ? [.5, 30] : whiteBank ? [1, 25] : [roles.spotShutter ? .5 : 1, 20],
    strobeOpenThrough: isUv ? 5 : 0,
    emissionRgb: isUv ? [.18, .001, .65] : white,
    motorDegreesPerSecond: [22, 540], spinDegreesPerSecond: [12, 500],
    wheelSlotsPerSecond: [0.6, 24], roomM3: 156, outputM3Min: 34, decaySeconds: 90,
    resetSeconds: 1.5, ...fixture.simulation,
  };
  const memory = createHistory();
  const start = (fixture.address ?? 1) - 1;
  const goboSlots = ['GoboMacro'];
  const colourSlots = ['ColorMacro', 'ColorDoubleMacro'];
  const spinSpeed = config.spinDegreesPerSecond.map(rad);
  const physical = fixture.physical ?? {};
  const canSpin = Object.fromEntries(['pan','tilt'].map(key =>
    [key, roles[key]?.capabilities.some(c => /Rotation(Clockwise|CounterClockwise)/.test(c.preset)) ?? false]));

  function step(frame, dt, microphoneEnvelope = 0) {
    dt = Number.isFinite(dt) ? Math.max(0, dt) : 0;
    const byte = (key, fallback = 0) => reading(roles[key], frame, start, fallback);
    const cap = key => capabilityAt(roles[key], byte(key));
    memory.time += dt;
    const show = cap('show');
    const seq = cap('sequence');
    const sound = cap('sound');
    const resetCap = [cap('reset'), show].find(c => c?.preset === 'ResetAll' || /reset/i.test(c?.name ?? ''));
    const delay = Number(/after\s+(\d+)/i.exec(resetCap?.name ?? '')?.[1] ?? 0);
    const wasHoming = memory.reset.mode === 'homing';
    memory.reset = resetState(memory.reset, Boolean(resetCap), delay, dt, config.resetSeconds);
    const resetting = memory.reset.mode === 'homing';

    // Movement. An endless rotation is a velocity; a fixed position is a destination.
    let speed = byte('movementSpeed', 255) / 255;
    if (/FastSlow/.test(roles.movementSpeed?.preset)) speed = 1 - speed;
    const slew = rad(mix(...config.motorDegreesPerSecond, speed));
    const position = (key, max) => axis(memory[key], roles[key] && { byte: byte(key) },
      roles[key + 'Fine'] && byte(key + 'Fine'), cap(key), max, slew, dt, memory.first, spinSpeed, canSpin[key]);
    memory.pan = position('pan', physical.panMax);
    memory.tilt = position('tilt', physical.tiltMax);
    const color = wheel(roles.colourWheel, colourSlots, byte('colourWheel'), memory.colourPosition, dt, config.wheelSlotsPerSecond);
    const fixed = wheel(roles.staticWheel, goboSlots, byte('staticWheel'), memory.staticPosition, dt, config.wheelSlotsPerSecond);
    const rotating = wheel(roles.goboWheel, goboSlots, byte('goboWheel'), memory.goboPosition, dt, config.wheelSlotsPerSecond);
    memory.colourPosition = color.position;
    memory.staticPosition = fixed.position;
    memory.goboPosition = rotating.position;
    memory.staticShake = (memory.staticShake + fixed.shake * dt) % 1;
    memory.goboShake = (memory.goboShake + rotating.shake * dt) % 1;

    const goboSpin = cap('goboSpin');
    if (/index/i.test(goboSpin?.preset || goboSpin?.name || '')) memory.goboAngle = TAU * remap(byte('goboSpin'), goboSpin.min, goboSpin.max);
    else memory.goboAngle = wrap(memory.goboAngle + rotation(goboSpin, byte('goboSpin'), ...spinSpeed) * dt, TAU);
    const prism = cap('prism');
    const prismOn = prism && !/open|no function|off/i.test(prism.name) ? 1 : 0;
    memory.prismAngle = wrap(memory.prismAngle + rotation(prism, byte('prism'), ...spinSpeed) * dt, TAU);

    // Sound mode has its own trigger. A held loud signal counts as one attack.
    const listenUv = /sound control on/i.test(sound?.name ?? '');
    const showSoundOff = /sound control off/i.test(show?.name ?? '') && byte('show') === show.min;
    const listenShow = /sound control/i.test(show?.name ?? '') && !showSoundOff;
    const listenSequence = /sound control/i.test(seq?.name ?? '');
    const listen = listenUv || listenShow || listenSequence;
    const sensitivity = roles.micSensitivity ? byte('micSensitivity') / 255 : listenUv
      ? remap(byte('sound'), sound.min, sound.max) : listenShow ? remap(byte('show'), show.min, show.max)
      : listenSequence ? remap(byte('sequence'), seq.min, seq.max) : 0;
    const threshold = mix(.92, .055, sensitivity);
    const active = listen && microphoneEnvelope > (memory.triggered ? threshold * .7 : threshold);
    const attack = active && !memory.triggered;
    memory.triggered = active;
    const duration = roles.duration ? mix(.001, .510, byte('duration') / 255) : null;
    memory.flashLeft = attack ? duration ?? .12 : Math.max(0, memory.flashLeft - dt);
    if (attack) memory.soundStep++;

    // The shutter phases and mechanical phases continue even when a dimmer is down.
    const spotHz = shutterHz(roles.spotShutter, byte('spotShutter'), config);
    const washHz = shutterHz(roles.washShutter, byte('washShutter'), config);
    const hz = listenUv ? 0 : shutterHz(roles.shutter, byte('shutter'), config);
    const spotPulse = pulse(memory.spotPhase, spotHz, null, dt);
    const washPulse = pulse(memory.washPhase, washHz, null, dt);
    const masterPulse = pulse(memory.shutterPhase, hz, duration, dt);
    memory.spotPhase = spotPulse.phase;
    memory.washPhase = washPulse.phase;
    memory.shutterPhase = masterPulse.phase;
    const master = resetting ? 0 : byte('masterDimmer', 255) / 255;
    const gate = listenUv ? (memory.flashLeft > 0 ? 1 : 0) : masterPulse.gate;
    const banks = Array.from({ length: bankCount }, () => [0, 0, 0]);
    const temperature = byte('temperature') / 255;
    for (const e of emitters) {
      let tint = primary[e.color] ?? config.emissionRgb;
      if (e.color === 'warm') tint = warm;
      if (e.color === 'cold') tint = cold;
      if (roles.temperature && e.color === 'white') tint = blend(white, warm, temperature);
      addLight(banks[e.bank], tint, reading(e.channel, frame, start) / 255);
    }
    if (!emitters.length) banks[0] = config.emissionRgb;
    const macro = cap('colourMacro');
    if (macro && /colour (change|transition)/i.test(macro.name)) {
      memory.macroPhase = wrap(memory.macroPhase + dt * mix(.35, 7, remap(byte('colourMacro'), macro.min, macro.max)), palette.length);
    }
    const washOverride = macroColor(macro, memory.macroPhase);
    let washRgb = washOverride ?? banks[0];
    let spotRgb = hex(color.cap?.res1) ?? white;
    let spotRgb2 = hex(color.cap?.res2);
    let staticGobo = mask(fixed.cap);
    let gobo = mask(rotating.cap);
    const sequence = programNumber(seq);
    const autoShow = programNumber(show);
    const showColour = macroColor(show, 0);
    const program = show && (autoShow || showColour || listenShow || resetCap) ? show.name :
      seq && (sequence || listenSequence) ? seq.name : listenUv ? sound.name : null;
    const programStep = listenShow || listenSequence ? memory.soundStep : memory.programPhase;
    const number = autoShow || sequence || 1;
    memory.programPhase = wrap(memory.programPhase + dt * (0.55 + number * .19), 1e6);
    let spotLevel = byte('spotDimmer', 255) / 255;
    let washLevel = byte('washDimmer', 255) / 255;
    if ((seq && (sequence || listenSequence)) || (roles.spotDimmer && (autoShow || listenShow))) {
      washRgb = cue(number, programStep, 1);
      spotRgb = cue(number, programStep, 0);
      spotRgb2 = null;
      if (listenSequence || autoShow || listenShow) {
        const slots = roles.goboWheel?.capabilities.filter(c => c.preset === 'GoboMacro') ?? [];
        if (slots.length) gobo = mask(slots[Math.floor(programStep) % slots.length]);
      }
      if (autoShow || listenShow) {
        const motion = (listenShow ? memory.soundStep : memory.time) * (0.45 + number * .09);
        memory.pan = rad(physical.panMax * .3) * Math.sin(motion);
        memory.tilt = rad(physical.tiltMax * .32) * Math.cos(motion * 1.33);
        spotLevel = washLevel = 1;
      }
    }
    if (resetting || wasHoming) {
      memory.pan = memory.tilt = memory.goboAngle = memory.prismAngle = 0;
      memory.colourPosition = memory.staticPosition = memory.goboPosition = 0;
      staticGobo = gobo = null;
    }
    const lights = banks.map((rgb, i) => {
      // Different LED dies add radiant energy. Full red + full white must
      // retain the brightness of green and blue contributed by the white die.
      let output = rgb;
      if (showColour) output = showColour;
      else if (autoShow || listenShow) output = cue(number, programStep, i);
      return lamp(output, master * gate, hz);
    });
    const haze = byte('haze') / 255;
    const fan = byte('fan') / 255;
    const injection = haze * (config.outputM3Min / 60 / config.roomM3) * mix(.22, 1, fan);
    const loss = 1 / config.decaySeconds;
    const equilibrium = injection / (injection + loss);
    memory.density = equilibrium + (memory.density - equilibrium) * Math.exp(-(injection + loss) * dt);
    const goboShakeAngle = rotating.shake ? .24 * Math.sin(TAU * memory.goboShake) : 0;
    memory.first = false;
    return {
      pan: memory.pan, tilt: memory.tilt, focus: byte('focus') / 255,
      prism: prismOn, prismAngle: memory.prismAngle, frost: byte('frost') / 255,
      haze, fan, density: memory.density, program, resetting,
      spot: lamp(spotRgb, master * spotLevel * spotPulse.gate, spotHz, spotRgb2),
      wash: lamp(washRgb, master * washLevel * washPulse.gate, washHz), emitters: lights,
      staticGobo, gobo, staticGoboAngle: fixed.shake ? .24 * Math.sin(TAU * memory.staticShake) : 0,
      goboAngle: memory.goboAngle + goboShakeAngle, goboShakeAngle,
      soundEnabled: listen, sensitivity, microphoneEnvelope, flashDuration: duration, resetState: memory.reset.mode,
    };
  }
  return { step };
}
