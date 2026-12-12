// Ten example laser scenes. Each scene is a pure function of time in seconds and
// returns one laser frame: five numbers per point, x and y in -1..1, r, g and b in 0..1.

const PPS = 20000;
const TAU = Math.PI * 2;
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

function lit(points, x, y, [r, g, b]) {
  points.push(clamp(x, -1, 1), clamp(y, -1, 1), clamp(r, 0, 1), clamp(g, 0, 1), clamp(b, 0, 1));
}

// A blanked move: two dark points let the mirrors arrive before the beam comes on.
function jump(points, x, y) {
  lit(points, x, y, [0, 0, 0]);
  lit(points, x, y, [0, 0, 0]);
}

function beam(points, x, y, color, dwell = 8) {
  jump(points, x, y);
  for (let i = 0; i < dwell; i++) lit(points, x, y, color);
}

function path(points, count, at, color) {
  const [x0, y0] = at(0);
  jump(points, x0, y0);
  for (let i = 0; i <= count; i++) {
    const f = i / count;
    const [x, y] = at(f);
    lit(points, x, y, color(f));
  }
}

function polygon(points, corners, color, steps) {
  path(
    points,
    corners.length * steps,
    (f) => {
      const edge = f * corners.length;
      const e = Math.min(corners.length - 1, Math.floor(edge));
      const [ax, ay] = corners[e];
      const [bx, by] = corners[(e + 1) % corners.length];
      const u = edge - e;
      return [ax + (bx - ax) * u, ay + (by - ay) * u];
    },
    () => color,
  );
}

const scenes = {
  tunnel(t) {
    const points = [];
    const radius = 0.44 + 0.24 * Math.sin(t * 1.1);
    const cx = 0.08 * Math.sin(t * 0.7);
    const cy = 0.06 * Math.cos(t * 1.3);
    path(points, 96, (f) => [cx + Math.cos(f * TAU) * radius, cy + Math.sin(f * TAU) * radius], (f) => hue(f + t * 0.3));
    return points;
  },
  fan(t) {
    const points = [];
    const tilt = 0.26 * Math.sin(t * 1.2);
    const lift = 0.18 * Math.sin(t * 2.1);
    for (let i = 0; i < 9; i++) {
      const u = (i / 8) * 2 - 1;
      beam(points, u * 0.85, lift + u * tilt, i % 2 === 0 ? [0, 0.9, 1] : [1, 0.1, 0.85]);
    }
    return points;
  },
  wave(t) {
    const points = [];
    path(
      points,
      120,
      (f) => {
        const x = f * 1.84 - 0.92;
        return [x, 0.3 * Math.sin(x * Math.PI * 2.5 - t * 3) + 0.14 * Math.sin(x * Math.PI * 5 + t * 1.5)];
      },
      (f) => hue(0.32 + f * 0.42 + t * 0.1),
    );
    return points;
  },
  logo(t) {
    const points = [];
    const rot = t * 0.9;
    const hex = Array.from({ length: 6 }, (_, i) => [Math.cos(rot + (i / 6) * TAU) * 0.68, Math.sin(rot + (i / 6) * TAU) * 0.68]);
    polygon(points, hex, [0.1, 0.95, 1], 8);
    const star = Array.from({ length: 8 }, (_, i) => {
      const a = -rot * 1.5 + (i / 8) * TAU;
      const r = i % 2 === 0 ? 0.5 : 0.18;
      return [Math.cos(a) * r, Math.sin(a) * r];
    });
    polygon(points, star, [1, 0.15, 0.75], 6);
    return points;
  },
  sheet(t) {
    const points = [];
    const y = 0.55 * Math.sin(t * 0.8);
    const color = hue(0.55 + 0.08 * Math.sin(t * 0.5));
    // Back and forth along one line: in haze this is a flat sheet of light.
    path(points, 160, (f) => [Math.cos(f * TAU) * 0.95, y + 0.02 * Math.sin(f * TAU * 3)], () => color);
    return points;
  },
  spiral(t) {
    const points = [];
    const turns = 3;
    path(
      points,
      180,
      (f) => {
        const a = f * turns * TAU + t * 1.6;
        const r = 0.08 + 0.72 * f;
        return [Math.cos(a) * r, Math.sin(a) * r];
      },
      (f) => [0.2 + 0.8 * f, 1, 0.1 * (1 - f)],
    );
    return points;
  },
  lissajous(t) {
    const points = [];
    const phase = t * 0.9;
    path(
      points,
      220,
      (f) => [0.75 * Math.sin(3 * f * TAU + phase), 0.6 * Math.sin(2 * f * TAU)],
      (f) => (Math.floor(f * 12) % 2 === 0 ? [1, 0.05, 0.05] : [1, 0.85, 0.75]),
    );
    return points;
  },
  grid(t) {
    const points = [];
    const rows = [[1, 0.1, 0.1], [0.1, 1, 0.2], [0.15, 0.3, 1]];
    for (let row = 0; row < 3; row++) {
      for (let col = 0; col < 5; col++) {
        const x = ((row % 2 === 0 ? col : 4 - col) / 4) * 1.4 - 0.7;
        const y = 0.45 - row * 0.45;
        const wave = 0.5 + 0.5 * Math.sin(t * 4 - (col + row * 5) * 0.7);
        if (wave < 0.25) continue;
        beam(points, x, y, rows[row].map((c) => c * wave), 6);
      }
    }
    return points;
  },
  starburst(t) {
    const points = [];
    const rays = 12;
    for (let i = 0; i < rays; i++) {
      const a = (i / rays) * TAU + t * 0.6;
      const reach = i % 2 === 0 ? 0.85 : 0.5 + 0.2 * Math.sin(t * 3 + i);
      const color = i % 2 === 0 ? [1, 1, 1] : [1, 0.55, 0.05];
      path(points, 10, (f) => [Math.cos(a) * reach * (0.12 + 0.88 * f), Math.sin(a) * reach * (0.12 + 0.88 * f)], () => color);
    }
    return points;
  },
  chase(t) {
    const points = [];
    const spots = 7;
    const head = (Math.sin(t * 2.2) * 0.5 + 0.5) * (spots - 1);
    for (let i = 0; i < spots; i++) {
      const level = clamp(1 - Math.abs(i - head) / 1.6, 0, 1);
      if (level === 0) continue;
      beam(points, (i / (spots - 1)) * 1.6 - 0.8, -0.1, [level, 0.04 * level, 0.02 * level]);
    }
    return points;
  },
};

export const LASER_SCENES = Object.freeze(Object.keys(scenes));

export function laserScene(name, seconds) {
  const draw = scenes[name];
  if (!draw) throw new Error(`Unknown laser scene "${name}". Scenes: ${LASER_SCENES.join(', ')}`);
  return { source: 'idn', fixture: 'laser', pps: PPS, points: draw(seconds) };
}

// All scenes in turn, SCENE_SECONDS each.
export function laserShow(seconds) {
  const index = Math.floor(seconds / SCENE_SECONDS) % LASER_SCENES.length;
  return laserScene(LASER_SCENES[(index + LASER_SCENES.length) % LASER_SCENES.length], seconds);
}
