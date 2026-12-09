import * as T from 'three';

const TAU = Math.PI * 2;
const DEG = Math.PI / 180;
const H_CANON = 1.75;

// ============================================================================
// Stage 1: Deterministic math, 24-bone skeleton, skin weights & anatomy
// ============================================================================

function hashSeed(value) {
  const s = String(value);
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h || 1;
}

function hashInt(n, seed = 1337) {
  let h = (Math.imul(n | 0, 374761393) ^ Math.imul(seed | 0, 668265263)) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function hash2Int(ix, iy, seed = 1337) {
  let h =
    (Math.imul(ix | 0, 374761393) +
      Math.imul(iy | 0, 668265263) +
      Math.imul(seed | 0, 1442695041)) >>>
    0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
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
const mix = (a, b, t) => a + (b - a) * t;

function smoothstep(e0, e1, x) {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
}

function smootherstep(e0, e1, x) {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * t * (t * (t * 6 - 15) + 10);
}

function gauss(x, center, width) {
  const d = (x - center) / width;
  return Math.exp(-d * d);
}

function smoothNoise1(x, seed) {
  const i = Math.floor(x);
  const f = x - i;
  const u = f * f * (3 - 2 * f);
  return mix(hashInt(i, seed), hashInt(i + 1, seed), u) * 2 - 1;
}

function fbm1(x, seed) {
  return (
    smoothNoise1(x, seed) * 0.62 +
    smoothNoise1(x * 2.07 + 13.7, seed + 31) * 0.27 +
    smoothNoise1(x * 4.31 + 29.3, seed + 73) * 0.11
  );
}

function tileNoise2(x, y, px, py, seed) {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const u = fx * fx * (3 - 2 * fx);
  const v = fy * fy * (3 - 2 * fy);
  const ix0 = ((x0 % px) + px) % px;
  const iy0 = ((y0 % py) + py) % py;
  const ix1 = (ix0 + 1) % px;
  const iy1 = (iy0 + 1) % py;
  const a = hash2Int(ix0, iy0, seed);
  const b = hash2Int(ix1, iy0, seed);
  const c = hash2Int(ix0, iy1, seed);
  const d = hash2Int(ix1, iy1, seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

function fbm2Tile(u, v, px, py, octaves, seed) {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let fx = px;
  let fy = py;
  for (let o = 0; o < octaves; o++) {
    sum += amp * tileNoise2(u * fx, v * fy, fx, fy, seed + o * 97);
    norm += amp;
    amp *= 0.5;
    fx *= 2;
    fy *= 2;
  }
  return sum / norm;
}

// 24-bone anatomical hierarchy
const BONE = Object.freeze({
  pelvis: 0,
  spine1: 1,
  spine2: 2,
  spine3: 3,
  neck: 4,
  head: 5,
  clavicleL: 6,
  upperArmL: 7,
  lowerArmL: 8,
  handL: 9,
  fingersL: 10,
  thumbL: 11,
  clavicleR: 12,
  upperArmR: 13,
  lowerArmR: 14,
  handR: 15,
  fingersR: 16,
  thumbR: 17,
  thighL: 18,
  shinL: 19,
  footL: 20,
  thighR: 21,
  shinR: 22,
  footR: 23,
});

const BONE_PARENT = [
  -1, // 0 pelvis
  0, // 1 spine1
  1, // 2 spine2
  2, // 3 spine3
  3, // 4 neck
  4, // 5 head
  3, // 6 clavicleL
  6, // 7 upperArmL
  7, // 8 lowerArmL
  8, // 9 handL
  9, // 10 fingersL
  9, // 11 thumbL
  3, // 12 clavicleR
  12, // 13 upperArmR
  13, // 14 lowerArmR
  14, // 15 handR
  15, // 16 fingersR
  15, // 17 thumbR
  0, // 18 thighL
  18, // 19 shinL
  19, // 20 footL
  0, // 21 thighR
  21, // 22 shinR
  22, // 23 footR
];

const BONE_NAMES = [
  'pelvis',
  'spine1',
  'spine2',
  'spine3',
  'neck',
  'head',
  'clavicleL',
  'upperArmL',
  'lowerArmL',
  'handL',
  'fingersL',
  'thumbL',
  'clavicleR',
  'upperArmR',
  'lowerArmR',
  'handR',
  'fingersR',
  'thumbR',
  'thighL',
  'shinL',
  'footL',
  'thighR',
  'shinR',
  'footR',
];

function getArchetypeMetrics(sex, buildTier) {
  const H = H_CANON;
  const m = sex === 'male' ? 1 : 0;
  const b = buildTier === 0 ? -1 : buildTier === 2 ? 1 : 0; // -1 slim, 0 avg, +1 heavy
  const girth = 1 + 0.13 * b;

  const headRx = (0.0445 + 0.0024 * m + 0.0026 * b) * H;
  const headRz = (0.0565 + 0.0028 * m + 0.0018 * b) * H;
  const neckRx = (0.0295 + 0.0052 * m + 0.0038 * b) * H;
  const neckRz = (0.0315 + 0.0042 * m + 0.0036 * b) * H;

  const shY = (0.808 + 0.004 * m) * H;
  const shX = (0.098 + 0.016 * m + 0.0085 * b) * H;
  const chestRx = (0.090 + 0.015 * m + 0.012 * b) * H;
  const chestRz = (0.062 + 0.004 * m + 0.011 * b) * H;
  const waistRx = (0.068 + 0.013 * m + 0.014 * b) * H;
  const waistRz = (0.051 + 0.006 * m + 0.013 * b) * H;
  const hipRx = (0.100 - 0.006 * m + 0.012 * b) * H;
  const hipRz = (0.066 - 0.003 * m + 0.010 * b) * H;

  const pelvisY = 0.525 * H;
  const hipY = 0.512 * H;
  const hipX = (0.052 - 0.002 * m + 0.004 * b) * H;
  const kneeY = 0.278 * H;
  const kneeX = hipX * (m ? 0.94 : 0.88);
  const ankleY = 0.054 * H;
  const ankleX = kneeX * 0.98;

  const uArmLen = 0.170 * H;
  const lArmLen = 0.148 * H;
  const handLen = 0.102 * H;

  // 45-degree A-pose bind vectors for clean shoulder & elbow skinning in both resting and raised poses.
  const uDirR = new T.Vector3(0.67, -0.74, 0.04).normalize();
  const lDirR = new T.Vector3(0.60, -0.785, -0.15).normalize();
  const uDirL = new T.Vector3(-uDirR.x, uDirR.y, uDirR.z);
  const lDirL = new T.Vector3(-lDirR.x, lDirR.y, lDirR.z);

  const clavL = new T.Vector3(-0.026 * H, 0.808 * H, -0.004 * H);
  const clavR = new T.Vector3(0.026 * H, 0.808 * H, -0.004 * H);
  const shL = new T.Vector3(-shX, shY, 0.004 * H);
  const shR = new T.Vector3(shX, shY, 0.004 * H);
  const elbL = shL.clone().addScaledVector(uDirL, uArmLen);
  const elbR = shR.clone().addScaledVector(uDirR, uArmLen);
  const wriL = elbL.clone().addScaledVector(lDirL, lArmLen);
  const wriR = elbR.clone().addScaledVector(lDirR, lArmLen);

  // Hand local basis in bind pose:
  // yH = along fingers (lDir), xH = dorsal (outward), zH = radial (anterior/-Z toward thumb).
  function makeHandBasis(side, hDir) {
    const yH = hDir.clone().normalize();
    const approxThumb = new T.Vector3(-side * 0.12, -0.18, -0.97).normalize();
    const xH = new T.Vector3().crossVectors(yH, approxThumb).normalize();
    // Ensure xH points dorsally (+side * X)
    if (xH.x * side < 0) xH.negate();
    const zH = new T.Vector3().crossVectors(xH, yH).normalize();
    // Ensure zH points anteriorly (-Z, thumb side)
    if (zH.z > 0) zH.negate();
    return { xH, yH, zH };
  }
  const handBasisL = makeHandBasis(-1, lDirL);
  const handBasisR = makeHandBasis(1, lDirR);

  const finL = wriL.clone().addScaledVector(handBasisL.yH, handLen * 0.50);
  const finR = wriR.clone().addScaledVector(handBasisR.yH, handLen * 0.50);
  const thmL = wriL
    .clone()
    .addScaledVector(handBasisL.yH, handLen * 0.18)
    .addScaledVector(handBasisL.zH, 0.017 * H)
    .addScaledVector(handBasisL.xH, -0.006 * H);
  const thmR = wriR
    .clone()
    .addScaledVector(handBasisR.yH, handLen * 0.18)
    .addScaledVector(handBasisR.zH, 0.017 * H)
    .addScaledVector(handBasisR.xH, -0.006 * H);

  const joints = new Array(24);
  joints[BONE.pelvis] = new T.Vector3(0, pelvisY, 0.006 * H);
  joints[BONE.spine1] = new T.Vector3(0, 0.585 * H, 0.001 * H);
  joints[BONE.spine2] = new T.Vector3(0, 0.672 * H, 0.006 * H);
  joints[BONE.spine3] = new T.Vector3(0, 0.768 * H, 0.009 * H);
  joints[BONE.neck] = new T.Vector3(0, 0.842 * H, 0.000 * H);
  joints[BONE.head] = new T.Vector3(0, 0.888 * H, -0.005 * H);
  joints[BONE.clavicleL] = clavL;
  joints[BONE.upperArmL] = shL;
  joints[BONE.lowerArmL] = elbL;
  joints[BONE.handL] = wriL;
  joints[BONE.fingersL] = finL;
  joints[BONE.thumbL] = thmL;
  joints[BONE.clavicleR] = clavR;
  joints[BONE.upperArmR] = shR;
  joints[BONE.lowerArmR] = elbR;
  joints[BONE.handR] = wriR;
  joints[BONE.fingersR] = finR;
  joints[BONE.thumbR] = thmR;
  joints[BONE.thighL] = new T.Vector3(-hipX, hipY, 0.005 * H);
  joints[BONE.shinL] = new T.Vector3(-kneeX, kneeY, -0.008 * H);
  joints[BONE.footL] = new T.Vector3(-ankleX, ankleY, 0.006 * H);
  joints[BONE.thighR] = new T.Vector3(hipX, hipY, 0.005 * H);
  joints[BONE.shinR] = new T.Vector3(kneeX, kneeY, -0.008 * H);
  joints[BONE.footR] = new T.Vector3(ankleX, ankleY, 0.006 * H);

  return {
    key: `${sex}-${buildTier}`,
    sex,
    buildTier,
    m,
    b,
    girth,
    H,
    headRx,
    headRz,
    neckRx,
    neckRz,
    shY,
    shX,
    chestRx,
    chestRz,
    waistRx,
    waistRz,
    hipRx,
    hipRz,
    pelvisY,
    hipY,
    hipX,
    kneeY,
    kneeX,
    ankleY,
    ankleX,
    uArmLen,
    lArmLen,
    handLen,
    uDirL,
    uDirR,
    lDirL,
    lDirR,
    handBasisL,
    handBasisR,
    joints,
  };
}

function createSkeleton(metrics) {
  const bones = new Array(24);
  const joints = metrics.joints;
  for (let i = 0; i < 24; i++) {
    const bone = new T.Bone();
    bone.name = BONE_NAMES[i];
    const p = BONE_PARENT[i];
    if (p < 0) {
      bone.position.copy(joints[i]);
    } else {
      bone.position.subVectors(joints[i], joints[p]);
      bones[p].add(bone);
    }
    bones[i] = bone;
  }
  bones[0].updateMatrixWorld(true);
  const skeleton = new T.Skeleton(bones);
  return { skeleton, bones };
}

// Smooth, normalized 4-influence skinning weight field shared by body, clothing & hair.
const _wIdx = [0, 0, 0, 0];
const _wVal = [0, 0, 0, 0];

function pushWeight(count, idx, w) {
  if (w <= 1e-5) return count;
  for (let i = 0; i < count; i++) {
    if (_wIdx[i] === idx) {
      _wVal[i] += w;
      return count;
    }
  }
  if (count < 4) {
    _wIdx[count] = idx;
    _wVal[count] = w;
    return count + 1;
  }
  let minI = 0;
  for (let i = 1; i < 4; i++) {
    if (_wVal[i] < _wVal[minI]) minI = i;
  }
  if (w > _wVal[minI]) {
    _wIdx[minI] = idx;
    _wVal[minI] = w;
  }
  return count;
}

function segProject(px, py, pz, a, b) {
  const abx = b.x - a.x;
  const aby = b.y - a.y;
  const abz = b.z - a.z;
  const lenSq = abx * abx + aby * aby + abz * abz;
  if (lenSq < 1e-9) return 0;
  return ((px - a.x) * abx + (py - a.y) * aby + (pz - a.z) * abz) / lenSq;
}

function evalSkinWeights(x, y, z, region, metrics, outIdx, outW, offset) {
  const H = metrics.H;
  const J = metrics.joints;
  let c = 0;

  if (region === 'head') {
    const tNeck = smoothstep(0.835 * H, 0.892 * H, y);
    const tSpine = 1 - smoothstep(0.815 * H, 0.865 * H, y);
    c = pushWeight(c, BONE.head, tNeck);
    c = pushWeight(c, BONE.neck, (1 - tNeck) * (1 - tSpine));
    c = pushWeight(c, BONE.spine3, tSpine);
  } else if (region === 'hoodUp' || region === 'longHair') {
    const tHead = smoothstep(0.855 * H, 0.915 * H, y);
    const tSpine = 1 - smoothstep(0.795 * H, 0.865 * H, y);
    const tNeck = Math.max(0, 1 - tHead - tSpine);
    c = pushWeight(c, BONE.head, tHead);
    c = pushWeight(c, BONE.neck, tNeck);
    c = pushWeight(c, BONE.spine3, tSpine);
  } else if (region === 'torso') {
    // Continuous smooth vertical spine chain from pelvis to head.
    const knots = [
      [BONE.pelvis, 0.500 * H, 0.060 * H],
      [BONE.spine1, 0.585 * H, 0.058 * H],
      [BONE.spine2, 0.672 * H, 0.062 * H],
      [BONE.spine3, 0.772 * H, 0.062 * H],
      [BONE.neck, 0.848 * H, 0.036 * H],
      [BONE.head, 0.905 * H, 0.038 * H],
    ];
    let spineSum = 0;
    const raw = [0, 0, 0, 0, 0, 0];
    for (let k = 0; k < knots.length; k++) {
      let w = gauss(y, knots[k][1], knots[k][2]);
      if (k === 0 && y < knots[0][1]) w = 1;
      if (k === 5 && y > knots[5][1]) w = 1;
      raw[k] = w;
      spineSum += w;
    }
    if (spineSum < 1e-6) spineSum = 1;
    for (let k = 0; k < knots.length; k++) raw[k] /= spineSum;

    // Blend lateral shoulder vertices into clavicle & upperArm so raising an arm lifts the shoulder cleanly.
    const absX = Math.abs(x);
    const shBand = gauss(y, metrics.shY, 0.058 * H);
    const clavInfluence = shBand * smoothstep(0.052 * H, metrics.shX * 0.96, absX) * 0.62;
    const armInfluence = shBand * smoothstep(metrics.shX * 0.78, metrics.shX * 1.18, absX) * 0.35;
    const latTotal = Math.min(0.82, clavInfluence + armInfluence);

    // Blend lower hip sides gently into thigh so pelvis-to-leg transition is seamless.
    const hipBand = (1 - smoothstep(0.465 * H, 0.525 * H, y)) * smoothstep(0.018 * H, metrics.hipX, absX) * 0.42;

    const spineKeep = Math.max(0.05, 1 - latTotal - hipBand);
    for (let k = 0; k < knots.length; k++) {
      c = pushWeight(c, knots[k][0], raw[k] * spineKeep);
    }
    if (latTotal > 1e-4) {
      const clavB = x < 0 ? BONE.clavicleL : BONE.clavicleR;
      const armB = x < 0 ? BONE.upperArmL : BONE.upperArmR;
      const clW = (clavInfluence / (clavInfluence + armInfluence + 1e-6)) * latTotal;
      const arW = latTotal - clW;
      c = pushWeight(c, clavB, clW);
      c = pushWeight(c, armB, arW);
    }
    if (hipBand > 1e-4) {
      c = pushWeight(c, x < 0 ? BONE.thighL : BONE.thighR, hipBand);
    }
  } else if (region === 'coatSkirt') {
    const tBelow = 1 - smoothstep(0.36 * H, 0.53 * H, y);
    const legMix = tBelow * 0.42 * smoothstep(0.015 * H, 0.075 * H, Math.abs(x));
    c = pushWeight(c, BONE.pelvis, 1 - legMix);
    c = pushWeight(c, x < 0 ? BONE.thighL : BONE.thighR, legMix);
  } else if (region === 'legL' || region === 'legR') {
    const isL = region === 'legL';
    const bThigh = isL ? BONE.thighL : BONE.thighR;
    const bShin = isL ? BONE.shinL : BONE.shinR;
    const bFoot = isL ? BONE.footL : BONE.footR;
    const hipY = metrics.hipY;
    const kneeY = metrics.kneeY;
    const ankleY = metrics.ankleY;

    const wPelvis = smoothstep(hipY - 0.065 * H, hipY + 0.032 * H, y);
    const wBelowKnee = 1 - smoothstep(kneeY - 0.042 * H, kneeY + 0.042 * H, y);
    const wFoot = 1 - smoothstep(ankleY - 0.018 * H, ankleY + 0.032 * H, y);

    const wThigh = Math.max(0, (1 - wPelvis) * (1 - wBelowKnee));
    const wShin = Math.max(0, (1 - wPelvis) * wBelowKnee * (1 - wFoot));
    const wFootFinal = Math.max(0, (1 - wPelvis) * wBelowKnee * wFoot);

    c = pushWeight(c, BONE.pelvis, wPelvis);
    c = pushWeight(c, bThigh, wThigh);
    c = pushWeight(c, bShin, wShin);
    c = pushWeight(c, bFoot, wFootFinal);
  } else if (region === 'footL' || region === 'footR') {
    const isL = region === 'footL';
    const bShin = isL ? BONE.shinL : BONE.shinR;
    const bFoot = isL ? BONE.footL : BONE.footR;
    const wShin = smoothstep(metrics.ankleY - 0.012 * H, metrics.ankleY + 0.048 * H, y) * 0.85;
    c = pushWeight(c, bFoot, 1 - wShin);
    c = pushWeight(c, bShin, wShin);
  } else if (region === 'armL' || region === 'armR') {
    const isL = region === 'armL';
    const bClav = isL ? BONE.clavicleL : BONE.clavicleR;
    const bUpper = isL ? BONE.upperArmL : BONE.upperArmR;
    const bLower = isL ? BONE.lowerArmL : BONE.lowerArmR;
    const bHand = isL ? BONE.handL : BONE.handR;

    const tU = segProject(x, y, z, J[bUpper], J[bLower]);
    const tL = segProject(x, y, z, J[bLower], J[bHand]);

    if (tU < 0.25) {
      // Shoulder/deltoid blend: spine3 -> clavicle -> upperArm
      const wArm = smoothstep(-0.22, 0.18, tU);
      const wSpine = (1 - wArm) * (1 - smoothstep(-0.28, -0.02, tU)) * 0.45;
      const wClav = Math.max(0, 1 - wArm - wSpine);
      c = pushWeight(c, BONE.spine3, wSpine);
      c = pushWeight(c, bClav, wClav);
      c = pushWeight(c, bUpper, wArm);
    } else if (tL < 0.25) {
      // Upper arm -> elbow -> forearm
      const elbowMix = smoothstep(0.76, 1.0, tU) * 0.5 + smoothstep(-0.18, 0.20, tL) * 0.5;
      const wLow = clamp(elbowMix, 0, 1);
      c = pushWeight(c, bUpper, 1 - wLow);
      c = pushWeight(c, bLower, wLow);
    } else {
      // Forearm -> wrist -> hand
      const wHand = smoothstep(0.84, 1.06, tL);
      c = pushWeight(c, bLower, 1 - wHand);
      c = pushWeight(c, bHand, wHand);
    }
  } else if (region === 'handL' || region === 'handR') {
    const isL = region === 'handL';
    const bLower = isL ? BONE.lowerArmL : BONE.lowerArmR;
    const bHand = isL ? BONE.handL : BONE.handR;
    const tL = segProject(x, y, z, J[bLower], J[bHand]);
    const wHand = smoothstep(0.88, 1.05, tL);
    c = pushWeight(c, bLower, 1 - wHand);
    c = pushWeight(c, bHand, wHand);
  } else if (region === 'fingersL' || region === 'fingersR') {
    const isL = region === 'fingersL';
    const bHand = isL ? BONE.handL : BONE.handR;
    const bFin = isL ? BONE.fingersL : BONE.fingersR;
    const tF = segProject(x, y, z, J[bHand], J[bFin]);
    const wFin = smoothstep(0.75, 1.15, tF);
    c = pushWeight(c, bHand, 1 - wFin);
    c = pushWeight(c, bFin, wFin);
  } else if (region === 'thumbL' || region === 'thumbR') {
    const isL = region === 'thumbL';
    const bHand = isL ? BONE.handL : BONE.handR;
    const bThumb = isL ? BONE.thumbL : BONE.thumbR;
    const tT = segProject(x, y, z, J[bHand], J[bThumb]);
    const wThumb = smoothstep(0.55, 1.05, tT);
    c = pushWeight(c, bHand, 1 - wThumb);
    c = pushWeight(c, bThumb, wThumb);
  } else {
    c = pushWeight(c, BONE.pelvis, 1);
  }

  let sum = 0;
  for (let i = 0; i < c; i++) sum += _wVal[i];
  const inv = sum > 1e-6 ? 1 / sum : 1;
  for (let i = 0; i < 4; i++) {
    outIdx[offset + i] = i < c ? _wIdx[i] : 0;
    outW[offset + i] = i < c ? _wVal[i] * inv : i === 0 && c === 0 ? 1 : 0;
  }
}

// ============================================================================
// Parametric Loft, Tube & Skinned Geometry Utilities
// ============================================================================

// Concentrates radial segments across the anterior face (-Z, phi = PI) for crisp facial sculpting.
function warpFrontPhi(u) {
  const raw = u * TAU;
  return raw + 0.22 * Math.sin(raw);
}

// Build smooth closed lofted BufferGeometry with outward normals, seam-welded normals, UVs,
// vertex AO (color), per-vertex extra attribute (aExtra: vec2), and 4-bone skin weights.
function buildLoft(rings, radialSegs, metrics, region, {
  frontWarp = false,
  sculptFn = null,
  aoFn = null,
  extraFn = null,
  uvScaleU = 1,
  uvScaleV = 1,
  capBottom = true,
  capTop = true,
  regionFn = null,
} = {}) {
  const ringCount = rings.length;
  const stride = radialSegs + 1;
  const vertCount = ringCount * stride;
  const positions = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const colors = new Float32Array(vertCount * 3);
  const extras = new Float32Array(vertCount * 2);
  const skinIndex = new Uint16Array(vertCount * 4);
  const skinWeight = new Float32Array(vertCount * 4);

  const out = [0, 0, 0];
  const yMin = rings[0].y;
  const ySpan = Math.max(1e-5, rings[ringCount - 1].y - yMin);

  for (let r = 0; r < ringCount; r++) {
    const ring = rings[r];
    const vNorm = (ring.y - yMin) / ySpan;
    const isPole = ring.rx === 0 && ring.rz === 0;
    for (let i = 0; i <= radialSegs; i++) {
      const isSeam = i === radialSegs;
      const u = isSeam ? 0 : i / radialSegs;
      const phi = frontWarp ? warpFrontPhi(u) : u * TAU;
      const sinP = isSeam ? 0 : Math.sin(phi);
      const cosP = isSeam ? 1 : Math.cos(phi);

      let x = sinP * ring.rx;
      let y = ring.y;
      let z = cosP * ring.rz;
      if (sculptFn && !isPole) {
        out[0] = x;
        out[1] = y;
        out[2] = z;
        sculptFn(out, phi, sinP, cosP, r, ring, vNorm);
        x = out[0];
        y = out[1];
        z = out[2];
      }
      x += ring.cx ?? 0;
      z += ring.cz ?? 0;

      const vi = r * stride + i;
      positions[vi * 3] = x;
      positions[vi * 3 + 1] = y;
      positions[vi * 3 + 2] = z;

      uvs[vi * 2] = (i / radialSegs) * uvScaleU;
      uvs[vi * 2 + 1] = vNorm * uvScaleV;

      if (aoFn) {
        const ao = aoFn(x, y, z, phi, sinP, cosP, r, vNorm);
        if (typeof ao === 'number') {
          colors[vi * 3] = ao;
          colors[vi * 3 + 1] = ao;
          colors[vi * 3 + 2] = ao;
        } else {
          colors[vi * 3] = ao[0];
          colors[vi * 3 + 1] = ao[1];
          colors[vi * 3 + 2] = ao[2];
        }
      } else {
        colors[vi * 3] = 1;
        colors[vi * 3 + 1] = 1;
        colors[vi * 3 + 2] = 1;
      }

      if (extraFn) {
        const e = extraFn(x, y, z, phi, sinP, cosP, r, vNorm);
        extras[vi * 2] = e[0];
        extras[vi * 2 + 1] = e[1];
      } else {
        extras[vi * 2] = 0;
        extras[vi * 2 + 1] = 0.5;
      }

      const reg = regionFn ? regionFn(x, y, z, r, vNorm) : region;
      evalSkinWeights(x, y, z, reg, metrics, skinIndex, skinWeight, vi * 4);
    }
  }

  const startR = capBottom ? 0 : 0;
  const endR = capTop ? ringCount - 1 : ringCount - 1;
  const idxCount = (endR - startR) * radialSegs * 6;
  const indices = vertCount > 65535 ? new Uint32Array(idxCount) : new Uint16Array(idxCount);
  let ptr = 0;
  for (let r = startR; r < endR; r++) {
    for (let i = 0; i < radialSegs; i++) {
      const a = r * stride + i;
      const b = r * stride + i + 1;
      const c = (r + 1) * stride + i + 1;
      const d = (r + 1) * stride + i;
      indices[ptr++] = a;
      indices[ptr++] = b;
      indices[ptr++] = c;
      indices[ptr++] = a;
      indices[ptr++] = c;
      indices[ptr++] = d;
    }
  }

  const geom = new T.BufferGeometry();
  geom.setAttribute('position', new T.BufferAttribute(positions, 3));
  geom.setAttribute('uv', new T.BufferAttribute(uvs, 2));
  geom.setAttribute('color', new T.BufferAttribute(colors, 3));
  geom.setAttribute('aExtra', new T.BufferAttribute(extras, 2));
  geom.setAttribute('skinIndex', new T.Uint16BufferAttribute(skinIndex, 4));
  geom.setAttribute('skinWeight', new T.Float32BufferAttribute(skinWeight, 4));
  geom.setIndex(new T.BufferAttribute(indices, 1));
  geom.computeVertexNormals();

  // Weld seam and pole normals so no crease appears along phi = 0 / 2PI.
  const norm = geom.attributes.normal;
  for (let r = 0; r < ringCount; r++) {
    if (rings[r].rx === 0 && rings[r].rz === 0) {
      const ny = r === 0 ? -1 : 1;
      for (let i = 0; i <= radialSegs; i++) norm.setXYZ(r * stride + i, 0, ny, 0);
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

const _tA = new T.Vector3();
const _tB = new T.Vector3();

// Smooth parallel-transport tube with optional hemispherical caps, sculpting, AO, and skin weights.
function buildTube(controlPoints, tubularSegs, radialSegs, radiusFn, metrics, region, {
  capStart = true,
  capEnd = true,
  refVec = null,
  sculptFn = null,
  aoFn = null,
  extraFn = null,
  uvScaleU = 1,
  uvScaleV = 1,
  regionFn = null,
} = {}) {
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

  let ref = refVec ? refVec.clone().normalize() : new T.Vector3(0, 0, -1);
  if (Math.abs(Tan[0].dot(ref)) > 0.94) ref.set(1, 0, 0);
  // Build right-handed frame (N, B, Tan) with B = Tan x N so (dtheta) x (dt) = +N outward.
  const b0 = new T.Vector3().crossVectors(Tan[0], ref).normalize();
  const n0 = new T.Vector3().crossVectors(b0, Tan[0]).normalize();
  // Verify N x B = Tan -> B = Tan x N
  const b0Check = new T.Vector3().crossVectors(Tan[0], n0).normalize();
  N.push(n0);
  B.push(b0Check);

  for (let k = 1; k <= tubularSegs; k++) {
    _tA.crossVectors(Tan[k - 1], Tan[k]);
    const nVec = N[k - 1].clone();
    if (_tA.lengthSq() > 1e-10) {
      _tA.normalize();
      const angle = Math.acos(clamp(Tan[k - 1].dot(Tan[k]), -1, 1));
      nVec.applyAxisAngle(_tA, angle);
    }
    nVec.addScaledVector(Tan[k], -nVec.dot(Tan[k])).normalize();
    N.push(nVec);
    B.push(new T.Vector3().crossVectors(Tan[k], nVec).normalize());
  }

  const evalR = (t) => {
    const r = radiusFn(t);
    return typeof r === 'number' ? { rn: r, rb: r } : { rn: r.rn ?? r.rx, rb: r.rb ?? r.rz };
  };

  const rings = [];
  if (capStart) {
    const r0 = evalR(0);
    const capLen = (r0.rn + r0.rb) * 0.45;
    for (const alpha of [Math.PI * 0.5, Math.PI / 3, Math.PI / 6]) {
      const c = Math.cos(alpha);
      const s = Math.sin(alpha);
      rings.push({
        t: 0,
        center: P[0].clone().addScaledVector(Tan[0], -capLen * s),
        n: N[0],
        b: B[0],
        tan: Tan[0],
        rn: r0.rn * c,
        rb: r0.rb * c,
        pole: alpha === Math.PI * 0.5 ? Tan[0].clone().negate() : null,
      });
    }
  }
  for (let k = 0; k <= tubularSegs; k++) {
    const t = k / tubularSegs;
    const r = evalR(t);
    rings.push({ t, center: P[k], n: N[k], b: B[k], tan: Tan[k], rn: r.rn, rb: r.rb, pole: null });
  }
  if (capEnd) {
    const rE = evalR(1);
    const capLen = (rE.rn + rE.rb) * 0.45;
    for (const alpha of [Math.PI / 6, Math.PI / 3, Math.PI * 0.5]) {
      const c = Math.cos(alpha);
      const s = Math.sin(alpha);
      rings.push({
        t: 1,
        center: P[tubularSegs].clone().addScaledVector(Tan[tubularSegs], capLen * s),
        n: N[tubularSegs],
        b: B[tubularSegs],
        tan: Tan[tubularSegs],
        rn: rE.rn * c,
        rb: rE.rb * c,
        pole: alpha === Math.PI * 0.5 ? Tan[tubularSegs].clone() : null,
      });
    }
  }

  const stride = radialSegs + 1;
  const ringCount = rings.length;
  const vertCount = ringCount * stride;
  const positions = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const colors = new Float32Array(vertCount * 3);
  const extras = new Float32Array(vertCount * 2);
  const skinIndex = new Uint16Array(vertCount * 4);
  const skinWeight = new Float32Array(vertCount * 4);

  const disp = [0, 0];
  for (let r = 0; r < ringCount; r++) {
    const ring = rings[r];
    for (let j = 0; j <= radialSegs; j++) {
      const isSeam = j === radialSegs;
      const theta = isSeam ? 0 : (j / radialSegs) * TAU;
      const c = isSeam ? 1 : Math.cos(theta);
      const s = isSeam ? 0 : Math.sin(theta);
      let rn = c * ring.rn;
      let rb = s * ring.rb;
      if (sculptFn && !ring.pole) {
        disp[0] = rn;
        disp[1] = rb;
        sculptFn(disp, theta, c, s, ring.t, ring);
        rn = disp[0];
        rb = disp[1];
      }
      const x = ring.center.x + ring.n.x * rn + ring.b.x * rb;
      const y = ring.center.y + ring.n.y * rn + ring.b.y * rb;
      const z = ring.center.z + ring.n.z * rn + ring.b.z * rb;

      const vi = r * stride + j;
      positions[vi * 3] = x;
      positions[vi * 3 + 1] = y;
      positions[vi * 3 + 2] = z;

      uvs[vi * 2] = (j / radialSegs) * uvScaleU;
      uvs[vi * 2 + 1] = ring.t * uvScaleV;

      const ao = aoFn ? aoFn(x, y, z, theta, ring.t) : 1;
      colors[vi * 3] = ao;
      colors[vi * 3 + 1] = ao;
      colors[vi * 3 + 2] = ao;

      if (extraFn) {
        const e = extraFn(x, y, z, theta, ring.t);
        extras[vi * 2] = e[0];
        extras[vi * 2 + 1] = e[1];
      } else {
        extras[vi * 2] = 0;
        extras[vi * 2 + 1] = 0.5;
      }

      const reg = regionFn ? regionFn(x, y, z, ring.t) : region;
      evalSkinWeights(x, y, z, reg, metrics, skinIndex, skinWeight, vi * 4);
    }
  }

  const idxCount = (ringCount - 1) * radialSegs * 6;
  const indices = vertCount > 65535 ? new Uint32Array(idxCount) : new Uint16Array(idxCount);
  let ptr = 0;
  for (let r = 0; r < ringCount - 1; r++) {
    for (let j = 0; j < radialSegs; j++) {
      const a = r * stride + j;
      const b = r * stride + j + 1;
      const c = (r + 1) * stride + j + 1;
      const d = (r + 1) * stride + j;
      indices[ptr++] = a;
      indices[ptr++] = b;
      indices[ptr++] = c;
      indices[ptr++] = a;
      indices[ptr++] = c;
      indices[ptr++] = d;
    }
  }

  const geom = new T.BufferGeometry();
  geom.setAttribute('position', new T.BufferAttribute(positions, 3));
  geom.setAttribute('uv', new T.BufferAttribute(uvs, 2));
  geom.setAttribute('color', new T.BufferAttribute(colors, 3));
  geom.setAttribute('aExtra', new T.BufferAttribute(extras, 2));
  geom.setAttribute('skinIndex', new T.Uint16BufferAttribute(skinIndex, 4));
  geom.setAttribute('skinWeight', new T.Float32BufferAttribute(skinWeight, 4));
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

function mergeSkinnedGeometries(parts, { hasTangent = false } = {}) {
  let vertTotal = 0;
  let idxTotal = 0;
  for (const g of parts) {
    vertTotal += g.attributes.position.count;
    idxTotal += g.index ? g.index.count : g.attributes.position.count;
  }
  const positions = new Float32Array(vertTotal * 3);
  const normals = new Float32Array(vertTotal * 3);
  const uvs = new Float32Array(vertTotal * 2);
  const colors = new Float32Array(vertTotal * 3);
  const extras = new Float32Array(vertTotal * 2);
  const skinIndex = new Uint16Array(vertTotal * 4);
  const skinWeight = new Float32Array(vertTotal * 4);
  const tangents = hasTangent ? new Float32Array(vertTotal * 4) : null;
  const indices = vertTotal > 65535 ? new Uint32Array(idxTotal) : new Uint16Array(idxTotal);

  let vOff = 0;
  let iOff = 0;
  for (const g of parts) {
    const count = g.attributes.position.count;
    positions.set(g.attributes.position.array, vOff * 3);
    normals.set(g.attributes.normal.array, vOff * 3);
    uvs.set(g.attributes.uv.array, vOff * 2);
    colors.set(g.attributes.color.array, vOff * 3);
    extras.set(g.attributes.aExtra.array, vOff * 2);
    skinIndex.set(g.attributes.skinIndex.array, vOff * 4);
    skinWeight.set(g.attributes.skinWeight.array, vOff * 4);
    if (tangents && g.attributes.tangent) {
      tangents.set(g.attributes.tangent.array, vOff * 4);
    }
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
  merged.setAttribute('uv', new T.BufferAttribute(uvs, 2));
  merged.setAttribute('color', new T.BufferAttribute(colors, 3));
  merged.setAttribute('aExtra', new T.BufferAttribute(extras, 2));
  merged.setAttribute('skinIndex', new T.Uint16BufferAttribute(skinIndex, 4));
  merged.setAttribute('skinWeight', new T.Float32BufferAttribute(skinWeight, 4));
  if (tangents) {
    merged.setAttribute('tangent', new T.BufferAttribute(tangents, 4));
  }
  merged.setIndex(new T.BufferAttribute(indices, 1));
  merged.computeBoundingBox();
  merged.computeBoundingSphere();
  // Pad bounding sphere generously to cover raised arms, hip sway and head turns without frustum pop.
  if (merged.boundingSphere) merged.boundingSphere.radius += 0.65;
  return merged;
}

// ============================================================================
// Parametric Human Anatomy Mesh (~6,400 tris per archetype, zero seams)
// ============================================================================

function buildEarGeometry(side, metrics) {
  const H = metrics.H;
  const earY = 0.916 * H;
  const earX = side * (metrics.headRx * 0.94);
  const earZ = 0.008 * H;
  const earH = 0.036 * H;
  const earW = 0.019 * H;

  const segU = 10;
  const segV = 8;
  const stride = segU + 1;
  const vertCount = (segV + 1) * stride;
  const positions = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const colors = new Float32Array(vertCount * 3);
  const extras = new Float32Array(vertCount * 2);
  const skinIndex = new Uint16Array(vertCount * 4);
  const skinWeight = new Float32Array(vertCount * 4);

  // Build sculpted closed ear lobe/helix shell with concha cavity and helix rim.
  for (let v = 0; v <= segV; v++) {
    const vn = v / segV; // 0 = attached root inside skull, 1 = back/rim loop
    const angle = vn * TAU;
    const isOuter = Math.sin(angle);
    for (let u = 0; u <= segU; u++) {
      const un = u / segU; // 0 = bottom lobe -> 1 = top helix
      const theta = (un - 0.5) * Math.PI; // -pi/2..+pi/2
      const ovalY = Math.sin(theta) * earH * 0.5;
      // Wider at top helix, gently tucked at earlobe
      const widthProf = (0.72 + 0.35 * smoothstep(0, 0.7, un) - 0.15 * smoothstep(0.85, 1, un)) * earW;
      const radial = Math.cos(theta) * widthProf;

      // Profile across ear thickness (front face with concha hollow, thick helix rim, smooth back)
      const rimFactor = smoothstep(0.55, 1.0, Math.abs(Math.cos(theta))) * smoothstep(0.12, 0.95, un);
      const concha = Math.exp(-Math.pow((un - 0.45) / 0.25, 2)) * Math.exp(-Math.pow((vn - 0.25) / 0.16, 2));

      // Local coordinates: ly = up, lz = posterior (+Z), lx = lateral outward (+side)
      const zCurve = Math.sin(angle * 0.5) * radial;
      const thick = (0.0032 + 0.0022 * rimFactor) * H;
      const lxLocal = Math.sin(angle) * thick + zCurve * 0.34 - concha * 0.0035 * H;
      const lyLocal = ovalY + zCurve * 0.20;
      const lzLocal = zCurve * 0.92 + Math.cos(angle) * 0.0018 * H;

      // Tuck inner root cleanly inside the skull wall
      const rootTuck = Math.sin(angle * 0.5);
      const wx = earX + side * (lxLocal - (1 - rootTuck) * 0.005 * H);
      const wy = earY + lyLocal;
      const wz = earZ + lzLocal;

      const vi = v * stride + u;
      positions[vi * 3] = wx;
      positions[vi * 3 + 1] = wy;
      positions[vi * 3 + 2] = wz;
      uvs[vi * 2] = un;
      uvs[vi * 2 + 1] = vn;

      const ao = 1 - concha * 0.28 - (1 - rootTuck) * 0.18;
      colors[vi * 3] = ao;
      colors[vi * 3 + 1] = ao;
      colors[vi * 3 + 2] = ao;

      // High backlit SSS translucency on thin helix & lobe!
      extras[vi * 2] = 0.65 + 0.32 * rootTuck;
      extras[vi * 2 + 1] = 0.44;
      evalSkinWeights(wx, wy, wz, 'head', metrics, skinIndex, skinWeight, vi * 4);
    }
  }

  const indices = new Uint16Array(segV * segU * 6);
  let ptr = 0;
  for (let v = 0; v < segV; v++) {
    for (let u = 0; u < segU; u++) {
      const a = v * stride + u;
      const b = v * stride + u + 1;
      const c = (v + 1) * stride + u + 1;
      const d = (v + 1) * stride + u;
      if (side > 0) {
        indices[ptr++] = a;
        indices[ptr++] = c;
        indices[ptr++] = b;
        indices[ptr++] = a;
        indices[ptr++] = d;
        indices[ptr++] = c;
      } else {
        indices[ptr++] = a;
        indices[ptr++] = b;
        indices[ptr++] = c;
        indices[ptr++] = a;
        indices[ptr++] = c;
        indices[ptr++] = d;
      }
    }
  }

  const geom = new T.BufferGeometry();
  geom.setAttribute('position', new T.BufferAttribute(positions, 3));
  geom.setAttribute('uv', new T.BufferAttribute(uvs, 2));
  geom.setAttribute('color', new T.BufferAttribute(colors, 3));
  geom.setAttribute('aExtra', new T.BufferAttribute(extras, 2));
  geom.setAttribute('skinIndex', new T.Uint16BufferAttribute(skinIndex, 4));
  geom.setAttribute('skinWeight', new T.Float32BufferAttribute(skinWeight, 4));
  geom.setIndex(new T.BufferAttribute(indices, 1));
  geom.computeVertexNormals();
  return geom;
}

function buildHandGeometry(side, metrics) {
  const H = metrics.H;
  const g = metrics.girth;
  const isL = side < 0;
  const wri = isL ? metrics.joints[BONE.handL] : metrics.joints[BONE.handR];
  const { xH, yH, zH } = isL ? metrics.handBasisL : metrics.handBasisR;
  const handLen = metrics.handLen;
  const parts = [];

  const toWorld = (dx, dy, dz) =>
    wri
      .clone()
      .addScaledVector(xH, dx)
      .addScaledVector(yH, dy)
      .addScaledVector(zH, dz);

  // Sculpted anatomical palm seamlessly overlapping wrist -> metacarpal knuckle ridge
  const palmW = 0.0210 * H * (0.94 + 0.06 * g);
  const palmT = 0.0072 * H * (0.92 + 0.07 * g);
  const palmLen = handLen * 0.50;
  const palmPts = [
    toWorld(0, -0.015 * H, 0),
    toWorld(0, palmLen * 0.30, 0.002 * H),
    toWorld(0, palmLen * 0.68, 0.001 * H),
    toWorld(-0.001 * H, palmLen * 0.96, 0),
  ];
  parts.push(
    buildTube(
      palmPts,
      6,
      12,
      (t) => {
        const w = palmW * (0.72 + 0.34 * smoothstep(0, 0.65, t) - 0.10 * smoothstep(0.84, 1, t));
        const th = palmT * (1.28 - 0.34 * t + 0.12 * Math.sin(t * Math.PI));
        return { rn: th, rb: w };
      },
      metrics,
      isL ? 'handL' : 'handR',
      {
        refVec: zH,
        sculptFn(disp, theta, c, s, t) {
          const pad = smoothstep(0, 0.48, t) * (1 - smoothstep(0.48, 0.85, t));
          if (s > 0.15 && c < 0.25) disp[0] -= pad * 0.0034 * H * s;
          if (c < -0.4 && Math.abs(s) < 0.5) disp[0] += 0.0014 * H * Math.sin(t * Math.PI);
        },
        aoFn: (x, y, z, theta, t) => 0.90 + 0.10 * t,
        extraFn: (x, y, z, theta, t) => [0.22 + 0.25 * t, 0.48],
      },
    ),
  );

  // 4 distinct articulated slender fingers rooted cleanly inside the metacarpal knuckle bar
  const fingerSpecs = [
    { zOff: +0.0148 * H, yStart: palmLen * 0.88, len: handLen * 0.46, r: 0.0044 * H, curl: 0.22, splay: 0.03 },
    { zOff: +0.0046 * H, yStart: palmLen * 0.92, len: handLen * 0.51, r: 0.0046 * H, curl: 0.25, splay: 0.00 },
    { zOff: -0.0052 * H, yStart: palmLen * 0.88, len: handLen * 0.46, r: 0.0043 * H, curl: 0.28, splay: -0.02 },
    { zOff: -0.0144 * H, yStart: palmLen * 0.80, len: handLen * 0.37, r: 0.0037 * H, curl: 0.34, splay: -0.05 },
  ];
  const finReg = isL ? 'fingersL' : 'fingersR';
  for (const f of fingerSpecs) {
    const rBase = f.r * (0.94 + 0.06 * g);
    const L = f.len;
    const c1 = f.curl;
    const pts = [
      toWorld(0, f.yStart - 0.010 * H, f.zOff),
      toWorld(-0.0018 * H, f.yStart + L * 0.38, f.zOff + L * f.splay * 0.4),
      toWorld(-0.0058 * H - c1 * L * 0.20, f.yStart + L * 0.72, f.zOff + L * f.splay * 0.75),
      toWorld(-0.0105 * H - c1 * L * 0.44, f.yStart + L * 0.96, f.zOff + L * f.splay),
    ];
    parts.push(
      buildTube(
        pts,
        5,
        6,
        (t) => {
          const baseFlare = 1 + 0.14 * (1 - smoothstep(0, 0.22, t));
          const knuck = 1 + 0.07 * gauss(t, 0.38, 0.08) + 0.05 * gauss(t, 0.72, 0.07);
          const taper = (1 - 0.32 * t) * baseFlare;
          return { rn: rBase * taper * knuck * 0.92, rb: rBase * taper * knuck };
        },
        metrics,
        finReg,
        {
          refVec: xH,
          aoFn: (x, y, z, theta, t) => 0.86 + 0.14 * smoothstep(0, 0.45, t),
          extraFn: (x, y, z, theta, t) => [0.45 + 0.35 * t, 0.46],
        },
      ),
    );
  }

  // Opposable thumb rooted deeply into the thenar eminence so zero gap exists at base
  const thumbReg = isL ? 'thumbL' : 'thumbR';
  const rThumb = 0.0054 * H * (0.94 + 0.06 * g);
  const tL = handLen * 0.39;
  const thumbPts = [
    toWorld(-0.001 * H, palmLen * 0.08, palmW * 0.28),
    toWorld(-0.006 * H, palmLen * 0.38, palmW * 0.92),
    toWorld(-0.011 * H, palmLen * 0.66 + tL * 0.22, palmW * 1.24),
    toWorld(-0.015 * H, palmLen * 0.84 + tL * 0.40, palmW * 1.32),
  ];
  parts.push(
    buildTube(
      thumbPts,
      5,
      7,
      (t) => {
        const taper = 1.18 - 0.42 * t + 0.06 * gauss(t, 0.56, 0.10);
        return { rn: rThumb * taper * 0.90, rb: rThumb * taper };
      },
      metrics,
      thumbReg,
      {
        refVec: xH,
        aoFn: (x, y, z, theta, t) => 0.88 + 0.12 * t,
        extraFn: (x, y, z, theta, t) => [0.40 + 0.35 * t, 0.46],
      },
    ),
  );

  return parts;
}

function buildBodyGeometry(metrics) {
  const H = metrics.H;
  const m = metrics.m;
  const b = metrics.b;
  const g = metrics.girth;
  const parts = [];

  // --------------------------------------------------------------------------
  // 1. Continuous anatomical Pelvis -> Torso -> Trapezius -> Neck -> Head/Face
  //    44 radial segments (front-warped) x 48 sculpted rings (~4,100 tris)
  // --------------------------------------------------------------------------
  const hRx = metrics.headRx;
  const hRz = metrics.headRz;
  const nRx = metrics.neckRx;
  const nRz = metrics.neckRz;
  const cRx = metrics.chestRx;
  const cRz = metrics.chestRz;
  const wRx = metrics.waistRx;
  const wRz = metrics.waistRz;
  const pRx = metrics.hipRx;
  const pRz = metrics.hipRz;
  const shX = metrics.shX;

  // Natural human S-curve spine offsets (cz: +Z posterior, -Z anterior)
  const rings = [
    // Pelvis / glutes
    { y: 0.448 * H, rx: 0, rz: 0, cz: 0.010 * H },
    { y: 0.460 * H, rx: pRx * 0.76, rz: pRz * 0.78, cz: 0.012 * H },
    { y: 0.482 * H, rx: pRx * 0.97, rz: pRz * 1.00, cz: 0.016 * H },
    { y: 0.506 * H, rx: pRx * 1.01, rz: pRz * 0.98, cz: 0.012 * H },
    { y: 0.532 * H, rx: pRx * 0.95, rz: pRz * 0.89, cz: 0.005 * H },
    // Lower abdomen / iliac crest -> waist
    { y: 0.562 * H, rx: mix(pRx * 0.86, wRx * 1.04, 0.5), rz: mix(pRz * 0.84, wRz * 1.02, 0.5), cz: -0.001 * H },
    { y: 0.592 * H, rx: wRx * 1.02, rz: wRz * 1.00, cz: -0.005 * H },
    { y: 0.620 * H, rx: wRx * 0.98, rz: wRz * 0.98, cz: -0.004 * H },
    // Ribcage taper -> lower chest
    { y: 0.652 * H, rx: mix(wRx, cRx, 0.46), rz: mix(wRz, cRz, 0.52), cz: 0.000 * H },
    { y: 0.686 * H, rx: mix(wRx, cRx, 0.82), rz: cRz * 0.96, cz: 0.004 * H },
    // Chest / Bust
    { y: 0.718 * H, rx: cRx * 1.00, rz: cRz * 1.03, cz: 0.006 * H },
    { y: 0.748 * H, rx: cRx * 1.05, rz: cRz * 1.01, cz: 0.008 * H },
    // Axilla / Upper chest / Clavicles / Shoulder shelf
    { y: 0.778 * H, rx: mix(cRx, shX * 1.06, 0.65), rz: cRz * 0.93, cz: 0.010 * H },
    { y: 0.802 * H, rx: shX * 1.02, rz: cRz * 0.80, cz: 0.010 * H },
    // Trapezius slope into neck base
    { y: 0.818 * H, rx: shX * 0.72, rz: cRz * 0.64, cz: 0.008 * H },
    { y: 0.832 * H, rx: mix(nRx * 1.32, shX * 0.44, 0.5), rz: nRz * 1.24, cz: 0.004 * H },
    // Neck (tilted slightly forward naturally)
    { y: 0.846 * H, rx: nRx * 1.04, rz: nRz * 1.06, cz: 0.000 * H },
    { y: 0.860 * H, rx: nRx * 0.96, rz: nRz * 0.99, cz: -0.004 * H },
    { y: 0.872 * H, rx: nRx * 1.02, rz: nRz * 1.08, cz: -0.007 * H },
    // Under-chin / jaw & nuchal hollow transition
    { y: 0.879 * H, rx: hRx * 0.64, rz: hRz * 0.70, cz: -0.012 * H },
    { y: 0.886 * H, rx: hRx * 0.78, rz: hRz * 0.82, cz: -0.010 * H },
    // Dense facial rings aligned directly on chin, lips, mouth line, nose, eyes, eyelids & brow ridge
    { y: 0.892 * H, rx: hRx * 0.85, rz: hRz * 0.87, cz: -0.008 * H },
    { y: 0.8975 * H, rx: hRx * 0.89, rz: hRz * 0.90, cz: -0.006 * H },
    { y: 0.903 * H, rx: hRx * 0.92, rz: hRz * 0.92, cz: -0.005 * H },
    { y: 0.910 * H, rx: hRx * 0.95, rz: hRz * 0.95, cz: -0.003 * H },
    { y: 0.9165 * H, rx: hRx * 0.98, rz: hRz * 0.98, cz: -0.001 * H },
    { y: 0.924 * H, rx: hRx * 0.99, rz: hRz * 1.00, cz: 0.001 * H },
    { y: 0.931 * H, rx: hRx * 0.99, rz: hRz * 1.01, cz: 0.002 * H },
    { y: 0.936 * H, rx: hRx * 0.99, rz: hRz * 1.02, cz: 0.003 * H },
    { y: 0.941 * H, rx: hRx * 1.00, rz: hRz * 1.03, cz: 0.004 * H },
    { y: 0.947 * H, rx: hRx * 1.00, rz: hRz * 1.03, cz: 0.004 * H },
    // Forehead / temples / parietal dome
    { y: 0.955 * H, rx: hRx * 1.00, rz: hRz * 1.02, cz: 0.004 * H },
    { y: 0.966 * H, rx: hRx * 0.96, rz: hRz * 0.98, cz: 0.003 * H },
    { y: 0.978 * H, rx: hRx * 0.86, rz: hRz * 0.89, cz: 0.002 * H },
    { y: 0.988 * H, rx: hRx * 0.66, rz: hRz * 0.70, cz: 0.001 * H },
    { y: 0.996 * H, rx: hRx * 0.36, rz: hRz * 0.38, cz: 0.000 * H },
    { y: 1.000 * H, rx: 0, rz: 0, cz: 0.000 * H },
  ];

  const torsoHeadGeom = buildLoft(rings, 44, metrics, 'torso', {
    frontWarp: true,
    uvScaleU: 4,
    uvScaleV: 8,
    sculptFn(out, phi, sinP, cosP) {
      const y = out[1];
      const yH = y / H;
      const front = clamp(-cosP, 0, 1); // 1 at front (-Z)
      const back = clamp(cosP, 0, 1); // 1 at back (+Z)
      const absSin = Math.abs(sinP);

      // --- Glutes & Gluteal Cleft (yH ~ 0.46..0.54) ---
      if (yH < 0.56) {
        const gluteV = gauss(yH, 0.494, 0.032);
        const buttCheek = back * back * (0.28 + 0.72 * smoothstep(0.05, 0.48, absSin));
        const cleft = Math.exp(-Math.pow(absSin / 0.14, 2)) * back;
        out[2] += gluteV * ((0.017 + 0.005 * (1 - m) + 0.004 * b) * buttCheek - 0.009 * cleft) * H;
        // Flatten anterior pelvis slightly
        if (cosP < 0) out[2] += 0.005 * H * front * gluteV;
      }

      // --- Torso super-ellipse cross-section, Spine furrow, Scapulae, Chest/Bust, Clavicles ---
      if (yH >= 0.55 && yH <= 0.855) {
        // Slightly squarer athletic torso cross-section (not a pure round oval)
        const s2 = Math.sin(2 * phi);
        const torsoBand = gauss(yH, 0.72, 0.11);
        const boxiness = 1 + (0.045 + 0.025 * m) * s2 * s2 * torsoBand;
        out[0] *= boxiness;
        out[2] *= boxiness;

        // Spine furrow down the center of the back
        const spineBand = smoothstep(0.56, 0.62, yH) * (1 - smoothstep(0.79, 0.84, yH));
        const spineGroove = Math.exp(-Math.pow(absSin / 0.16, 2)) * back * spineBand;
        out[2] -= 0.0065 * H * spineGroove;

        // Scapulae (shoulder blades) subtle fullness on upper back
        const scapV = gauss(yH, 0.755, 0.042);
        const scapSide = gauss(absSin, 0.56, 0.24) * back;
        out[2] += 0.0075 * H * scapV * scapSide;

        // Subtle belly fullness for heavy build
        if (b > 0) {
          const belly = gauss(yH, 0.605, 0.055) * front * front;
          out[2] -= 0.018 * H * b * belly;
        }

        // Chest: Male pectorals vs Female natural bust
        if (m > 0.5) {
          const pecV = gauss(yH, 0.735, 0.036);
          const pecSide = smoothstep(0.06, 0.35, absSin) * (1 - smoothstep(0.78, 0.98, absSin)) * front;
          out[2] -= (0.011 + 0.003 * b) * H * pecV * pecSide;
          // Sternum dip
          out[2] += 0.0035 * H * pecV * Math.exp(-Math.pow(absSin / 0.14, 2)) * front;
        } else {
          const bustV = gauss(yH, 0.712, 0.032);
          const bustLobe = gauss(absSin, 0.38, 0.25) * front * front;
          const underShelf = gauss(yH, 0.674, 0.016) * front;
          out[2] -= (0.026 + 0.005 * b) * H * bustV * bustLobe;
          out[2] += 0.004 * H * underShelf * bustLobe;
        }

        // Clavicle ridge on upper anterior chest
        const clavV = gauss(yH, 0.812 - 0.008 * absSin, 0.010);
        const clavS = smoothstep(0.10, 0.30, absSin) * (1 - smoothstep(0.76, 0.96, absSin)) * front;
        out[2] -= 0.0045 * H * clavV * clavS;

        // Trapezius slope ridge rising slightly toward neck from behind
        const trapV = gauss(yH, 0.822, 0.022);
        const trapBack = smoothstep(0.25, 0.85, absSin) * (0.4 + 0.6 * back);
        out[1] += 0.006 * H * trapV * trapBack;
      }

      // --- Neck sternocleidomastoid & subtle larynx ---
      if (yH >= 0.832 && yH <= 0.880) {
        const neckBand = gauss(yH, 0.855, 0.018);
        const scm = gauss(absSin, 0.42, 0.18) * front * neckBand;
        out[2] -= 0.0024 * H * scm;
        if (m > 0.5) {
          const adam = gauss(yH, 0.858, 0.006) * Math.exp(-Math.pow(absSin / 0.18, 2)) * front;
          out[2] -= 0.0028 * H * adam;
        }
      }

      // --- Skull, Jaw, Chin, Lips, Nose, Eye Sockets, Brow Ridge, Occiput (yH >= 0.872) ---
      if (yH >= 0.870) {
        // Taper submental area cleanly under jaw/chin (front stays forward, back nuchal tucks in)
        if (yH < 0.896) {
          const nuchal = gauss(yH, 0.880, 0.010) * back;
          out[2] -= 0.012 * H * nuchal; // crisp hollow under occiput
          // Jaw width: squarer/wider on male, tapered on female
          const jawAngle = gauss(yH, 0.890, 0.010) * gauss(absSin, 0.82, 0.22);
          out[0] *= 1 + (0.06 * m - 0.04 * (1 - m)) * jawAngle;
        }

        // Chin / Mentum projection & submental fold
        const chinV = gauss(yH, 0.880, 0.009);
        const chinCenter = Math.exp(-Math.pow(absSin / 0.28, 2)) * front;
        out[2] -= (0.0075 + 0.0025 * m) * H * chinV * chinCenter;
        const mentolabial = gauss(yH, 0.887, 0.0045) * chinCenter;
        out[2] += 0.0028 * H * mentolabial;

        // Lips (lower & upper) with subtle mouth parting crease
        const mouthCenter = Math.exp(-Math.pow(absSin / 0.28, 2)) * front;
        const lowerLip = gauss(yH, 0.893, 0.0042) * mouthCenter;
        const mouthLine = gauss(yH, 0.8975, 0.0024) * mouthCenter;
        const upperLip = gauss(yH, 0.9015, 0.0040) * mouthCenter;
        out[2] -= 0.0048 * H * lowerLip;
        out[2] += 0.0024 * H * mouthLine;
        out[2] -= 0.0052 * H * upperLip;

        // Nose: nasion indent -> straight/aquiline bridge -> crisp nose tip -> nostrils (alae) -> philtrum tuck
        const noseLine = Math.exp(-Math.pow(absSin / 0.145, 2)) * front;
        const noseBridge = smoothstep(0.908, 0.918, yH) * (1 - smoothstep(0.929, 0.941, yH));
        const noseTip = gauss(yH, 0.916, 0.0068) * Math.exp(-Math.pow(absSin / 0.16, 2)) * front;
        const nostrils = gauss(yH, 0.913, 0.0050) * gauss(absSin, 0.19, 0.09) * front;
        const subnasale = gauss(yH, 0.9065, 0.0038) * Math.exp(-Math.pow(absSin / 0.18, 2)) * front;
        out[2] -= (0.011 * noseBridge * noseLine + (0.0125 + 0.002 * m) * noseTip + 0.0042 * nostrils) * H;
        out[2] += 0.0032 * H * subnasale;

        // Orbital eye sockets (soft natural depth) with subtle convex upper/lower eyelid & eyeball fullness
        const eyeV = gauss(yH, 0.9355, 0.0095);
        const eyeSide = gauss(absSin, 0.31, 0.14) * front;
        const eyeball = gauss(yH, 0.9355, 0.0042) * gauss(absSin, 0.305, 0.075) * front;
        const upperLid = gauss(yH, 0.9395, 0.0026) * gauss(absSin, 0.31, 0.095) * front;
        out[2] += (0.0048 * eyeV * eyeSide - 0.0022 * eyeball - 0.0012 * upperLid) * H;

        // Cheekbones (zygomatic arch) below outer eye corners
        const cheekV = gauss(yH, 0.922, 0.011);
        const cheekSide = gauss(absSin, 0.62, 0.22) * (0.5 + 0.5 * front);
        out[0] *= 1 + 0.055 * cheekV * cheekSide;
        out[2] -= 0.0035 * H * cheekV * cheekSide * front;

        // Brow ridge (stronger on male) & slight glabella indent
        const browV = gauss(yH, 0.947, 0.0085);
        const browSpan = smoothstep(0.05, 0.55, 1 - absSin * 0.7) * front;
        out[2] -= (0.0045 + 0.0032 * m) * H * browV * browSpan;

        // Slight temple hollow above cheekbones
        const templeV = gauss(yH, 0.950, 0.014);
        const templeSide = gauss(absSin, 0.88, 0.16);
        out[0] *= 1 - 0.032 * templeV * templeSide;

        // Natural occipital curve on back of skull
        const occip = gauss(yH, 0.936, 0.028) * back * back;
        out[2] += 0.007 * H * occip;
      }
    },
    aoFn(x, y, z, phi, sinP, cosP) {
      const yH = y / H;
      const front = clamp(-cosP, 0, 1);
      const back = clamp(cosP, 0, 1);
      const absSin = Math.abs(sinP);
      let r = 1.0;
      let gC = 1.0;
      let bC = 1.0;

      // Subtle facial features aligned directly on dedicated face vertex rings (eyebrows, eyes/lids, nostrils, lips)
      if (yH > 0.87 && front > 0.25) {
        // Eyebrow arch along brow ridge (yH ~ 0.947)
        const browY = 0.947 - 0.0025 * Math.pow(absSin - 0.30, 2) * 10;
        const brow = gauss(yH, browY, 0.0038) * smoothstep(0.08, 0.17, absSin) * (1 - smoothstep(0.48, 0.62, absSin)) * front;
        // Eye socket, upper lash line & dark iris/pupil center (yH ~ 0.936)
        const eyeSocket = gauss(yH, 0.936, 0.009) * gauss(absSin, 0.31, 0.14) * front;
        const eyeLash = gauss(yH, 0.9375, 0.0032) * gauss(absSin, 0.31, 0.105) * front;
        const iris = gauss(yH, 0.9355, 0.0034) * gauss(absSin, 0.30, 0.055) * front;
        // Nostril shadow under alae (yH ~ 0.910)
        const nostril = gauss(yH, 0.910, 0.0038) * gauss(absSin, 0.16, 0.08) * front;
        // Natural lip vermilion tone & mouth parting crease (yH ~ 0.8975)
        const lips = gauss(yH, 0.8975, 0.0062) * Math.exp(-Math.pow(absSin / 0.24, 2)) * front;
        const mouthLine = gauss(yH, 0.8975, 0.0028) * Math.exp(-Math.pow(absSin / 0.23, 2)) * front;
        // Subtle warm cheek & nose blush
        const blush = (gauss(yH, 0.922, 0.015) * gauss(absSin, 0.45, 0.25) + gauss(yH, 0.917, 0.010) * Math.exp(-Math.pow(absSin / 0.18, 2))) * front;

        const dark = 0.44 * brow + 0.10 * eyeSocket + 0.34 * eyeLash + 0.36 * iris + 0.22 * nostril + 0.22 * mouthLine;
        const k = clamp(1 - dark, 0.32, 1.0);
        r *= k * (1 + 0.05 * blush + 0.05 * lips);
        gC *= k * (1 - 0.04 * blush - 0.18 * lips);
        bC *= k * (1 - 0.05 * blush - 0.18 * lips);
      }

      // Under-chin, neck, spine & gluteal crease ambient occlusion
      const bodyShade =
        0.16 * gauss(yH, 0.874, 0.012) * (0.4 + 0.6 * front) +
        0.10 * gauss(yH, 0.72, 0.10) * Math.exp(-Math.pow(absSin / 0.16, 2)) * back +
        0.12 * gauss(yH, 0.49, 0.03) * Math.exp(-Math.pow(absSin / 0.15, 2)) * back;
      const ao = clamp(1 - bodyShade, 0.68, 1.0);
      return [clamp(r * ao, 0.18, 1.08), clamp(gC * ao, 0.16, 1.04), clamp(bC * ao, 0.16, 1.04)];
    },
    extraFn(x, y, z, phi, sinP, cosP) {
      // aExtra.x = SSS backlit translucency thickness (nose tip/wings high, face medium, torso low)
      // aExtra.y = skin roughness (oilier T-zone ~0.38, softer cheeks/neck/body ~0.52)
      const yH = y / H;
      const front = clamp(-cosP, 0, 1);
      const absSin = Math.abs(sinP);
      const noseMask = gauss(yH, 0.916, 0.010) * Math.exp(-Math.pow(absSin / 0.22, 2)) * front;
      const faceMask = smoothstep(0.875, 0.91, yH) * front;
      const sss = clamp(0.06 + 0.14 * faceMask + 0.62 * noseMask, 0, 1);
      const tZone = (gauss(yH, 0.955, 0.016) + noseMask) * Math.exp(-Math.pow(absSin / 0.35, 2)) * front;
      const rough = clamp(0.52 - 0.13 * clamp(tZone, 0, 1), 0.36, 0.58);
      return [sss, rough];
    },
  });
  parts.push(torsoHeadGeom);

  // --------------------------------------------------------------------------
  // 2. Sculpted 3D Ears (left & right)
  // --------------------------------------------------------------------------
  parts.push(buildEarGeometry(-1, metrics));
  parts.push(buildEarGeometry(1, metrics));

  // --------------------------------------------------------------------------
  // 3. Anatomical Legs (thigh quadriceps/hamstring -> knee -> asymmetric calf -> ankle)
  // --------------------------------------------------------------------------
  for (const side of [-1, 1]) {
    const isL = side < 0;
    const jHip = metrics.joints[isL ? BONE.thighL : BONE.thighR];
    const jKnee = metrics.joints[isL ? BONE.shinL : BONE.shinR];
    const jAnkle = metrics.joints[isL ? BONE.footL : BONE.footR];
    const reg = isL ? 'legL' : 'legR';

    const pts = [
      new T.Vector3(jHip.x * 0.88, jHip.y + 0.032 * H, jHip.z + 0.004 * H),
      new T.Vector3(mix(jHip.x, jKnee.x, 0.42), 0.395 * H, -0.002 * H),
      new T.Vector3(jKnee.x, jKnee.y, jKnee.z),
      new T.Vector3(mix(jKnee.x, jAnkle.x, 0.44), 0.185 * H, 0.008 * H),
      new T.Vector3(jAnkle.x, jAnkle.y, jAnkle.z),
      new T.Vector3(jAnkle.x, 0.018 * H, jAnkle.z - 0.010 * H),
    ];

    const thighR = (0.040 - 0.001 * m + 0.0055 * b) * H;
    const kneeR = (0.027 - 0.0005 * m + 0.0025 * b) * H;
    const calfR = (0.029 + 0.001 * m + 0.0038 * b) * H;
    const ankleR = (0.0175 + 0.0008 * m + 0.0016 * b) * H;

    parts.push(
      buildTube(
        pts,
        10,
        10,
        (t) => {
          // t=0 hip, t~0.48 knee, t~0.70 calf peak, t~0.92 ankle
          let r;
          if (t < 0.48) {
            r = mix(thighR, kneeR, smoothstep(0.05, 0.48, t));
          } else if (t < 0.70) {
            r = mix(kneeR, calfR, smoothstep(0.48, 0.68, t));
          } else {
            r = mix(calfR, ankleR, smoothstep(0.68, 0.94, t));
          }
          return { rn: r * 1.04, rb: r * 0.96 };
        },
        metrics,
        reg,
        {
          refVec: new T.Vector3(0, 0, -1),
          sculptFn(disp, theta, c, s, t) {
            // c ~ anterior (-Z) or posterior depending on refVec; add patella + gastrocnemius + Achilles
            const patella = gauss(t, 0.48, 0.045) * clamp(-c, 0, 1);
            const popliteal = gauss(t, 0.49, 0.05) * clamp(c, 0, 1);
            const gastroc = gauss(t, 0.67, 0.09) * clamp(c, 0, 1);
            const achilles = gauss(t, 0.88, 0.06) * clamp(c, 0, 1);
            disp[0] += (-0.0045 * patella - 0.005 * popliteal + 0.0065 * gastroc - 0.004 * achilles) * H;
          },
          aoFn: (x, y, z, theta, t) => 0.88 + 0.12 * smoothstep(0, 0.25, t),
          extraFn: () => [0.08, 0.54],
        },
      ),
    );
  }

  // --------------------------------------------------------------------------
  // 4. Anatomical Arms (deltoid cap -> bicep/tricep -> elbow -> forearm -> wrist)
  // --------------------------------------------------------------------------
  for (const side of [-1, 1]) {
    const isL = side < 0;
    const jSh = metrics.joints[isL ? BONE.upperArmL : BONE.upperArmR];
    const jElb = metrics.joints[isL ? BONE.lowerArmL : BONE.lowerArmR];
    const jWri = metrics.joints[isL ? BONE.handL : BONE.handR];
    const uDir = isL ? metrics.uDirL : metrics.uDirR;
    const reg = isL ? 'armL' : 'armR';

    // Start cleanly inside the shoulder socket; keep upper-shoulder radius trim so sleeves cover with zero poke-through!
    const pts = [
      jSh.clone().add(new T.Vector3(-side * 0.020 * H, -0.014 * H, 0)),
      jSh.clone().addScaledVector(uDir, 0.026 * H).add(new T.Vector3(0, -0.005 * H, 0)),
      jSh.clone().lerp(jElb, 0.55),
      jElb.clone(),
      jElb.clone().lerp(jWri, 0.36),
      jWri.clone(),
    ];

    const deltoidR = (0.0255 + 0.003 * m + 0.004 * b) * H;
    const bicepR = (0.0245 + 0.0032 * m + 0.004 * b) * H;
    const elbowR = (0.0200 + 0.0018 * m + 0.0024 * b) * H;
    const forearmR = (0.0220 + 0.0026 * m + 0.0030 * b) * H;
    const wristR = (0.0145 + 0.0012 * m + 0.0014 * b) * H;

    parts.push(
      buildTube(
        pts,
        15,
        14,
        (t) => {
          let r;
          if (t < 0.16) {
            r = mix(deltoidR * 0.80, deltoidR * 1.00, smoothstep(0, 0.16, t));
          } else if (t < 0.54) {
            r = mix(deltoidR * 0.98, elbowR, smoothstep(0.16, 0.54, t)) + bicepR * 0.13 * gauss(t, 0.34, 0.10);
          } else if (t < 0.68) {
            r = mix(elbowR, forearmR, smoothstep(0.54, 0.67, t));
          } else {
            r = mix(forearmR, wristR, smoothstep(0.67, 1.0, t));
          }
          const flat = smoothstep(0.60, 1.0, t);
          return { rn: r * (1 - 0.14 * flat), rb: r * (1 + 0.08 * flat) };
        },
        metrics,
        reg,
        {
          capStart: false,
          refVec: new T.Vector3(0, 0, -1),
          aoFn: (x, y, z, theta, t) => 0.85 + 0.15 * smoothstep(0.05, 0.28, t),
          extraFn: (x, y, z, theta, t) => [0.10 + 0.12 * smoothstep(0.6, 1.0, t), 0.50],
        },
      ),
    );

    // 5. Real 5-finger Hand
    parts.push(...buildHandGeometry(side, metrics));
  }

  return mergeSkinnedGeometries(parts);
}

// ============================================================================
// Stage 2: Separate Skinned Clothing Layers (thickness, folds, wrinkles, drape)
// ============================================================================

// Shared helper: smooth closed sleeve along bind-pose arm with compression folds & turned cuff.
function buildGarmentSleeve(side, metrics, style, foldSeed) {
  const H = metrics.H;
  const isL = side < 0;
  const jSh = metrics.joints[isL ? BONE.upperArmL : BONE.upperArmR];
  const jElb = metrics.joints[isL ? BONE.lowerArmL : BONE.lowerArmR];
  const jWri = metrics.joints[isL ? BONE.handL : BONE.handR];
  const uDir = isL ? metrics.uDirL : metrics.uDirR;
  const lDir = isL ? metrics.lDirL : metrics.lDirR;
  const reg = isL ? 'armL' : 'armR';

  const isTee = style === 'tee';
  const isBomber = style === 'bomber';
  const isHoodie = style === 'hoodie-down' || style === 'hoodie-up';
  const isCoat = style === 'coat';

  const ease = isBomber ? 1.26 : isHoodie ? 1.22 : isCoat ? 1.20 : 1.15;
  const shBaseR = (0.0325 + 0.003 * metrics.m + 0.004 * metrics.b) * H * ease;
  const elbBaseR = (0.025 + 0.002 * metrics.m + 0.003 * metrics.b) * H * ease;
  const wriBaseR = (0.0195 + 0.0014 * metrics.m + 0.0018 * metrics.b) * H * (isCoat ? 1.22 : isBomber || isHoodie ? 0.96 : 1.12);

  // Smooth tailored shoulder cap tucked gently into torso slope (no ridge bump, no skin poke-through)
  const pts = isTee
    ? [
        jSh.clone().add(new T.Vector3(-side * 0.028 * H, -0.011 * H, 0.003 * H)),
        jSh.clone().addScaledVector(uDir, 0.024 * H).add(new T.Vector3(0, -0.003 * H, 0)),
        jSh.clone().addScaledVector(uDir, 0.068 * H),
        jSh.clone().addScaledVector(uDir, 0.108 * H),
        jSh.clone().addScaledVector(uDir, 0.102 * H),
      ]
    : [
        jSh.clone().add(new T.Vector3(-side * 0.028 * H, -0.011 * H, 0.003 * H)),
        jSh.clone().addScaledVector(uDir, 0.030 * H).add(new T.Vector3(0, -0.003 * H, 0)),
        jSh.clone().lerp(jElb, 0.56),
        jElb.clone(),
        jElb.clone().lerp(jWri, 0.45),
        jElb.clone().lerp(jWri, 0.84),
        jWri.clone().addScaledVector(lDir, -0.004 * H),
        jWri.clone().addScaledVector(lDir, -0.012 * H),
      ];

  const tubSegs = isTee ? 10 : 18;
  const radSegs = isTee ? 12 : 14;
  const phase = foldSeed * 1.7 + (isL ? 0 : 2.1);

  return buildTube(
    pts,
    tubSegs,
    radSegs,
    (t) => {
      if (isTee) {
        if (t > 0.92) {
          const r = mix(shBaseR * 0.86, shBaseR * 0.70, (t - 0.92) / 0.08);
          return { rn: r, rb: r };
        }
        const r = mix(shBaseR * 0.92, shBaseR * 0.86, t);
        return { rn: r * 1.00, rb: r * 0.96 };
      }
      if (t > 0.94) {
        const r = mix(wriBaseR, wriBaseR * 0.76, (t - 0.94) / 0.06);
        return { rn: r, rb: r };
      }
      let r;
      if (t < 0.48) {
        r = mix(shBaseR * 0.92, elbBaseR, smoothstep(0.06, 0.48, t));
      } else if (t < 0.84) {
        r = mix(elbBaseR, wriBaseR * (isBomber ? 1.32 : isHoodie ? 1.22 : 1.06), smoothstep(0.48, 0.84, t));
      } else {
        const cuffT = smoothstep(0.84, 0.92, t);
        const preCuff = wriBaseR * (isBomber ? 1.32 : isHoodie ? 1.22 : 1.06);
        r = mix(preCuff, wriBaseR, cuffT);
      }
      return { rn: r * 1.00, rb: r * 0.96 };
    },
    metrics,
    reg,
    {
      capStart: true,
      capEnd: false,
      refVec: new T.Vector3(0, 0, -1),
      uvScaleU: 2.5,
      uvScaleV: isTee ? 1.5 : 4.5,
      sculptFn(disp, theta, c, s, t) {
        if (isTee) {
          // Subtle gravity drape at bottom of short sleeve
          const drape = smoothstep(0.45, 0.92, t) * (1 - smoothstep(0.92, 1.0, t));
          const wave = 1 + 0.045 * drape * Math.sin(theta * 4 + phase);
          disp[0] *= wave;
          disp[1] *= wave;
          return;
        }
        // 1. Armpit compression creases (t ~ 0.08..0.24)
        const pit = gauss(t, 0.15, 0.065);
        const pitFold = pit * 0.055 * Math.sin(t * 42 + theta * 2 + phase);
        // 2. Inner elbow compression folds (anterior flexor side c < 0, t ~ 0.40..0.60)
        const elbow = gauss(t, 0.50, 0.085);
        const innerSide = 0.35 + 0.65 * smoothstep(-0.2, 0.85, -c);
        const elbowFold = elbow * innerSide * (0.075 * Math.sin(t * 58 + phase) + 0.035 * Math.sin(t * 95 + theta * 2));
        // 3. Blouson gather folds above ribbed wrist cuff (bomber/hoodie)
        let cuffGather = 0;
        if (isBomber || isHoodie) {
          cuffGather = gauss(t, 0.80, 0.055) * 0.065 * (0.5 + 0.5 * Math.sin(t * 50 + theta * 3 + phase));
        }
        // 4. Fine knit ribs on ribbed cuff (t > 0.85)
        let rib = 0;
        if ((isBomber || isHoodie) && t > 0.85 && t < 0.95) {
          rib = 0.022 * Math.sin(theta * 24);
        }
        // 5. Bomber horizontal quilted puff panels
        let quilt = 0;
        if (isBomber && t > 0.12 && t < 0.84) {
          quilt = 0.032 * Math.sin(t * Math.PI * 10);
        }
        const scale = 1 + pitFold + elbowFold + cuffGather + rib + quilt;
        disp[0] *= scale;
        disp[1] *= scale;
      },
      aoFn(x, y, z, theta, t) {
        if ((isTee && t > 0.92) || (!isTee && t > 0.94)) return 0.42; // dark cuff interior
        if (!isTee) {
          const elbowCrease = gauss(t, 0.50, 0.075) * (0.5 - 0.5 * Math.sin(t * 58 + phase));
          const cuffCrease = (isBomber || isHoodie) ? gauss(t, 0.85, 0.025) * 0.16 : 0;
          return clamp(0.96 - 0.16 * elbowCrease - cuffCrease, 0.68, 1.0);
        }
        return 0.95;
      },
      extraFn(x, y, z, theta, t) {
        // aExtra.x = 1 on ribbed knit cuff/collar, 0 on main fabric
        const isRib = !isTee && (isBomber || isHoodie) && t > 0.85 ? 1 : 0;
        return [isRib, 0.5];
      },
    },
  );
}

function buildTopGeometry(metrics, style, foldSeed) {
  const H = metrics.H;
  const parts = [];
  const isHoodie = style === 'hoodie-down' || style === 'hoodie-up';
  const isBomber = style === 'bomber';
  const isCoat = style === 'coat';
  const isTee = style === 'tee';

  const easeX = isBomber ? 0.022 * H : isCoat ? 0.019 * H : isHoodie ? 0.018 * H : 0.014 * H;
  const easeZ = isBomber ? 0.024 * H : isCoat ? 0.019 * H : isHoodie ? 0.019 * H : 0.015 * H;
  const hemY = isCoat ? 0.355 * H : isBomber ? 0.520 * H : isTee ? 0.492 * H : 0.488 * H;
  const collarY = isBomber || isCoat ? 0.855 * H : isHoodie ? 0.844 * H : 0.832 * H;
  const phase = foldSeed * 2.3;

  const cRx = metrics.chestRx + easeX;
  const cRz = metrics.chestRz + easeZ;
  const wRx = metrics.waistRx + easeX * (isBomber ? 1.22 : isCoat ? 1.35 : isHoodie ? 1.28 : 1.22);
  const wRz = metrics.waistRz + easeZ * (isBomber ? 1.26 : isCoat ? 1.32 : isHoodie ? 1.30 : 1.22);
  // Guarantee hip hem clears both jeans and cargo pants waistband/pelvis cleanly with zero poke-through!
  const pRx = metrics.hipRx + easeX * (isCoat ? 1.48 : isBomber ? 1.08 : 1.36);
  const pRz = metrics.hipRz + easeZ * (isCoat ? 1.44 : isBomber ? 1.12 : 1.36);
  const shX = metrics.shX + easeX * 0.82;

  const rings = [];
  // Turned-in bottom hem thickness lip
  const hemThick = isCoat ? 0.008 * H : isBomber || isHoodie ? 0.007 * H : 0.004 * H;
  const hemRx = isCoat ? pRx * 1.12 : isBomber ? Math.max(wRx * 0.96, metrics.hipRx + 0.018 * H) : pRx * 1.02;
  const hemRz = isCoat ? pRz * 1.10 : isBomber ? Math.max(wRz * 0.98, metrics.hipRz + 0.018 * H) : pRz * 1.02;

  rings.push({ y: hemY + 0.012 * H, rx: Math.max(0.02, hemRx - hemThick), rz: Math.max(0.02, hemRz - hemThick), cz: 0.006 * H, lip: true });
  rings.push({ y: hemY, rx: hemRx, rz: hemRz, cz: 0.007 * H, hem: true });

  if (isCoat) {
    rings.push({ y: 0.415 * H, rx: pRx * 1.07, rz: pRz * 1.05, cz: 0.009 * H });
    rings.push({ y: 0.475 * H, rx: pRx * 1.03, rz: pRz * 1.02, cz: 0.011 * H });
  }
  if (isHoodie || isBomber) {
    // Ribbed waistband transitioning into blouson waist gather
    rings.push({ y: hemY + 0.032 * H, rx: hemRx * 1.02, rz: hemRz * 1.03, cz: 0.007 * H, rib: true });
    rings.push({ y: hemY + 0.055 * H, rx: Math.max(wRx, pRx) * (isBomber ? 1.12 : 1.07), rz: Math.max(wRz, pRz) * (isBomber ? 1.16 : 1.09), cz: 0.004 * H, gather: true });
  } else {
    rings.push({ y: 0.540 * H, rx: mix(pRx, wRx, 0.35), rz: mix(pRz, wRz, 0.35), cz: 0.004 * H });
  }

  rings.push(
    { y: 0.590 * H, rx: wRx * 1.03, rz: wRz * 1.04, cz: -0.002 * H },
    { y: 0.635 * H, rx: mix(wRx, cRx, 0.42), rz: mix(wRz, cRz, 0.46), cz: 0.000 * H },
    { y: 0.680 * H, rx: mix(wRx, cRx, 0.78), rz: cRz * 0.99, cz: 0.004 * H },
    { y: 0.725 * H, rx: cRx * 1.02, rz: cRz * 1.05, cz: 0.006 * H },
    { y: 0.768 * H, rx: mix(cRx, shX, 0.65), rz: cRz * 1.00, cz: 0.008 * H },
    { y: 0.802 * H, rx: shX * 1.06, rz: cRz * 0.88, cz: 0.009 * H },
    { y: 0.818 * H, rx: shX * 0.84, rz: cRz * 0.70, cz: 0.007 * H },
    { y: 0.830 * H, rx: mix(metrics.neckRx + 0.018 * H, shX * 0.56, 0.45), rz: metrics.neckRz + 0.022 * H, cz: 0.004 * H },
    { y: collarY, rx: metrics.neckRx + (isTee ? 0.011 : 0.016) * H, rz: metrics.neckRz + (isTee ? 0.012 : 0.018) * H, cz: 0.000 * H, collar: true },
    // Turned-in collar thickness lip
    { y: collarY - 0.010 * H, rx: metrics.neckRx + 0.005 * H, rz: metrics.neckRz + 0.006 * H, cz: 0.000 * H, lip: true },
  );

  const torsoShell = buildLoft(rings, 34, metrics, 'torso', {
    uvScaleU: 4,
    uvScaleV: isCoat ? 5.5 : 4,
    regionFn: isCoat ? (x, y) => (y < 0.505 * H ? 'coatSkirt' : 'torso') : null,
    sculptFn(out, phi, sinP, cosP, r, ring) {
      const yH = out[1] / H;
      const front = clamp(-cosP, 0, 1);
      const back = clamp(cosP, 0, 1);
      const absSin = Math.abs(sinP);

      // Torso boxy drape contour (cloth hangs straighter than skin!)
      const s2 = Math.sin(2 * phi);
      const box = 1 + 0.065 * s2 * s2 * smoothstep(0.50, 0.75, yH);
      out[0] *= box;
      out[2] *= box;

      // Subtle bust drape on female silhouettes
      if (metrics.m < 0.5 && yH > 0.65 && yH < 0.77) {
        const bustV = gauss(yH, 0.712, 0.036);
        const bustFront = front * front * (0.4 + 0.6 * gauss(absSin, 0.36, 0.34));
        out[2] -= (isTee ? 0.020 : 0.014) * H * bustV * bustFront;
      }

      // Gravity drape vertical pleats near free hem (strongest on coat & tee)
      const fromHem = clamp((yH - hemY / H) / 0.24, 0, 1);
      const drapeAmp = (1 - fromHem) * (1 - fromHem) * (isCoat ? 0.048 : isTee ? 0.036 : 0.022);
      if (drapeAmp > 0.001 && !ring.lip) {
        const pleat = Math.sin(phi * 5 + phase) * 0.6 + Math.sin(phi * 9 - phase * 1.3) * 0.4;
        out[0] *= 1 + drapeAmp * pleat;
        out[2] *= 1 + drapeAmp * pleat;
      }

      // Waist horizontal compression folds & blouson gather
      if (yH > 0.52 && yH < 0.66 && !ring.lip) {
        const wBand = gauss(yH, 0.58, 0.045);
        const wFold = 0.024 * wBand * Math.sin(yH * 140 + Math.sin(phi * 3 + phase) * 1.4);
        out[0] *= 1 + wFold;
        out[2] *= 1 + wFold;
      }

      // Armpit diagonal tension folds radiating from front/back axilla
      if (yH > 0.70 && yH < 0.81 && absSin > 0.45 && !ring.lip) {
        const ax = gauss(yH, 0.755, 0.035) * smoothstep(0.45, 0.88, absSin);
        const crease = 0.026 * ax * Math.sin((yH * 85 - absSin * 14) + phase);
        out[0] *= 1 + crease;
        out[2] *= 1 + crease;
      }

      // Ribbed waistband & collar fine knit ribs (hoodie & bomber)
      if ((isHoodie || isBomber) && (ring.rib || (ring.collar && isBomber))) {
        const rib = 1 + 0.018 * Math.sin(phi * 34);
        out[0] *= rib;
        out[2] *= rib;
      }

      // Bomber horizontal quilted baffles + center zipper placket
      if (isBomber && !ring.lip) {
        if (yH > 0.55 && yH < 0.81) {
          const baf = 1 + 0.026 * Math.sin(yH * 54);
          out[0] *= baf;
          out[2] *= baf;
        }
        const zip = Math.exp(-Math.pow(absSin / 0.08, 2)) * front * smoothstep(0.52, 0.56, yH);
        out[2] -= 0.0045 * H * zip;
      }

      // Coat front overlap placket & rear vent
      if (isCoat && !ring.lip) {
        const placket = smoothstep(0.02, 0.10, sinP) * (1 - smoothstep(0.10, 0.22, sinP)) * front;
        out[2] -= 0.005 * H * placket;
        if (yH < 0.48) {
          const vent = Math.exp(-Math.pow(absSin / 0.07, 2)) * back;
          out[2] -= 0.006 * H * vent;
        }
      }

      // Lower front neckline scoop for tee / hoodie / coat lapels
      if (ring.collar || (r >= rings.length - 3 && !ring.lip)) {
        const scoop = front * front * (isTee ? 0.019 : isCoat ? 0.032 : 0.012) * H;
        out[1] -= scoop;
      }
    },
    aoFn(x, y, z, phi, sinP, cosP, r) {
      const ring = rings[r];
      if (ring.lip) return 0.38;
      const yH = y / H;
      const front = clamp(-cosP, 0, 1);
      const absSin = Math.abs(sinP);
      let ao = 0.90 + 0.10 * smoothstep(hemY / H, 0.82, yH);
      // Fold & seam shadowing
      if (isBomber && front > 0.7 && absSin < 0.09) ao -= 0.15; // zipper line
      if (isHoodie || isBomber) {
        if (ring.rib) ao -= 0.08;
        ao -= 0.10 * gauss(yH, hemY / H + 0.036, 0.014); // blouson under-shadow above rib
      }
      if (isCoat && front > 0.7 && Math.abs(sinP - 0.08) < 0.06) ao -= 0.14;
      // Subtle drape valley darkening
      const fromHem = clamp((yH - hemY / H) / 0.24, 0, 1);
      ao -= 0.08 * (1 - fromHem) * (0.5 - 0.5 * Math.sin(phi * 5 + phase));
      return clamp(ao, 0.35, 1.0);
    },
    extraFn(x, y, z, phi, sinP, cosP, r) {
      const ring = rings[r];
      const isRib = (isHoodie || isBomber) && (ring.rib || (isBomber && ring.collar)) ? 1 : 0;
      return [isRib, 0.5];
    },
  });
  parts.push(torsoShell);

  // Sleeves (left & right)
  parts.push(buildGarmentSleeve(-1, metrics, style, foldSeed));
  parts.push(buildGarmentSleeve(1, metrics, style, foldSeed + 3.1));

  // Hoodie kangaroo front pocket + drawstrings
  if (isHoodie) {
    const pktY0 = 0.535 * H;
    const pktY1 = 0.642 * H;
    const pktW0 = wRx * 0.68;
    const pktW1 = wRx * 0.44;
    const pktZ = -(wRz * 1.05 + 0.006 * H);
    const pktRings = [
      { y: pktY0, rx: pktW0 * 0.88, rz: 0.008 * H, cz: pktZ },
      { y: pktY0 + 0.015 * H, rx: pktW0, rz: 0.015 * H, cz: pktZ - 0.004 * H },
      { y: mix(pktY0, pktY1, 0.55), rx: mix(pktW0, pktW1, 0.5), rz: 0.014 * H, cz: pktZ - 0.004 * H },
      { y: pktY1, rx: pktW1, rz: 0.008 * H, cz: pktZ + 0.002 * H },
    ];
    parts.push(
      buildLoft(pktRings, 14, metrics, 'torso', {
        uvScaleU: 1.5,
        uvScaleV: 1.2,
        sculptFn(out, phi, sinP, cosP) {
          // Wrap pocket softly around front abdomen curvature
          const curve = (out[0] * out[0]) / (wRx * 2.2);
          out[2] += curve;
          if (cosP > 0) out[2] = Math.min(out[2], 0.002 * H);
        },
        aoFn: (x, y, z, phi, sinP, cosP, r) => (r === 0 || r === 3 ? 0.68 : 0.96),
      }),
    );

    // Two dangling hoodie drawstrings with aglets on front chest
    for (const side of [-1, 1]) {
      const dsX = side * 0.026 * H;
      const sway = Math.sin(foldSeed * 4.1 + side * 1.4) * 0.008 * H;
      const len = (0.115 + 0.015 * ((side + 1) * 0.5)) * H;
      const zChest = -(cRz * 1.04 + 0.006 * H);
      const pts = [
        new T.Vector3(dsX * 0.85, 0.822 * H, -(metrics.neckRz + 0.016 * H)),
        new T.Vector3(dsX + sway * 0.4, 0.780 * H, zChest - 0.005 * H),
        new T.Vector3(dsX + sway, 0.780 * H - len * 0.55, zChest - 0.007 * H),
        new T.Vector3(dsX + sway * 0.7, 0.780 * H - len, zChest - 0.003 * H),
      ];
      parts.push(
        buildTube(
          pts,
          7,
          6,
          (t) => (t > 0.88 ? 0.0032 * H : 0.0025 * H),
          metrics,
          'torso',
          {
            aoFn: (x, y, z, th, t) => (t < 0.15 ? 0.65 : 1.05),
            extraFn: () => [0.8, 0.5],
          },
        ),
      );
    }
  }

  // Natural softly-folded draped hood resting flat against upper back ('hoodie-down')
  if (style === 'hoodie-down') {
    const backZ = cRz * 1.01 + 0.010 * H;
    const hPts = [
      new T.Vector3(-0.044 * H, 0.832 * H, -0.022 * H),
      new T.Vector3(-0.072 * H, 0.818 * H, 0.026 * H),
      new T.Vector3(-0.056 * H, 0.778 * H, backZ + 0.008 * H),
      new T.Vector3(0, 0.748 * H, backZ + 0.015 * H),
      new T.Vector3(0.056 * H, 0.778 * H, backZ + 0.008 * H),
      new T.Vector3(0.072 * H, 0.818 * H, 0.026 * H),
      new T.Vector3(0.044 * H, 0.832 * H, -0.022 * H),
    ];
    parts.push(
      buildTube(
        hPts,
        18,
        12,
        (t) => {
          const mid = Math.sin(t * Math.PI);
          // Flatter front-to-back (rn) and wider vertically (rb) like real collapsed fleece cloth
          return { rn: (0.011 + 0.014 * mid) * H, rb: (0.014 + 0.024 * mid) * H };
        },
        metrics,
        'torso',
        {
          refVec: new T.Vector3(0, 0, 1),
          uvScaleU: 2,
          uvScaleV: 3,
          sculptFn(disp, theta, c, s, t) {
            const fold = 1 + 0.11 * Math.sin(t * Math.PI * 8 + phase) + 0.06 * Math.cos(theta * 3 + t * 14);
            disp[0] *= fold;
            disp[1] *= fold;
          },
          aoFn: (x, y, z, theta, t) => clamp(0.80 + 0.20 * Math.sin(t * Math.PI) - 0.16 * (0.5 - 0.5 * Math.cos(theta * 2)), 0.50, 1.0),
        },
      ),
    );
  }

  // Thick double-walled hood pulled up over the head ('hoodie-up')
  if (style === 'hoodie-up') {
    const hRx = metrics.headRx;
    const hRz = metrics.headRz;
    const hoodRings = [
      { y: 0.818 * H, rx: hRx * 1.98, rz: hRz * 1.68, cz: 0.010 * H },
      { y: 0.858 * H, rx: hRx * 1.66, rz: hRz * 1.56, cz: 0.012 * H },
      { y: 0.905 * H, rx: hRx * 1.56, rz: hRz * 1.54, cz: 0.012 * H },
      { y: 0.952 * H, rx: hRx * 1.52, rz: hRz * 1.54, cz: 0.010 * H },
      { y: 0.988 * H, rx: hRx * 1.38, rz: hRz * 1.46, cz: 0.012 * H },
      { y: 1.016 * H, rx: hRx * 0.96, rz: hRz * 1.10, cz: 0.018 * H },
      { y: 1.030 * H, rx: 0, rz: 0, cz: 0.022 * H },
    ];
    parts.push(
      buildLoft(hoodRings, 26, metrics, 'hoodUp', {
        uvScaleU: 3,
        uvScaleV: 2.5,
        sculptFn(out, phi, sinP, cosP, r) {
          const front = clamp(-cosP, 0, 1);
          const back = clamp(cosP, 0, 1);
          // Soft fabric drape folds along sides and rear crown
          const fold = 1 + 0.042 * Math.sin(phi * 6 + phase + r * 0.65);
          out[0] *= fold;
          out[2] *= fold;
          // Open hood face cavity with thick rolled front rim
          if (r >= 1 && r <= 4 && front > 0.22) {
            const open = smoothstep(0.22, 0.72, front);
            // Pull front opening slightly forward at the rim, then tuck inward to frame face
            const rim = gauss(front, 0.34, 0.14);
            out[2] -= rim * 0.012 * H;
            out[0] *= 1 - 0.38 * open;
            out[2] *= 1 - 0.56 * open;
          }
          // Classic subtle rear hood peak
          if (r >= 4 && back > 0.45) {
            out[2] += 0.016 * H * smoothstep(0.45, 1.0, back);
          }
        },
        aoFn(x, y, z, phi, sinP, cosP, r) {
          const front = clamp(-cosP, 0, 1);
          // Deep shadow inside the hood face cavity
          if (r >= 1 && r <= 4 && front > 0.42) return 0.36;
          return clamp(0.92 - 0.10 * (0.5 - 0.5 * Math.sin(phi * 6 + phase + r * 0.65)), 0.55, 1.0);
        },
      }),
    );
  }

  // Coat tailored flat notched lapels & flush folded collar (hugs chest & neck seamlessly)
  if (isCoat) {
    for (const side of [-1, 1]) {
      const lPts = [
        new T.Vector3(side * 0.012 * H, 0.690 * H, -(cRz * 0.98)),
        new T.Vector3(side * 0.046 * H, 0.758 * H, -(cRz * 0.98)),
        new T.Vector3(side * 0.048 * H, 0.818 * H, -(metrics.neckRz + 0.012 * H)),
        new T.Vector3(side * 0.036 * H, 0.848 * H, 0.008 * H),
        new T.Vector3(0, 0.850 * H, metrics.neckRz + 0.018 * H),
      ];
      parts.push(
        buildTube(
          lPts,
          10,
          7,
          (t) => {
            const w = (0.008 + 0.012 * Math.sin(t * Math.PI * 0.85)) * H;
            return { rn: 0.0042 * H, rb: w };
          },
          metrics,
          'torso',
          {
            refVec: new T.Vector3(0, 0, -1),
            aoFn: (x, y, z, th, t) => 0.86 + 0.14 * t,
          },
        ),
      );
    }
  }

  return mergeSkinnedGeometries(parts);
}

function buildBottomGeometry(metrics, style, foldSeed) {
  const H = metrics.H;
  const parts = [];
  const isCargo = style === 'cargo';
  const phase = foldSeed * 1.9;

  // 1. Pelvis / Waistband / Fly / Back Pockets shell
  const ease = isCargo ? 0.014 * H : 0.008 * H;
  const pRx = metrics.hipRx + ease;
  const pRz = metrics.hipRz + ease;
  const wRx = metrics.waistRx + ease * 0.9;
  const wRz = metrics.waistRz + ease * 0.9;

  const pelvisRings = [
    { y: 0.448 * H, rx: pRx * 0.80, rz: pRz * 0.84, cz: 0.011 * H },
    { y: 0.478 * H, rx: pRx * 0.99, rz: pRz * 1.02, cz: 0.015 * H },
    { y: 0.508 * H, rx: pRx * 1.02, rz: pRz * 1.00, cz: 0.012 * H },
    { y: 0.538 * H, rx: mix(pRx, wRx, 0.52), rz: mix(pRz, wRz, 0.52), cz: 0.006 * H },
    { y: 0.558 * H, rx: wRx * 1.04, rz: wRz * 1.03, cz: 0.001 * H, band: true },
    { y: 0.576 * H, rx: wRx * 1.03, rz: wRz * 1.02, cz: 0.000 * H, band: true },
    { y: 0.572 * H, rx: wRx * 0.94, rz: wRz * 0.93, cz: 0.000 * H, lip: true },
  ];

  parts.push(
    buildLoft(pelvisRings, 26, metrics, 'torso', {
      uvScaleU: 3.5,
      uvScaleV: 1.5,
      sculptFn(out, phi, sinP, cosP, r, ring) {
        const front = clamp(-cosP, 0, 1);
        const back = clamp(cosP, 0, 1);
        const absSin = Math.abs(sinP);
        // Sculpted denim/cargo seat contour
        if (back > 0.1 && r <= 3) {
          const glute = back * back * (0.35 + 0.65 * smoothstep(0.05, 0.45, absSin));
          out[2] += (0.015 + 0.004 * (1 - metrics.m)) * H * glute;
        }
        // Front fly placket ridge
        if (front > 0.7 && r >= 1 && r <= 4) {
          const fly = Math.exp(-Math.pow(absSin / 0.09, 2)) * front;
          out[2] -= 0.0038 * H * fly;
        }
        // Back patch pockets
        if (back > 0.55 && r >= 1 && r <= 3 && absSin > 0.18 && absSin < 0.72) {
          out[2] += 0.0032 * H * back;
        }
        // Waistband lip
        if (ring.band) {
          out[0] *= 1.015;
          out[2] *= 1.015;
        }
      },
      aoFn(x, y, z, phi, sinP, cosP, r) {
        if (pelvisRings[r].lip) return 0.45;
        const back = clamp(cosP, 0, 1);
        const absSin = Math.abs(sinP);
        let ao = 0.88 + 0.12 * smoothstep(0.45 * H, 0.57 * H, y);
        if (back > 0.6 && Math.abs(absSin - 0.16) < 0.06) ao -= 0.12; // seat seam
        return clamp(ao, 0.45, 1.0);
      },
      extraFn(x, y, z, phi, sinP, cosP, r) {
        // Subtle denim front-thigh highlight vs crease shadow
        return [pelvisRings[r].band ? 0.3 : 0.0, 0.5];
      },
    }),
  );

  // 2. Pant legs with seams, knee/popliteal creases, and stacked ankle folds
  const fit = isCargo ? 1.28 : 1.08;
  const thighR = (0.049 + 0.0065 * metrics.b) * H * fit;
  const kneeR = (0.036 + 0.0035 * metrics.b) * H * fit;
  const ankleR = (isCargo ? 0.030 : 0.0285) * H * (1 + 0.08 * metrics.b);

  for (const side of [-1, 1]) {
    const isL = side < 0;
    const jHip = metrics.joints[isL ? BONE.thighL : BONE.thighR];
    const jKnee = metrics.joints[isL ? BONE.shinL : BONE.shinR];
    const jAnkle = metrics.joints[isL ? BONE.footL : BONE.footR];
    const reg = isL ? 'legL' : 'legR';

    const pts = [
      new T.Vector3(jHip.x * 0.90, jHip.y + 0.018 * H, jHip.z + 0.006 * H),
      new T.Vector3(mix(jHip.x, jKnee.x, 0.42), 0.390 * H, 0.000 * H),
      new T.Vector3(jKnee.x, jKnee.y, jKnee.z),
      new T.Vector3(mix(jKnee.x, jAnkle.x, 0.48), 0.175 * H, 0.006 * H),
      new T.Vector3(jAnkle.x, 0.068 * H, jAnkle.z + 0.002 * H),
      new T.Vector3(jAnkle.x, 0.036 * H, jAnkle.z - 0.004 * H),
      // Turned-in ankle hem thickness ring
      new T.Vector3(jAnkle.x, 0.044 * H, jAnkle.z - 0.003 * H),
    ];

    parts.push(
      buildTube(
        pts,
        22,
        14,
        (t) => {
          if (t > 0.94) {
            const r = mix(ankleR, ankleR * 0.72, (t - 0.94) / 0.06);
            return { rn: r, rb: r };
          }
          let r;
          if (t < 0.46) {
            r = mix(thighR, kneeR, smoothstep(0.0, 0.46, t));
          } else {
            r = mix(kneeR, ankleR, smoothstep(0.46, 0.92, t));
          }
          return { rn: r * 1.03, rb: r * 0.98 };
        },
        metrics,
        reg,
        {
          capStart: true,
          capEnd: false,
          refVec: new T.Vector3(0, 0, -1),
          uvScaleU: 2.5,
          uvScaleV: 6.0,
          sculptFn(disp, theta, c, s, t) {
            if (t > 0.94) return;
            const sidePhase = phase + (isL ? 0 : 1.8);
            // 1. Outseam & inseam vertical felled seam ridges (theta ~ PI/2 & 3PI/2 -> |s| ~ 1)
            const seam = Math.pow(Math.abs(s), 14) * 0.038;
            // 2. Knee horizontal wrinkles (front gentle + back-of-knee popliteal deep compression!)
            const kneeBand = gauss(t, 0.48, 0.085);
            const backKnee = smoothstep(-0.1, 0.85, c); // posterior side (+Z)
            const kneeWrinkle =
              kneeBand *
              (0.032 * Math.sin(t * 65 + sidePhase) +
                0.068 * backKnee * Math.sin(t * 90 + sidePhase * 1.3));
            // 3. Strictly outward-biased stacked accordion folds at the ankles (zero skin poke-through!)
            const stackBand = smoothstep(0.70, 0.85, t) * (1 - smoothstep(0.92, 0.95, t));
            const stackWaves =
              0.105 * (0.5 + 0.5 * Math.sin(t * 115 + sidePhase + Math.sin(theta * 2) * 0.7)) +
              0.055 * (0.5 + 0.5 * Math.cos(t * 185 - theta + sidePhase));
            // 4. Subtle upper thigh horizontal whiskering/creases
            const whisker = gauss(t, 0.14, 0.065) * 0.025 * Math.sin(t * 72 + theta * 2 + sidePhase);

            const scale = Math.max(0.96, 1 + seam + kneeWrinkle + stackBand * stackWaves + whisker);
            disp[0] *= scale;
            disp[1] *= scale;
          },
          aoFn(x, y, z, theta, t) {
            if (t > 0.94) return 0.42;
            const sidePhase = phase + (isL ? 0 : 1.8);
            const stackBand = smoothstep(0.72, 0.86, t);
            const stackShade = stackBand * 0.18 * (0.5 - 0.5 * Math.sin(t * 115 + sidePhase));
            const kneeShade = gauss(t, 0.48, 0.075) * 0.14 * (0.5 - 0.5 * Math.sin(t * 90 + sidePhase * 1.3));
            const floorGrad = 0.86 + 0.14 * smoothstep(0.04 * H, 0.46 * H, y);
            return clamp(floorGrad - stackShade - kneeShade, 0.52, 1.0);
          },
          extraFn(x, y, z, theta, t) {
            // Subtle worn denim thigh fade (slight roughness/value modulation on anterior thighs/knees)
            const wear = !isCargo ? gauss(t, 0.30, 0.18) * clamp(-Math.cos(theta), 0, 1) * 0.35 : 0;
            return [wear, 0.5];
          },
        },
      ),
    );

    // Tailored bellows thigh cargo pockets lying cleanly against outer mid-thigh
    if (isCargo) {
      const pY0 = 0.305 * H;
      const pY1 = 0.402 * H;
      const midX = mix(jHip.x, jKnee.x, 0.52);
      const outX = midX + side * (thighR * 0.86);
      const pktPts = [
        new T.Vector3(outX, pY0, 0.002 * H),
        new T.Vector3(outX + side * 0.003 * H, mix(pY0, pY1, 0.48), 0.002 * H),
        new T.Vector3(outX + side * 0.004 * H, pY1 - 0.014 * H, 0.002 * H),
        new T.Vector3(outX, pY1, 0.002 * H),
      ];
      parts.push(
        buildTube(
          pktPts,
          6,
          10,
          (t) => {
            const flap = 1 + 0.18 * gauss(t, 0.78, 0.09);
            return { rn: 0.0075 * H * flap, rb: 0.032 * H * (0.95 + 0.06 * Math.sin(t * Math.PI)) };
          },
          metrics,
          reg,
          {
            refVec: new T.Vector3(side, 0, 0),
            aoFn: (x, y, z, th, t) => (t > 0.68 && t < 0.76 ? 0.60 : 0.92),
          },
        ),
      );
    }
  }

  return mergeSkinnedGeometries(parts);
}

function buildShoesGeometry(metrics, style) {
  const H = metrics.H;
  const isBoot = style === 'boots';
  const parts = [];

  const shoeLen = (isBoot ? 0.156 : 0.152) * H;
  const shoeW = (isBoot ? 0.032 : 0.030) * H * (0.94 + 0.08 * metrics.girth);
  const soleH = (isBoot ? 0.022 : 0.016) * H;
  const upperH = (isBoot ? 0.042 : 0.032) * H;

  for (const side of [-1, 1]) {
    const isL = side < 0;
    const jAnkle = metrics.joints[isL ? BONE.footL : BONE.footR];
    const reg = isL ? 'footL' : 'footR';
    const fx = jAnkle.x;
    const fz = jAnkle.z;

    // 1. Thick rubber outsole & midsole resting flat on y = 0
    const solePts = [
      new T.Vector3(fx, soleH * 0.5, fz + shoeLen * 0.28),
      new T.Vector3(fx, soleH * 0.48, fz),
      new T.Vector3(fx, soleH * 0.48, fz - shoeLen * 0.42),
      new T.Vector3(fx, soleH * 0.56, fz - shoeLen * 0.74),
    ];
    const soleGeom = buildTube(
      solePts,
      7,
      8,
      (t) => {
        // Wider forefoot, narrow arch waist, sculpted heel
        const w = shoeW * (0.92 + 0.16 * gauss(t, 0.68, 0.25) - 0.10 * gauss(t, 0.36, 0.15) - 0.14 * smoothstep(0.82, 1.0, t));
        const h = soleH * 0.52 * (1 + (isBoot ? 0.28 * (1 - smoothstep(0.22, 0.38, t)) : 0.12 * (1 - t)));
        return { rn: h, rb: w * 1.06 };
      },
      metrics,
      reg,
      {
        refVec: new T.Vector3(0, 1, 0),
        // Subtle lighter rubber midsole sidewall contrast on sneakers vs dark lugged sole on boots
        aoFn: (x, y) => (isBoot ? 0.74 + 0.20 * smoothstep(0, soleH, y) : 1.18 + 0.18 * smoothstep(0, soleH, y)),
        extraFn: () => [1.0, 0.5], // sole material flag (matte textured rubber)
      },
    );
    // Flatten sole bottom strictly onto y = 0.000
    const sPos = soleGeom.attributes.position;
    for (let i = 0; i < sPos.count; i++) {
      if (sPos.getY(i) < 0.005) sPos.setY(i, 0);
    }
    soleGeom.computeVertexNormals();
    parts.push(soleGeom);

    // 2. Shoe upper (heel counter, midfoot vamp, rounded toe box)
    const upperPts = [
      new T.Vector3(fx, soleH + upperH * 0.52, fz + shoeLen * 0.22),
      new T.Vector3(fx, soleH + upperH * 0.50, fz - shoeLen * 0.04),
      new T.Vector3(fx, soleH + upperH * 0.34, fz - shoeLen * 0.42),
      new T.Vector3(fx, soleH + upperH * 0.18, fz - shoeLen * 0.70),
    ];
    parts.push(
      buildTube(
        upperPts,
        8,
        10,
        (t) => {
          const w = shoeW * (0.86 + 0.14 * gauss(t, 0.64, 0.28) - 0.16 * smoothstep(0.80, 1.0, t));
          const h = upperH * (0.64 - 0.34 * t + 0.12 * gauss(t, 0.30, 0.18));
          return { rn: h, rb: w };
        },
        metrics,
        reg,
        {
          refVec: new T.Vector3(0, 1, 0),
          sculptFn(disp, theta, c, s, t) {
            // Subtle vamp crease at flex point (t ~ 0.62)
            if (c > 0.2) {
              const crease = gauss(t, 0.62, 0.08) * 0.06 * Math.sin(t * 70);
              disp[0] *= 1 - crease;
            }
          },
          aoFn: (x, y) => 0.80 + 0.20 * smoothstep(soleH, soleH + upperH, y),
          extraFn: () => [0.0, 0.5], // upper leather/suede flag
        },
      ),
    );

    // 3. Padded ankle collar (sneaker) or tall ankle shaft (boot) + tongue
    const shaftTop = isBoot ? 0.095 * H : 0.056 * H;
    const shaftR = (isBoot ? 0.0255 : 0.0245) * H * (0.95 + 0.06 * metrics.girth);
    const shaftRings = [
      { y: soleH + upperH * 0.35, rx: shaftR * 1.08, rz: shaftR * 1.18, cx: fx, cz: fz + 0.004 * H },
      { y: mix(soleH + upperH * 0.35, shaftTop, 0.55), rx: shaftR * 1.04, rz: shaftR * 1.10, cx: fx, cz: fz + 0.002 * H },
      { y: shaftTop, rx: shaftR * 0.98, rz: shaftR * 1.04, cx: fx, cz: fz + 0.001 * H },
      { y: shaftTop - 0.008 * H, rx: shaftR * 0.78, rz: shaftR * 0.82, cx: fx, cz: fz + 0.001 * H },
    ];
    parts.push(
      buildLoft(shaftRings, 10, metrics, reg, {
        aoFn: (x, y, z, phi, sinP, cosP, r) => (r === 3 ? 0.42 : 0.92),
        extraFn: () => [0.0, 0.5],
      }),
    );

    // 4. Sculpted criss-cross shoelaces across the instep
    const laceCount = isBoot ? 4 : 3;
    for (let k = 0; k < laceCount; k++) {
      const f = k / Math.max(1, laceCount - 1);
      const lz = fz - shoeLen * (0.14 + f * 0.32);
      const ly = soleH + upperH * (0.76 - f * 0.26);
      const lw = shoeW * (0.52 - f * 0.08);
      const lPts = [
        new T.Vector3(fx - lw, ly - 0.004 * H, lz + 0.003 * H),
        new T.Vector3(fx, ly + 0.003 * H, lz),
        new T.Vector3(fx + lw, ly - 0.004 * H, lz - 0.003 * H),
      ];
      parts.push(
        buildTube(lPts, 3, 4, () => 0.0024 * H, metrics, reg, {
          capStart: false,
          capEnd: false,
          aoFn: () => 1.08,
          extraFn: () => [0.5, 0.5],
        }),
      );
    }
  }

  return mergeSkinnedGeometries(parts);
}

function buildHatGeometry(metrics, style, backwards = false) {
  const H = metrics.H;
  const hRx = metrics.headRx;
  const hRz = metrics.headRz;
  const parts = [];

  if (style === 'cap') {
    // 6-panel structured baseball cap crown
    const crownRings = [
      { y: 0.946 * H, rx: hRx * 1.02, rz: hRz * 1.00, cz: 0.002 * H }, // inner sweatband lip
      { y: 0.942 * H, rx: hRx * 1.11, rz: hRz * 1.09, cz: 0.002 * H },
      { y: 0.964 * H, rx: hRx * 1.10, rz: hRz * 1.08, cz: 0.003 * H },
      { y: 0.986 * H, rx: hRx * 0.97, rz: hRz * 0.96, cz: 0.003 * H },
      { y: 1.002 * H, rx: hRx * 0.68, rz: hRz * 0.68, cz: 0.002 * H },
      { y: 1.012 * H, rx: hRx * 0.24, rz: hRz * 0.24, cz: 0.001 * H },
      { y: 1.015 * H, rx: 0, rz: 0, cz: 0.001 * H },
    ];
    parts.push(
      buildLoft(crownRings, 24, metrics, 'head', {
        uvScaleU: 3,
        uvScaleV: 2,
        sculptFn(out, phi, sinP, cosP, r) {
          // 6 panel seam ridges
          const seam = Math.pow(Math.abs(Math.cos(phi * 3)), 20) * 0.015;
          out[0] *= 1 + seam;
          out[2] *= 1 + seam;
          // Top squatchee button
          if (r >= 5) out[1] += 0.0035 * H;
        },
        aoFn: (x, y, z, phi, sinP, cosP, r) => (r === 0 ? 0.42 : 0.92 + 0.08 * (r / 6)),
      }),
    );

    // Thick 3D curved visor built cleanly as a closed warped box with skinning
    const visor = new T.BoxGeometry(1, 1, 1, 14, 1, 6);
    const vPos = visor.attributes.position;
    const vCount = vPos.count;
    const colors = new Float32Array(vCount * 3);
    const extras = new Float32Array(vCount * 2);
    const skinIndex = new Uint16Array(vCount * 4);
    const skinWeight = new Float32Array(vCount * 4);
    const browY = 0.946 * H;
    const brimLen = 0.078 * H;
    const signZ = backwards ? 1 : -1;

    for (let i = 0; i < vCount; i++) {
      const u = vPos.getX(i); // -0.5..0.5
      const v = vPos.getY(i); // -0.5..0.5 (thickness)
      const w = vPos.getZ(i); // -0.5..0.5
      const s = 0.5 - w; // 0 at crown edge, 1 at visor tip
      const angle = u * 1.98;
      const ext = brimLen * s * Math.pow(Math.max(0, Math.cos(u * Math.PI * 0.92)), 0.52);
      const x = Math.sin(angle) * (hRx * 1.07 + ext * 0.40) * (backwards ? -1 : 1);
      const z = signZ * Math.cos(angle) * (hRz * 0.99 + ext) + 0.002 * H;
      const y = browY - ext * 0.14 - u * u * 0.028 * H * s + v * 0.0048 * H;
      vPos.setXYZ(i, x, y, z);

      const ao = v < 0 ? 0.68 : 0.95; // shaded under-visor
      colors[i * 3] = ao;
      colors[i * 3 + 1] = ao;
      colors[i * 3 + 2] = ao;
      extras[i * 2] = 0.3;
      extras[i * 2 + 1] = 0.5;
      evalSkinWeights(x, y, z, 'head', metrics, skinIndex, skinWeight, i * 4);
    }
    visor.setAttribute('color', new T.BufferAttribute(colors, 3));
    visor.setAttribute('aExtra', new T.BufferAttribute(extras, 2));
    visor.setAttribute('skinIndex', new T.Uint16BufferAttribute(skinIndex, 4));
    visor.setAttribute('skinWeight', new T.Float32BufferAttribute(skinWeight, 4));
    visor.computeVertexNormals();
    parts.push(visor);
  } else {
    // Ribbed knit cuffed beanie with slouchy crown
    const beanieRings = [
      { y: 0.935 * H, rx: hRx * 1.01, rz: hRz * 1.00, cz: 0.003 * H, lip: true },
      { y: 0.932 * H, rx: hRx * 1.18, rz: hRz * 1.16, cz: 0.003 * H, cuff: true },
      { y: 0.956 * H, rx: hRx * 1.20, rz: hRz * 1.18, cz: 0.004 * H, cuff: true },
      { y: 0.964 * H, rx: hRx * 1.10, rz: hRz * 1.10, cz: 0.005 * H },
      { y: 0.992 * H, rx: hRx * 1.03, rz: hRz * 1.07, cz: 0.011 * H },
      { y: 1.015 * H, rx: hRx * 0.72, rz: hRz * 0.78, cz: 0.018 * H },
      { y: 1.028 * H, rx: hRx * 0.30, rz: hRz * 0.34, cz: 0.022 * H },
      { y: 1.032 * H, rx: 0, rz: 0, cz: 0.023 * H },
    ];
    parts.push(
      buildLoft(beanieRings, 24, metrics, 'head', {
        uvScaleU: 3.5,
        uvScaleV: 2.5,
        sculptFn(out, phi, sinP, cosP, r, ring) {
          if (ring.lip) return;
          // Chunky vertical knit ribs (deeper on folded cuff)
          const ribAmp = ring.cuff ? 0.028 : 0.014;
          const rib = 1 + ribAmp * Math.sin(phi * 28);
          out[0] *= rib;
          out[2] *= rib;
          // Slouch crease above cuff at back of head
          if (r >= 4 && cosP > 0.2) {
            out[2] += 0.008 * H * cosP;
          }
        },
        aoFn(x, y, z, phi, sinP, cosP, r) {
          const ring = beanieRings[r];
          if (ring.lip) return 0.42;
          const ribShade = (ring.cuff ? 0.10 : 0.05) * (0.5 - 0.5 * Math.sin(phi * 28));
          const cuffEdge = r === 3 ? 0.14 : 0;
          return clamp(0.96 - ribShade - cuffEdge, 0.55, 1.0);
        },
        extraFn: () => [1.0, 0.5],
      }),
    );
  }

  return mergeSkinnedGeometries(parts);
}

// ============================================================================
// Stage 3: Layered Hair Cards, Explicit Skinned Tangents & Beards
// ============================================================================

// Add explicit tangent (dP/du) and handedness w so vBitangent = dP/dv = strand growth axis!
function assignLoftHairTangents(geom, rings, radialSegs, growthHintFn = null) {
  const pos = geom.attributes.position;
  const norm = geom.attributes.normal;
  const count = pos.count;
  const tangents = new Float32Array(count * 4);
  const stride = radialSegs + 1;
  const ringCount = rings.length;
  const n = new T.Vector3();
  const vDir = new T.Vector3();
  const uDir = new T.Vector3();
  const cr = new T.Vector3();

  for (let r = 0; r < ringCount; r++) {
    const rPrev = Math.max(0, r - 1);
    const rNext = Math.min(ringCount - 1, r + 1);
    for (let i = 0; i <= radialSegs; i++) {
      const vi = r * stride + i;
      n.fromBufferAttribute(norm, vi).normalize();
      if (growthHintFn) {
        growthHintFn(vDir, pos.getX(vi), pos.getY(vi), pos.getZ(vi));
      } else {
        // Default growth runs down the scalp from crown to nape (-dP/dy)
        const a = rNext * stride + i;
        const b = rPrev * stride + i;
        vDir.set(pos.getX(b) - pos.getX(a), pos.getY(b) - pos.getY(a), pos.getZ(b) - pos.getZ(a));
      }
      vDir.addScaledVector(n, -vDir.dot(n));
      if (vDir.lengthSq() < 1e-8) vDir.set(0, -1, 0).addScaledVector(n, n.y);
      vDir.normalize();
      // Pick uDir orthogonal to n and vDir such that cross(n, uDir) == +vDir (w = +1)
      uDir.crossVectors(vDir, n).normalize();
      cr.crossVectors(n, uDir);
      const w = cr.dot(vDir) >= 0 ? 1 : -1;
      tangents[vi * 4] = uDir.x;
      tangents[vi * 4 + 1] = uDir.y;
      tangents[vi * 4 + 2] = uDir.z;
      tangents[vi * 4 + 3] = w;
    }
  }
  geom.setAttribute('tangent', new T.BufferAttribute(tangents, 4));
  return geom;
}

// Build a curved 3-column arched hair card along a 3D spline with root-to-tip UVs,
// feathered tip opacity/rim encoding (aExtra.x = tip mask), and exact skinned tangent!
function buildHairCard(controlPoints, segsV, widthFn, archDepth, outwardHint, metrics, region, {
  uSlice = [0, 1],
  vStart = 0.04,
  vEnd = 0.99,
  aoRoot = 0.58,
  aoTip = 1.05,
  rimBoost = 1.0,
} = {}) {
  const curve = new T.CatmullRomCurve3(controlPoints, false, 'centripetal', 0.5);
  const cols = 3; // left, arched center, right
  const vertCount = (segsV + 1) * cols;
  const positions = new Float32Array(vertCount * 3);
  const normals = new Float32Array(vertCount * 3);
  const tangents = new Float32Array(vertCount * 4);
  const uvs = new Float32Array(vertCount * 2);
  const colors = new Float32Array(vertCount * 3);
  const extras = new Float32Array(vertCount * 2);
  const skinIndex = new Uint16Array(vertCount * 4);
  const skinWeight = new Float32Array(vertCount * 4);

  const P = [];
  const Tan = [];
  const Out = [];
  const Side = [];
  const headCenter = new T.Vector3(0, 0.935 * metrics.H, 0.004 * metrics.H);

  for (let r = 0; r <= segsV; r++) {
    const t = r / segsV;
    const p = curve.getPoint(t);
    const tan = curve.getTangent(t).normalize(); // root -> tip growth direction (vDir)
    const out = outwardHint
      ? outwardHint.clone()
      : p.clone().sub(headCenter);
    out.addScaledVector(tan, -out.dot(tan));
    if (out.lengthSq() < 1e-8) out.set(0, 0, 1).addScaledVector(tan, -tan.z);
    out.normalize();
    // Right-handed: cross(out, side) == +tan => side = cross(tan, out)
    const side = new T.Vector3().crossVectors(tan, out).normalize();
    P.push(p);
    Tan.push(tan);
    Out.push(out);
    Side.push(side);
  }

  const u0 = uSlice[0];
  const u1 = uSlice[1];
  const vN = new T.Vector3();
  const vU = new T.Vector3();
  const vCr = new T.Vector3();

  for (let r = 0; r <= segsV; r++) {
    const t = r / segsV;
    const halfW = widthFn(t) * 0.5;
    const arch = archDepth * Math.sin(clamp(t, 0.05, 0.95) * Math.PI);
    const uvV = mix(vStart, vEnd, t);
    const ao = mix(aoRoot, aoTip, smoothstep(0, 0.72, t));

    for (let c = 0; c < cols; c++) {
      const f = c - 1; // -1, 0, +1
      const archOff = c === 1 ? arch : -arch * 0.25;
      const vx = P[r].x + Side[r].x * (f * halfW) + Out[r].x * archOff;
      const vy = P[r].y + Side[r].y * (f * halfW) + Out[r].y * archOff;
      const vz = P[r].z + Side[r].z * (f * halfW) + Out[r].z * archOff;

      // Arched normal tilts sideways at card edges so curved ribbons catch specular from every angle
      vN.copy(Out[r]).addScaledVector(Side[r], f * 0.36).normalize();
      // Ensure tangent uDir is perpendicular to vN and cross(vN, uDir) aligns with +Tan[r]
      vU.crossVectors(Tan[r], vN).normalize();
      vCr.crossVectors(vN, vU);
      const w = vCr.dot(Tan[r]) >= 0 ? 1 : -1;

      const vi = r * cols + c;
      positions[vi * 3] = vx;
      positions[vi * 3 + 1] = vy;
      positions[vi * 3 + 2] = vz;
      normals[vi * 3] = vN.x;
      normals[vi * 3 + 1] = vN.y;
      normals[vi * 3 + 2] = vN.z;
      tangents[vi * 4] = vU.x;
      tangents[vi * 4 + 1] = vU.y;
      tangents[vi * 4 + 2] = vU.z;
      tangents[vi * 4 + 3] = w;

      uvs[vi * 2] = mix(u0, u1, c / 2);
      uvs[vi * 2 + 1] = uvV;

      // Slight darkening at card edges softens transitions between overlapping cards
      const edgeAO = c === 1 ? ao : ao * 0.92;
      colors[vi * 3] = edgeAO;
      colors[vi * 3 + 1] = edgeAO;
      colors[vi * 3 + 2] = edgeAO;

      // aExtra.x = tip/rim translucency factor, aExtra.y = 1.0 (card vs 0.0 scalp cap)
      extras[vi * 2] = clamp(t * rimBoost, 0, 1.35);
      extras[vi * 2 + 1] = 1.0;

      evalSkinWeights(vx, vy, vz, region, metrics, skinIndex, skinWeight, vi * 4);
    }
  }

  const indices = new Uint16Array(segsV * (cols - 1) * 6);
  let ptr = 0;
  for (let r = 0; r < segsV; r++) {
    for (let c = 0; c < cols - 1; c++) {
      const a = r * cols + c;
      const b = r * cols + c + 1;
      const d = (r + 1) * cols + c;
      const e = (r + 1) * cols + c + 1;
      indices[ptr++] = a;
      indices[ptr++] = b;
      indices[ptr++] = e;
      indices[ptr++] = a;
      indices[ptr++] = e;
      indices[ptr++] = d;
    }
  }

  const geom = new T.BufferGeometry();
  geom.setAttribute('position', new T.BufferAttribute(positions, 3));
  geom.setAttribute('normal', new T.BufferAttribute(normals, 3));
  geom.setAttribute('tangent', new T.BufferAttribute(tangents, 4));
  geom.setAttribute('uv', new T.BufferAttribute(uvs, 2));
  geom.setAttribute('color', new T.BufferAttribute(colors, 3));
  geom.setAttribute('aExtra', new T.BufferAttribute(extras, 2));
  geom.setAttribute('skinIndex', new T.Uint16BufferAttribute(skinIndex, 4));
  geom.setAttribute('skinWeight', new T.Float32BufferAttribute(skinWeight, 4));
  geom.setIndex(new T.BufferAttribute(indices, 1));
  return geom;
}

// Fitted opaque scalp under-cap with silky 34-segment front-warped hairline (prevents scalp gaps).
function buildScalpCap(metrics, { scale = 1.03, buzz = false, underHat = false, pulledBack = false, curly = false, napeDrop = 0.888 } = {}) {
  const H = metrics.H;
  const hRx = metrics.headRx;
  const hRz = metrics.headRz;

  const rings = [
    { y: napeDrop * H, rx: hRx * (scale - 0.03), rz: hRz * (scale - 0.03), cz: 0.006 * H },
    { y: 0.916 * H, rx: hRx * scale, rz: hRz * scale, cz: 0.004 * H },
    { y: 0.942 * H, rx: hRx * (scale + 0.015), rz: hRz * (scale + 0.015), cz: 0.004 * H },
    { y: 0.964 * H, rx: hRx * (scale + 0.005), rz: hRz * (scale + 0.008), cz: 0.003 * H },
    { y: 0.984 * H, rx: hRx * 0.84 * scale, rz: hRz * 0.86 * scale, cz: 0.002 * H },
    { y: 0.996 * H, rx: hRx * 0.50 * scale, rz: hRz * 0.54 * scale, cz: 0.001 * H },
    { y: 1.003 * H * (0.998 + 0.006 * (scale - 1) * 10), rx: 0, rz: 0, cz: 0.001 * H },
  ];

  const cap = buildLoft(rings, 34, metrics, 'head', {
    frontWarp: true,
    uvScaleU: 4,
    uvScaleV: 1,
    sculptFn(out, phi, sinP, cosP, r) {
      const front = clamp(-cosP, 0, 1);
      const absSin = Math.abs(sinP);
      // Smooth contoured forehead & temple hairline
      const foreheadLine =
        r <= 1
          ? smoothstep(-0.08, 0.32, front)
          : r === 2
            ? smoothstep(0.14, 0.58, front)
            : r === 3
              ? smoothstep(0.46, 0.88, front) * 0.65
              : r === 4
                ? smoothstep(0.75, 1.0, front) * 0.25
                : 0;
      const templeCut = metrics.m > 0.5 && (r === 2 || r === 3) ? gauss(absSin, 0.60, 0.16) * front * 0.14 : 0;
      const cut = clamp(foreheadLine + templeCut, 0, 1);
      if (cut > 0) {
        out[0] *= 1 - 0.26 * cut;
        out[2] *= 1 - 0.34 * cut;
      }
      if (r <= 1 && absSin > 0.85 && cosP < 0.25) {
        out[0] *= 0.92;
      }
      if (curly && r >= 1 && r <= 5 && cut < 0.2) {
        const bump = 1 + 0.065 * Math.sin(phi * 9 + r * 1.9) + 0.045 * Math.cos(phi * 15 - r * 2.3);
        out[0] *= bump;
        out[2] *= bump;
      }
    },
    // Under a hat the brim and crown shade the scalp: dark toward the hat lip.
    aoFn: (x, y, z, phi, sinP, cosP, r) => (underHat ? [0.6, 0.34, 0.2][Math.min(r, 2)] : buzz ? 0.72 + 0.16 * (r / 6) : 0.38 + 0.16 * (r / 6)),
    extraFn: () => [buzz ? 0.28 : 0.10, 0.0],
  });

  const uv = cap.attributes.uv;
  for (let i = 0; i < uv.count; i++) {
    uv.setY(i, 0.20 + uv.getY(i) * 0.28);
  }

  assignLoftHairTangents(
    cap,
    rings,
    34,
    pulledBack
      ? (out, x, y, z) => out.set(-x * 0.5, 0.955 * H - y, hRz * 1.15 - z)
      : null,
  );
  return cap;
}

// Smooth, sculpted close-fitting beard & mustache hugging jaw, chin, cheeks & upper lip
// (rendered with matte stubble/beard shader — zero harsh alpha-cutout seams).
function buildBeardOnlyGeometry(metrics) {
  const H = metrics.H;
  const hRx = metrics.headRx;
  const hRz = metrics.headRz;
  const parts = [];

  // 1. Jaw, chin, and lower cheek contoured beard shell tapering smoothly back into skin
  const bRings = [
    { y: 0.869 * H, rx: hRx * 0.56, rz: hRz * 0.64, cz: -0.014 * H },
    { y: 0.876 * H, rx: hRx * 0.72, rz: hRz * 0.80, cz: -0.013 * H },
    { y: 0.885 * H, rx: hRx * 0.84, rz: hRz * 0.89, cz: -0.010 * H },
    { y: 0.895 * H, rx: hRx * 0.90, rz: hRz * 0.93, cz: -0.007 * H },
    { y: 0.905 * H, rx: hRx * 0.94, rz: hRz * 0.95, cz: -0.004 * H },
    { y: 0.914 * H, rx: hRx * 0.96, rz: hRz * 0.96, cz: -0.002 * H },
  ];
  parts.push(
    buildLoft(bRings, 28, metrics, 'head', {
      frontWarp: true,
      uvScaleU: 4,
      uvScaleV: 2,
      sculptFn(out, phi, sinP, cosP, r) {
        const front = clamp(-cosP, 0, 1);
        const absSin = Math.abs(sinP);
        // Smooth beard boundary: rises toward sideburns on sides, dips cleanly below cheekbones on front
        const sideburnZone = smoothstep(0.55, 0.92, absSin) * smoothstep(-0.35, 0.30, -cosP);
        const chinJawZone = smoothstep(-0.20, 0.45, -cosP) * (1 - smoothstep(2.5, 4.8, r));
        // Keep mouth area cleanly recessed in a natural horizontal lip shape (not a round O)
        const mouthHole =
          gauss(r, 2.9, 0.55) * Math.exp(-Math.pow(absSin / 0.30, 2)) * front;
        const beardMask = clamp(Math.max(chinJawZone, sideburnZone * (1 - smoothstep(4.2, 5.2, r))) - mouthHole, 0, 1);
        // Push beard outward by 3-5.5mm where present, smoothly recess 4.5mm inside skull where absent!
        const offset = mix(-0.0045, 0.0036 + 0.0022 * front * (1 - r / 5), beardMask) * H;
        const len = Math.hypot(out[0], out[2]) || 1;
        out[0] += (out[0] / len) * offset;
        out[2] += (out[2] / len) * offset;
      },
      aoFn: (x, y, z, phi, sinP, cosP, r) => clamp(0.76 + 0.16 * (r / 5), 0.65, 0.98),
      extraFn: () => [0.25, 0.5],
    }),
  );

  // 2. Natural horizontal sculpted upper-lip mustache curving gently into beard corners
  const mPts = [
    new T.Vector3(-hRx * 0.35, 0.892 * H, -(hRz * 0.85 + 0.006 * H)),
    new T.Vector3(-hRx * 0.17, 0.9015 * H, -(hRz * 0.93 + 0.008 * H)),
    new T.Vector3(0, 0.9025 * H, -(hRz * 0.95 + 0.009 * H)),
    new T.Vector3(hRx * 0.17, 0.9015 * H, -(hRz * 0.93 + 0.008 * H)),
    new T.Vector3(hRx * 0.35, 0.892 * H, -(hRz * 0.85 + 0.006 * H)),
  ];
  parts.push(
    buildTube(
      mPts,
      10,
      7,
      (t) => {
        const mid = Math.sin(t * Math.PI);
        return { rn: (0.0022 + 0.0014 * mid) * H, rb: (0.0028 + 0.0014 * mid) * H };
      },
      metrics,
      'head',
      {
        aoFn: () => 0.82,
        extraFn: () => [0.2, 0.5],
      },
    ),
  );

  return mergeSkinnedGeometries(parts);
}

function buildHairGeometry(metrics, style, seed) {
  const H = metrics.H;
  const hRx = metrics.headRx;
  const hRz = metrics.headRz;
  const rng = makeRng(hashSeed(`hair-${style}-${seed}`));
  const parts = [];

  if (style === 'buzz') {
    parts.push(buildScalpCap(metrics, { scale: 1.022, buzz: true, napeDrop: 0.898 }));
  } else if (style === 'under-hat') {
    // Clean, close-cropped tapered hair & sideburns hugging skull beneath cap or beanie (zero shingle overhang!)
    parts.push(buildScalpCap(metrics, { scale: 1.07, buzz: true, underHat: true, napeDrop: 0.896 }));
  } else if (style === 'short') {
    parts.push(buildScalpCap(metrics, { scale: 1.055, napeDrop: 0.892 }));
    // Dense layered textured crop covering crown, sides, temples, and tapered nape seamlessly
    const layers = [
      { count: 18, yStart: 0.998, rScale: 1.08, lenMin: 0.044, lenMax: 0.068, w: 0.028, segs: 4 },
      { count: 20, yStart: 0.972, rScale: 1.10, lenMin: 0.036, lenMax: 0.056, w: 0.026, segs: 4 },
      { count: 18, yStart: 0.942, rScale: 1.06, lenMin: 0.026, lenMax: 0.042, w: 0.022, segs: 3 },
    ];
    let idx = 0;
    for (let li = 0; li < layers.length; li++) {
      const L = layers[li];
      for (let k = 0; k < L.count; k++) {
        const a = (k / L.count) * TAU + li * 0.31 + rngRange(rng, -0.09, 0.09);
        const sinA = Math.sin(a);
        const cosA = Math.cos(a);
        if (li === 1 && cosA < -0.78) continue;
        if (li === 2 && cosA < -0.45) continue;
        const len = rngRange(rng, L.lenMin, L.lenMax) * H;
        const lift = li === 0 ? rngRange(rng, 0.007, 0.014) * H : rngRange(rng, 0.002, 0.006) * H;
        const latR = li === 0 ? rngRange(rng, 0.16, 0.48) : li === 1 ? 0.94 : 1.0;
        const y0 = L.yStart * H;
        const sway = rngRange(rng, -0.18, 0.18);
        const sa2 = Math.sin(a + sway);
        const ca2 = Math.cos(a + sway);
        const pts = [
          new T.Vector3(sinA * hRx * latR, y0, cosA * hRz * latR + 0.003 * H),
          new T.Vector3(sinA * hRx * L.rScale + sinA * lift * 0.4, y0 - len * 0.24 + lift * 0.55, cosA * hRz * L.rScale + 0.004 * H),
          new T.Vector3(sa2 * hRx * (L.rScale + 0.03), y0 - len * 0.65, ca2 * hRz * (L.rScale + 0.03) + 0.005 * H),
          new T.Vector3(sa2 * hRx * (L.rScale - 0.01), y0 - len, ca2 * hRz * (L.rScale - 0.01) + 0.006 * H),
        ];
        const slice = (idx++ % 4) * 0.25;
        parts.push(
          buildHairCard(pts, L.segs, (t) => L.w * H * (1 - 0.30 * t), 0.0045 * H, null, metrics, 'head', {
            uSlice: [slice, slice + 0.25],
            aoRoot: 0.62,
            aoTip: 1.04,
            rimBoost: li === 0 ? 1.2 : 0.95,
          }),
        );
      }
    }
  } else if (style === 'long') {
    parts.push(buildScalpCap(metrics, { scale: 1.05, napeDrop: 0.885 }));
    // Two rich overlapping layers of cascading wavy hair ribbons draping over shoulders & upper back
    const layers = [
      { count: 26, rOut: 1.10, dropMin: 0.17, dropMax: 0.25, w: 0.034, segs: 6, rim: 0.95 },
      { count: 24, rOut: 1.18, dropMin: 0.19, dropMax: 0.27, w: 0.028, segs: 6, rim: 1.28 },
    ];
    let idx = 0;
    for (let li = 0; li < layers.length; li++) {
      const L = layers[li];
      for (let k = 0; k < L.count; k++) {
        const u = k / (L.count - 1) - 0.5;
        const a = u * 4.7 + rngRange(rng, -0.06, 0.06);
        const sinA = Math.sin(a);
        const cosA = Math.cos(a);
        const backness = smoothstep(-0.6, 0.5, cosA);
        const drop = rngRange(rng, L.dropMin, L.dropMax) * (0.76 + 0.34 * backness) * H;
        const wPhase = rngRange(rng, 0, TAU);
        const wAmp = rngRange(rng, 0.005, 0.010) * H;

        const rTop = 0.18 + 0.16 * rng();
        const rMid = L.rOut + 0.05 * backness;
        const shSpread = 1.22 + 0.22 * Math.abs(sinA);
        const pts = [
          new T.Vector3(sinA * hRx * rTop, 0.998 * H, cosA * hRz * rTop + 0.003 * H),
          new T.Vector3(sinA * hRx * rMid, 0.956 * H, cosA * hRz * rMid + 0.006 * H),
          new T.Vector3(sinA * hRx * (rMid + 0.05) + Math.cos(wPhase) * wAmp, 0.902 * H, cosA * hRz * (rMid + 0.07) + 0.013 * H),
          new T.Vector3(sinA * hRx * shSpread - Math.cos(wPhase) * wAmp, 0.946 * H - drop * 0.68, cosA * hRz * (rMid + 0.14) + 0.022 * H * backness),
          new T.Vector3(sinA * hRx * (shSpread + 0.07) + Math.sin(wPhase) * wAmp, 0.946 * H - drop, cosA * hRz * (rMid + 0.18) + 0.028 * H * backness),
        ];
        const slice = (idx++ % 4) * 0.25;
        parts.push(
          buildHairCard(pts, L.segs, (t) => L.w * H * (0.95 + 0.18 * Math.sin(t * Math.PI) - 0.34 * t), 0.005 * H, null, metrics, 'longHair', {
            uSlice: [slice, slice + 0.25],
            aoRoot: 0.58,
            aoTip: 1.06,
            rimBoost: L.rim,
          }),
        );
      }
    }
  } else if (style === 'curly') {
    parts.push(buildScalpCap(metrics, { scale: 1.15, curly: true, napeDrop: 0.890 }));
    // Lush dense overlapping curly volume covering full scalp + glowing outer curl silhouette
    const curlCount = 60;
    for (let k = 0; k < curlCount; k++) {
      const f = (k + 0.5) / curlCount;
      const lat = Math.acos(1 - f * 1.24);
      const az = k * 2.3999632 + rngRange(rng, -0.14, 0.14);
      const sinL = Math.sin(lat);
      const cosL = Math.cos(lat);
      const sinA = Math.sin(az);
      const cosA = Math.cos(az);
      if (cosA < -0.42 && lat > 0.78) continue;

      const puff = rngRange(rng, 1.16, 1.34);
      const yCenter = 0.940 * H;
      const rY = 0.068 * H;
      const bx = sinL * sinA * hRx;
      const by = yCenter + cosL * rY;
      const bz = sinL * cosA * hRz + 0.004 * H;
      const outDir = new T.Vector3(sinL * sinA, cosL * 0.65, sinL * cosA).normalize();
      const tangSide = new T.Vector3(cosA, 0, -sinA);
      const curlLen = rngRange(rng, 0.044, 0.072) * H;
      const coil = rngRange(rng, 0.008, 0.015) * H * (k % 2 === 0 ? 1 : -1);

      const pts = [
        new T.Vector3(bx * 0.96, by, bz),
        new T.Vector3(bx * puff + tangSide.x * coil, by + outDir.y * 0.016 * H - curlLen * 0.25, bz * puff + tangSide.z * coil),
        new T.Vector3(bx * (puff + 0.12) - tangSide.x * coil * 0.85, by - curlLen * 0.62, bz * (puff + 0.12) - tangSide.z * coil * 0.85),
        new T.Vector3(bx * (puff + 0.06) + tangSide.x * coil * 0.65, by - curlLen, bz * (puff + 0.06) + tangSide.z * coil * 0.65),
      ];
      const slice = (k % 4) * 0.25;
      parts.push(
        buildHairCard(pts, 4, (t) => rngRange(rng, 0.030, 0.038) * H * (1 - 0.25 * t), 0.006 * H, outDir, metrics, 'head', {
          uSlice: [slice, slice + 0.25],
          aoRoot: 0.56,
          aoTip: 1.08,
          rimBoost: 1.30,
        }),
      );
    }
  } else if (style === 'ponytail') {
    parts.push(buildScalpCap(metrics, { scale: 1.035, pulledBack: true, napeDrop: 0.894 }));
    const tiePos = new T.Vector3(0, 0.950 * H, hRz * 1.05 + 0.004 * H);

    // Subtle dark elastic hair tie band
    const bandPts = [];
    for (let i = 0; i <= 8; i++) {
      const a = (i / 8) * TAU;
      bandPts.push(new T.Vector3(Math.cos(a) * 0.012 * H, tiePos.y + Math.sin(a) * 0.012 * H, tiePos.z));
    }
    const band = buildTube(bandPts, 8, 5, () => 0.0026 * H, metrics, 'head', {
      capStart: false,
      capEnd: false,
      aoFn: () => 0.06,
      extraFn: () => [0.0, 0.0],
    });
    const bCount = band.attributes.position.count;
    const bTan = new Float32Array(bCount * 4);
    for (let i = 0; i < bCount; i++) {
      bTan[i * 4] = 1;
      bTan[i * 4 + 3] = 1;
    }
    band.setAttribute('tangent', new T.BufferAttribute(bTan, 4));
    parts.push(band);

    // Dense 30-card cascading arched ponytail
    const count = 30;
    for (let k = 0; k < count; k++) {
      const a = (k / count) * TAU + rngRange(rng, -0.1, 0.1);
      const outer = k >= 12;
      const rad = (outer ? rngRange(rng, 0.016, 0.030) : rngRange(rng, 0.005, 0.016)) * H;
      const len = rngRange(rng, 0.14, 0.21) * H;
      const sinA = Math.sin(a);
      const cosA = Math.cos(a);
      const outDir = new T.Vector3(sinA * 0.7, cosA * 0.35 + 0.2, 0.7).normalize();
      const wave = rngRange(rng, -0.007, 0.007) * H;

      const pts = [
        tiePos.clone().add(new T.Vector3(sinA * 0.007 * H, cosA * 0.007 * H, -0.003 * H)),
        tiePos.clone().add(new T.Vector3(sinA * rad * 0.85, cosA * rad * 0.65 + 0.010 * H, 0.030 * H)),
        tiePos.clone().add(new T.Vector3(sinA * rad * 1.20 + wave, -len * 0.36 + cosA * rad * 0.5, 0.052 * H + (outer ? 0.009 * H : 0))),
        tiePos.clone().add(new T.Vector3(sinA * rad * 1.00 - wave, -len * 0.74, 0.045 * H)),
        tiePos.clone().add(new T.Vector3(sinA * rad * 0.62, -len, 0.034 * H)),
      ];
      const slice = (k % 4) * 0.25;
      parts.push(
        buildHairCard(pts, 6, (t) => (outer ? 0.024 : 0.027) * H * (0.65 + 0.55 * Math.sin(t * Math.PI) - 0.34 * t), 0.0045 * H, outDir, metrics, 'longHair', {
          uSlice: [slice, slice + 0.25],
          aoRoot: 0.55,
          aoTip: 1.08,
          rimBoost: outer ? 1.30 : 0.95,
        }),
      );
    }
  } else if (style === 'bun') {
    parts.push(buildScalpCap(metrics, { scale: 1.035, pulledBack: true, napeDrop: 0.894 }));
    const bunC = new T.Vector3(0, 0.972 * H, hRz * 1.05 + 0.006 * H);
    const bunR = 0.030 * H;

    const coreRings = [
      { y: bunC.y - bunR * 0.82, rx: 0, rz: 0, cz: bunC.z },
      { y: bunC.y - bunR * 0.55, rx: bunR * 0.85, rz: bunR * 0.78, cz: bunC.z },
      { y: bunC.y, rx: bunR * 1.02, rz: bunR * 0.92, cz: bunC.z + 0.004 * H },
      { y: bunC.y + bunR * 0.55, rx: bunR * 0.82, rz: bunR * 0.74, cz: bunC.z },
      { y: bunC.y + bunR * 0.82, rx: 0, rz: 0, cz: bunC.z },
    ];
    const core = buildLoft(coreRings, 14, metrics, 'head', {
      aoFn: () => 0.58,
      extraFn: () => [0.2, 0.0],
    });
    assignLoftHairTangents(core, coreRings, 14, (out, x, y, z) => out.set(-(z - bunC.z), 0.2, x));
    parts.push(core);

    for (let k = 0; k < 20; k++) {
      const a0 = (k / 20) * TAU;
      const tilt = rngRange(rng, -0.55, 0.55);
      const rB = bunR * rngRange(rng, 1.04, 1.18);
      const pts = [];
      for (let s = 0; s < 4; s++) {
        const a = a0 + s * 0.78;
        const ca = Math.cos(a);
        const sa = Math.sin(a);
        const px = ca * rB;
        const py = bunC.y + (sa * Math.cos(tilt) + (s - 1.5) * 0.14) * rB * 0.85;
        const pz = bunC.z + sa * Math.sin(tilt) * rB * 0.55 + Math.max(-0.4, ca * 0.35 + 0.35) * rB * 0.55;
        pts.push(new T.Vector3(px, py, pz));
      }
      const outDir = pts[1].clone().sub(bunC).normalize();
      const slice = (k % 4) * 0.25;
      parts.push(
        buildHairCard(pts, 4, () => 0.019 * H, 0.003 * H, outDir, metrics, 'head', {
          uSlice: [slice, slice + 0.25],
          aoRoot: 0.62,
          aoTip: 1.06,
          rimBoost: 1.22,
        }),
      );
    }
    for (let k = 0; k < 6; k++) {
      const side = k % 2 === 0 ? -1 : 1;
      const a = side * rngRange(rng, 0.65, 2.15);
      const sinA = Math.sin(a);
      const cosA = Math.cos(a);
      const y0 = 0.920 * H;
      const len = rngRange(rng, 0.028, 0.044) * H;
      const pts = [
        new T.Vector3(sinA * hRx * 1.01, y0, cosA * hRz * 1.01 + 0.003 * H),
        new T.Vector3(sinA * hRx * 1.08, y0 - len * 0.5, cosA * hRz * 1.08 + 0.007 * H),
        new T.Vector3(sinA * hRx * 1.05, y0 - len, cosA * hRz * 1.05 + 0.010 * H),
      ];
      parts.push(
        buildHairCard(pts, 3, (t) => 0.012 * H * (1 - 0.4 * t), 0.002 * H, null, metrics, 'head', {
          uSlice: [(k % 4) * 0.25, (k % 4) * 0.25 + 0.25],
          aoRoot: 0.62,
          aoTip: 1.08,
          rimBoost: 1.25,
        }),
      );
    }
  }

  if (parts.length === 0) return null;
  return mergeSkinnedGeometries(parts, { hasTangent: true });
}

// ============================================================================
// Stage 4: Procedural Micro-Textures, Physically-Based Materials & Phone Light
// ============================================================================

const MAX_PHONE_LIGHTS = 4;

function clampByte(v) {
  return v < 0 ? 0 : v > 255 ? 255 : v | 0;
}

function makeNormalDataTexture(height, w, h, strength, repeatX = 1, repeatY = 1) {
  const data = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    const ym = ((y - 1 + h) % h) * w;
    const yc = y * w;
    const yp = ((y + 1) % h) * w;
    for (let x = 0; x < w; x++) {
      const xm = (x - 1 + w) % w;
      const xp = (x + 1) % w;
      const dx = (height[yc + xp] - height[yc + xm]) * 0.5 * strength;
      const dy = (height[yp + x] - height[ym + x]) * 0.5 * strength;
      let nx = -dx;
      let ny = -dy;
      let nz = 1;
      const inv = 1 / Math.hypot(nx, ny, nz);
      nx *= inv;
      ny *= inv;
      nz *= inv;
      const i = (yc + x) * 4;
      data[i] = clampByte((nx * 0.5 + 0.5) * 255 + 0.5);
      data[i + 1] = clampByte((ny * 0.5 + 0.5) * 255 + 0.5);
      data[i + 2] = clampByte((nz * 0.5 + 0.5) * 255 + 0.5);
      data[i + 3] = 255;
    }
  }
  const tex = new T.DataTexture(data, w, h, T.RGBAFormat);
  tex.wrapS = T.RepeatWrapping;
  tex.wrapT = T.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.colorSpace = T.NoColorSpace;
  tex.generateMipmaps = true;
  tex.minFilter = T.LinearMipmapLinearFilter;
  tex.magFilter = T.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

function createSharedTextures() {
  // 1. Cotton/fleece/wool knit micro-normal (256x256)
  const fS = 256;
  const fH = new Float32Array(fS * fS);
  for (let y = 0; y < fS; y++) {
    const v = y / fS;
    for (let x = 0; x < fS; x++) {
      const u = x / fS;
      const knit =
        Math.sin((x + Math.sin(y * 0.25) * 0.6) * 1.45) * 0.35 +
        Math.sin(y * 1.55) * 0.30;
      const nap = (fbm2Tile(u, v, 16, 16, 3, 211) - 0.5) * 0.9;
      const fuzz = (hash2Int(x, y, 509) - 0.5) * 0.32;
      fH[y * fS + x] = knit * 0.28 + nap * 0.55 + fuzz * 0.17;
    }
  }
  const fabricNormal = makeNormalDataTexture(fH, fS, fS, 2.4, 8, 8);

  // 2. Diagonal 3x1 denim twill micro-normal (256x256)
  const dS = 256;
  const dH = new Float32Array(dS * dS);
  for (let y = 0; y < dS; y++) {
    const v = y / dS;
    for (let x = 0; x < dS; x++) {
      const u = x / dS;
      // Classic 3-over-1 diagonal twill ridges + warp/weft yarn crossing
      const diag = (x + y * 1.0) * 1.0472; // period ~6 px
      const twill = Math.sin(diag) * 0.58 + Math.sin(diag * 2.0) * 0.18;
      const warp = Math.sin(x * 1.57) * 0.16;
      const weft = Math.sin(y * 1.57) * 0.12;
      const slub = (fbm2Tile(u, v, 8, 32, 2, 733) - 0.5) * 0.35;
      dH[y * dS + x] = twill + warp + weft + slub;
    }
  }
  const denimNormal = makeNormalDataTexture(dH, dS, dS, 2.8, 7, 7);

  // 3. Soft leather / woven technical nylon micro-normal (256x256)
  const nS = 256;
  const nH = new Float32Array(nS * nS);
  for (let y = 0; y < nS; y++) {
    const v = y / nS;
    for (let x = 0; x < nS; x++) {
      const u = x / nS;
      const pebble = fbm2Tile(u, v, 32, 32, 3, 911);
      const ripstop = (Math.sin(x * 0.785) * Math.sin(y * 0.785)) * 0.15;
      const fine = (hash2Int(x, y, 1019) - 0.5) * 0.12;
      nH[y * nS + x] = pebble * 0.65 + ripstop + fine;
    }
  }
  const nylonNormal = makeNormalDataTexture(nH, nS, nS, 1.5, 6, 6);

  // 4. Fine skin pore & micro-line normal map (256x256)
  const sS = 256;
  const sH = new Float32Array(sS * sS);
  for (let y = 0; y < sS; y++) {
    const v = y / sS;
    for (let x = 0; x < sS; x++) {
      const u = x / sS;
      const cell = fbm2Tile(u, v, 32, 32, 3, 1423);
      // Fine pore pits (inverted high-freq peaks) + micro skin grain
      const poreNoise = tileNoise2(u * 64, v * 64, 64, 64, 1559);
      const pore = -Math.pow(clamp((poreNoise - 0.58) / 0.42, 0, 1), 2.0) * 0.55;
      const crease = Math.sin((u * 18 + v * 6 + cell * 1.4) * TAU) * 0.08;
      sH[y * sS + x] = cell * 0.35 + pore + crease;
    }
  }
  const skinNormal = makeNormalDataTexture(sH, sS, sS, 1.4, 5, 5);

  // 5 & 6. Multi-strand Hair Card Alpha/Color + Shift/Normal maps (512x512, 4 slices across U)
  const hW = 512;
  const hH = 512;
  const hairRGBA = new Uint8Array(hW * hH * 4);
  const hairShift = new Uint8Array(hW * hH * 4);
  const hairAlphaF = new Float32Array(hW * hH);
  const hairShadeF = new Float32Array(hW * hH);
  const hairShiftF = new Float32Array(hW * hH);
  const hairHeight = new Float32Array(hW * hH);

  hairShadeF.fill(0.85);
  hairShiftF.fill(0.5);

  const hRng = makeRng(hashSeed('hair-strand-atlas-v1'));
  const sliceW = hW / 4;

  for (let sl = 0; sl < 4; sl++) {
    const xBase = sl * sliceW;
    // Layer 92 dense fine tapered wavy strands per card slice (natural dense body + feathered wispy tips)
    const strandCount = 92;
    for (let st = 0; st < strandCount; st++) {
      const normPos = (st + 0.5) / strandCount;
      const edgeDist = Math.abs(normPos - 0.5) * 2;
      const cx0 = xBase + (0.04 + 0.92 * normPos + rngRange(hRng, -0.02, 0.02)) * sliceW;
      const widthPx = rngRange(hRng, 1.8, 3.8) * (1 - 0.30 * edgeDist);
      const waveAmp = rngRange(hRng, 0.9, 3.6);
      const waveFreq = rngRange(hRng, 0.7, 2.0) * TAU;
      const wavePhase = rngRange(hRng, 0, TAU);
      const tipEnd = clamp(0.99 - edgeDist * 0.24 - rngRange(hRng, 0, 0.18), 0.62, 0.995);
      const rootStart = edgeDist > 0.78 ? rngRange(hRng, 0.0, 0.10) : 0.0;
      const shade = rngRange(hRng, 0.84, 1.10);
      const shiftVal = rngRange(hRng, 0.16, 0.88);

      const yStart = Math.floor(rootStart * hH);
      const yEnd = Math.min(hH - 1, Math.floor(tipEnd * hH));
      for (let y = yStart; y <= yEnd; y++) {
        const vn = y / (hH - 1);
        // Taper strand smoothly at root and sharply into wispy point at tip
        const tipFade = 1 - smoothstep(tipEnd - 0.18, tipEnd, vn);
        const rootFade = rootStart > 0 ? smoothstep(rootStart, rootStart + 0.06, vn) : 1;
        const localW = widthPx * (0.45 + 0.55 * tipFade);
        const cx = cx0 + Math.sin(vn * waveFreq + wavePhase) * waveAmp * smoothstep(0.0, 0.35, vn);
        const x0 = Math.max(xBase, Math.floor(cx - localW - 1));
        const x1 = Math.min(xBase + sliceW - 1, Math.ceil(cx + localW + 1));
        for (let x = x0; x <= x1; x++) {
          const dx = Math.abs(x - cx) / Math.max(0.5, localW);
          if (dx >= 1.0) continue;
          const profile = Math.cos(dx * Math.PI * 0.5);
          const a = profile * tipFade * rootFade;
          const idx = y * hW + x;
          if (a > hairAlphaF[idx]) {
            hairAlphaF[idx] = Math.min(1, hairAlphaF[idx] * 0.35 + a * 0.92);
            hairShadeF[idx] = shade * (0.85 + 0.15 * profile);
            hairShiftF[idx] = shiftVal;
            hairHeight[idx] = Math.max(hairHeight[idx], profile * (0.6 + 0.4 * shiftVal));
          }
        }
      }
    }
  }

  for (let y = 0; y < hH; y++) {
    const yc = y * hW;
    const ym = Math.max(0, y - 1) * hW;
    const yp = Math.min(hH - 1, y + 1) * hW;
    for (let x = 0; x < hW; x++) {
      const idx = yc + x;
      const p = idx * 4;
      const s = clamp(hairShadeF[idx], 0.55, 1.25);
      const cByte = clampByte(s * 204); // neutral linear-ish brightness centered near 0.80
      hairRGBA[p] = cByte;
      hairRGBA[p + 1] = cByte;
      hairRGBA[p + 2] = cByte;
      hairRGBA[p + 3] = clampByte(hairAlphaF[idx] * 255);

      const xm = Math.max(0, x - 1);
      const xp = Math.min(hW - 1, x + 1);
      const dx = (hairHeight[yc + xp] - hairHeight[yc + xm]) * 1.8;
      const dy = (hairHeight[yp + x] - hairHeight[ym + x]) * 0.6;
      const inv = 1 / Math.hypot(-dx, -dy, 1);
      hairShift[p] = clampByte((-dx * inv * 0.5 + 0.5) * 255);
      hairShift[p + 1] = clampByte((-dy * inv * 0.5 + 0.5) * 255);
      hairShift[p + 2] = clampByte(hairShiftF[idx] * 255); // B = Kajiya-Kay strand shift!
      hairShift[p + 3] = 255;
    }
  }

  const hairMap = new T.DataTexture(hairRGBA, hW, hH, T.RGBAFormat);
  hairMap.wrapS = T.ClampToEdgeWrapping;
  hairMap.wrapT = T.ClampToEdgeWrapping;
  hairMap.colorSpace = T.NoColorSpace;
  hairMap.generateMipmaps = true;
  hairMap.minFilter = T.LinearMipmapLinearFilter;
  hairMap.magFilter = T.LinearFilter;
  hairMap.needsUpdate = true;

  const hairShiftNormal = new T.DataTexture(hairShift, hW, hH, T.RGBAFormat);
  hairShiftNormal.wrapS = T.ClampToEdgeWrapping;
  hairShiftNormal.wrapT = T.ClampToEdgeWrapping;
  hairShiftNormal.colorSpace = T.NoColorSpace;
  hairShiftNormal.generateMipmaps = true;
  hairShiftNormal.minFilter = T.LinearMipmapLinearFilter;
  hairShiftNormal.magFilter = T.LinearFilter;
  hairShiftNormal.needsUpdate = true;

  // 7. Phone camera-recording viewfinder screen texture (64x128)
  const pW = 64;
  const pH = 128;
  const phoneData = new Uint8Array(pW * pH * 4);
  for (let y = 0; y < pH; y++) {
    const vn = y / (pH - 1); // 0 = bottom, 1 = top in OpenGL DataTexture
    for (let x = 0; x < pW; x++) {
      const un = x / (pW - 1);
      let r = 0.08;
      let g = 0.10;
      let b = 0.16;
      if (vn < 0.16) {
        // Bottom dark camera UI bar with white shutter ring & glowing red REC dot
        r = 0.05;
        g = 0.055;
        b = 0.07;
        const dShut = Math.hypot((un - 0.5) * 1.0, (vn - 0.08) * 2.0);
        if (dShut < 0.08) {
          r = 0.92;
          g = 0.15;
          b = 0.15;
        } else if (Math.abs(dShut - 0.12) < 0.018) {
          r = 0.85;
          g = 0.88;
          b = 0.92;
        }
      } else if (vn > 0.91) {
        // Top minimal camera status bar
        r = 0.05;
        g = 0.055;
        b = 0.075;
        const dRec = Math.hypot((un - 0.5) * 1.0, (vn - 0.955) * 2.0);
        if (dRec < 0.04) {
          r = 0.95;
          g = 0.12;
          b = 0.12;
        }
      } else {
        // Live camera viewfinder preview: glowing stage haze, cyan/magenta beam & ceiling LED bar
        const vy = (vn - 0.16) / 0.75;
        const hazeGlow = Math.exp(-Math.pow((vy - 0.55) / 0.35, 2)) * Math.exp(-Math.pow((un - 0.5) / 0.45, 2));
        const beam1 = Math.exp(-Math.pow(((un - 0.35) - (0.85 - vy) * 0.45) / 0.10, 2)) * smoothstep(0.15, 0.9, vy);
        const beam2 = Math.exp(-Math.pow(((un - 0.68) + (0.85 - vy) * 0.38) / 0.12, 2)) * smoothstep(0.15, 0.9, vy);
        const ledBar = gauss(vy, 0.82, 0.035) * (0.55 + 0.45 * Math.sin(un * 24));
        const crowdSil = smoothstep(0.32, 0.18, vy) * (0.65 + 0.35 * Math.sin(un * 16));
        r = (0.14 + hazeGlow * 0.38 + beam1 * 0.35 + beam2 * 0.65 + ledBar * 0.45) * (1 - 0.75 * crowdSil);
        g = (0.18 + hazeGlow * 0.46 + beam1 * 0.65 + beam2 * 0.25 + ledBar * 0.55) * (1 - 0.75 * crowdSil);
        b = (0.28 + hazeGlow * 0.64 + beam1 * 0.85 + beam2 * 0.78 + ledBar * 0.85) * (1 - 0.75 * crowdSil);
      }
      const p = (y * pW + x) * 4;
      phoneData[p] = clampByte(r * 255);
      phoneData[p + 1] = clampByte(g * 255);
      phoneData[p + 2] = clampByte(b * 255);
      phoneData[p + 3] = 255;
    }
  }
  const phoneScreenMap = new T.DataTexture(phoneData, pW, pH, T.RGBAFormat);
  phoneScreenMap.wrapS = T.ClampToEdgeWrapping;
  phoneScreenMap.wrapT = T.ClampToEdgeWrapping;
  phoneScreenMap.colorSpace = T.SRGBColorSpace;
  phoneScreenMap.minFilter = T.LinearFilter;
  phoneScreenMap.magFilter = T.LinearFilter;
  phoneScreenMap.needsUpdate = true;

  return {
    fabricNormal,
    denimNormal,
    nylonNormal,
    skinNormal,
    hairMap,
    hairShiftNormal,
    phoneScreenMap,
    list: [fabricNormal, denimNormal, nylonNormal, skinNormal, hairMap, hairShiftNormal, phoneScreenMap],
  };
}

function createPhoneUniforms() {
  const pos = [];
  const dir = [];
  const col = [];
  for (let i = 0; i < MAX_PHONE_LIGHTS; i++) {
    pos.push(new T.Vector3(0, -100, 0));
    dir.push(new T.Vector3(0, 0, 1));
    col.push(new T.Vector3(0, 0, 0));
  }
  return {
    uPhonePos: { value: pos },
    uPhoneDir: { value: dir },
    uPhoneCol: { value: col },
    uPhoneCount: { value: 0 },
  };
}

// Shared GLSL block: directional screen light from held phones illuminating the holder's face & fingers!
const PHONE_BOUNCE_PARS = `
uniform vec3 uPhonePos[${MAX_PHONE_LIGHTS}];
uniform vec3 uPhoneDir[${MAX_PHONE_LIGHTS}];
uniform vec3 uPhoneCol[${MAX_PHONE_LIGHTS}];
uniform int uPhoneCount;
varying vec2 vExtra;
varying vec3 vWorldPosCustom;
`;

const PHONE_BOUNCE_CALL = `
if ( uPhoneCount > 0 ) {
  for ( int pi = 0; pi < ${MAX_PHONE_LIGHTS}; pi ++ ) {
    if ( pi >= uPhoneCount ) break;
    vec3 toPhoneW = uPhonePos[ pi ] - vWorldPosCustom;
    float distSq = dot( toPhoneW, toPhoneW );
    if ( distSq > 0.85 ) continue;
    float dist = sqrt( max( distSq, 1e-5 ) );
    vec3 dirW = toPhoneW / dist;
    // Directional cosine emission toward holder's face (+ slight edge wrap onto fingers holding the chassis)
    float cone = 0.22 + 0.78 * smoothstep( -0.35, 0.55, dot( -dirW, uPhoneDir[ pi ] ) );
    float atten = cone * smoothstep( 0.92, 0.14, dist ) / ( 0.048 + distSq );
    IncidentLight phoneLight;
    phoneLight.direction = normalize( mat3( viewMatrix ) * dirW );
    phoneLight.color = uPhoneCol[ pi ] * atten;
    phoneLight.visible = true;
    RE_Direct( phoneLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
  }
}
`;

// Inject common vertex varyings + phone bounce + custom RE_Direct_Physical extension safely on r187.
function patchPhysicalShader(shader, phoneUniforms, {
  extraUniforms = null,
  extraFragPars = '',
  beforeAlphaTest = '',
  afterRoughness = '',
  afterColor = '',
  directLightInsert = '',
} = {}) {
  Object.assign(shader.uniforms, phoneUniforms);
  if (extraUniforms) Object.assign(shader.uniforms, extraUniforms);

  shader.vertexShader = shader.vertexShader
    .replace(
      '#include <common>',
      '#include <common>\nattribute vec2 aExtra;\nvarying vec2 vExtra;\nvarying vec3 vWorldPosCustom;',
    )
    .replace(
      '#include <project_vertex>',
      `#include <project_vertex>
      vExtra = aExtra;
      vec4 wpCustom = vec4( transformed, 1.0 );
      #ifdef USE_INSTANCING
        wpCustom = instanceMatrix * wpCustom;
      #endif
      wpCustom = modelMatrix * wpCustom;
      vWorldPosCustom = wpCustom.xyz;`,
    );

  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', `#include <common>\n${PHONE_BOUNCE_PARS}\n${extraFragPars}`);

  if (afterColor) {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <color_fragment>',
      `#include <color_fragment>\n${afterColor}`,
    );
  }
  if (beforeAlphaTest) {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <alphatest_fragment>',
      `${beforeAlphaTest}\n#include <alphatest_fragment>`,
    );
  }
  if (afterRoughness) {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <roughnessmap_fragment>',
      `#include <roughnessmap_fragment>\n${afterRoughness}`,
    );
  }

  if (directLightInsert) {
    const chunk = T.ShaderChunk.lights_physical_pars_fragment;
    const anchor = 'vec3 irradiance = dotNL * directLight.color;';
    if (chunk && chunk.includes(anchor)) {
      const patched = chunk.replace(anchor, () => `${anchor}\n${directLightInsert}`);
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <lights_physical_pars_fragment>',
        () => patched,
      );
    }
  }

  shader.fragmentShader = shader.fragmentShader.replace(
    '#include <lights_fragment_begin>',
    `#include <lights_fragment_begin>\n${PHONE_BOUNCE_CALL}`,
  );
}

function createMaterialLibrary(textures, phoneUniforms) {
  const cache = new Map();
  const materials = [];

  function register(key, factory) {
    if (cache.has(key)) return cache.get(key);
    const mat = factory();
    cache.set(key, mat);
    materials.push(mat);
    return mat;
  }

  function linearColor(rgb) {
    return new T.Color().setRGB(rgb[0], rgb[1], rgb[2], T.LinearSRGBColorSpace);
  }

  // 1. Fabric (hoodies, tees, coats, cargo pants, beanies, caps): Charlie sheen + silhouette fibre fuzz
  function getFabric(rgb, kind = 'cotton') {
    const key = `fab-${kind}-${rgb.map((n) => n.toFixed(3)).join(',')}`;
    return register(key, () => {
      const col = linearColor(rgb);
      const isWool = kind === 'wool';
      const isKnit = kind === 'knit';
      const sheenCol = new T.Color().setRGB(
        clamp(rgb[0] * 2.2 + 0.032, 0.04, 0.22),
        clamp(rgb[1] * 2.2 + 0.032, 0.04, 0.22),
        clamp(rgb[2] * 2.2 + 0.035, 0.04, 0.24),
        T.LinearSRGBColorSpace,
      );
      const mat = new T.MeshPhysicalMaterial({
        color: col,
        vertexColors: true,
        normalMap: textures.fabricNormal,
        normalScale: new T.Vector2(isWool || isKnit ? 0.62 : 0.42, isWool || isKnit ? 0.62 : 0.42),
        roughness: isWool ? 0.94 : 0.91,
        metalness: 0,
        specularIntensity: 0.12,
        sheen: isWool || isKnit ? 0.95 : 0.82,
        sheenRoughness: isWool ? 0.78 : 0.70,
        sheenColor: sheenCol,
        envMapIntensity: 0.22,
      });
      mat.customProgramCacheKey = () => 'crowd-fabric-v2';
      mat.onBeforeCompile = (shader) => {
        patchPhysicalShader(shader, phoneUniforms, {
          directLightInsert: `
          {
            float rimNV = saturate( dot( geometryNormal, geometryViewDir ) );
            float rimEdge = 1.0 - rimNV;
            float fuzz = rimEdge * rimEdge * rimEdge;
            float rimWrap = saturate( ( dot( geometryNormal, directLight.direction ) + 0.28 ) / 1.28 );
            float rimBack = 0.20 + 0.80 * saturate( dot( -geometryViewDir, directLight.direction ) * 0.5 + 0.5 );
            sheenSpecularDirect += directLight.color * ( ( material.diffuseColor * 0.65 + vec3( 0.020 ) ) * fuzz * rimWrap * rimBack * 0.48 );
          }`,
        });
      };
      return mat;
    });
  }

  // 2. Denim (jeans): diagonal twill micro-normal + subtle Charlie sheen + worn thigh fade
  function getDenim(rgb) {
    const key = `denim-${rgb.map((n) => n.toFixed(3)).join(',')}`;
    return register(key, () => {
      const col = linearColor(rgb);
      const sheenCol = new T.Color().setRGB(
        clamp(rgb[0] * 1.9 + 0.025, 0.035, 0.18),
        clamp(rgb[1] * 2.0 + 0.028, 0.035, 0.20),
        clamp(rgb[2] * 2.3 + 0.034, 0.04, 0.24),
        T.LinearSRGBColorSpace,
      );
      const mat = new T.MeshPhysicalMaterial({
        color: col,
        vertexColors: true,
        normalMap: textures.denimNormal,
        normalScale: new T.Vector2(0.68, 0.68),
        roughness: 0.90,
        metalness: 0,
        specularIntensity: 0.15,
        sheen: 0.48,
        sheenRoughness: 0.78,
        sheenColor: sheenCol,
        envMapIntensity: 0.24,
      });
      mat.customProgramCacheKey = () => 'crowd-denim-v2';
      mat.onBeforeCompile = (shader) => {
        patchPhysicalShader(shader, phoneUniforms, {
          afterColor: 'diffuseColor.rgb *= ( 1.0 + vExtra.x * 0.28 );',
          directLightInsert: `
          {
            float rimNV = saturate( dot( geometryNormal, geometryViewDir ) );
            float rimEdge = 1.0 - rimNV;
            float fuzz = rimEdge * rimEdge * rimEdge;
            float rimWrap = saturate( ( dot( geometryNormal, directLight.direction ) + 0.24 ) / 1.24 );
            float rimBack = 0.20 + 0.80 * saturate( dot( -geometryViewDir, directLight.direction ) * 0.5 + 0.5 );
            sheenSpecularDirect += directLight.color * ( ( material.diffuseColor * 0.55 + vec3( 0.016 ) ) * fuzz * rimWrap * rimBack * 0.40 );
          }`,
        });
      };
      return mat;
    });
  }

  // 3. Soft-specular Leather & Technical Nylon (bomber jackets, sneakers, boots)
  function getNylonLeather(rgb, kind = 'nylon') {
    const key = `nyl-${kind}-${rgb.map((n) => n.toFixed(3)).join(',')}`;
    return register(key, () => {
      const col = linearColor(rgb);
      const isShoe = kind === 'shoe';
      const mat = new T.MeshPhysicalMaterial({
        color: col,
        vertexColors: true,
        normalMap: textures.nylonNormal,
        normalScale: new T.Vector2(isShoe ? 0.48 : 0.34, isShoe ? 0.48 : 0.34),
        roughness: isShoe ? 0.54 : 0.44,
        metalness: 0,
        ior: 1.48,
        specularIntensity: isShoe ? 0.55 : 0.70,
        envMapIntensity: 0.35,
      });
      mat.customProgramCacheKey = () => 'crowd-nylon-v2';
      mat.onBeforeCompile = (shader) => {
        patchPhysicalShader(shader, phoneUniforms, {
          // vExtra.x > 0.5 marks matte knit cuffs/collar on bombers or matte rubber soles on shoes
          afterRoughness: 'roughnessFactor = mix( roughnessFactor, 0.88, smoothstep( 0.35, 0.75, vExtra.x ) );',
          directLightInsert: `
          {
            float rimNV = saturate( dot( geometryNormal, geometryViewDir ) );
            float rimEdge = 1.0 - rimNV;
            float rimGrazing = rimEdge * rimEdge * rimEdge;
            float rimWrap = saturate( ( dot( geometryNormal, directLight.direction ) + 0.20 ) / 1.20 );
            float rimBack = 0.22 + 0.78 * saturate( dot( -geometryViewDir, directLight.direction ) * 0.5 + 0.5 );
            float glossy = 1.0 - 0.55 * smoothstep( 0.35, 0.75, vExtra.x );
            reflectedLight.directSpecular += directLight.color * ( vec3( 0.036 * glossy ) * rimGrazing * rimWrap * rimBack );
          }`,
        });
      };
      return mat;
    });
  }

  // 4. Skin: pore micro-normal + red-shifted SSS wrap + backlit ear/finger/nose translucency
  function getSkin(rgb) {
    const key = `skin-${rgb.map((n) => n.toFixed(3)).join(',')}`;
    return register(key, () => {
      const col = linearColor(rgb);
      const mat = new T.MeshPhysicalMaterial({
        color: col,
        vertexColors: true,
        normalMap: textures.skinNormal,
        normalScale: new T.Vector2(0.28, 0.28),
        roughness: 0.48,
        metalness: 0,
        ior: 1.40,
        specularIntensity: 0.42,
        envMapIntensity: 0.28,
      });
      mat.customProgramCacheKey = () => 'crowd-skin-v2';
      mat.onBeforeCompile = (shader) => {
        patchPhysicalShader(shader, phoneUniforms, {
          afterRoughness: 'roughnessFactor = clamp( vExtra.y, 0.34, 0.62 );',
          directLightInsert: `
          {
            // Energy-conserving red-shifted subsurface wrap lighting on shadow terminator
            float rawNL = dot( geometryNormal, directLight.direction );
            float wrapW = 0.38;
            float wrapNL = saturate( ( rawNL + wrapW ) / ( 1.0 + wrapW ) );
            float sssWrap = max( 0.0, wrapNL - dotNL );
            reflectedLight.directDiffuse += directLight.color * material.diffuseColor * vec3( 0.98, 0.29, 0.12 ) * ( sssWrap * 0.78 * RECIPROCAL_PI );

            // Backlit red-shifted translucency on thin anatomy: ears, fingers, nose tip (vExtra.x)
            if ( vExtra.x > 0.02 ) {
              vec3 hBack = normalize( directLight.direction + geometryNormal * 0.42 );
              float backScatter = pow( saturate( dot( geometryViewDir, -hBack ) ), 2.8 );
              float rimBack = 0.30 + 0.70 * pow( 1.0 - saturate( dot( geometryNormal, geometryViewDir ) ), 1.6 );
              reflectedLight.directDiffuse += directLight.color * vec3( 0.95, 0.20, 0.05 ) * ( vExtra.x * backScatter * rimBack * 0.22 );
            }
          }`,
        });
      };
      return mat;
    });
  }

  // 5. Hair: alpha-tested multi-strand cards + physically-calibrated Kajiya-Kay / Marschner dual specular (R + TRT) + backlit TT rim
  function getHair(rgb) {
    const key = `hair-${rgb.map((n) => n.toFixed(3)).join(',')}`;
    return register(key, () => {
      const col = linearColor(rgb);
      const mat = new T.MeshPhysicalMaterial({
        color: col,
        vertexColors: true,
        map: textures.hairMap,
        normalMap: textures.hairShiftNormal,
        normalScale: new T.Vector2(0.35, 0.35),
        alphaTest: 0.36,
        side: T.DoubleSide,
        roughness: 0.80,
        metalness: 0,
        specularIntensity: 0.08,
        envMapIntensity: 0.12,
      });
      mat.customProgramCacheKey = () => 'crowd-hair-v3';
      mat.onBeforeCompile = (shader) => {
        patchPhysicalShader(shader, phoneUniforms, {
          extraUniforms: { uHairShiftMap: { value: textures.hairShiftNormal } },
          extraFragPars: 'uniform sampler2D uHairShiftMap;',
          // Keep solid scalp under-cap (vExtra.y < 0.5) 100% opaque while cards alpha-cutout cleanly
          beforeAlphaTest: 'diffuseColor.a = mix( 1.0, diffuseColor.a, vExtra.y );',
          directLightInsert: `
          {
            // Strand growth tangent T from skinned vBitangent (root -> tip)
            #ifdef USE_TANGENT
              vec3 T_strand = normalize( vBitangent );
            #else
              vec3 T_strand = normalize( cross( geometryNormal, vec3( 1.0, 0.0, 0.0 ) ) );
            #endif
            float shiftNoise = texture2D( uHairShiftMap, vMapUv ).b - 0.5;
            vec3 H = normalize( directLight.direction + geometryViewDir );

            // Primary cuticle reflection (R lobe, shifted toward root — calibrated dielectric Fresnel scale!)
            vec3 T1 = normalize( T_strand + geometryNormal * ( -0.09 + shiftNoise * 0.24 ) );
            float dotTH1 = dot( T1, H );
            float sinTH1 = sqrt( max( 0.0, 1.0 - dotTH1 * dotTH1 ) );
            float specR = smoothstep( -1.0, 0.0, dotTH1 ) * pow( sinTH1, 84.0 );

            // Secondary internal scatter (TRT lobe, shifted toward tip, melanin-tinted by true albedo)
            vec3 T2 = normalize( T_strand + geometryNormal * ( 0.11 + shiftNoise * 0.30 ) );
            float dotTH2 = dot( T2, H );
            float sinTH2 = sqrt( max( 0.0, 1.0 - dotTH2 * dotTH2 ) );
            float specTRT = smoothstep( -1.0, 0.0, dotTH2 ) * pow( sinTH2, 24.0 );

            // Marschner-like backlit forward transmission (TT rim halo strictly when backlit!)
            float backDot = saturate( dot( -geometryViewDir, directLight.direction ) );
            float ttLobe = pow( backDot, 4.2 );
            float nv = saturate( dot( geometryNormal, geometryViewDir ) );
            float edgeRim = 0.12 + 0.88 * pow( 1.0 - nv, 2.0 );
            float tipMask = 0.25 + 0.75 * vExtra.x;

            float litSide = saturate( ( dot( geometryNormal, directLight.direction ) + 0.28 ) / 1.28 );
            reflectedLight.directSpecular += directLight.color * (
              ( vec3( 0.016 ) * specR + material.diffuseColor * ( 0.30 * specTRT ) ) * litSide +
              ( material.diffuseColor * 1.45 + vec3( 0.008 ) ) * ( ttLobe * edgeRim * tipMask * 0.22 )
            );
          }`,
        });
      };
      return mat;
    });
  }

  // 5b. Matte Facial Hair / Beard material (fine stubble fuzz + subtle Charlie sheen, zero barcode cutout)
  function getBeard(rgb) {
    const key = `beard-${rgb.map((n) => n.toFixed(3)).join(',')}`;
    return register(key, () => {
      const col = linearColor(rgb);
      const sheenCol = new T.Color().setRGB(
        clamp(rgb[0] * 1.8 + 0.014, 0.02, 0.12),
        clamp(rgb[1] * 1.8 + 0.012, 0.02, 0.10),
        clamp(rgb[2] * 1.8 + 0.010, 0.02, 0.09),
        T.LinearSRGBColorSpace,
      );
      const mat = new T.MeshPhysicalMaterial({
        color: col,
        vertexColors: true,
        normalMap: textures.fabricNormal,
        normalScale: new T.Vector2(0.55, 0.55),
        roughness: 0.86,
        metalness: 0,
        specularIntensity: 0.10,
        sheen: 0.65,
        sheenRoughness: 0.75,
        sheenColor: sheenCol,
        envMapIntensity: 0.14,
      });
      mat.customProgramCacheKey = () => 'crowd-beard-v1';
      mat.onBeforeCompile = (shader) => {
        patchPhysicalShader(shader, phoneUniforms, {
          directLightInsert: `
          {
            float rimNV = saturate( dot( geometryNormal, geometryViewDir ) );
            float fuzz = pow( 1.0 - rimNV, 2.8 );
            float rimWrap = saturate( ( dot( geometryNormal, directLight.direction ) + 0.25 ) / 1.25 );
            float rimBack = 0.18 + 0.82 * saturate( dot( -geometryViewDir, directLight.direction ) * 0.5 + 0.5 );
            sheenSpecularDirect += directLight.color * ( ( material.diffuseColor * 0.8 + vec3( 0.008 ) ) * fuzz * rimWrap * rimBack * 0.30 );
          }`,
        });
      };
      return mat;
    });
  }

  // 6. Phone chassis & glowing HDR viewfinder screen
  function getPhoneChassis() {
    return register('phone-chassis', () =>
      new T.MeshPhysicalMaterial({
        color: linearColor([0.025, 0.026, 0.030]),
        roughness: 0.32,
        metalness: 0.45,
        clearcoat: 0.4,
        clearcoatRoughness: 0.2,
      }),
    );
  }

  function getPhoneScreen() {
    return register('phone-screen', () =>
      new T.MeshBasicMaterial({
        map: textures.phoneScreenMap,
        // HDR linear boost so screen glows visibly at exposure 0.12 and blooms softly in camera-pipeline
        color: new T.Color().setRGB(5.2, 5.6, 6.6, T.LinearSRGBColorSpace),
        toneMapped: true,
      }),
    );
  }

  return {
    getFabric,
    getDenim,
    getNylonLeather,
    getSkin,
    getHair,
    getBeard,
    getPhoneChassis,
    getPhoneScreen,
    dispose() {
      for (const m of materials) m.dispose();
      cache.clear();
      materials.length = 0;
    },
  };
}

// Rigid smartphone mesh (real-world dimensions, attached to holding hand bone)
function createPhoneAssembly(side, metrics, matLib, heightScale, sharedPhoneGeoms) {
  const isL = side < 0;
  const { xH, yH, zH } = isL ? metrics.handBasisL : metrics.handBasisR;
  const group = new T.Group();
  // Seat phone naturally down inside the palm & thumb cradle with fingers wrapping behind the chassis!
  const gripPos = new T.Vector3()
    .addScaledVector(xH, -0.022 * metrics.H)
    .addScaledVector(yH, metrics.handLen * 0.44)
    .addScaledVector(zH, 0.006 * metrics.H);
  group.position.copy(gripPos);

  // Align phone local axes: +Y = phone top (along fingers), +Z = screen normal (facing palm/viewer), +X = phone width
  const phoneY = yH.clone().normalize();
  const phoneZ = xH.clone().negate().normalize(); // screen faces inward out of palm toward user's face!
  const phoneX = new T.Vector3().crossVectors(phoneY, phoneZ).normalize();
  const basis = new T.Matrix4().makeBasis(phoneX, phoneY, phoneZ);
  group.quaternion.setFromRotationMatrix(basis);

  // Compensate person's height scale so the smartphone always has true physical dimensions (7.4 x 15.0 cm)
  const invS = 1 / Math.max(0.5, heightScale);
  group.scale.setScalar(invS);

  const chassis = new T.Mesh(sharedPhoneGeoms.chassis, matLib.getPhoneChassis());
  chassis.castShadow = true;
  chassis.receiveShadow = true;
  group.add(chassis);

  const camBump = new T.Mesh(sharedPhoneGeoms.camBump, matLib.getPhoneChassis());
  camBump.position.set(-0.017, 0.048, -0.0052);
  group.add(camBump);

  const screen = new T.Mesh(sharedPhoneGeoms.screen, matLib.getPhoneScreen());
  screen.position.set(0, 0, 0.0046);
  screen.castShadow = false;
  screen.receiveShadow = false;
  group.add(screen);

  return group;
}

// ============================================================================
// Stage 5: Crowd Assembly, Zero-Allocation 2-Bone IK, Life & Dispose
// ============================================================================

// Linear RGB albedos strictly in [0.02, 0.06] for dark clubwear.
const TOP_PALETTE = [
  [0.021, 0.021, 0.023],
  [0.032, 0.033, 0.036],
  [0.044, 0.046, 0.050],
  [0.022, 0.028, 0.046],
  [0.028, 0.036, 0.024],
  [0.045, 0.022, 0.026],
  [0.036, 0.031, 0.028],
  [0.050, 0.052, 0.056],
];

const PANT_PALETTE = [
  [0.022, 0.028, 0.048],
  [0.024, 0.025, 0.028],
  [0.034, 0.038, 0.048],
  [0.028, 0.035, 0.025],
  [0.036, 0.037, 0.041],
];

const SHOE_PALETTE = [
  [0.022, 0.022, 0.024],
  [0.030, 0.029, 0.028],
  [0.038, 0.036, 0.034],
];

const HAIR_PALETTE = [
  [0.016, 0.015, 0.015],
  [0.030, 0.022, 0.017],
  [0.052, 0.035, 0.022],
  [0.072, 0.042, 0.024],
  [0.105, 0.082, 0.050],
];

const SKIN_PALETTE = [
  [0.042, 0.024, 0.017],
  [0.078, 0.046, 0.031],
  [0.125, 0.080, 0.056],
  [0.175, 0.118, 0.088],
  [0.235, 0.165, 0.130],
];

const OUTERWEAR_TYPES = ['hoodie-down', 'hoodie-up', 'bomber', 'coat', 'tee'];
const PANT_TYPES = ['jeans', 'cargo'];
const SHOE_TYPES = ['sneakers', 'boots'];
const HAIR_TYPES = ['short', 'buzz', 'curly', 'long', 'ponytail', 'bun', 'cap', 'beanie'];
const BASE_POSES = ['pockets', 'relaxed', 'crossed', 'one-pocket'];

// Seeded 12-person default crowd at the exact same positions as the original DEFAULT_CROWD,
// enriched with anatomical variety (sex, build, posture, pants, shoes, beards, pairs).
const DEFAULT_CROWD = [
  { x: -1.35, z: -0.78, height: 1.82, yaw: -0.14, sex: 'male', buildTier: 1, outerwear: 'bomber', pants: 'jeans', shoes: 'boots', hair: 'short', beard: true, pose: 'pockets', pair: 1 },
  { x: -0.68, z: -0.52, height: 1.66, yaw: 0.22, sex: 'female', buildTier: 0, outerwear: 'hoodie-down', pants: 'jeans', shoes: 'sneakers', hair: 'long', pose: 'one-pocket', pair: 0 },
  { x: 0.62, z: -0.78, height: 1.78, yaw: 0.08, sex: 'male', buildTier: 1, outerwear: 'tee', pants: 'cargo', shoes: 'sneakers', hair: 'curly', pose: 'raised-arm', raisedSide: 1 },
  { x: 1.48, z: -0.45, height: 1.91, yaw: 0.28, sex: 'male', buildTier: 2, outerwear: 'coat', pants: 'jeans', shoes: 'boots', hair: 'beanie', beard: true, pose: 'crossed' },
  { x: -0.22, z: 0.38, height: 1.63, yaw: -0.05, sex: 'female', buildTier: 0, outerwear: 'hoodie-down', pants: 'cargo', shoes: 'sneakers', hair: 'ponytail', pose: 'raised-phone', raisedSide: 1, pair: 5 },
  { x: -1.08, z: 0.62, height: 1.76, yaw: -0.18, sex: 'male', buildTier: 1, outerwear: 'hoodie-up', pants: 'jeans', shoes: 'sneakers', hair: 'buzz', beard: true, pose: 'pockets', pair: 4 },
  { x: 1.78, z: 0.55, height: 1.72, yaw: 0.32, sex: 'male', buildTier: 0, outerwear: 'bomber', pants: 'cargo', shoes: 'sneakers', hair: 'cap', pose: 'relaxed' },
  { x: -1.9, z: 0.95, height: 1.58, yaw: -0.26, sex: 'female', buildTier: 1, outerwear: 'coat', pants: 'jeans', shoes: 'boots', hair: 'long', pose: 'crossed' },
  { x: -0.55, z: 3.3, height: 1.86, yaw: -0.24, sex: 'male', buildTier: 2, outerwear: 'hoodie-down', pants: 'cargo', shoes: 'boots', hair: 'cap', capBackwards: true, beard: true, pose: 'one-pocket', pair: 11 },
  { x: 0.3, z: 3.9, height: 1.69, yaw: 0.25, sex: 'female', buildTier: 1, outerwear: 'tee', pants: 'jeans', shoes: 'sneakers', hair: 'bun', pose: 'pockets', pair: 10 },
  { x: 1.25, z: 3.45, height: 1.8, yaw: 0.16, sex: 'male', buildTier: 1, outerwear: 'bomber', pants: 'jeans', shoes: 'boots', hair: 'buzz', pose: 'relaxed', pair: 9 },
  { x: -0.82, z: 3.68, height: 1.93, yaw: -0.08, sex: 'male', buildTier: 2, outerwear: 'hoodie-up', pants: 'cargo', shoes: 'boots', hair: 'short', pose: 'raised-arm', raisedSide: -1, pair: 8 },
];

// Pre-allocated scratch math objects for zero-allocation update(t, sound).
const _vA = new T.Vector3();
const _vB = new T.Vector3();
const _vC = new T.Vector3();
const _vD = new T.Vector3();
const _vE = new T.Vector3();
const _vF = new T.Vector3();
const _ikU = new T.Vector3();
const _ikP = new T.Vector3();
const _ikDirA = new T.Vector3();
const _ikDirB = new T.Vector3();
const _ikX0 = new T.Vector3();
const _ikY0 = new T.Vector3();
const _ikZ0 = new T.Vector3();
const _ikX1 = new T.Vector3();
const _ikY1 = new T.Vector3();
const _ikZ1 = new T.Vector3();
const _ikM0 = new T.Matrix4();
const _ikM1 = new T.Matrix4();
const _ikR = new T.Matrix4();
const _ikQInv = new T.Quaternion();
const _qTmp1 = new T.Quaternion();
const _qTmp2 = new T.Quaternion();
const _qTmp3 = new T.Quaternion();
const _qTmp4 = new T.Quaternion();
const _eTmp = new T.Euler(0, 0, 0, 'YXZ');
const _upY = new T.Vector3(0, 1, 0);

function setBasisMat(mat, x, y, z) {
  const e = mat.elements;
  e[0] = x.x; e[4] = y.x; e[8] = z.x; e[12] = 0;
  e[1] = x.y; e[5] = y.y; e[9] = z.y; e[13] = 0;
  e[2] = x.z; e[6] = y.z; e[10] = z.z; e[14] = 0;
  e[3] = 0;   e[7] = 0;   e[11] = 0;  e[15] = 1;
}

// Compute quaternion mapping right-handed basis (x0,y0,z0) -> (x1,y1,z1) with zero allocation.
function quatFromBasisMap(outQ, x0, y0, z0, x1, y1, z1) {
  setBasisMat(_ikM0, x0, y0, z0);
  _ikM0.transpose();
  setBasisMat(_ikM1, x1, y1, z1);
  _ikR.multiplyMatrices(_ikM1, _ikM0);
  outQ.setFromRotationMatrix(_ikR);
}

// Exact analytical 2-bone IK in boneA's parent local space, zero allocation, hinge-aligned.
function solveTwoBoneIK(boneA, boneB, bindDirA, bindDirB, bindPole, lenA, lenB, targetVec, poleVec) {
  const minD = Math.abs(lenA - lenB) + 0.008;
  const maxD = (lenA + lenB) * 0.996;
  const rawD = targetVec.length();
  const d = clamp(rawD, minD, maxD);

  _ikU.copy(targetVec).multiplyScalar(1 / Math.max(rawD, 1e-6));
  // Orthogonalize pole vector against target direction
  _ikP.copy(poleVec).addScaledVector(_ikU, -poleVec.dot(_ikU));
  if (_ikP.lengthSq() < 1e-8) _ikP.set(0, 0, -1).addScaledVector(_ikU, _ikU.z);
  _ikP.normalize();

  const cosA = clamp((lenA * lenA + d * d - lenB * lenB) / (2 * lenA * d), -1, 1);
  const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));

  // Solved middle joint position E relative to boneA origin
  _vE.copy(_ikU).multiplyScalar(lenA * cosA).addScaledVector(_ikP, lenA * sinA);
  _ikDirA.copy(_vE).normalize();
  _ikDirB.copy(_ikU).multiplyScalar(d).sub(_vE).normalize();

  // Bind-pose orthonormal basis for boneA: X = bindDirA, Y = ortho(bindPole), Z = X x Y
  _ikX0.copy(bindDirA);
  _ikY0.copy(bindPole).addScaledVector(_ikX0, -bindPole.dot(_ikX0)).normalize();
  _ikZ0.crossVectors(_ikX0, _ikY0).normalize();

  // Target orthonormal basis for boneA: X = dirA, Y = ortho(pole), Z = X x Y
  _ikX1.copy(_ikDirA);
  _ikY1.copy(_ikP).addScaledVector(_ikX1, -_ikP.dot(_ikX1));
  if (_ikY1.lengthSq() < 1e-8) _ikY1.copy(_ikY0);
  else _ikY1.normalize();
  _ikZ1.crossVectors(_ikX1, _ikY1).normalize();

  quatFromBasisMap(boneA.quaternion, _ikX0, _ikY0, _ikZ0, _ikX1, _ikY1, _ikZ1);

  // Transform desired lower bone direction into boneA's local space; hinge axis maps back to _ikZ0!
  _ikQInv.copy(boneA.quaternion).invert();
  _ikX1.copy(_ikDirB).applyQuaternion(_ikQInv).normalize();
  _ikZ1.copy(_ikZ0).addScaledVector(_ikX1, -_ikZ0.dot(_ikX1));
  if (_ikZ1.lengthSq() < 1e-8) _ikZ1.copy(_ikZ0);
  else _ikZ1.normalize();
  _ikY1.crossVectors(_ikZ1, _ikX1).normalize();

  // Bind-pose lower bone basis sharing the same hinge normal _ikZ0
  _ikX0.copy(bindDirB);
  _ikZ0.addScaledVector(_ikX0, -_ikZ0.dot(_ikX0)).normalize();
  _ikY0.crossVectors(_ikZ0, _ikX0).normalize();

  quatFromBasisMap(boneB.quaternion, _ikX0, _ikY0, _ikZ0, _ikX1, _ikY1, _ikZ1);
}

// Smooth deterministic raise/lower envelope for cheering arms (returns 0..1).
function armRaiseEnvelope(time, phase, period, duty) {
  const u = ((time / period + phase) % 1 + 1) % 1;
  // Smooth bell: rises cleanly over 0..0.18, holds up across duty, lowers cleanly back to resting.
  const rise = smootherstep(0.0, 0.16, u);
  const fall = 1 - smootherstep(duty, Math.min(0.98, duty + 0.18), u);
  return clamp(rise * fall, 0, 1);
}

// Smooth deterministic talk-window envelope for paired crowd members (returns 0..1).
function talkWindowEnvelope(time, phase, period) {
  const u = ((time / period + phase) % 1 + 1) % 1;
  const rise = smootherstep(0.18, 0.28, u);
  const fall = 1 - smootherstep(0.46, 0.58, u);
  return clamp(rise * fall, 0, 1);
}

function parseColorInRange(value, fallback) {
  if (!value) return fallback;
  const c = new T.Color(value);
  return [clamp(c.r, 0.02, 0.06), clamp(c.g, 0.02, 0.06), clamp(c.b, 0.02, 0.06)];
}

function normalizeSpec(raw, index, room, isDefault) {
  const rng = makeRng(hashSeed(raw.seed ?? `crowd-${index}`));
  const pos = Array.isArray(raw.position) ? raw.position : null;
  const rawX = pos ? pos[0] : (raw.x ?? rngRange(rng, -1.8, 1.8));
  const rawZ = pos ? (pos.length >= 3 ? pos[2] : pos[1]) : (raw.z ?? rngRange(rng, -0.9, 3.8));
  const halfW = room?.width ? room.width * 0.5 - 0.5 : 2.0;
  const maxZ = room?.length ? Math.min(4, room.length * 0.5 - 0.8) : 4.0;
  const minZ = room?.length ? Math.max(-1, -room.length * 0.5 + 1.5) : -1.0;

  const jitterX = isDefault ? rngRange(rng, -0.04, 0.04) : 0;
  const jitterZ = isDefault ? rngRange(rng, -0.05, 0.05) : 0;
  const x = clamp(rawX + jitterX, -halfW, halfW);
  const z = isDefault ? clamp(rawZ + jitterZ, minZ, maxZ) : rawZ;

  let yaw = 0;
  if (typeof raw.yaw === 'number') yaw = raw.yaw;
  else if (typeof raw.rotation === 'number') yaw = raw.rotation;
  else if (Array.isArray(raw.rotation) && typeof raw.rotation[1] === 'number') yaw = raw.rotation[1] * DEG;
  else yaw = rngRange(rng, -0.25, 0.25);

  const height = clamp(raw.height ?? rngRange(rng, 1.55, 1.95), 1.55, 1.95);
  const sex = raw.sex === 'female' || raw.sex === 'male'
    ? raw.sex
    : raw.hair === 'long' || raw.hair === 'ponytail' || raw.hair === 'bun'
      ? 'female'
      : rng() < 0.36
        ? 'female'
        : 'male';

  let buildTier;
  if (Number.isInteger(raw.buildTier)) buildTier = clamp(raw.buildTier, 0, 2);
  else if (typeof raw.build === 'number') buildTier = raw.build < 0.96 ? 0 : raw.build > 1.06 ? 2 : 1;
  else buildTier = Math.floor(rng() * 3);

  const outerwear = raw.outerwear ?? raw.clothing ?? rngPick(rng, OUTERWEAR_TYPES);
  const pants = raw.pants ?? rngPick(rng, PANT_TYPES);
  const shoes = raw.shoes ?? rngPick(rng, SHOE_TYPES);
  const hair = raw.hair ?? rngPick(rng, HAIR_TYPES);
  const beard = raw.beard ?? (sex === 'male' && rng() < 0.42);
  const pose = raw.pose ?? rngPick(rng, BASE_POSES);
  const raisedSide = raw.raisedSide ?? (rng() < 0.5 ? -1 : 1);

  return {
    rng,
    spec: {
      index,
      x,
      z,
      yaw,
      height,
      sex,
      buildTier,
      outerwear,
      pants,
      shoes,
      hair,
      beard: Boolean(beard),
      pose,
      raisedSide,
      capBackwards: Boolean(raw.capBackwards),
      pair: typeof raw.pair === 'number' ? raw.pair : -1,
      topColor: parseColorInRange(raw.color, rngPick(rng, TOP_PALETTE)),
      pantColor: rngPick(rng, PANT_PALETTE),
      shoeColor: rngPick(rng, SHOE_PALETTE),
      hatColor: rngPick(rng, TOP_PALETTE),
      hairColor: rngPick(rng, HAIR_PALETTE),
      skinColor: rngPick(rng, SKIN_PALETTE),
    },
  };
}

function createGeometryCache() {
  const metricsMap = new Map();
  const geomMap = new Map();
  const allGeoms = [];

  function getMetrics(sex, buildTier) {
    const key = `${sex}-${buildTier}`;
    if (!metricsMap.has(key)) metricsMap.set(key, getArchetypeMetrics(sex, buildTier));
    return metricsMap.get(key);
  }

  function cached(key, buildFn) {
    if (geomMap.has(key)) return geomMap.get(key);
    const g = buildFn();
    if (g) {
      geomMap.set(key, g);
      allGeoms.push(g);
    }
    return g;
  }

  const sharedPhoneGeoms = {
    chassis: new T.BoxGeometry(0.074, 0.150, 0.0085),
    camBump: new T.BoxGeometry(0.026, 0.028, 0.0025),
    screen: new T.PlaneGeometry(0.068, 0.142),
  };
  allGeoms.push(sharedPhoneGeoms.chassis, sharedPhoneGeoms.camBump, sharedPhoneGeoms.screen);

  return {
    getMetrics,
    getBody: (m) => cached(`body-${m.key}`, () => buildBodyGeometry(m)),
    getTop: (m, style) => cached(`top-${m.key}-${style}`, () => buildTopGeometry(m, style, hashSeed(`${m.key}-${style}`) % 97)),
    getBottom: (m, style) => cached(`bot-${m.key}-${style}`, () => buildBottomGeometry(m, style, hashSeed(`${m.key}-${style}`) % 89)),
    getShoes: (m, style) => cached(`shoe-${m.key}-${style}`, () => buildShoesGeometry(m, style)),
    getHat: (m, style, back) => cached(`hat-${m.key}-${style}-${back ? 1 : 0}`, () => buildHatGeometry(m, style, back)),
    getHair: (m, style) =>
      cached(`hair-${m.key}-${style}`, () => buildHairGeometry(m, style, hashSeed(`${m.key}-${style}`))),
    getBeard: (m) => cached(`beard-${m.key}`, () => buildBeardOnlyGeometry(m)),
    sharedPhoneGeoms,
    dispose() {
      for (const g of allGeoms) g.dispose();
      allGeoms.length = 0;
      geomMap.clear();
      metricsMap.clear();
    },
  };
}

function buildPersonInstance(spec, rng, geomCache, matLib) {
  const metrics = geomCache.getMetrics(spec.sex, spec.buildTier);
  const H = metrics.H;
  const heightScale = spec.height / H;
  const { skeleton, bones } = createSkeleton(metrics);

  const root = new T.Group();
  root.position.set(spec.x, 0, spec.z);
  root.rotation.y = spec.yaw;
  root.scale.setScalar(heightScale);

  // Add skeleton root bone directly under person root so all shared-skeleton SkinnedMeshes inherit it cleanly.
  root.add(bones[0]);

  function attachSkinned(geom, mat, castShadow = true) {
    if (!geom) return null;
    const mesh = new T.SkinnedMesh(geom, mat);
    mesh.bind(skeleton);
    mesh.castShadow = castShadow;
    mesh.receiveShadow = true;
    root.add(mesh);
    return mesh;
  }

  // 1. Anatomical Body (Skin)
  attachSkinned(geomCache.getBody(metrics), matLib.getSkin(spec.skinColor));

  // 2. Outerwear / Top layer
  const topMat =
    spec.outerwear === 'bomber'
      ? matLib.getNylonLeather(spec.topColor, 'nylon')
      : matLib.getFabric(spec.topColor, spec.outerwear === 'coat' ? 'wool' : 'cotton');
  attachSkinned(geomCache.getTop(metrics, spec.outerwear), topMat);

  // 3. Bottom layer (Jeans or Cargo)
  const botMat =
    spec.pants === 'jeans'
      ? matLib.getDenim(spec.pantColor)
      : matLib.getFabric(spec.pantColor, 'cotton');
  attachSkinned(geomCache.getBottom(metrics, spec.pants), botMat);

  // 4. Footwear layer (Sneakers or Boots)
  attachSkinned(geomCache.getShoes(metrics, spec.shoes), matLib.getNylonLeather(spec.shoeColor, 'shoe'));

  // 5. Hair, Optional Hat & Matte Sculpted Beard
  const isHoodUp = spec.outerwear === 'hoodie-up';
  const isCap = !isHoodUp && spec.hair === 'cap';
  const isBeanie = !isHoodUp && spec.hair === 'beanie';
  const hairMat = matLib.getHair(spec.hairColor);

  if (isHoodUp) {
    attachSkinned(geomCache.getHair(metrics, 'buzz'), matLib.getBeard(spec.hairColor));
  } else if (isCap || isBeanie) {
    attachSkinned(geomCache.getHair(metrics, 'under-hat'), matLib.getBeard(spec.hairColor));
    const hatMat = matLib.getFabric(spec.hatColor, isBeanie ? 'knit' : 'cotton');
    attachSkinned(geomCache.getHat(metrics, isCap ? 'cap' : 'beanie', spec.capBackwards), hatMat);
  } else {
    attachSkinned(geomCache.getHair(metrics, spec.hair), spec.hair === 'buzz' ? matLib.getBeard(spec.hairColor) : hairMat);
  }
  if (spec.beard) {
    attachSkinned(geomCache.getBeard(metrics), matLib.getBeard(spec.hairColor));
  }

  // 6. Optional rigid smartphone attached to the holding hand bone
  let phoneGroup = null;
  if (spec.pose === 'raised-phone') {
    const handBone = bones[spec.raisedSide < 0 ? BONE.handL : BONE.handR];
    phoneGroup = createPhoneAssembly(spec.raisedSide, metrics, matLib, heightScale, geomCache.sharedPhoneGeoms);
    handBone.add(phoneGroup);
  }

  // Precompute canonical bind-pose limb vectors & lengths for zero-alloc IK
  const J = metrics.joints;
  const legBind = {
    L: {
      hipOff: J[BONE.thighL].clone().sub(J[BONE.pelvis]),
      dirA: J[BONE.shinL].clone().sub(J[BONE.thighL]).normalize(),
      dirB: J[BONE.footL].clone().sub(J[BONE.shinL]).normalize(),
      lenA: J[BONE.shinL].distanceTo(J[BONE.thighL]),
      lenB: J[BONE.footL].distanceTo(J[BONE.shinL]),
      pole: new T.Vector3(0, 0, -1),
    },
    R: {
      hipOff: J[BONE.thighR].clone().sub(J[BONE.pelvis]),
      dirA: J[BONE.shinR].clone().sub(J[BONE.thighR]).normalize(),
      dirB: J[BONE.footR].clone().sub(J[BONE.shinR]).normalize(),
      lenA: J[BONE.shinR].distanceTo(J[BONE.thighR]),
      lenB: J[BONE.footR].distanceTo(J[BONE.shinR]),
      pole: new T.Vector3(0, 0, -1),
    },
  };
  const armBind = {
    L: {
      shOffFromClav: J[BONE.upperArmL].clone().sub(J[BONE.clavicleL]),
      clavOffFromSpine3: J[BONE.clavicleL].clone().sub(J[BONE.spine3]),
      dirA: J[BONE.lowerArmL].clone().sub(J[BONE.upperArmL]).normalize(),
      dirB: J[BONE.handL].clone().sub(J[BONE.lowerArmL]).normalize(),
      lenA: J[BONE.lowerArmL].distanceTo(J[BONE.upperArmL]),
      lenB: J[BONE.handL].distanceTo(J[BONE.lowerArmL]),
      pole: new T.Vector3(-0.22, -0.22, 0.95).normalize(),
    },
    R: {
      shOffFromClav: J[BONE.upperArmR].clone().sub(J[BONE.clavicleR]),
      clavOffFromSpine3: J[BONE.clavicleR].clone().sub(J[BONE.spine3]),
      dirA: J[BONE.lowerArmR].clone().sub(J[BONE.upperArmR]).normalize(),
      dirB: J[BONE.handR].clone().sub(J[BONE.lowerArmR]).normalize(),
      lenA: J[BONE.lowerArmR].distanceTo(J[BONE.upperArmR]),
      lenB: J[BONE.handR].distanceTo(J[BONE.lowerArmR]),
      pole: new T.Vector3(0.22, -0.22, 0.95).normalize(),
    },
  };

  // Seeded contrapposto stance & natural foot anchors pinned strictly to floor y = 0
  const weightSide = rng() < 0.5 ? -1 : 1;
  const stanceExtra = rngRange(rng, 0.018, 0.042) * H;
  const staggerZ = rngRange(rng, 0.018, 0.048) * H;
  const footAnchorL = new T.Vector3(
    -(metrics.ankleX + stanceExtra),
    metrics.ankleY,
    weightSide < 0 ? staggerZ * 0.45 : -staggerZ,
  );
  const footAnchorR = new T.Vector3(
    metrics.ankleX + stanceExtra,
    metrics.ankleY,
    weightSide > 0 ? staggerZ * 0.45 : -staggerZ,
  );
  const toeOutL = rngRange(rng, 0.12, 0.25);
  const toeOutR = -rngRange(rng, 0.12, 0.25);
  const footQuatL = new T.Quaternion().setFromAxisAngle(_upY, toeOutL);
  const footQuatR = new T.Quaternion().setFromAxisAngle(_upY, toeOutR);
  const kneePoleL = new T.Vector3(-Math.sin(toeOutL) * 0.65, 0, -Math.cos(toeOutL)).normalize();
  const kneePoleR = new T.Vector3(-Math.sin(toeOutR) * 0.65, 0, -Math.cos(toeOutR)).normalize();

  // Base resting arm poses per side
  const pocketSide = rng() < 0.5 ? -1 : 1;
  function resolveArmRole(side) {
    if ((spec.pose === 'raised-arm' || spec.pose === 'raised-phone') && side === spec.raisedSide) {
      return spec.pose;
    }
    if (spec.pose === 'one-pocket') return side === pocketSide ? 'pockets' : 'relaxed';
    if (spec.pose === 'pockets' || spec.pose === 'crossed' || spec.pose === 'relaxed') return spec.pose;
    return rng() < 0.55 ? 'pockets' : 'relaxed';
  }

  return {
    spec,
    metrics,
    heightScale,
    root,
    skeleton,
    bones,
    phoneGroup,
    legBind,
    armBind,
    footAnchorL,
    footAnchorR,
    footQuatL,
    footQuatR,
    kneePoleL,
    kneePoleR,
    armRoleL: resolveArmRole(-1),
    armRoleR: resolveArmRole(1),
    pairIndex: spec.pair,
    pairYaw: 0,
    pairPeriod: 18,
    pairPhase: 0.1,
    anim: {
      seed: hashSeed(`anim-${spec.index}`),
      weightSide,
      posturePitch: rngRange(rng, -0.055, 0.030), // slight slouch to upright
      swayFreq: rngRange(rng, 0.11, 0.21),
      swayPhase: rngRange(rng, 0, TAU),
      swayAmp: rngRange(rng, 0.018, 0.032) * H,
      breathFreq: rngRange(rng, 0.21, 0.31),
      breathPhase: rngRange(rng, 0, TAU),
      headFreq: rngRange(rng, 0.09, 0.16),
      headPhase: rngRange(rng, 0, 100),
      headYawAmp: spec.pose === 'raised-phone' ? 0.12 : isHoodUp ? 0.20 : rngRange(rng, 0.24, 0.38),
      headPitchBase: rngRange(rng, 0.05, 0.14), // slight upward gaze toward ceiling rig / beams
      beatPhase: rngRange(rng, -0.45, 0.45),
      beatFreq: 2.02, // ~121 BPM club tempo feel
      grooveScale: spec.pose === 'raised-phone' ? 0.36 : rngRange(rng, 0.72, 1.25),
      raisePhase: spec.pose === 'raised-arm' ? 0.22 + rngRange(rng, -0.06, 0.10) : rngRange(rng, 0, 1),
      raisePeriod: rngRange(rng, 16, 24),
      raiseDuty: rngRange(rng, 0.46, 0.62),
      armWaveFreq: rngRange(rng, 0.24, 0.38),
      armWavePhase: rngRange(rng, 0, TAU),
    },
  };
}

// Compute wrist target & elbow pole in spine3-local space for any arm role, zero allocation.
function evalArmTarget(outWrist, outPole, role, side, p, time, groove, sound, raiseEnv) {
  const m = p.metrics;
  const H = m.H;
  const J = m.joints;
  const sp3 = J[BONE.spine3];
  const a = p.anim;
  const wave = Math.sin(time * a.armWaveFreq * TAU + a.armWavePhase);
  const drift = fbm1(time * 0.28 + a.headPhase, a.seed + (side < 0 ? 17 : 53));

  if (role === 'pockets') {
    outWrist.set(
      side * (m.hipRx * 0.76 + 0.012 * H),
      0.515 * H - sp3.y,
      -0.048 * H - sp3.z,
    );
    outPole.set(side * 0.72, -0.22, 0.66).normalize();
    return;
  }

  if (role === 'crossed') {
    const zLayer = side > 0 ? -0.022 * H : -0.046 * H;
    const yLayer = side > 0 ? 0.648 * H : 0.628 * H;
    outWrist.set(
      -side * (m.waistRx * 0.62),
      yLayer - sp3.y,
      -(m.chestRz + 0.024 * H) + zLayer - sp3.z,
    );
    outPole.set(side * 0.78, -0.45, 0.42).normalize();
    return;
  }

  if (role === 'raised-phone') {
    // Hold phone comfortably up in front of face/forehead filming the light show, with slow natural drift
    const panX = fbm1(time * 0.18 + a.headPhase, a.seed + 91) * 0.036 * H;
    const panY = fbm1(time * 0.15 + a.headPhase * 0.7, a.seed + 131) * 0.018 * H;
    outWrist.set(
      side * 0.062 * H + panX,
      0.905 * H - sp3.y + panY - groove * 0.008 * H,
      -0.255 * H - sp3.z,
    );
    outPole.set(side * 0.56, -0.78, -0.26).normalize();
    return;
  }

  // Relaxed resting target
  const restX = side * (m.hipRx + 0.058 * H);
  const restY = 0.468 * H - sp3.y;
  const restZ = -0.014 * H - sp3.z + drift * 0.015 * H;

  if (role === 'raised-arm') {
    // Smoothly blend between relaxed chest/side position and raised cheering overhead position!
    const upX = side * (m.shX + 0.055 * H) + wave * 0.028 * H;
    const upY = 1.075 * H - sp3.y + groove * 0.036 * H + wave * 0.014 * H;
    const upZ = -0.145 * H - sp3.z + drift * 0.022 * H;

    outWrist.set(
      mix(restX, upX, raiseEnv),
      mix(restY, upY, raiseEnv),
      mix(restZ, upZ, raiseEnv),
    );
    outPole
      .set(
        mix(side * 0.45, side * 0.55, raiseEnv),
        mix(-0.25, -0.76, raiseEnv),
        mix(0.85, -0.34, raiseEnv),
      )
      .normalize();
    return;
  }

  // Default 'relaxed': gentle club bounce and natural sway
  outWrist.set(
    restX + side * groove * 0.010 * H,
    restY + groove * 0.016 * H,
    restZ - sound * 0.018 * H,
  );
  outPole.set(side * 0.45, -0.24, 0.86).normalize();
}

export function createPeople(scene, specs, room) {
  const group = new T.Group();
  group.name = 'people';
  scene.add(group);

  const textures = createSharedTextures();
  const phoneUniforms = createPhoneUniforms();
  const matLib = createMaterialLibrary(textures, phoneUniforms);
  const geomCache = createGeometryCache();

  const isDefault = !Array.isArray(specs);
  const source = isDefault ? DEFAULT_CROWD : specs;
  const people = [];
  const phoneHolders = [];

  for (let i = 0; i < source.length; i++) {
    const { spec, rng } = normalizeSpec(source[i] ?? {}, i, room, isDefault);
    const person = buildPersonInstance(spec, rng, geomCache, matLib);
    group.add(person.root);
    people.push(person);
    if (person.phoneGroup && phoneHolders.length < MAX_PHONE_LIGHTS) {
      phoneHolders.push(person);
    }
  }

  // Link conversational pairs (from spec.pair or automatic nearest neighbor within 1.35 m)
  const pairedSet = new Set();
  for (let i = 0; i < people.length; i++) {
    const a = people[i];
    if (pairedSet.has(i)) continue;
    let j = a.pairIndex;
    if (j < 0 || j >= people.length || j === i || pairedSet.has(j)) {
      if (!isDefault) {
        let bestJ = -1;
        let bestD = 1.35;
        for (let k = i + 1; k < people.length; k++) {
          if (pairedSet.has(k)) continue;
          const d = Math.hypot(people[k].spec.x - a.spec.x, people[k].spec.z - a.spec.z);
          if (d < bestD) {
            bestD = d;
            bestJ = k;
          }
        }
        j = bestJ;
      } else {
        j = -1;
      }
    }
    if (j >= 0 && j < people.length && j !== i && !pairedSet.has(j)) {
      const b = people[j];
      pairedSet.add(i);
      pairedSet.add(j);
      const pRng = makeRng(hashSeed(`pair-${Math.min(i, j)}-${Math.max(i, j)}`));
      const period = rngRange(pRng, 15, 23);
      const phase = rngRange(pRng, 0, 1);

      // Compute relative yaw angle needed in each person's local frame to look toward partner
      const computeLocalYawTo = (fromP, toP) => {
        const dx = toP.spec.x - fromP.spec.x;
        const dz = toP.spec.z - fromP.spec.z;
        // Person facing -Z at yaw=0: forward = (-sin(yaw), 0, -cos(yaw)), angle to target = atan2(-dx, -dz)
        const worldAngle = Math.atan2(-dx, -dz);
        let rel = worldAngle - fromP.spec.yaw;
        while (rel > Math.PI) rel -= TAU;
        while (rel < -Math.PI) rel += TAU;
        return clamp(rel, -1.15, 1.15);
      };

      a.pairIndex = j;
      b.pairIndex = i;
      a.pairYaw = computeLocalYawTo(a, b);
      b.pairYaw = computeLocalYawTo(b, a);
      a.pairPeriod = b.pairPeriod = period;
      a.pairPhase = b.pairPhase = phase;
    } else {
      a.pairIndex = -1;
    }
  }

  phoneUniforms.uPhoneCount.value = phoneHolders.length;
  for (let i = 0; i < phoneHolders.length; i++) {
    // Cool smartphone screen glow (linear radiance calibrated for exposure 0.12) lighting holder's face & fingers
    phoneUniforms.uPhoneCol.value[i].set(2.4, 2.85, 3.85);
  }

  function update(t, sound = 0) {
    const time = Number.isFinite(t) ? t : 0;
    const s = clamp(Number.isFinite(sound) ? sound : 0, 0, 1);

    for (let i = 0; i < people.length; i++) {
      const p = people[i];
      const a = p.anim;
      const m = p.metrics;
      const H = m.H;
      const bones = p.bones;

      // 1. Eased organic noise + breathing + beat groove
      const sway =
        Math.sin(time * a.swayFreq * TAU + a.swayPhase) * 0.62 +
        fbm1(time * a.swayFreq * 0.9 + a.swayPhase, a.seed + 5) * 0.38;
      const breath = Math.sin(time * a.breathFreq * TAU + a.breathPhase);

      const rawBeat = 0.5 - 0.5 * Math.cos(time * a.beatFreq * TAU + a.beatPhase);
      const beatPulse = rawBeat * Math.sqrt(rawBeat);
      const groove = (0.08 + 0.92 * s) * (0.28 + 0.72 * beatPulse) * a.grooveScale;

      // Pair conversation envelope (smooth dwell turns both partners toward each other)
      const talkEnv = p.pairIndex >= 0 ? talkWindowEnvelope(time, p.pairPhase, p.pairPeriod) : 0;

      // 2. Pelvis position & rotation (weight shift + hip sway + beat knee dip)
      const pelvisX = a.weightSide * 0.012 * H + sway * a.swayAmp;
      const kneeDip = (0.008 + groove * 0.022 + Math.abs(sway) * 0.004) * H;
      const pelvisY = m.pelvisY - kneeDip;
      const pelvisZ = m.joints[BONE.pelvis].z + Math.sin(time * a.swayFreq * 0.5 * TAU + a.swayPhase) * 0.008 * H;

      bones[BONE.pelvis].position.set(pelvisX, pelvisY, pelvisZ);
      _eTmp.set(
        -groove * 0.032 + a.posturePitch * 0.25,
        sway * 0.048 + p.pairYaw * 0.14 * talkEnv,
        -sway * 0.045 - a.weightSide * 0.022,
        'YXZ',
      );
      bones[BONE.pelvis].quaternion.setFromEuler(_eTmp);

      // 3. Analytical 2-bone Leg IK pinning BOTH feet strictly to floor y = 0
      const pelQ = bones[BONE.pelvis].quaternion;
      _qTmp1.copy(pelQ).invert(); // pelvis^-1

      for (let sideIdx = 0; sideIdx < 2; sideIdx++) {
        const isL = sideIdx === 0;
        const lb = isL ? p.legBind.L : p.legBind.R;
        const bThigh = bones[isL ? BONE.thighL : BONE.thighR];
        const bShin = bones[isL ? BONE.shinL : BONE.shinR];
        const bFoot = bones[isL ? BONE.footL : BONE.footR];
        const fAnchor = isL ? p.footAnchorL : p.footAnchorR;
        const fQuat = isL ? p.footQuatL : p.footQuatR;
        const kPole = isL ? p.kneePoleL : p.kneePoleR;

        // Hip joint position in character root space
        _vA.copy(lb.hipOff).applyQuaternion(pelQ).add(bones[BONE.pelvis].position);
        // Desired target vector hip -> floor-planted ankle, transformed into pelvis local space
        _vB.subVectors(fAnchor, _vA).applyQuaternion(_qTmp1);
        _vC.copy(kPole).applyQuaternion(_qTmp1).normalize();

        solveTwoBoneIK(bThigh, bShin, lb.dirA, lb.dirB, lb.pole, lb.lenA, lb.lenB, _vB, _vC);

        // Counter-rotate ankle so shoe stays flat on the floor with its natural toe-out yaw
        _qTmp2.copy(pelQ).multiply(bThigh.quaternion).multiply(bShin.quaternion).invert();
        bFoot.quaternion.multiplyQuaternions(_qTmp2, fQuat);
      }

      // 4. Spine1 -> Spine2 -> Spine3 counter-sway, breathing, posture, groove & talk lean
      const spineYaw = p.pairYaw * 0.26 * talkEnv - sway * 0.025;
      const spinePitch = a.posturePitch - groove * 0.038 + breath * 0.012;
      const spineRoll = sway * 0.036 + a.weightSide * 0.015;

      _eTmp.set(spinePitch * 0.30, spineYaw * 0.30, spineRoll * 0.35, 'YXZ');
      bones[BONE.spine1].quaternion.setFromEuler(_eTmp);

      _eTmp.set(spinePitch * 0.35 + breath * 0.010, spineYaw * 0.35, spineRoll * 0.35, 'YXZ');
      bones[BONE.spine2].quaternion.setFromEuler(_eTmp);

      _eTmp.set(spinePitch * 0.35 + breath * 0.012, spineYaw * 0.35, spineRoll * 0.30, 'YXZ');
      bones[BONE.spine3].quaternion.setFromEuler(_eTmp);

      // 5. Neck & Head gaze (looking toward beams/lights, beat nod, turning smoothly to talk)
      const gazeYaw = fbm1(time * a.headFreq + a.headPhase, a.seed + 211) * a.headYawAmp;
      const gazePitch =
        a.headPitchBase +
        fbm1(time * a.headFreq * 0.8 + a.headPhase * 1.4, a.seed + 257) * 0.065;
      const talkNod = talkEnv * Math.sin(time * 1.75 * TAU + a.swayPhase) * 0.045;
      const headYawTotal = mix(gazeYaw, p.pairYaw * 0.60, talkEnv);
      const headPitchTotal = gazePitch - groove * 0.115 + talkNod - talkEnv * 0.04;
      const headRollTotal = sway * 0.03 + talkEnv * (p.pairYaw > 0 ? 0.05 : -0.05);

      _eTmp.set(headPitchTotal * 0.38, headYawTotal * 0.38, headRollTotal * 0.38, 'YXZ');
      bones[BONE.neck].quaternion.setFromEuler(_eTmp);

      _eTmp.set(headPitchTotal * 0.62, headYawTotal * 0.62, headRollTotal * 0.62, 'YXZ');
      bones[BONE.head].quaternion.setFromEuler(_eTmp);

      // 6. Clavicles + 2-Bone Arm IK + Hand/Finger Articulation
      const raiseEnv = armRaiseEnvelope(time, a.raisePhase, a.raisePeriod, a.raiseDuty);

      for (let sideIdx = 0; sideIdx < 2; sideIdx++) {
        const isL = sideIdx === 0;
        const side = isL ? -1 : 1;
        const role = isL ? p.armRoleL : p.armRoleR;
        const ab = isL ? p.armBind.L : p.armBind.R;
        const bClav = bones[isL ? BONE.clavicleL : BONE.clavicleR];
        const bUpper = bones[isL ? BONE.upperArmL : BONE.upperArmR];
        const bLower = bones[isL ? BONE.lowerArmL : BONE.lowerArmR];
        const bHand = bones[isL ? BONE.handL : BONE.handR];
        const bFin = bones[isL ? BONE.fingersL : BONE.fingersR];
        const bThumb = bones[isL ? BONE.thumbL : BONE.thumbR];

        const activeRaise = role === 'raised-arm' ? raiseEnv : role === 'raised-phone' ? 0.62 : 0;

        // Lift clavicle naturally when raising arm + subtle breathing shoulder rise
        const clavLift = side * (activeRaise * 0.20 + breath * 0.015 + groove * 0.018);
        const clavFwd = side * (role === 'crossed' ? -0.10 : role === 'raised-phone' ? -0.06 : 0.02);
        _eTmp.set(0, clavFwd, clavLift, 'YXZ');
        bClav.quaternion.setFromEuler(_eTmp);

        // Compute desired wrist target & elbow pole in spine3 local space
        evalArmTarget(_vD, _vF, role, side, p, time, groove, s, raiseEnv);

        // Shoulder world position in spine3 space = clavOff + clavQ * shOffFromClav
        _vA.copy(ab.shOffFromClav).applyQuaternion(bClav.quaternion).add(ab.clavOffFromSpine3);

        // Transform target vector (shoulder -> wrist) & elbow pole into clavicle local space
        _qTmp3.copy(bClav.quaternion).invert();
        _vB.subVectors(_vD, _vA).applyQuaternion(_qTmp3);
        _vC.copy(_vF).applyQuaternion(_qTmp3).normalize();

        solveTwoBoneIK(bUpper, bLower, ab.dirA, ab.dirB, ab.pole, ab.lenA, ab.lenB, _vB, _vC);

        // Hand & finger orientation
        if (role === 'raised-phone') {
          // Aim phone screen smoothly back toward the holder's face (+Z) with subtle filming tilt!
          const { xH, yH, zH } = isL ? m.handBasisL : m.handBasisR;
          // In bind pose, phone top = yH, phone screen normal = -xH.
          // Desired in spine3 space: phone top ~ slightly tilted up (0, 0.96, -0.26), screen normal ~ toward face (-side*0.10, 0.25, 0.96)
          const tiltY = fbm1(time * 0.16 + a.headPhase, a.seed + 311) * 0.14;
          _ikY1.set(tiltY * 0.35, 0.965, -0.26).normalize(); // desired yH
          _ikX1.set(side * 0.08 - tiltY * 0.4, -0.25, -0.965).normalize(); // desired xH (opposite screen normal)
          _ikZ1.crossVectors(_ikX1, _ikY1).normalize();
          _ikX1.crossVectors(_ikY1, _ikZ1).normalize();
          quatFromBasisMap(_qTmp4, xH, yH, zH, _ikX1, _ikY1, _ikZ1);
          // Convert desired spine3-space hand orientation into lowerArm local space
          _qTmp2.copy(bClav.quaternion).multiply(bUpper.quaternion).multiply(bLower.quaternion).invert();
          bHand.quaternion.multiplyQuaternions(_qTmp2, _qTmp4);

          // Gently cradle phone back with fingers & rest thumb along side edge
          _eTmp.set(0, 0, -side * 0.10, 'YXZ');
          bFin.quaternion.setFromEuler(_eTmp);
          _eTmp.set(0.14, 0, -side * 0.16, 'YXZ');
          bThumb.quaternion.setFromEuler(_eTmp);
        } else if (role === 'raised-arm') {
          const wristGroove = Math.sin(time * a.armWaveFreq * TAU + a.armWavePhase) * 0.18 + groove * 0.14;
          _eTmp.set(wristGroove * activeRaise, 0, -side * 0.10 * activeRaise, 'YXZ');
          bHand.quaternion.setFromEuler(_eTmp);
          const fingerCurl = mix(0.28, 0.14 + groove * 0.30, activeRaise);
          _eTmp.set(0, 0, -side * fingerCurl, 'YXZ');
          bFin.quaternion.setFromEuler(_eTmp);
          _eTmp.set(0, 0, -side * fingerCurl * 0.5, 'YXZ');
          bThumb.quaternion.setFromEuler(_eTmp);
        } else {
          _eTmp.set(0, 0, -side * 0.06, 'YXZ');
          bHand.quaternion.setFromEuler(_eTmp);
          const curl = role === 'pockets' || role === 'crossed' ? 0.42 : 0.22;
          _eTmp.set(0, 0, -side * curl, 'YXZ');
          bFin.quaternion.setFromEuler(_eTmp);
          _eTmp.set(0, 0, -side * curl * 0.45, 'YXZ');
          bThumb.quaternion.setFromEuler(_eTmp);
        }
      }
    }

    // Update world-space phone bounce light positions & screen normals (zero allocation)
    if (phoneHolders.length > 0) {
      for (let i = 0; i < phoneHolders.length; i++) {
        const ph = phoneHolders[i];
        ph.root.updateMatrixWorld(true);
        ph.phoneGroup.getWorldPosition(phoneUniforms.uPhonePos.value[i]);
        // Phone screen faces local +Z of phoneGroup; getWorldDirection returns world +Z!
        ph.phoneGroup.getWorldDirection(phoneUniforms.uPhoneDir.value[i]).normalize();
      }
    }
  }

  update(0, 0);

  function dispose() {
    scene.remove(group);
    for (let i = 0; i < people.length; i++) {
      people[i].skeleton.dispose();
    }
    geomCache.dispose();
    matLib.dispose();
    for (let i = 0; i < textures.list.length; i++) {
      textures.list[i].dispose();
    }
    people.length = 0;
    phoneHolders.length = 0;
  }

  return { group, update, dispose };
}
