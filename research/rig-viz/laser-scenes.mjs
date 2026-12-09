// Laser show frames: five numbers per point, then x/y, followed by RGB.

const PPS = 20000;
const TAU = Math.PI * 2;
const BLANK = [0, 0, 0];
export const SCENE_SECONDS = 6;

function clamp(value, min, max) {
  return value < min ? min : value > max ? max : value;
}

function hue(h) {
  const k = (((h % 1) + 1) % 1) * 6;
  const x = 1 - Math.abs((k % 2) - 1);
  if (k < 1) return [1, x, 0];
  if (k < 2) return [x, 1, 0];
  if (k < 3) return [0, 1, x];
  if (k < 4) return [0, x, 1];
  if (k < 5) return [x, 0, 1];
  return [1, 0, x];
}

function cycleColor(palette, f) {
  const wrapped = ((f % 1) + 1) % 1;
  const scaled = wrapped * palette.length;
  const index = Math.floor(scaled) % palette.length;
  const next = (index + 1) % palette.length;
  const mix = scaled - Math.floor(scaled);
  const a = palette[index];
  const b = palette[next];
  return [a[0] + (b[0] - a[0]) * mix, a[1] + (b[1] - a[1]) * mix, a[2] + (b[2] - a[2]) * mix];
}

function lit(points, x, y, [r, g, b]) {
  points.push(clamp(x, -1, 1), clamp(y, -1, 1), clamp(r, 0, 1), clamp(g, 0, 1), clamp(b, 0, 1));
}

function ink(points, pen, x, y, color) {
  lit(points, x, y, color);
  pen.x = x;
  pen.y = y;
}

function repeatInk(points, pen, x, y, color, count) {
  for (let i = 0; i < count; i++) ink(points, pen, x, y, color);
}

// A real jump leaves the old shaft blanked, travels blank, then settles at the new start.
function move(points, pen, x, y) {
  if (pen.x === null) {
    repeatInk(points, pen, x, y, BLANK, 3);
    return;
  }

  const fromX = pen.x;
  const fromY = pen.y;
  const dx = x - fromX;
  const dy = y - fromY;
  const distance = Math.hypot(dx, dy);
  const travelPoints = Math.min(12, Math.max(2, Math.ceil(distance * 10)));
  repeatInk(points, pen, fromX, fromY, BLANK, 2);
  for (let i = 1; i <= travelPoints; i++) {
    const f = i / travelPoints;
    ink(points, pen, fromX + dx * f, fromY + dy * f, BLANK);
  }
  repeatInk(points, pen, x, y, BLANK, 3);
}

function beam(points, pen, x, y, color, dwell = 10) {
  move(points, pen, x, y);
  repeatInk(points, pen, x, y, color, dwell);
}

function curve(points, pen, count, at, color, startDwell = 2, endDwell = 2) {
  const [x0, y0] = at(0);
  move(points, pen, x0, y0);
  repeatInk(points, pen, x0, y0, color(0), startDwell);
  for (let i = 1; i <= count; i++) {
    const f = i / count;
    const [x, y] = at(f);
    ink(points, pen, x, y, color(f));
  }
  const [x1, y1] = at(1);
  repeatInk(points, pen, x1, y1, color(1), endDwell);
}

function line(points, pen, from, to, color, steps = 8, startDwell = 2, endDwell = 3) {
  const [ax, ay] = from;
  const [bx, by] = to;
  move(points, pen, ax, ay);
  repeatInk(points, pen, ax, ay, color, startDwell);
  for (let i = 1; i <= steps; i++) {
    const f = i / steps;
    ink(points, pen, ax + (bx - ax) * f, ay + (by - ay) * f, color);
  }
  repeatInk(points, pen, bx, by, color, endDwell - 1);
}

function polygon(points, pen, corners, color, steps = 8, cornerDwell = 2) {
  const [x0, y0] = corners[0];
  move(points, pen, x0, y0);
  repeatInk(points, pen, x0, y0, color, cornerDwell + 1);
  for (let edge = 0; edge < corners.length; edge++) {
    const [ax, ay] = corners[edge];
    const [bx, by] = corners[(edge + 1) % corners.length];
    for (let step = 1; step <= steps; step++) {
      const f = step / steps;
      ink(points, pen, ax + (bx - ax) * f, ay + (by - ay) * f, color);
    }
    repeatInk(points, pen, bx, by, color, cornerDwell);
  }
}

function plotter() {
  return { x: null, y: null };
}

function tunnel(t) {
  const points = [];
  const pen = plotter();
  const radius = 0.64 + 0.16 * Math.sin(t * 0.9);
  const centerX = 0.04 * Math.sin(t * 0.7);
  const centerY = 0.326 + 0.008 * Math.sin(t * 0.85);
  const roll = 0.010 * Math.sin(t * 1.1);
  const palette = [[0, 1, 1], [0.1, 0.45, 1], [1, 0, 0.92], [0.65, 0.08, 1], [0, 1, 1]];

  // Bold hollow volumetric cone with crisp chromatic dwell ribs so the tunnel reads in 3D.
  const segments = 10;
  const stepsPerSeg = 6;
  const phase = t * 0.45;
  const atRing = (f) => {
    const a = f * TAU + phase;
    return [
      centerX + Math.cos(a) * radius,
      centerY + Math.sin(a) * 0.046 + Math.cos(a) * roll,
    ];
  };
  const [x0, y0] = atRing(0);
  move(points, pen, x0, y0);
  repeatInk(points, pen, x0, y0, cycleColor(palette, t * 0.12), 6);
  for (let seg = 0; seg < segments; seg++) {
    for (let s = 1; s <= stepsPerSeg; s++) {
      const f = (seg * stepsPerSeg + s) / (segments * stepsPerSeg);
      const [px, py] = atRing(f);
      const col = cycleColor(palette, f + t * 0.12);
      ink(points, pen, px, py, col);
      if (s === stepsPerSeg) repeatInk(points, pen, px, py, col, 5);
    }
  }
  return points;
}

function fan(t) {
  const points = [];
  const pen = plotter();
  const spread = 0.86 + 0.03 * Math.sin(t * 0.8);
  const drift = 0.012 * Math.sin(t * 0.6);
  const rock = 0.028 * Math.sin(t * 1.15);
  for (let i = 0; i < 9; i++) {
    const u = (i / 8) * 2 - 1;
    const x = drift + u * spread;
    const y = 0.315 + 0.010 * Math.sin(t * 1.5) + rock * u + 0.008 * (1 - u * u) * Math.cos(t * 0.7);
    beam(points, pen, x, y, i % 2 === 0 ? [0, 1, 1] : [1, 0, 0.82], 18);
  }
  return points;
}

function wave(t) {
  const points = [];
  const pen = plotter();
  curve(
    points,
    pen,
    160,
    (f) => {
      const x = -0.9 + f * 1.8;
      const y =
        0.335 +
        0.044 * Math.sin(x * 8.5 - t * 2.8) +
        0.014 * Math.sin(x * 16 + t * 1.6) +
        0.005 * Math.cos(t * 0.7);
      return [x, y];
    },
    (f) => hue(0.33 + 0.22 * Math.sin(TAU * (f + t * 0.08))),
    5,
    5,
  );
  return points;
}

function logo(t) {
  const points = [];
  const pen = plotter();
  const pulse = 0.96 + 0.04 * Math.sin(t * 1.4);
  const cy = 0.340;
  const outer = [
    [-0.78 * pulse, cy],
    [-0.45 * pulse, cy + 0.056 * pulse],
    [0.45 * pulse, cy + 0.056 * pulse],
    [0.78 * pulse, cy],
    [0.45 * pulse, cy - 0.056 * pulse],
    [-0.45 * pulse, cy - 0.056 * pulse],
  ];
  polygon(points, pen, outer, [0, 0.95, 1], 10, 5);

  const inner = [];
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i / 10) * TAU + 0.2 * Math.sin(t * 0.7);
    const radius = i % 2 === 0 ? 1 : 0.42;
    inner.push([Math.cos(a) * 0.44 * pulse * radius, cy + Math.sin(a) * 0.048 * radius]);
  }
  polygon(points, pen, inner, [1, 0.02, 0.78], 7, 4);
  return points;
}

function sheet(t) {
  const points = [];
  const pen = plotter();
  const base = 0.322 + 0.018 * Math.sin(t * 0.7);
  const roll = 0.020 * Math.sin(t * 0.85);
  const mix = 0.5 + 0.5 * Math.sin(t * 0.55);
  const color = [0, 1, 0.84 + (0.36 - 0.84) * mix];
  const at = (x) => {
    const u = x / 0.92;
    const y =
      base +
      roll * u +
      0.006 * Math.sin(u * TAU + t * 1.1) +
      0.003 * Math.sin(u * TAU * 2 - t * 0.7);
    return [x, y];
  };

  // Single wide liquid-sky sweep with crisp turnaround edge shafts and no double-stack washout.
  const [x0, y0] = at(-0.92);
  move(points, pen, x0, y0);
  repeatInk(points, pen, x0, y0, color, 8);
  for (let i = 1; i <= 140; i++) {
    const x = -0.92 + (i / 140) * 1.84;
    const [px, py] = at(x);
    ink(points, pen, px, py, color);
  }
  const [xr, yr] = at(0.92);
  repeatInk(points, pen, xr, yr, color, 8);
  return points;
}

function spiral(t) {
  const points = [];
  const pen = plotter();
  // Clean 1.75-turn single vortex ribbon so coils stay translucent and vivid without stacking white.
  curve(
    points,
    pen,
    130,
    (f) => {
      const radius = 0.14 + 0.70 * f;
      const a = f * TAU * 1.75 + t * 1.35;
      return [
        Math.cos(a) * radius,
        0.336 + 0.005 * Math.sin(t * 0.75) + Math.sin(a) * 0.056 * (radius / 0.84),
      ];
    },
    (f) => hue(0.32 + f * 0.30),
    4,
    6,
  );
  return points;
}

function lissajous(t) {
  const points = [];
  const pen = plotter();
  const phase = 0.25 * Math.sin(t * 0.9);
  // Crimson and electric violet bands never sum to white where harmonic folds cross.
  curve(
    points,
    pen,
    160,
    (f) => [
      0.84 * Math.sin(2 * TAU * f + t * 0.65),
      0.336 + 0.058 * Math.sin(3 * TAU * f + phase) + 0.004 * Math.cos(t * 0.4),
    ],
    (f) => (Math.floor(f * 10 + t * 0.8) % 2 === 0 ? [1, 0.02, 0.12] : [0.55, 0.05, 1]),
    4,
    4,
  );
  return points;
}

function grid(t) {
  const points = [];
  const pen = plotter();
  for (let diagonal = 0; diagonal <= 6; diagonal++) {
    for (let row = 0; row < 2; row++) {
      const col = diagonal - row;
      if (col < 0 || col >= 6) continue;
      const wave = 0.5 + 0.5 * Math.sin(t * 3.8 - (col + row * 0.7));
      if (wave < 0.36) continue;
      const intensity = 0.65 + 0.35 * ((wave - 0.36) / 0.64);
      const x = (col / 5) * 1.72 - 0.86;
      const y = row === 0 ? 0.382 : 0.292;
      const color =
        row === 0
          ? col % 2 === 0
            ? [0.05 * intensity, 0.45 * intensity, intensity]
            : [0, intensity, intensity]
          : col % 2 === 0
            ? [0, intensity, 0.35 * intensity]
            : [intensity, 0.68 * intensity, 0];
      beam(points, pen, x, y, color, 12);
    }
  }
  return points;
}

function starburst(t) {
  const points = [];
  const pen = plotter();
  const centerY = 0.336 + 0.004 * Math.sin(t * 0.7);
  // 10 crisp radial burst beams alternating long gold outer beams and cyan inner shafts.
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * TAU + t * 0.55;
    const longRay = i % 2 === 0;
    const reach = longRay ? 0.88 : 0.58 + 0.08 * Math.sin(t * 1.2 + i);
    const vertical = longRay ? 0.056 : 0.042;
    const inner = [Math.cos(a) * 0.20, centerY + Math.sin(a) * 0.016];
    const outer = [Math.cos(a) * reach, centerY + Math.sin(a) * vertical];
    line(points, pen, inner, outer, longRay ? [1, 0.58, 0.0] : [0, 0.85, 1], 5, 3, 8);
  }
  return points;
}

function chase(t) {
  const points = [];
  const pen = plotter();
  const spots = 9;
  const cycle = ((t * 1.35) % 2 + 2) % 2;
  const head = (cycle <= 1 ? cycle : 2 - cycle) * (spots - 1);
  for (let i = 0; i < spots; i++) {
    const u = (i / (spots - 1)) * 2 - 1;
    const level = Math.exp(-Math.abs(i - head) * 1.05);
    if (level < 0.22) continue;
    const x = u * 0.86;
    const y = 0.328 + 0.018 * Math.sin(t * 0.85) + 0.014 * (1 - u * u) + 0.008 * u * Math.sin(t * 1.3);
    const leader = Math.abs(i - head) < 0.55;
    const intensity = 0.65 + level * 0.35;
    beam(
      points,
      pen,
      x,
      y,
      leader
        ? [intensity, 0.02 * intensity, 0.05 * intensity]
        : [intensity, 0.38 * intensity, 0.02 * intensity],
      16,
    );
  }
  return points;
}

const scenes = {
  tunnel,
  fan,
  wave,
  logo,
  sheet,
  spiral,
  lissajous,
  grid,
  starburst,
  chase,
};

export const LASER_SCENES = Object.freeze(Object.keys(scenes));

export function laserScene(name, seconds) {
  const draw = scenes[name];
  if (!draw) throw new Error(`Unknown laser scene "${name}". Scenes: ${LASER_SCENES.join(', ')}`);
  return { source: 'idn', fixture: 'laser', pps: PPS, points: draw(seconds) };
}

export function laserShow(seconds) {
  const index = Math.floor(seconds / SCENE_SECONDS) % LASER_SCENES.length;
  return laserScene(LASER_SCENES[(index + LASER_SCENES.length) % LASER_SCENES.length], seconds);
}
