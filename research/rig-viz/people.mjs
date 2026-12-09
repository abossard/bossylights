
import * as T from 'three';

const TAU = Math.PI * 2;
const V_A = new T.Vector3();
const V_B = new T.Vector3();

function hashSeed(value) {
  const s = String(value);
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h || 1;
}

function makeRng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const rngRange = (rng, lo, hi) => lo + rng() * (hi - lo);
const rngPick = (rng, list) => list[Math.floor(rng() * list.length)];
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

function smoothstep(e0, e1, x) {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
}

// Linear RGB albedos strictly in [0.03, 0.06] for matte dark clothing.
const TOP_PALETTE = [
  [0.032, 0.032, 0.035],
  [0.041, 0.042, 0.045],
  [0.05, 0.052, 0.056],
  [0.03, 0.034, 0.048],
  [0.034, 0.04, 0.032],
  [0.047, 0.03, 0.034],
  [0.054, 0.054, 0.057],
  [0.036, 0.037, 0.042],
];

const PANT_PALETTE = [
  [0.03, 0.031, 0.033],
  [0.031, 0.036, 0.047],
  [0.04, 0.041, 0.044],
  [0.035, 0.035, 0.038],
  [0.046, 0.047, 0.052],
];

const HAIR_PALETTE = [
  [0.026, 0.024, 0.022],
  [0.038, 0.03, 0.024],
  [0.052, 0.04, 0.028],
  [0.066, 0.054, 0.036],
];

const SKIN_PALETTE = [
  [0.06, 0.042, 0.033],
  [0.09, 0.064, 0.05],
  [0.12, 0.086, 0.068],
  [0.145, 0.108, 0.086],
];

const SHOE_COLOR = [0.031, 0.031, 0.033];

const OUTERWEAR_TYPES = ['hoodie-down', 'hoodie-up', 'bomber', 'coat', 'tee'];
const HAIR_TYPES = ['short', 'curly', 'long', 'ponytail', 'bun', 'cap', 'beanie'];
const BASE_POSES = ['pockets', 'relaxed', 'crossed', 'one-pocket'];

// Seeded 12-person layout: small groups across z in [-1, 4], clear of the audience camera at (1.12, 1.36, 2.3).
const DEFAULT_CROWD = [
  { x: -1.35, z: -0.78, height: 1.82, yaw: -0.14, outerwear: 'bomber', hair: 'short', pose: 'pockets' },
  { x: -0.68, z: -0.52, height: 1.66, yaw: 0.22, outerwear: 'hoodie-down', hair: 'long', pose: 'one-pocket' },
  { x: 0.62, z: -0.78, height: 1.78, yaw: 0.08, outerwear: 'tee', hair: 'curly', pose: 'raised-arm', raisedSide: 1 },
  { x: 1.48, z: -0.45, height: 1.91, yaw: 0.28, outerwear: 'coat', hair: 'beanie', pose: 'crossed' },
  { x: -0.22, z: 0.38, height: 1.63, yaw: -0.05, outerwear: 'hoodie-down', hair: 'ponytail', pose: 'raised-phone', raisedSide: 1 },
  { x: -1.08, z: 0.62, height: 1.76, yaw: -0.18, outerwear: 'hoodie-up', hair: 'short', pose: 'pockets' },
  { x: 1.78, z: 0.55, height: 1.72, yaw: 0.32, outerwear: 'bomber', hair: 'cap', pose: 'relaxed' },
  { x: -1.9, z: 0.95, height: 1.58, yaw: -0.26, outerwear: 'coat', hair: 'long', pose: 'crossed' },
  { x: -0.55, z: 3.3, height: 1.86, yaw: -0.24, outerwear: 'hoodie-down', hair: 'cap', pose: 'one-pocket', capBackwards: true },
  { x: 0.3, z: 3.9, height: 1.69, yaw: 0.25, outerwear: 'tee', hair: 'bun', pose: 'pockets' },
  { x: 1.25, z: 3.45, height: 1.8, yaw: 0.16, outerwear: 'bomber', hair: 'short', pose: 'relaxed' },
  { x: -0.82, z: 3.68, height: 1.93, yaw: -0.08, outerwear: 'hoodie-up', hair: 'short', pose: 'pockets' },
];

function createBodyMaterial() {
  const mat = new T.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.92,
    metalness: 0,
    envMapIntensity: 0.25,
  });
  mat.customProgramCacheKey = () => 'crowd-rim-v1';
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 aSurface;\nvarying vec2 vSurface;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSurface = aSurface;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vSurface;')
      .replace(
        '#include <roughnessmap_fragment>',
        '#include <roughnessmap_fragment>\nroughnessFactor = clamp( vSurface.x, 0.08, 1.0 );',
      );
    const chunk = T.ShaderChunk.lights_physical_pars_fragment;
    const anchor = 'vec3 irradiance = dotNL * directLight.color;';
    if (chunk && chunk.includes(anchor)) {
      const nVar = chunk.includes('geometryNormal') ? 'geometryNormal' : 'geometry.normal';
      const vVar = chunk.includes('geometryViewDir') ? 'geometryViewDir' : 'geometry.viewDir';
      // Grazing rim responds to direct fixture beams only, respecting shadow maps and gobo attenuation.
      const rimBlock = `${anchor}
      {
        float rimNV = saturate( dot( ${nVar}, ${vVar} ) );
        float rimEdge = 1.0 - rimNV;
        float rimGrazing = rimEdge * rimEdge * rimEdge;
        float rimWrap = saturate( ( dot( ${nVar}, directLight.direction ) + 0.22 ) / 1.22 );
        float rimBack = 0.25 + 0.75 * saturate( dot( -${vVar}, directLight.direction ) * 0.5 + 0.5 );
        reflectedLight.directSpecular += directLight.color * ( vSurface.y * rimGrazing * rimWrap * rimBack );
      }`;
      const patched = chunk.replace(anchor, () => rimBlock);
      shader.fragmentShader = shader.fragmentShader.replace('#include <lights_physical_pars_fragment>', () => patched);
    }
  };
  return mat;
}

function createPhoneScreenMaterial() {
  return new T.MeshBasicMaterial({
    color: 0xffffff,
    vertexColors: true,
    toneMapped: true,
  });
}

function paintGeometry(geom, rgb, roughness, rimStrength, shadeFn = null) {
  const pos = geom.attributes.position;
  const norm = geom.attributes.normal;
  const count = pos.count;
  const colors = new Float32Array(count * 3);
  const surface = new Float32Array(count * 2);
  for (let i = 0; i < count; i++) {
    const shade = shadeFn
      ? shadeFn(pos.getX(i), pos.getY(i), pos.getZ(i), norm.getX(i), norm.getY(i), norm.getZ(i))
      : 1;
    colors[i * 3] = rgb[0] * shade;
    colors[i * 3 + 1] = rgb[1] * shade;
    colors[i * 3 + 2] = rgb[2] * shade;
    surface[i * 2] = roughness;
    surface[i * 2 + 1] = rimStrength;
  }
  geom.setAttribute('color', new T.BufferAttribute(colors, 3));
  geom.setAttribute('aSurface', new T.BufferAttribute(surface, 2));
  return geom;
}

function mergeGeometries(parts) {
  let vertTotal = 0;
  let idxTotal = 0;
  for (const g of parts) {
    vertTotal += g.attributes.position.count;
    idxTotal += g.index ? g.index.count : g.attributes.position.count;
  }
  const positions = new Float32Array(vertTotal * 3);
  const normals = new Float32Array(vertTotal * 3);
  const colors = new Float32Array(vertTotal * 3);
  const surface = new Float32Array(vertTotal * 2);
  const indices = vertTotal > 65535 ? new Uint32Array(idxTotal) : new Uint16Array(idxTotal);
  let vOff = 0;
  let iOff = 0;
  for (const g of parts) {
    const pos = g.attributes.position;
    const norm = g.attributes.normal;
    const col = g.attributes.color;
    const surf = g.attributes.aSurface;
    const count = pos.count;
    positions.set(pos.array, vOff * 3);
    normals.set(norm.array, vOff * 3);
    colors.set(col.array, vOff * 3);
    surface.set(surf.array, vOff * 2);
    if (g.index) {
      const idx = g.index.array;
      for (let i = 0; i < idx.length; i++) indices[iOff + i] = idx[i] + vOff;
      iOff += idx.length;
    } else {
      for (let i = 0; i < count; i++) indices[iOff + i] = vOff + i;
      iOff += count;
    }
    vOff += count;
    g.dispose();
  }
  const merged = new T.BufferGeometry();
  merged.setAttribute('position', new T.BufferAttribute(positions, 3));
  merged.setAttribute('normal', new T.BufferAttribute(normals, 3));
  merged.setAttribute('color', new T.BufferAttribute(colors, 3));
  merged.setAttribute('aSurface', new T.BufferAttribute(surface, 2));
  merged.setIndex(new T.BufferAttribute(indices, 1));
  merged.computeBoundingBox();
  merged.computeBoundingSphere();
  return merged;
}

// Smooth closed lathe with elliptical cross-section, spine shift and optional per-vertex sculpting.
function createAnatomicalLathe(rings, segments, sculptFn = null) {
  const m = rings.length;
  const points = rings.map((r, j) => new T.Vector2(j === 0 || j === m - 1 || (r.rx === 0 && r.rz === 0) ? 0 : 1, r.y));
  const geom = new T.LatheGeometry(points, segments);
  const pos = geom.attributes.position;
  const out = [0, 0, 0];
  for (let i = 0; i <= segments; i++) {
    const isSeam = i === segments;
    const phi = isSeam ? 0 : (i / segments) * TAU;
    const sinP = isSeam ? 0 : Math.sin(phi);
    const cosP = isSeam ? 1 : Math.cos(phi);
    for (let j = 0; j < m; j++) {
      const ring = rings[j];
      const idx = i * m + j;
      let x = sinP * ring.rx;
      let y = ring.y;
      let z = cosP * ring.rz;
      if (sculptFn && (ring.rx > 0 || ring.rz > 0)) {
        out[0] = x;
        out[1] = y;
        out[2] = z;
        sculptFn(out, phi, sinP, cosP, j, ring);
        x = out[0];
        y = out[1];
        z = out[2];
      }
      pos.setXYZ(idx, x + (ring.cx ?? 0), y, z + (ring.cz ?? 0));
    }
  }
  geom.computeVertexNormals();
  const norm = geom.attributes.normal;
  for (let j = 0; j < m; j++) {
    if (rings[j].rx === 0 && rings[j].rz === 0) {
      const ny = j === 0 ? -1 : 1;
      for (let i = 0; i <= segments; i++) norm.setXYZ(i * m + j, 0, ny, 0);
      continue;
    }
    const a = j;
    const b = segments * m + j;
    let nx = norm.getX(a) + norm.getX(b);
    let ny = norm.getY(a) + norm.getY(b);
    let nz = norm.getZ(a) + norm.getZ(b);
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len;
    ny /= len;
    nz /= len;
    norm.setXYZ(a, nx, ny, nz);
    norm.setXYZ(b, nx, ny, nz);
  }
  return geom;
}

// Parallel-transport tapered tube with hemispherical caps and outward normals.
function createTaperedTube(controlPoints, tubularSegs, radialSegs, radiusFn, { capStart = true, capEnd = true } = {}) {
  const curve = new T.CatmullRomCurve3(controlPoints, false, 'centripetal', 0.5);
  const P = [];
  const Tan = [];
  const N = [];
  const B = [];
  for (let k = 0; k <= tubularSegs; k++) {
    const t = k / tubularSegs;
    P.push(curve.getPoint(t));
    Tan.push(curve.getTangent(t).normalize());
  }
  const ref = Math.abs(Tan[0].z) < 0.9 ? new T.Vector3(0, 0, 1) : new T.Vector3(1, 0, 0);
  B.push(new T.Vector3().crossVectors(Tan[0], ref).normalize());
  N.push(new T.Vector3().crossVectors(B[0], Tan[0]).normalize());
  for (let k = 1; k <= tubularSegs; k++) {
    V_A.crossVectors(Tan[k - 1], Tan[k]);
    const nVec = N[k - 1].clone();
    if (V_A.lengthSq() > 1e-10) {
      V_A.normalize();
      const angle = Math.acos(clamp(Tan[k - 1].dot(Tan[k]), -1, 1));
      nVec.applyAxisAngle(V_A, angle);
    }
    nVec.addScaledVector(Tan[k], -nVec.dot(Tan[k])).normalize();
    N.push(nVec);
    B.push(new T.Vector3().crossVectors(Tan[k], nVec).normalize());
  }

  const evalRadius = (t) => {
    const r = radiusFn(t);
    return typeof r === 'number' ? { rx: r, rz: r } : r;
  };
  const rings = [];
  if (capStart) {
    const r0 = evalRadius(0);
    const capLen = (r0.rx + r0.rz) * 0.5;
    for (const alpha of [Math.PI * 0.5, Math.PI / 3, Math.PI / 6]) {
      const c = Math.cos(alpha);
      const s = Math.sin(alpha);
      rings.push({
        center: P[0].clone().addScaledVector(Tan[0], -capLen * s),
        n: N[0],
        b: B[0],
        rx: r0.rx * c,
        rz: r0.rz * c,
        pole: alpha === Math.PI * 0.5 ? Tan[0].clone().negate() : null,
      });
    }
  }
  for (let k = 0; k <= tubularSegs; k++) {
    const r = evalRadius(k / tubularSegs);
    rings.push({ center: P[k], n: N[k], b: B[k], rx: r.rx, rz: r.rz, pole: null });
  }
  if (capEnd) {
    const rE = evalRadius(1);
    const capLen = (rE.rx + rE.rz) * 0.5;
    for (const alpha of [Math.PI / 6, Math.PI / 3, Math.PI * 0.5]) {
      const c = Math.cos(alpha);
      const s = Math.sin(alpha);
      rings.push({
        center: P[tubularSegs].clone().addScaledVector(Tan[tubularSegs], capLen * s),
        n: N[tubularSegs],
        b: B[tubularSegs],
        rx: rE.rx * c,
        rz: rE.rz * c,
        pole: alpha === Math.PI * 0.5 ? Tan[tubularSegs].clone() : null,
      });
    }
  }

  const stride = radialSegs + 1;
  const ringCount = rings.length;
  const positions = new Float32Array(ringCount * stride * 3);
  for (let r = 0; r < ringCount; r++) {
    const ring = rings[r];
    for (let j = 0; j <= radialSegs; j++) {
      const isSeam = j === radialSegs;
      const theta = isSeam ? 0 : (j / radialSegs) * TAU;
      const c = isSeam ? 1 : Math.cos(theta);
      const s = isSeam ? 0 : Math.sin(theta);
      const off = (r * stride + j) * 3;
      positions[off] = ring.center.x + ring.n.x * (c * ring.rx) + ring.b.x * (s * ring.rz);
      positions[off + 1] = ring.center.y + ring.n.y * (c * ring.rx) + ring.b.y * (s * ring.rz);
      positions[off + 2] = ring.center.z + ring.n.z * (c * ring.rx) + ring.b.z * (s * ring.rz);
    }
  }

  const idxCount = (ringCount - 1) * radialSegs * 6;
  const indices = ringCount * stride > 65535 ? new Uint32Array(idxCount) : new Uint16Array(idxCount);
  let ptr = 0;
  for (let r = 0; r < ringCount - 1; r++) {
    for (let j = 0; j < radialSegs; j++) {
      const a = r * stride + j;
      const b = (r + 1) * stride + j;
      const c = (r + 1) * stride + j + 1;
      const d = r * stride + j + 1;
      indices[ptr++] = a;
      indices[ptr++] = d;
      indices[ptr++] = b;
      indices[ptr++] = d;
      indices[ptr++] = c;
      indices[ptr++] = b;
    }
  }

  const geom = new T.BufferGeometry();
  geom.setAttribute('position', new T.BufferAttribute(positions, 3));
  geom.setIndex(new T.BufferAttribute(indices, 1));
  geom.computeVertexNormals();
  const norm = geom.attributes.normal;
  for (let r = 0; r < ringCount; r++) {
    const pole = rings[r].pole;
    if (pole) {
      for (let j = 0; j <= radialSegs; j++) norm.setXYZ(r * stride + j, pole.x, pole.y, pole.z);
      continue;
    }
    const a = r * stride;
    const b = r * stride + radialSegs;
    let nx = norm.getX(a) + norm.getX(b);
    let ny = norm.getY(a) + norm.getY(b);
    let nz = norm.getZ(a) + norm.getZ(b);
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len;
    ny /= len;
    nz /= len;
    norm.setXYZ(a, nx, ny, nz);
    norm.setXYZ(b, nx, ny, nz);
  }
  return geom;
}

function createShoeGeometry(H, footX, footZ, toeOut, build) {
  const len = 0.146 * H;
  const w = 0.028 * H * (0.9 + 0.12 * build);
  const h = 0.026 * H;
  const geom = createTaperedTube(
    [
      new T.Vector3(0, h * 0.9, len * 0.24),
      new T.Vector3(0, h * 0.85, 0),
      new T.Vector3(0, h * 0.62, -len * 0.42),
      new T.Vector3(0, h * 0.42, -len * 0.68),
    ],
    6,
    8,
    (t) => ({
      rx: h * (0.95 - 0.35 * t),
      rz: w * (0.92 + 0.16 * Math.sin(t * Math.PI) - 0.12 * t),
    }),
  );
  const pos = geom.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    pos.setY(i, y < 0.004 ? 0 : y);
  }
  geom.rotateY(toeOut);
  geom.translate(footX, 0, footZ);
  geom.computeVertexNormals();
  return geom;
}

function createHandGeometry(H, build, wristPos, dir, upHint, color, skinRough, skinRim) {
  const handLen = 0.092 * H;
  const palmW = 0.024 * H * (0.9 + 0.12 * build);
  const palmT = 0.011 * H * (0.9 + 0.12 * build);
  const palm = createAnatomicalLathe(
    [
      { y: -0.008 * H, rx: 0, rz: 0 },
      { y: 0.0, rx: palmW * 0.78, rz: palmT * 0.95 },
      { y: handLen * 0.38, rx: palmW * 1.05, rz: palmT },
      { y: handLen * 0.72, rx: palmW * 0.88, rz: palmT * 0.8 },
      { y: handLen * 0.94, rx: palmW * 0.48, rz: palmT * 0.55 },
      { y: handLen, rx: 0, rz: 0 },
    ],
    10,
  );
  const q = new T.Quaternion();
  const yAxis = dir.clone().normalize();
  const zAxis = new T.Vector3().crossVectors(upHint, yAxis);
  if (zAxis.lengthSq() < 1e-6) zAxis.set(0, 0, 1);
  zAxis.normalize();
  const xAxis = new T.Vector3().crossVectors(yAxis, zAxis).normalize();
  const basis = new T.Matrix4().makeBasis(xAxis, yAxis, zAxis);
  q.setFromRotationMatrix(basis);
  palm.applyQuaternion(q);
  palm.translate(wristPos.x, wristPos.y, wristPos.z);
  return paintGeometry(palm, color, skinRough, skinRim);
}

function createCapVisor(H, browY, headRx, headRz, backwards) {
  const geom = new T.BoxGeometry(1, 1, 1, 10, 1, 6);
  const pos = geom.attributes.position;
  const brimLen = 0.074 * H;
  for (let i = 0; i < pos.count; i++) {
    const u = pos.getX(i);
    const v = pos.getY(i);
    const w = pos.getZ(i);
    const s = 0.5 - w;
    const angle = u * 1.92;
    const ext = brimLen * s * Math.pow(Math.max(0, Math.cos(u * Math.PI * 0.9)), 0.55);
    const x = Math.sin(angle) * (headRx * 1.03 + ext * 0.42);
    const z = -Math.cos(angle) * (headRz * 0.96 + ext);
    const y = browY - ext * 0.16 - u * u * 0.024 * H * s + v * 0.0042 * H;
    pos.setXYZ(i, x, y, z);
  }
  if (backwards) geom.rotateY(Math.PI);
  geom.computeVertexNormals();
  return geom;
}

function createPhoneScreenGeometry() {
  const geom = new T.PlaneGeometry(0.066, 0.138, 1, 6);
  const pos = geom.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const ny = pos.getY(i) / 0.138 + 0.5;
    let r = 0.55;
    let g = 0.64;
    let b = 0.82;
    if (ny < 0.17) {
      r = 0.28;
      g = 0.3;
      b = 0.36;
    } else if (ny < 0.52) {
      r = 0.85;
      g = 0.98;
      b = 1.25;
    } else if (ny < 0.88) {
      r = 1.65;
      g = 1.88;
      b = 2.3;
    }
    colors[i * 3] = r;
    colors[i * 3 + 1] = g;
    colors[i * 3 + 2] = b;
  }
  geom.setAttribute('color', new T.BufferAttribute(colors, 3));
  return geom;
}

function buildPerson(spec, rng, bodyMat, screenMat) {
  const H = clamp(spec.height, 1.55, 1.95);
  const build = spec.build;
  const hipY = 0.525 * H;
  const shoulderY = 0.8 * H;
  const neckBaseY = 0.848 * H;
  const outerwear = spec.outerwear;
  const hair = spec.hair;
  const pose = spec.pose;
  const raisedSide = spec.raisedSide ?? 1;

  const isBulky = outerwear === 'bomber' || outerwear === 'coat';
  const isHoodie = outerwear === 'hoodie-down' || outerwear === 'hoodie-up';
  const clothBulk = isBulky ? 1.12 : isHoodie ? 1.07 : 0.98;
  const halfSh = 0.132 * H * build * clothBulk;
  const halfDepth = 0.072 * H * build * clothBulk;
  const halfWaist = halfSh * (outerwear === 'tee' ? 0.75 : outerwear === 'coat' ? 0.88 : 0.84);
  const halfHip = halfSh * (0.82 + 0.04 * (build - 1));

  const topColor = spec.topColor;
  const pantColor = spec.pantColor;
  const hairColor = spec.hairColor;
  const skinColor = spec.skinColor;
  const hatColor = spec.hatColor;

  const topRough = outerwear === 'bomber' ? 0.72 : outerwear === 'coat' ? 0.89 : 0.94;
  const topRim = outerwear === 'bomber' ? 0.03 : 0.022;
  const pantRough = 0.93;
  const pantRim = 0.019;
  const hairRough = 0.68;
  const hairRim = 0.036;
  const skinRough = 0.66;
  const skinRim = 0.018;

  const weightSide = rng() < 0.5 ? -1 : 1;
  const stanceX = rngRange(rng, 0.072, 0.094) * H;
  const footStagger = rngRange(rng, 0.022, 0.056) * H;
  const hipShiftX = weightSide * 0.011 * H;
  const pantFit = rngRange(rng, 0.92, 1.16);
  const foldPhase = rngRange(rng, 0, TAU);

  // 1. Lower body: shoes, legs, pelvis.
  const lowerParts = [];
  for (const side of [-1, 1]) {
    const isWeighted = side === weightSide;
    const footX = side * stanceX;
    const footZ = isWeighted ? footStagger * 0.55 : -footStagger;
    const toeOut = -side * rngRange(rng, 0.1, 0.28);
    lowerParts.push(
      paintGeometry(createShoeGeometry(H, footX, footZ, toeOut, build), SHOE_COLOR, 0.78, 0.014),
    );
    const hipX = hipShiftX + side * halfHip * 0.47;
    const kneeX = hipX * 0.45 + footX * 0.55 + side * (isWeighted ? 0 : 0.008 * H);
    const kneeZ = (isWeighted ? -0.004 : -0.022) * H + footZ * 0.45;
    const legGeom = createTaperedTube(
      [
        new T.Vector3(hipX, hipY + 0.02 * H, 0.008 * H),
        new T.Vector3(hipX * 0.7 + kneeX * 0.3, 0.39 * H, kneeZ * 0.4 + 0.006 * H),
        new T.Vector3(kneeX, 0.275 * H, kneeZ),
        new T.Vector3(kneeX * 0.35 + footX * 0.65, 0.155 * H, footZ * 0.75 + 0.01 * H),
        new T.Vector3(footX, 0.038 * H, footZ),
      ],
      12,
      10,
      (t) => {
        const base = (0.047 - 0.016 * t + 0.0045 * Math.sin(t * Math.PI * 1.4)) * H * build * pantFit;
        const cuff = t > 0.86 ? 1 + 0.08 * Math.sin((t - 0.86) * 22) : 1;
        return { rx: base * 1.04 * cuff, rz: base * 0.95 * cuff };
      },
    );
    lowerParts.push(
      paintGeometry(legGeom, pantColor, pantRough, pantRim, (x, y) => 0.84 + 0.18 * smoothstep(0.05 * H, hipY, y)),
    );
  }

  const pelvis = createAnatomicalLathe(
    [
      { y: 0.44 * H, rx: 0, rz: 0, cx: hipShiftX },
      { y: 0.458 * H, rx: halfHip * 0.76, rz: halfDepth * 0.76, cx: hipShiftX, cz: 0.008 * H },
      { y: 0.495 * H, rx: halfHip * 0.98, rz: halfDepth * 0.94, cx: hipShiftX, cz: 0.015 * H },
      { y: hipY + 0.018 * H, rx: halfHip * 0.94, rz: halfDepth * 0.88, cx: hipShiftX, cz: 0.005 * H },
      { y: hipY + 0.042 * H, rx: halfWaist * 0.86, rz: halfDepth * 0.8, cx: hipShiftX, cz: 0 },
      { y: hipY + 0.05 * H, rx: 0, rz: 0, cx: hipShiftX },
    ],
    14,
    (out, phi, sinP, cosP) => {
      if (cosP > 0) out[2] *= 1 + 0.12 * cosP;
    },
  );
  lowerParts.push(
    paintGeometry(pelvis, pantColor, pantRough, pantRim, (x, y) => 0.82 + 0.16 * smoothstep(0.44 * H, hipY, y)),
  );
  const lowerGeom = mergeGeometries(lowerParts);

  // 2. Torso, jacket/hoodie details, and resting arms (local y = 0 at hipY).
  const torsoParts = [];
  const toTorsoY = (frac) => (frac - 0.525) * H;
  const hemFrac = outerwear === 'coat' ? 0.395 : outerwear === 'bomber' ? 0.525 : outerwear === 'tee' ? 0.505 : 0.498;
  const collarTopFrac = outerwear === 'bomber' || outerwear === 'coat' ? 0.872 : 0.854;
  const isPuffer = outerwear === 'bomber' && rng() < 0.45;

  const torsoRings = [
    { y: toTorsoY(hemFrac - 0.006), rx: 0, rz: 0 },
    {
      y: toTorsoY(hemFrac),
      rx: halfHip * (outerwear === 'coat' ? 1.12 : outerwear === 'bomber' ? 0.92 : 0.98),
      rz: halfDepth * (outerwear === 'coat' ? 1.08 : 0.94),
      cz: 0.006 * H,
    },
    {
      y: toTorsoY(hemFrac + 0.032),
      rx: halfHip * (outerwear === 'coat' ? 1.08 : 1.03),
      rz: halfDepth * (isHoodie || outerwear === 'bomber' ? 1.06 : 0.98),
      cz: 0.003 * H,
    },
    { y: toTorsoY(0.605), rx: halfWaist, rz: halfDepth * 0.95, cz: -0.007 * H },
    { y: toTorsoY(0.675), rx: halfWaist * 0.45 + halfSh * 0.55, rz: halfDepth * 1.02, cz: -0.002 * H },
    { y: toTorsoY(0.74), rx: halfSh * 0.96, rz: halfDepth * 1.08, cz: 0.004 * H },
    { y: toTorsoY(0.788), rx: halfSh, rz: halfDepth * 1.02, cz: 0.011 * H },
    { y: toTorsoY(0.818), rx: halfSh * 0.74, rz: halfDepth * 0.82, cz: 0.009 * H },
    { y: toTorsoY(0.838), rx: 0.068 * H * build, rz: 0.056 * H * build, cz: 0.004 * H },
    { y: toTorsoY(0.85), rx: 0.045 * H, rz: 0.046 * H, cz: 0 },
    { y: toTorsoY(collarTopFrac), rx: 0.043 * H, rz: 0.044 * H, cz: -0.002 * H },
    { y: toTorsoY(collarTopFrac + 0.003), rx: 0, rz: 0 },
  ];

  const torsoLathe = createAnatomicalLathe(torsoRings, 18, (out, phi, sinP, cosP, j) => {
    const sq = j >= 3 && j <= 7 ? 0.075 : 0.04;
    const s2 = Math.sin(2 * phi);
    const boxFactor = 1 + sq * s2 * s2;
    const fold = j >= 1 && j <= 4 ? 1 + 0.026 * Math.sin(phi * 5 + foldPhase + j * 0.8) : 1;
    const baffle = isPuffer && j >= 2 && j <= 7 ? 1 + 0.045 * Math.sin(j * Math.PI * 0.95) : 1;
    out[0] *= boxFactor * fold * baffle;
    out[2] *= boxFactor * fold * baffle;
    if (isHoodie && j >= 2 && j <= 3 && cosP < -0.3) out[2] -= 0.012 * H * (-cosP - 0.3);
    if (j >= 5 && j <= 6 && cosP > 0.25) out[2] += 0.008 * H * cosP;
  });
  torsoParts.push(
    paintGeometry(torsoLathe, topColor, topRough, topRim, (x, y) => {
      const t = smoothstep(toTorsoY(hemFrac), toTorsoY(0.82), y);
      return 0.88 + 0.16 * t;
    }),
  );

  // Draped hood across the upper back for hoodies worn down.
  if (outerwear === 'hoodie-down') {
    const hoodY = toTorsoY(0.838);
    const hoodTube = createTaperedTube(
      [
        new T.Vector3(-0.048 * H, hoodY - 0.012 * H, -0.036 * H),
        new T.Vector3(-0.072 * H, hoodY - 0.018 * H, 0.025 * H),
        new T.Vector3(0, hoodY - 0.056 * H, halfDepth * 1.12),
        new T.Vector3(0.072 * H, hoodY - 0.018 * H, 0.025 * H),
        new T.Vector3(0.048 * H, hoodY - 0.012 * H, -0.036 * H),
      ],
      14,
      10,
      (t) => {
        const mid = Math.sin(t * Math.PI);
        return { rx: (0.018 + 0.024 * mid) * H, rz: (0.016 + 0.018 * mid) * H };
      },
    );
    torsoParts.push(paintGeometry(hoodTube, topColor, topRough, topRim * 1.12));
  }

  const shYLocal = toTorsoY(0.8);
  const shX = halfSh * 0.86;
  const sleeveScale = isBulky ? 1.16 : isHoodie ? 1.1 : 0.96;

  function addRestingArm(side, armPose) {
    const shIn = new T.Vector3(side * (halfSh * 0.7), shYLocal, 0.008 * H);
    const shOut = new T.Vector3(side * (halfSh * 0.98), shYLocal - 0.016 * H, 0.012 * H);
    let pts;
    let showHand = false;
    if (armPose === 'pockets') {
      pts = [
        shIn,
        shOut,
        new T.Vector3(side * (halfSh + 0.034 * H), toTorsoY(0.64), 0.03 * H),
        new T.Vector3(side * (halfHip * 0.88), toTorsoY(0.555), -0.022 * H),
        new T.Vector3(side * (halfHip * 0.56), toTorsoY(0.51), -0.048 * H),
      ];
    } else if (armPose === 'crossed') {
      const zLayer = side > 0 ? -0.026 * H : -0.052 * H;
      const yLayer = side > 0 ? 0.642 : 0.618;
      pts = [
        shIn,
        shOut,
        new T.Vector3(side * (halfSh + 0.034 * H), toTorsoY(0.65), -0.014 * H),
        new T.Vector3(side * 0.02 * H, toTorsoY(yLayer), -halfDepth + zLayer),
        new T.Vector3(-side * (halfWaist * 0.72), toTorsoY(yLayer + 0.008), -halfDepth * 0.72 + zLayer * 0.45),
      ];
    } else {
      showHand = true;
      pts = [
        shIn,
        shOut,
        new T.Vector3(side * (halfSh + 0.026 * H), toTorsoY(0.635), 0.022 * H),
        new T.Vector3(side * (halfSh + 0.018 * H), toTorsoY(0.5), -0.016 * H),
      ];
    }
    const armGeom = createTaperedTube(pts, 11, 9, (t) => {
      const r = (0.044 - 0.016 * t + 0.004 * Math.sin(t * Math.PI)) * H * build * sleeveScale;
      return { rx: r, rz: r * 0.94 };
    });
    torsoParts.push(
      paintGeometry(armGeom, topColor, topRough, topRim, (x, y) => 0.87 + 0.14 * smoothstep(toTorsoY(0.5), shYLocal, y)),
    );
    if (showHand) {
      const wrist = pts[pts.length - 1];
      const dir = new T.Vector3().subVectors(wrist, pts[pts.length - 2]).normalize();
      torsoParts.push(
        createHandGeometry(H, build, wrist, dir, new T.Vector3(side, 0, 0), skinColor, skinRough, skinRim),
      );
    }
  }

  const hasAnimatedArm = pose === 'raised-arm' || pose === 'raised-phone';
  const pocketSide = rng() < 0.5 ? -1 : 1;
  for (const side of [-1, 1]) {
    if (hasAnimatedArm && side === raisedSide) continue;
    let armPose = pose;
    if (pose === 'one-pocket') armPose = side === pocketSide ? 'pockets' : 'relaxed';
    else if (hasAnimatedArm) armPose = rng() < 0.55 ? 'pockets' : 'relaxed';
    addRestingArm(side, armPose);
  }
  const torsoGeom = mergeGeometries(torsoParts);

  // 3. Head, neck, hair, cap/beanie or raised hood (local y = 0 at neckBaseY).
  const headParts = [];
  const headRx = 0.044 * H * (0.94 + 0.07 * build);
  const headRz = 0.054 * H * (0.94 + 0.07 * build);

  const neckGeom = createAnatomicalLathe(
    [
      { y: -0.036 * H, rx: 0, rz: 0 },
      { y: -0.032 * H, rx: 0.035 * H, rz: 0.036 * H, cz: 0 },
      { y: 0.015 * H, rx: 0.031 * H, rz: 0.032 * H, cz: -0.004 * H },
      { y: 0.062 * H, rx: 0.033 * H, rz: 0.035 * H, cz: -0.009 * H },
      { y: 0.068 * H, rx: 0, rz: 0, cz: -0.009 * H },
    ],
    10,
  );
  headParts.push(
    paintGeometry(neckGeom, skinColor, skinRough, skinRim, (x, y) => (outerwear === 'hoodie-up' ? 0.55 : 0.85 + 0.15 * smoothstep(-0.02 * H, 0.05 * H, y))),
  );

  const skullGeom = createAnatomicalLathe(
    [
      { y: 0.024 * H, rx: 0, rz: 0, cz: -0.015 * H },



      { y: 0.036 * H, rx: headRx * 0.68, rz: headRz * 0.72, cz: -0.013 * H },
      { y: 0.056 * H, rx: headRx * 0.88, rz: headRz * 0.89, cz: -0.01 * H },
      { y: 0.082 * H, rx: headRx, rz: headRz, cz: -0.005 * H },
      { y: 0.11 * H, rx: headRx * 1.02, rz: headRz * 1.04, cz: 0.002 * H },
      { y: 0.135 * H, rx: headRx * 0.88, rz: headRz * 0.91, cz: 0.002 * H },
      { y: 0.15 * H, rx: headRx * 0.48, rz: headRz * 0.5, cz: 0 },
      { y: 0.154 * H, rx: 0, rz: 0, cz: 0 },
    ],
    16,
    (out, phi, sinP, cosP, j) => {
      if (j === 3 && cosP < -0.78) out[2] -= 0.008 * H * smoothstep(-0.78, -1, cosP);
      if (j === 3 && Math.abs(sinP) > 0.92) out[0] *= 1 + 0.1 * smoothstep(0.92, 1, Math.abs(sinP));
      if (j <= 2 && cosP > 0.2) out[2] *= 0.82;
    },
  );
  headParts.push(
    paintGeometry(skullGeom, skinColor, skinRough, skinRim, (x, y, z) => {
      const hoodDim = outerwear === 'hoodie-up' ? 0.52 : 1;
      return hoodDim * (0.86 + 0.14 * smoothstep(0.03 * H, 0.14 * H, y) - 0.06 * smoothstep(0, 0.05 * H, -z));
    }),
  );

  if (outerwear === 'hoodie-up') {
    const hoodCowl = createAnatomicalLathe(
      [
        { y: -0.028 * H, rx: 0, rz: 0 },
        { y: -0.022 * H, rx: headRx * 1.82, rz: headRz * 1.56, cz: 0.01 * H },
        { y: 0.035 * H, rx: headRx * 1.58, rz: headRz * 1.52, cz: 0.012 * H },
        { y: 0.088 * H, rx: headRx * 1.52, rz: headRz * 1.54, cz: 0.012 * H },
        { y: 0.136 * H, rx: headRx * 1.44, rz: headRz * 1.48, cz: 0.01 * H },
        { y: 0.168 * H, rx: headRx * 1.02, rz: headRz * 1.12, cz: 0.014 * H },
        { y: 0.18 * H, rx: 0, rz: 0, cz: 0.016 * H },
      ],
      18,
      (out, phi, sinP, cosP, j) => {
        const fold = 1 + 0.035 * Math.sin(phi * 6 + foldPhase + j * 0.7);
        out[0] *= fold;
        out[2] *= fold;
        if (j >= 2 && j <= 4 && cosP < -0.18) {
          const open = smoothstep(-0.18, -0.58, cosP);
          out[0] *= 1 - 0.42 * open;
          out[2] *= 1 - 0.58 * open;
        }
        if (j >= 4 && cosP > 0.5) out[2] += 0.012 * H * smoothstep(0.5, 1, cosP);
      },
    );
    headParts.push(paintGeometry(hoodCowl, topColor, topRough, topRim * 1.15));
  } else {
    const isCurly = hair === 'curly';
    const isCap = hair === 'cap';
    const isBeanie = hair === 'beanie';
    const hairScale = isCurly ? 1.24 : 1.07;

    // Fitted scalp hair (also provides nape hair under a cap).
    if (!isBeanie) {
      const capHeightTop = isCap ? 0.145 * H : (isCurly ? 0.169 : 0.161) * H;
      const hairCap = createAnatomicalLathe(
        [
          { y: 0.044 * H, rx: 0, rz: 0, cz: 0.014 * H },
          { y: 0.052 * H, rx: headRx * (isCurly ? 1.14 : 1.02), rz: headRz * (isCurly ? 1.14 : 1.03), cz: 0.008 * H },
          { y: 0.088 * H, rx: headRx * hairScale, rz: headRz * hairScale, cz: 0.003 * H },
          { y: 0.122 * H, rx: headRx * (hairScale + (isCurly ? 0.08 : 0.01)), rz: headRz * (hairScale + (isCurly ? 0.06 : 0.01)), cz: 0.004 * H },
          { y: 0.148 * H, rx: headRx * (isCurly ? 1.06 : 0.88), rz: headRz * (isCurly ? 1.06 : 0.9), cz: 0.003 * H },
          { y: capHeightTop, rx: 0, rz: 0, cz: 0.002 * H },
        ],
        16,
        (out, phi, sinP, cosP, j) => {
          // Recess front hair into skull so face remains exposed cleanly.
          const faceCut = j <= 3 ? smoothstep(-0.08, -0.52, cosP) : smoothstep(-0.35, -0.78, cosP) * 0.45;
          if (faceCut > 0) {
            out[0] *= 1 - 0.34 * faceCut;
            out[2] *= 1 - 0.45 * faceCut;
          }
          if (isCurly && j >= 1 && j <= 4) {
            const wave = 1 + 0.085 * Math.sin(phi * 5 + j * 1.4 + foldPhase) + 0.045 * Math.cos(phi * 9 - j);
            out[0] *= wave;
            out[2] *= wave;
          }
        },
      );
      headParts.push(paintGeometry(hairCap, hairColor, hairRough, hairRim));
    }

    if (hair === 'long') {
      const locks = 7;
      for (let k = 0; k < locks; k++) {
        const u = k / (locks - 1) - 0.5;
        const a = u * 2.15;
        const sinA = Math.sin(a);
        const cosA = Math.cos(a);
        const drop = (-0.015 - 0.025 * Math.cos(u * Math.PI)) * H;
        const strand = createTaperedTube(
          [
            new T.Vector3(sinA * headRx * 0.55, 0.138 * H, cosA * headRz * 0.55 + 0.004 * H),
            new T.Vector3(sinA * headRx * 1.14, 0.095 * H, cosA * headRz * 1.14 + 0.008 * H),
            new T.Vector3(sinA * headRx * 1.24, 0.035 * H, cosA * headRz * 1.22 + 0.016 * H),
            new T.Vector3(sinA * headRx * 1.38, drop, cosA * headRz * 1.26 + 0.024 * H),
          ],
          8,
          6,
          (t) => ({ rx: (0.018 + 0.006 * Math.sin(t * Math.PI) - 0.007 * t) * H, rz: (0.011 + 0.003 * (1 - t)) * H }),
        );
        headParts.push(paintGeometry(strand, hairColor, hairRough, hairRim * 1.08));
      }
    } else if (hair === 'ponytail') {
      const tail = createTaperedTube(
        [
          new T.Vector3(0, 0.118 * H, headRz * 0.92),
          new T.Vector3(0, 0.106 * H, headRz * 1.42),
          new T.Vector3(0, 0.056 * H, headRz * 1.62),
          new T.Vector3(0, -0.012 * H, headRz * 1.48),
        ],
        9,
        8,
        (t) => {
          const r = (0.016 + 0.015 * Math.sin(t * Math.PI * 0.85) - 0.009 * t) * H;
          return { rx: r * 1.08, rz: r * 0.92 };
        },
      );
      headParts.push(paintGeometry(tail, hairColor, hairRough, hairRim * 1.12));
    } else if (hair === 'bun') {
      const bun = createAnatomicalLathe(
        [
          { y: 0.112 * H, rx: 0, rz: 0, cz: headRz * 1.05 },
          { y: 0.122 * H, rx: 0.028 * H, rz: 0.026 * H, cz: headRz * 1.12 },
          { y: 0.142 * H, rx: 0.032 * H, rz: 0.028 * H, cz: headRz * 1.15 },
          { y: 0.158 * H, rx: 0.022 * H, rz: 0.02 * H, cz: headRz * 1.1 },
          { y: 0.165 * H, rx: 0, rz: 0, cz: headRz * 1.04 },
        ],
        12,
      );
      headParts.push(paintGeometry(bun, hairColor, hairRough, hairRim * 1.1));
    } else if (isCap) {
      const crown = createAnatomicalLathe(
        [
          { y: 0.104 * H, rx: 0, rz: 0, cz: 0 },
          { y: 0.108 * H, rx: headRx * 1.1, rz: headRz * 1.09, cz: 0.001 * H },
          { y: 0.132 * H, rx: headRx * 1.08, rz: headRz * 1.07, cz: 0.002 * H },
          { y: 0.154 * H, rx: headRx * 0.86, rz: headRz * 0.86, cz: 0.002 * H },
          { y: 0.165 * H, rx: headRx * 0.36, rz: headRz * 0.36, cz: 0.001 * H },
          { y: 0.168 * H, rx: 0, rz: 0, cz: 0.001 * H },
        ],
        16,
      );
      const visor = createCapVisor(H, 0.111 * H, headRx, headRz, Boolean(spec.capBackwards));
      headParts.push(paintGeometry(crown, hatColor, 0.88, 0.024));
      headParts.push(paintGeometry(visor, hatColor, 0.86, 0.026));
    } else if (isBeanie) {
      const beanie = createAnatomicalLathe(
        [
          { y: 0.094 * H, rx: 0, rz: 0, cz: 0.004 * H },
          { y: 0.098 * H, rx: headRx * 1.16, rz: headRz * 1.14, cz: 0.003 * H },
          { y: 0.118 * H, rx: headRx * 1.18, rz: headRz * 1.16, cz: 0.004 * H },
          { y: 0.125 * H, rx: headRx * 1.11, rz: headRz * 1.1, cz: 0.005 * H },
          { y: 0.154 * H, rx: headRx * 1.02, rz: headRz * 1.04, cz: 0.011 * H },
          { y: 0.175 * H, rx: headRx * 0.62, rz: headRz * 0.66, cz: 0.015 * H },
          { y: 0.183 * H, rx: 0, rz: 0, cz: 0.016 * H },
        ],
        16,
        (out, phi, sinP, cosP, j) => {
          if (j >= 1 && j <= 2) {
            const rib = 1 + 0.02 * Math.sin(phi * 16);
            out[0] *= rib;
            out[2] *= rib;
          }
        },
      );
      headParts.push(paintGeometry(beanie, hatColor, 0.94, 0.025));
    }
  }
  const headGeom = mergeGeometries(headParts);

  // 4. Optional animated arm (raised arm cheering or raised arm filming with phone).
  let armGeom = null;
  let screenGeom = null;
  let phonePos = null;
  let phoneRotX = 0;
  let phoneRotY = 0;

  if (hasAnimatedArm) {
    const armParts = [];
    if (pose === 'raised-arm') {
      const pts = [
        new T.Vector3(-raisedSide * 0.022 * H, -0.008 * H, 0),
        new T.Vector3(0, 0, 0),
        new T.Vector3(raisedSide * 0.072 * H, 0.115 * H, -0.08 * H),
        new T.Vector3(raisedSide * 0.036 * H, 0.255 * H, -0.132 * H),
        new T.Vector3(raisedSide * 0.02 * H, 0.305 * H, -0.142 * H),
      ];
      const sleeve = createTaperedTube(pts, 12, 9, (t) => {
        const r = (0.044 - 0.017 * t + 0.004 * Math.sin(t * Math.PI)) * H * build * sleeveScale;
        return { rx: r, rz: r * 0.94 };
      });
      armParts.push(paintGeometry(sleeve, topColor, topRough, topRim));
      const wrist = pts[pts.length - 1];
      const dir = new T.Vector3().subVectors(wrist, pts[pts.length - 2]).normalize();
      armParts.push(createHandGeometry(H, build, wrist, dir, new T.Vector3(0, 0, 1), skinColor, skinRough, skinRim));
      const thumb = createTaperedTube(
        [
          wrist.clone().add(new T.Vector3(-raisedSide * 0.014 * H, 0.018 * H, 0.006 * H)),
          wrist.clone().add(new T.Vector3(-raisedSide * 0.032 * H, 0.045 * H, 0.004 * H)),
          wrist.clone().add(new T.Vector3(-raisedSide * 0.036 * H, 0.064 * H, -0.004 * H)),
        ],
        5,
        6,
        (t) => (0.009 - 0.003 * t) * H,
      );
      armParts.push(paintGeometry(thumb, skinColor, skinRough, skinRim));
    } else if (pose === 'raised-phone') {
      const pts = [
        new T.Vector3(-raisedSide * 0.022 * H, -0.008 * H, 0),
        new T.Vector3(0, 0, 0),
        new T.Vector3(raisedSide * 0.068 * H, 0.05 * H, -0.115 * H),
        new T.Vector3(raisedSide * 0.032 * H, 0.175 * H, -0.168 * H),
        new T.Vector3(raisedSide * 0.006 * H, 0.238 * H, -0.19 * H),
      ];
      const sleeve = createTaperedTube(pts, 12, 9, (t) => {
        const r = (0.044 - 0.017 * t + 0.004 * Math.sin(t * Math.PI)) * H * build * sleeveScale;
        return { rx: r, rz: r * 0.94 };
      });
      armParts.push(paintGeometry(sleeve, topColor, topRough, topRim));
      const wrist = pts[pts.length - 1];
      const dir = new T.Vector3(-raisedSide * 0.12, 0.96, -0.22).normalize();
      armParts.push(createHandGeometry(H, build, wrist, dir, new T.Vector3(0, 0, 1), skinColor, skinRough, skinRim));

      phonePos = wrist.clone().add(new T.Vector3(-raisedSide * 0.01 * H, 0.062 * H, -0.014 * H));
      phoneRotX = 0.18;
      phoneRotY = -raisedSide * 0.08;
      const body = new T.BoxGeometry(0.074, 0.15, 0.009);
      body.rotateX(phoneRotX);
      body.rotateY(phoneRotY);
      body.translate(phonePos.x, phonePos.y, phonePos.z);
      armParts.push(paintGeometry(body, [0.032, 0.032, 0.036], 0.45, 0.032));
      screenGeom = createPhoneScreenGeometry();
    }
    armGeom = mergeGeometries(armParts);
  }

  // Assemble articulated scene graph (3 to 4 meshes per person, zero skinning).
  const root = new T.Group();
  root.position.set(spec.x, 0, spec.z);
  root.rotation.y = spec.yaw;

  const lowerPivot = new T.Group();
  root.add(lowerPivot);

  const lowerMesh = new T.Mesh(lowerGeom, bodyMat);
  lowerMesh.castShadow = true;
  lowerMesh.receiveShadow = true;
  lowerPivot.add(lowerMesh);

  const torsoPivot = new T.Group();
  torsoPivot.position.set(hipShiftX, hipY, 0);
  lowerPivot.add(torsoPivot);

  const torsoMesh = new T.Mesh(torsoGeom, bodyMat);
  torsoMesh.castShadow = true;
  torsoMesh.receiveShadow = true;
  torsoPivot.add(torsoMesh);

  const headPivot = new T.Group();
  headPivot.position.set(0, neckBaseY - hipY, 0.002 * H);
  torsoPivot.add(headPivot);

  const headMesh = new T.Mesh(headGeom, bodyMat);
  headMesh.castShadow = true;
  headMesh.receiveShadow = true;
  headPivot.add(headMesh);

  let armPivot = null;
  const geometries = [lowerGeom, torsoGeom, headGeom];
  if (armGeom) {
    armPivot = new T.Group();
    armPivot.position.set(raisedSide * shX, shYLocal, 0.006 * H);
    torsoPivot.add(armPivot);
    const armMesh = new T.Mesh(armGeom, bodyMat);
    armMesh.castShadow = true;
    armMesh.receiveShadow = true;
    armPivot.add(armMesh);
    geometries.push(armGeom);
    if (screenGeom && phonePos) {
      const screenMesh = new T.Mesh(screenGeom, screenMat);
      screenMesh.position.copy(phonePos);
      screenMesh.rotation.set(phoneRotX, phoneRotY, 0, 'YXZ');
      V_B.set(0, 0, 0.0052).applyEuler(screenMesh.rotation);
      screenMesh.position.add(V_B);
      screenMesh.castShadow = false;
      screenMesh.receiveShadow = false;
      armPivot.add(screenMesh);
      geometries.push(screenGeom);
    }
  }

  return {
    root,
    lowerPivot,
    lowerMesh,
    torsoPivot,
    headPivot,
    armPivot,
    hipY,
    pose,
    raisedSide,
    geometries,
    anim: {
      swayFreq: rngRange(rng, 0.13, 0.24),
      swayPhase: rngRange(rng, 0, TAU),
      swayAmp: rngRange(rng, 0.012, 0.022),
      breathFreq: rngRange(rng, 0.22, 0.34),
      breathPhase: rngRange(rng, 0, TAU),
      headFreq: rngRange(rng, 0.075, 0.145),
      headPhase: rngRange(rng, 0, TAU),
      headPhase2: rngRange(rng, 0, TAU),
      headYawAmp: pose === 'raised-phone' ? 0.08 : outerwear === 'hoodie-up' ? 0.14 : rngRange(rng, 0.18, 0.28),
      headPitchBase: rngRange(rng, 0.06, 0.14),
      headPitchFreq: rngRange(rng, 0.09, 0.17),
      headPitchPhase: rngRange(rng, 0, TAU),
      beatPhase: rngRange(rng, -0.35, 0.35),
      bobScale: pose === 'raised-phone' ? 0.38 : rngRange(rng, 0.78, 1.24),
      armFreq: rngRange(rng, 0.16, 0.28),
      armPhase: rngRange(rng, 0, TAU),
    },
  };
}

function parseColorInRange(value, fallback) {
  if (!value) return fallback;
  const c = new T.Color(value);
  return [clamp(c.r, 0.03, 0.06), clamp(c.g, 0.03, 0.06), clamp(c.b, 0.03, 0.06)];
}

function normalizeSpec(raw, index, room, isDefault) {
  const rng = makeRng(hashSeed(raw.seed ?? `crowd-${index}`));
  const pos = Array.isArray(raw.position) ? raw.position : null;
  const rawX = pos ? pos[0] : (raw.x ?? rngRange(rng, -1.8, 1.8));
  const rawZ = pos ? (pos.length >= 3 ? pos[2] : pos[1]) : (raw.z ?? rngRange(rng, -0.9, 3.8));
  const halfW = room?.width ? room.width * 0.5 - 0.5 : 2.0;
  const maxZ = room?.length ? Math.min(4, room.length * 0.5 - 0.8) : 4.0;
  const minZ = room?.length ? Math.max(-1, -room.length * 0.5 + 1.5) : -1.0;

  const jitterX = isDefault ? rngRange(rng, -0.05, 0.05) : 0;
  const jitterZ = isDefault ? rngRange(rng, -0.06, 0.06) : 0;
  const x = clamp(rawX + jitterX, -halfW, halfW);
  const z = isDefault ? clamp(rawZ + jitterZ, minZ, maxZ) : rawZ;

  let yaw = 0;
  if (typeof raw.yaw === 'number') yaw = raw.yaw;
  else if (typeof raw.rotation === 'number') yaw = raw.rotation;
  else if (Array.isArray(raw.rotation) && typeof raw.rotation[1] === 'number') yaw = (raw.rotation[1] * Math.PI) / 180;
  else yaw = rngRange(rng, -0.25, 0.25);

  const topColor = parseColorInRange(raw.color, rngPick(rng, TOP_PALETTE));
  const pantColor = rngPick(rng, PANT_PALETTE);
  const hatColor = rngPick(rng, TOP_PALETTE);

  return {
    rng,
    spec: {
      x,
      z,
      yaw,
      height: raw.height ?? rngRange(rng, 1.55, 1.95),
      build: raw.build ?? rngRange(rng, 0.88, 1.14),
      outerwear: raw.outerwear ?? raw.clothing ?? rngPick(rng, OUTERWEAR_TYPES),
      hair: raw.hair ?? rngPick(rng, HAIR_TYPES),
      pose: raw.pose ?? rngPick(rng, BASE_POSES),
      raisedSide: raw.raisedSide ?? (rng() < 0.5 ? -1 : 1),
      capBackwards: raw.capBackwards ?? false,
      topColor,
      pantColor,
      hatColor,
      hairColor: rngPick(rng, HAIR_PALETTE),
      skinColor: rngPick(rng, SKIN_PALETTE),
    },
  };
}

export function createPeople(scene, specs, room) {
  const group = new T.Group();
  group.name = 'people';
  scene.add(group);

  const bodyMat = createBodyMaterial();
  const screenMat = createPhoneScreenMaterial();
  const isDefault = !Array.isArray(specs);
  const source = isDefault ? DEFAULT_CROWD : specs;
  const people = [];

  for (let i = 0; i < source.length; i++) {
    const { spec, rng } = normalizeSpec(source[i] ?? {}, i, room, isDefault);
    const person = buildPerson(spec, rng, bodyMat, screenMat);
    group.add(person.root);
    people.push(person);
  }

  function update(t, sound = 0) {
    const time = Number.isFinite(t) ? t : 0;
    const s = clamp(Number.isFinite(sound) ? sound : 0, 0, 1);

    for (let i = 0; i < people.length; i++) {
      const p = people[i];
      const a = p.anim;
      const shift =
        Math.sin(time * a.swayFreq * TAU + a.swayPhase) * 0.72 +
        Math.sin(time * a.swayFreq * 0.57 * TAU + a.swayPhase * 1.9) * 0.28;
      const breath = Math.sin(time * a.breathFreq * TAU + a.breathPhase);

      const groove = 0.5 - 0.5 * Math.cos(time * 2.05 * TAU + a.beatPhase);
      const bob = s * (0.45 + 0.55 * groove * Math.sqrt(groove)) * a.bobScale;

      p.lowerPivot.rotation.z = -shift * a.swayAmp;
      const kneeScale = 1 - bob * 0.018;
      p.lowerMesh.scale.y = kneeScale;
      p.torsoPivot.position.y = p.hipY * kneeScale + breath * 0.0025;
      p.torsoPivot.rotation.z = shift * a.swayAmp * 0.65;
      p.torsoPivot.rotation.x = -bob * 0.042 + breath * 0.006;

      const lookMain = Math.tanh(1.8 * Math.sin(time * a.headFreq * TAU + a.headPhase));
      const lookSlow = Math.sin(time * a.headFreq * 0.43 * TAU + a.headPhase2);
      p.headPivot.rotation.y = (lookMain * 0.65 + lookSlow * 0.35) * a.headYawAmp;
      p.headPivot.rotation.x =
        a.headPitchBase + Math.sin(time * a.headPitchFreq * TAU + a.headPitchPhase) * 0.045 - bob * 0.11;
      p.headPivot.rotation.z = shift * 0.022;

      if (p.armPivot) {
        const armWave = Math.sin(time * a.armFreq * TAU + a.armPhase);
        if (p.pose === 'raised-arm') {
          p.armPivot.rotation.x = armWave * 0.055 + bob * 0.16;
          p.armPivot.rotation.z = p.raisedSide * (armWave * 0.04 + bob * 0.05);
        } else {
          p.armPivot.rotation.y = Math.tanh(1.4 * Math.sin(time * a.headFreq * 0.8 * TAU + a.armPhase)) * 0.065;
          p.armPivot.rotation.x = armWave * 0.014 - bob * 0.025;
          p.armPivot.rotation.z = armWave * 0.01;
        }
      }
    }
  }

  update(0, 0);

  function dispose() {
    scene.remove(group);
    for (const p of people) {
      for (const g of p.geometries) g.dispose();
    }
    bodyMat.dispose();
    screenMat.dispose();
  }

  return { group, update, dispose };
}
