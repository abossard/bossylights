import * as T from 'three';
import { GLTFLoader } from './vendor/three/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from './vendor/three/utils/SkeletonUtils.js';

const TAU = Math.PI * 2;
const DEG = Math.PI / 180;
const MAX_PHONE_LIGHTS = 4;

// ============================================================================
// Seeded deterministic math & noise utilities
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

function clampByte(v) {
  return v < 0 ? 0 : v > 255 ? 255 : v | 0;
}

// ============================================================================
// Renderpeople Asset Catalog & Seeded Club Palettes (linear RGB [0.02..0.065])
// ============================================================================

const MODEL_META = {
  eric:    { file: 'eric.glb',    sex: 'male',   baseHeight: 1.86, baseMinY: -0.005, baseHipY: 0.969 },
  carla:   { file: 'carla.glb',   sex: 'female', baseHeight: 1.73, baseMinY:  0.000, baseHipY: 0.895 },
  claudia: { file: 'claudia.glb', sex: 'female', baseHeight: 1.83, baseMinY: -0.007, baseHipY: 0.945 },
  sophia:  { file: 'sophia.glb',  sex: 'female', baseHeight: 1.72, baseMinY: -0.027, baseHipY: 0.842 },
  manuel:  { file: 'manuel.glb',  sex: 'male',   baseHeight: 1.89, baseMinY:  0.005, baseHipY: 0.950 },
  nathan:  { file: 'nathan.glb',  sex: 'male',   baseHeight: 1.87, baseMinY: -0.013, baseHipY: 0.955 },
};

const MALE_MODELS = ['eric', 'manuel', 'nathan'];
const FEMALE_MODELS = ['carla', 'claudia', 'sophia'];
const ALL_MODEL_KEYS = Object.keys(MODEL_META);

// Linear dark clubwear palettes applied via mask01 & mask02 while preserving photographed fold contrast.
const CLUB_TOP_TINTS = [
  [0.024, 0.025, 0.028], // matte black
  [0.036, 0.038, 0.043], // washed charcoal
  [0.024, 0.032, 0.054], // deep midnight navy
  [0.030, 0.042, 0.028], // dark olive
  [0.052, 0.024, 0.030], // deep oxblood / burgundy
  [0.044, 0.038, 0.034], // smoked espresso
  [0.050, 0.052, 0.058], // slate grey
  [0.028, 0.026, 0.038], // dark plum-charcoal
];

const CLUB_PANT_TINTS = [
  [0.022, 0.028, 0.048], // raw dark indigo denim
  [0.022, 0.023, 0.026], // black denim
  [0.034, 0.038, 0.048], // washed dark slate jeans
  [0.028, 0.036, 0.026], // dark olive cargo
  [0.038, 0.038, 0.042], // charcoal pants
];

// Same 12 crowd positions as original DEFAULT_CROWD, balanced 2x6 across all 6 unique photogrammetry humans
// with twins separated across front/back and left/right, distinct dark club tints, and varied poses.
const DEFAULT_CROWD = [
  { x: -1.35, z: -0.78, height: 1.82, yaw: -0.14, model: 'eric',    pose: 'idle',         pair: 1,  t1: 2, t2: 1 },
  { x: -0.68, z: -0.52, height: 1.66, yaw:  0.22, model: 'carla',   pose: 'groove',       pair: 0,  t1: 4, t2: 0 },
  { x:  0.62, z: -0.78, height: 1.78, yaw:  0.08, model: 'manuel',  pose: 'raised-arm',   pair: -1, t1: 0, t2: 3 },
  { x:  1.48, z: -0.45, height: 1.91, yaw:  0.28, model: 'nathan',  pose: 'idle',         pair: -1, t1: 1, t2: 1 },
  { x: -0.22, z:  0.38, height: 1.63, yaw: -0.05, model: 'sophia',  pose: 'raised-phone', pair: 5,  t1: 0, t2: 2 },
  { x: -1.08, z:  0.62, height: 1.76, yaw: -0.18, model: 'nathan',  pose: 'groove',       pair: 4,  t1: 3, t2: 4 },
  { x:  1.78, z:  0.55, height: 1.72, yaw:  0.32, model: 'claudia', pose: 'groove',       pair: -1, t1: 2, t2: 0 },
  { x: -1.90, z:  0.95, height: 1.58, yaw: -0.26, model: 'sophia',  pose: 'idle',         pair: -1, t1: 5, t2: 1 },
  { x: -0.55, z:  3.30, height: 1.86, yaw: -0.24, model: 'manuel',  pose: 'groove',       pair: 11, t1: 4, t2: 1 },
  { x:  0.30, z:  3.90, height: 1.69, yaw:  0.25, model: 'carla',   pose: 'idle',         pair: 10, t1: 3, t2: 2 },
  { x:  1.25, z:  3.45, height: 1.80, yaw:  0.16, model: 'eric',    pose: 'raised-arm',   pair: 9,  t1: 1, t2: 0 },
  { x: -0.82, z:  3.68, height: 1.93, yaw: -0.08, model: 'claudia', pose: 'idle',         pair: 8,  t1: 7, t2: 1 },
];

// ============================================================================
// Procedural Phone Viewfinder Screen Texture & Bounce Uniforms
// ============================================================================

function createPhoneScreenTexture() {
  const pW = 64;
  const pH = 128;
  const data = new Uint8Array(pW * pH * 4);
  for (let y = 0; y < pH; y++) {
    const vn = y / (pH - 1);
    for (let x = 0; x < pW; x++) {
      const un = x / (pW - 1);
      let r = 0.08;
      let g = 0.10;
      let b = 0.16;
      if (vn < 0.16) {
        r = 0.05;
        g = 0.055;
        b = 0.07;
        const dShut = Math.hypot(un - 0.5, (vn - 0.08) * 2.0);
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
        r = 0.05;
        g = 0.055;
        b = 0.075;
        const dRec = Math.hypot(un - 0.5, (vn - 0.955) * 2.0);
        if (dRec < 0.04) {
          r = 0.95;
          g = 0.12;
          b = 0.12;
        }
      } else {
        const vy = (vn - 0.16) / 0.75;
        const hazeGlow = Math.exp(-Math.pow((vy - 0.55) / 0.35, 2)) * Math.exp(-Math.pow((un - 0.5) / 0.45, 2));
        const beam1 = Math.exp(-Math.pow((un - 0.35 - (0.85 - vy) * 0.45) / 0.10, 2)) * smoothstep(0.15, 0.9, vy);
        const beam2 = Math.exp(-Math.pow((un - 0.68 + (0.85 - vy) * 0.38) / 0.12, 2)) * smoothstep(0.15, 0.9, vy);
        const ledBar = gauss(vy, 0.82, 0.035) * (0.55 + 0.45 * Math.sin(un * 24));
        const crowdSil = smoothstep(0.32, 0.18, vy) * (0.65 + 0.35 * Math.sin(un * 16));
        r = (0.14 + hazeGlow * 0.38 + beam1 * 0.35 + beam2 * 0.65 + ledBar * 0.45) * (1 - 0.75 * crowdSil);
        g = (0.18 + hazeGlow * 0.46 + beam1 * 0.65 + beam2 * 0.25 + ledBar * 0.55) * (1 - 0.75 * crowdSil);
        b = (0.28 + hazeGlow * 0.64 + beam1 * 0.85 + beam2 * 0.78 + ledBar * 0.85) * (1 - 0.75 * crowdSil);
      }
      const p = (y * pW + x) * 4;
      data[p] = clampByte(r * 255);
      data[p + 1] = clampByte(g * 255);
      data[p + 2] = clampByte(b * 255);
      data[p + 3] = 255;
    }
  }
  const tex = new T.DataTexture(data, pW, pH, T.RGBAFormat);
  tex.wrapS = T.ClampToEdgeWrapping;
  tex.wrapT = T.ClampToEdgeWrapping;
  tex.colorSpace = T.SRGBColorSpace;
  tex.minFilter = T.LinearFilter;
  tex.magFilter = T.LinearFilter;
  tex.needsUpdate = true;
  return tex;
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

// ============================================================================
// Photoreal Club PBR Material (garment recolor + Charlie fuzz + skin SSS + hair rim + phone bounce)
// ============================================================================

const CLUB_FRAG_PARS = `
uniform sampler2D uGarmentMask;
uniform vec3 uClothTint1;
uniform vec3 uClothTint2;
uniform vec3 uPhonePos[${MAX_PHONE_LIGHTS}];
uniform vec3 uPhoneDir[${MAX_PHONE_LIGHTS}];
uniform vec3 uPhoneCol[${MAX_PHONE_LIGHTS}];
uniform int uPhoneCount;
varying vec3 vWorldPosCustom;
`;

const CLUB_COLOR_GRADE = `
vec2 gMask = vec2( 0.0 );
#ifdef USE_MAP
  gMask = texture2D( uGarmentMask, vMapUv ).rg;
#endif
float rpClothMask = clamp( gMask.r + gMask.g, 0.0, 1.0 );
// Preserve authentic photographed fabric crease & stitch detail while grading bright studio clothes to dark clubwear
float origLuma = dot( diffuseColor.rgb, vec3( 0.2126, 0.7152, 0.0722 ) );
float clothDetail = clamp( 0.45 + 0.95 * pow( max( origLuma, 0.005 ), 0.55 ), 0.35, 1.45 );
vec3 gradedCloth = ( uClothTint1 * gMask.r + uClothTint2 * gMask.g ) * ( clothDetail / max( rpClothMask, 0.001 ) );
// Keep photographed skin, eyes, hair, and shoes intact (subtle warm club tone compression on bright studio highlights)
float skinWarmth = smoothstep( 0.015, 0.09, diffuseColor.r - diffuseColor.b );
float rpSkinMask = ( 1.0 - rpClothMask ) * skinWarmth * smoothstep( 0.03, 0.12, origLuma );
vec3 nonCloth = mix( diffuseColor.rgb * 0.52, diffuseColor.rgb * 0.72, rpSkinMask );
diffuseColor.rgb = mix( nonCloth, gradedCloth, rpClothMask );
`;

const CLUB_DIRECT_LIGHT_EXT = `
{
  float rimNV = saturate( dot( geometryNormal, geometryViewDir ) );
  float rimEdge = 1.0 - rimNV;
  float rimEdge2 = rimEdge * rimEdge;
  float rimGrazing = rimEdge2 * rimEdge;
  float rawNL = dot( geometryNormal, directLight.direction );
  float rimWrap = saturate( ( rawNL + 0.26 ) / 1.26 );
  float rimBack = 0.18 + 0.82 * saturate( dot( -geometryViewDir, directLight.direction ) * 0.5 + 0.5 );

  // 1. Fabric fibre fuzz silhouette rim on clothes (Charlie sheen + backlit edge)
  sheenSpecularDirect += directLight.color * (
    ( material.diffuseColor * 0.65 + vec3( 0.018 ) ) * ( rimGrazing * rimWrap * rimBack * 0.46 )
  );

  // 2. Skin red-shifted subsurface wrap + backlit thin-tissue translucency (ears, fingers, nose)
  float skinHint = smoothstep( 0.012, 0.065, material.diffuseColor.r - material.diffuseColor.b );
  if ( skinHint > 0.02 ) {
    float wrapNL = saturate( ( rawNL + 0.36 ) / 1.36 );
    float sssWrap = max( 0.0, wrapNL - dotNL );
    reflectedLight.directDiffuse += directLight.color * material.diffuseColor * vec3( 0.96, 0.29, 0.12 ) * ( sssWrap * skinHint * 0.72 * RECIPROCAL_PI );

    vec3 hBack = normalize( directLight.direction + geometryNormal * 0.42 );
    float bs = saturate( dot( geometryViewDir, -hBack ) );
    float backScatter = bs * bs * bs;
    float earHeadBias = smoothstep( 1.35, 1.62, vWorldPosCustom.y );
    reflectedLight.directDiffuse += directLight.color * vec3( 0.95, 0.22, 0.06 ) * ( skinHint * earHeadBias * backScatter * rimEdge * 0.22 );
  }

  // 3. Backlit hair halo rim on upper head silhouette
  float hairHead = ( 1.0 - skinHint ) * smoothstep( 1.42, 1.66, vWorldPosCustom.y );
  if ( hairHead > 0.02 ) {
    float bd = saturate( dot( -geometryViewDir, directLight.direction ) );
    float bd2 = bd * bd;
    float backDot = bd2 * bd2;
    reflectedLight.directSpecular += directLight.color * (
      ( material.diffuseColor * 1.4 + vec3( 0.014 ) ) * ( backDot * rimEdge2 * hairHead * 0.38 )
    );
  }
}
`;

const PHONE_BOUNCE_CALL = `
if ( uPhoneCount > 0 ) {
  for ( int pi = 0; pi < ${MAX_PHONE_LIGHTS}; pi ++ ) {
    if ( pi >= uPhoneCount ) break;
    vec3 toPhoneW = uPhonePos[ pi ] - vWorldPosCustom;
    float distSq = dot( toPhoneW, toPhoneW );
    if ( distSq > 0.90 ) continue;
    float dist = sqrt( max( distSq, 1e-5 ) );
    vec3 dirW = toPhoneW / dist;
    float cone = 0.24 + 0.76 * smoothstep( -0.35, 0.55, dot( -dirW, uPhoneDir[ pi ] ) );
    float atten = cone * smoothstep( 0.95, 0.14, dist ) / ( 0.045 + distSq );
    IncidentLight phoneLight;
    phoneLight.direction = normalize( mat3( viewMatrix ) * dirW );
    phoneLight.color = uPhoneCol[ pi ] * atten;
    phoneLight.visible = true;
    RE_Direct( phoneLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
  }
}
`;

function createClubPersonMaterial(srcMat, garmentMaskTex, clothTint1, clothTint2, phoneUniforms) {
  const sheenTint = new T.Color().setRGB(
    clamp((clothTint1[0] + clothTint2[0]) * 1.1 + 0.028, 0.04, 0.18),
    clamp((clothTint1[1] + clothTint2[1]) * 1.1 + 0.028, 0.04, 0.18),
    clamp((clothTint1[2] + clothTint2[2]) * 1.1 + 0.032, 0.04, 0.20),
    T.LinearSRGBColorSpace,
  );
  const mat = new T.MeshPhysicalMaterial({
    color: 0xffffff,
    map: srcMat.map,
    normalMap: srcMat.normalMap,
    normalScale: new T.Vector2(0.85, 0.85),
    roughnessMap: srcMat.roughnessMap,
    roughness: 1.0,
    metalness: 0.0,
    specularIntensity: 0.35,
    sheen: 0.68,
    sheenRoughness: 0.76,
    sheenColor: sheenTint,
    envMapIntensity: 0.24,
    side: T.FrontSide,
  });

  const uTint1 = new T.Vector3(clothTint1[0], clothTint1[1], clothTint1[2]);
  const uTint2 = new T.Vector3(clothTint2[0], clothTint2[1], clothTint2[2]);

  mat.customProgramCacheKey = () => 'rp-club-person-v1';
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, phoneUniforms, {
      uGarmentMask: { value: garmentMaskTex },
      uClothTint1: { value: uTint1 },
      uClothTint2: { value: uTint2 },
    });

    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWorldPosCustom;')
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        vec4 wpCustom = vec4( transformed, 1.0 );
        #ifdef USE_INSTANCING
          wpCustom = instanceMatrix * wpCustom;
        #endif
        wpCustom = modelMatrix * wpCustom;
        vWorldPosCustom = wpCustom.xyz;`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${CLUB_FRAG_PARS}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${CLUB_COLOR_GRADE}`)
      .replace('#include <lights_fragment_begin>', `#include <lights_fragment_begin>\n${PHONE_BOUNCE_CALL}`);

    const chunk = T.ShaderChunk.lights_physical_pars_fragment;
    const anchor = 'vec3 irradiance = dotNL * directLight.color;';
    if (chunk && chunk.includes(anchor)) {
      const patched = chunk.replace(anchor, () => `${anchor}\n${CLUB_DIRECT_LIGHT_EXT}`);
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <lights_physical_pars_fragment>',
        () => patched,
      );
    }
  };
  return mat;
}

// ============================================================================
// Mocap Clip Retargeting (prune facial/end/constant tracks + proportional hip bounce)
// ============================================================================

const SKIP_TRACK_BONES = new Set([
  'root',
  'jaw',
  'mouth_l',
  'mouth_r',
  'eye_l',
  'eye_r',
  'eyelid_l',
  'eyelid_r',
  'eyebrow_l',
  'eyebrow_r',
]);

// Bones modified procedurally after mixer.update(0): we snapshot their post-mixer quaternion
// and restore it before the next mixer.update(0) so Three.js PropertyMixer dirty-checks never skip an update.
const OVERLAY_BONES = [
  'spine_02',
  'neck',
  'head',
  'shoulder_r',
  'upperarm_r',
  'upperarm_twist_r',
  'lowerarm_r',
  'lowerarm_twist_r',
  'hand_r',
];

const KEEP_TRACK_BONES = new Set(['hip', ...OVERLAY_BONES]);

function isConstantTrack(values, stride, eps = 1e-4) {
  if (values.length <= stride) return true;
  for (let i = stride; i < values.length; i++) {
    if (Math.abs(values[i] - values[i % stride]) > eps) return false;
  }
  return true;
}

function buildRetargetedClip(baseClip, restHipPos, hipScaleRatio, suffix) {
  const tracks = [];
  for (let i = 0; i < baseClip.tracks.length; i++) {
    const tr = baseClip.tracks[i];
    const dotIdx = tr.name.indexOf('.');
    const boneName = dotIdx >= 0 ? tr.name.slice(0, dotIdx) : tr.name;
    // Preserve each person's exact sculpted photogrammetry face and skip leaf end-effectors.
    if (SKIP_TRACK_BONES.has(boneName) || boneName.includes('_end')) continue;

    if (tr.name.endsWith('.quaternion')) {
      if (!KEEP_TRACK_BONES.has(boneName) && isConstantTrack(tr.values, 4)) {
        continue;
      }
      tracks.push(tr);
    } else if (tr.name === 'hip.position') {
      const vals = tr.values;
      const n = vals.length / 3;
      let mx = 0;
      let my = 0;
      let mz = 0;
      for (let k = 0; k < n; k++) {
        mx += vals[k * 3];
        my += vals[k * 3 + 1];
        mz += vals[k * 3 + 2];
      }
      mx /= n;
      my /= n;
      mz /= n;
      const out = new Float32Array(vals.length);
      for (let k = 0; k < n; k++) {
        out[k * 3] = restHipPos.x + (vals[k * 3] - mx) * hipScaleRatio;
        out[k * 3 + 1] = restHipPos.y + (vals[k * 3 + 1] - my) * hipScaleRatio;
        out[k * 3 + 2] = restHipPos.z + (vals[k * 3 + 2] - mz) * hipScaleRatio;
      }
      tracks.push(new T.VectorKeyframeTrack('hip.position', tr.times, out));
    }
  }
  return new T.AnimationClip(`${baseClip.name}_${suffix}`, baseClip.duration, tracks);
}

// ============================================================================
// Deterministic Animation Envelopes & Pre-Allocated Scratch Math (0 alloc/frame)
// ============================================================================

function armRaiseEnvelope(time, phase, period, duty) {
  const u = ((time / period + phase) % 1 + 1) % 1;
  const rise = smootherstep(0.0, 0.16, u);
  const fall = 1 - smootherstep(duty, Math.min(0.98, duty + 0.18), u);
  return clamp(rise * fall, 0, 1);
}

function talkWindowEnvelope(time, phase, period) {
  const u = ((time / period + phase) % 1 + 1) % 1;
  const rise = smootherstep(0.18, 0.28, u);
  const fall = 1 - smootherstep(0.46, 0.58, u);
  return clamp(rise * fall, 0, 1);
}

const _axX = new T.Vector3(1, 0, 0);
const _axY = new T.Vector3(0, 1, 0);
const _axZ = new T.Vector3(0, 0, 1);
const _q1 = new T.Quaternion();
const _q2 = new T.Quaternion();
const _q3 = new T.Quaternion();
const _qTarget = new T.Quaternion();
const _eTmp = new T.Euler(0, 0, 0, 'ZYX');
const _vPhonePos = new T.Vector3();
const _vHeadPos = new T.Vector3();
const _vUp = new T.Vector3(0, 1, 0);
const _mLook = new T.Matrix4();
const _qParentWorld = new T.Quaternion();

// Apply additive rotation in Renderpeople spine/neck/head bone axes:
// local +X = world UP (yaw), local +Z = world right (pitch), local +Y = world back (roll).
function applyAdditiveSpineRot(bone, yaw, pitch, roll) {
  if (!bone) return;
  _q1.setFromAxisAngle(_axX, yaw);
  _q2.setFromAxisAngle(_axZ, pitch);
  _q3.setFromAxisAngle(_axY, roll);
  _q1.multiply(_q2).multiply(_q3);
  bone.quaternion.multiply(_q1);
}

// ============================================================================
// Spec Normalization & Crowd Creation
// ============================================================================

function parseColorInRange(value, fallback) {
  if (!value) return fallback;
  const c = new T.Color(value);
  return [clamp(c.r, 0.02, 0.065), clamp(c.g, 0.02, 0.065), clamp(c.b, 0.02, 0.065)];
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
  let modelKey = raw.model && MODEL_META[raw.model] ? raw.model : null;
  if (!modelKey) {
    if (raw.sex === 'female') modelKey = rngPick(rng, FEMALE_MODELS);
    else if (raw.sex === 'male') modelKey = rngPick(rng, MALE_MODELS);
    else modelKey = ALL_MODEL_KEYS[index % ALL_MODEL_KEYS.length];
  }

  const pose = raw.pose ?? (rng() < 0.5 ? 'groove' : 'idle');
  const tint1 = parseColorInRange(
    raw.color,
    Number.isInteger(raw.t1) ? CLUB_TOP_TINTS[raw.t1 % CLUB_TOP_TINTS.length] : rngPick(rng, CLUB_TOP_TINTS),
  );
  const tint2 = Number.isInteger(raw.t2)
    ? CLUB_PANT_TINTS[raw.t2 % CLUB_PANT_TINTS.length]
    : rngPick(rng, CLUB_PANT_TINTS);

  return {
    rng,
    spec: {
      index,
      x,
      z,
      yaw,
      height,
      model: modelKey,
      pose,
      pair: typeof raw.pair === 'number' ? raw.pair : -1,
      tint1,
      tint2,
    },
  };
}

function createPhoneAssembly(phoneGeoms, phoneChassisMat, phoneScreenMat, boneWorldScale) {
  const group = new T.Group();
  const invScale = 1 / Math.max(1e-4, boneWorldScale);
  group.scale.setScalar(invScale);
  // Seat smartphone cleanly at right palm center (-X fingertips in hand_r cm-space)
  group.position.set(-6.8, 0.5, 1.0);

  // Offset phone slightly along its own +Z screen normal so curled fingers cradle the back chassis cleanly
  const holder = new T.Group();
  holder.position.set(0, 0.014, 0.016);
  group.add(holder);

  const chassis = new T.Mesh(phoneGeoms.chassis, phoneChassisMat);
  chassis.castShadow = true;
  chassis.receiveShadow = true;
  holder.add(chassis);

  const camBump = new T.Mesh(phoneGeoms.camBump, phoneChassisMat);
  camBump.position.set(-0.017, 0.048, -0.0052);
  holder.add(camBump);

  const screen = new T.Mesh(phoneGeoms.screen, phoneScreenMat);
  screen.position.set(0, 0, 0.0046);
  screen.castShadow = false;
  screen.receiveShadow = false;
  holder.add(screen);

  return group;
}

export function createPeople(scene, specs, room) {
  const group = new T.Group();
  group.name = 'people';
  scene.add(group);

  const isDefault = !Array.isArray(specs);
  const source = isDefault ? DEFAULT_CROWD : specs;
  const normalized = source.map((raw, i) => normalizeSpec(raw ?? {}, i, room, isDefault));

  const phoneUniforms = createPhoneUniforms();
  const phoneScreenTex = createPhoneScreenTexture();
  const phoneGeoms = {
    chassis: new T.BoxGeometry(0.074, 0.150, 0.0085),
    camBump: new T.BoxGeometry(0.026, 0.028, 0.0025),
    screen: new T.PlaneGeometry(0.068, 0.142),
  };
  const phoneChassisMat = new T.MeshPhysicalMaterial({
    color: new T.Color().setRGB(0.025, 0.026, 0.030, T.LinearSRGBColorSpace),
    roughness: 0.32,
    metalness: 0.45,
    clearcoat: 0.4,
    clearcoatRoughness: 0.2,
  });
  const phoneScreenMat = new T.MeshBasicMaterial({
    map: phoneScreenTex,
    color: new T.Color().setRGB(5.2, 5.6, 6.6, T.LinearSRGBColorSpace),
    toneMapped: true,
  });

  const people = [];
  const phoneHolders = [];
  const ownedGeoms = [phoneGeoms.chassis, phoneGeoms.camBump, phoneGeoms.screen];
  const ownedMats = [phoneChassisMat, phoneScreenMat];
  const ownedTextures = [phoneScreenTex];
  const ownedSkeletons = [];

  let disposed = false;
  let lastT = 0;
  let lastSound = 0;

  const neededModels = [...new Set(normalized.map((n) => n.spec.model))];
  const loader = new GLTFLoader();
  const loadGlb = (file) =>
    new Promise((resolve, reject) => {
      const url = new URL('./models/people/' + file, import.meta.url).href;
      loader.load(url, resolve, undefined, reject);
    });

  const readyPromise = (async () => {
    if (normalized.length === 0) return;
    const [animsGltf, ...modelGltfs] = await Promise.all([
      loadGlb('anims.glb'),
      ...neededModels.map((k) => loadGlb(MODEL_META[k].file)),
    ]);

    if (disposed) {
      for (const gltf of modelGltfs) {
        gltf.scene.traverse((o) => {
          if (o.isMesh) {
            o.geometry?.dispose();
            const ms = Array.isArray(o.material) ? o.material : [o.material];
            for (const m of ms) {
              if (!m) continue;
              m.map?.dispose();
              m.normalMap?.dispose();
              m.roughnessMap?.dispose();
              m.emissiveMap?.dispose();
              m.dispose();
            }
          }
        });
      }
      return;
    }

    const baseIdleClip = animsGltf.animations.find((a) => a.name === 'idle') ?? animsGltf.animations[0];
    const baseDanceClip = animsGltf.animations.find((a) => a.name === 'dance') ?? animsGltf.animations[1] ?? baseIdleClip;
    const ericRefHipY = MODEL_META.eric.baseHipY;

    const baseAssets = new Map();
    for (let i = 0; i < neededModels.length; i++) {
      const key = neededModels[i];
      const gltf = modelGltfs[i];
      let srcMat = null;
      let garmentMaskTex = null;
      gltf.scene.traverse((o) => {
        if (o.isMesh) {
          ownedGeoms.push(o.geometry);
          o.geometry.computeBoundingSphere();
          if (o.geometry.boundingSphere) o.geometry.boundingSphere.radius += 1.0;
          if (!srcMat && o.material) {
            srcMat = o.material;
            if (srcMat.map) ownedTextures.push(srcMat.map);
            if (srcMat.normalMap) ownedTextures.push(srcMat.normalMap);
            if (srcMat.roughnessMap) ownedTextures.push(srcMat.roughnessMap);
            if (srcMat.emissiveMap) {
              garmentMaskTex = srcMat.emissiveMap;
              ownedTextures.push(garmentMaskTex);
            }
          }
        }
      });
      if (!garmentMaskTex) {
        garmentMaskTex = new T.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1, T.RGBAFormat);
        garmentMaskTex.needsUpdate = true;
        ownedTextures.push(garmentMaskTex);
      }
      baseAssets.set(key, { gltf, srcMat, garmentMaskTex });
    }

    for (let i = 0; i < normalized.length; i++) {
      const { spec, rng } = normalized[i];
      const meta = MODEL_META[spec.model];
      const asset = baseAssets.get(spec.model);

      const clone = cloneSkinned(asset.gltf.scene);
      const heightScale = spec.height / meta.baseHeight;

      const root = new T.Group();
      root.position.set(spec.x, -meta.baseMinY * heightScale, spec.z);
      // Renderpeople glTFs face +Z; rotate PI so yaw = 0 faces stage at -Z!
      root.rotation.y = spec.yaw + Math.PI;
      root.scale.setScalar(heightScale);
      root.add(clone);

      const personMat = createClubPersonMaterial(
        asset.srcMat,
        asset.garmentMaskTex,
        spec.tint1,
        spec.tint2,
        phoneUniforms,
      );
      ownedMats.push(personMat);

      let skinnedMesh = null;
      const bones = {};
      const restQuats = {};
      clone.traverse((o) => {
        if (o.isBone) {
          bones[o.name] = o;
          restQuats[o.name] = o.quaternion.clone();
        }
        if (o.isSkinnedMesh) {
          o.material = personMat;
          o.castShadow = true;
          o.receiveShadow = true;
          o.frustumCulled = false;
          skinnedMesh = o;
          if (o.skeleton) ownedSkeletons.push(o.skeleton);
        }
      });

      const hipBone = bones.hip;
      const restHipPos = hipBone ? hipBone.position.clone() : new T.Vector3(0, 95, 0);
      const hipRatio = meta.baseHipY / ericRefHipY;
      const idleClip = buildRetargetedClip(baseIdleClip, restHipPos, hipRatio, `${i}_idle`);
      const danceClip = buildRetargetedClip(baseDanceClip, restHipPos, hipRatio, `${i}_dance`);

      const mixer = new T.AnimationMixer(clone);
      const idleAction = mixer.clipAction(idleClip);
      const danceAction = mixer.clipAction(danceClip);
      idleAction.play();
      danceAction.play();
      idleAction.setEffectiveWeight(1);
      danceAction.setEffectiveWeight(0);

      let phoneGroup = null;
      if (spec.pose === 'raised-phone' && bones.hand_r && phoneHolders.length < MAX_PHONE_LIGHTS) {
        phoneGroup = createPhoneAssembly(phoneGeoms, phoneChassisMat, phoneScreenMat, 0.01 * heightScale);
        bones.hand_r.add(phoneGroup);
      }

      const baseQuats = {};
      for (let k = 0; k < OVERLAY_BONES.length; k++) {
        const bn = OVERLAY_BONES[k];
        if (restQuats[bn]) baseQuats[bn] = restQuats[bn].clone();
      }

      const person = {
        spec,
        root,
        clone,
        skinnedMesh,
        bones,
        restQuats,
        baseQuats,
        mixer,
        idleAction,
        danceAction,
        idleDur: idleClip.duration,
        danceDur: danceClip.duration,
        phoneGroup,
        pairIndex: spec.pair,
        pairYaw: 0,
        pairPeriod: 18,
        pairPhase: 0.15,
        anim: {
          seed: hashSeed(`rp-anim-${i}`),
          idleSpeed: rngRange(rng, 0.85, 1.15),
          danceSpeed: rngRange(rng, 0.90, 1.14),
          idlePhase: rngRange(rng, 0, idleClip.duration),
          dancePhase: rngRange(rng, 0, danceClip.duration),
          grooveBias: spec.pose === 'raised-phone' ? 0.18 : spec.pose === 'groove' ? rngRange(rng, 0.55, 0.90) : rngRange(rng, 0.20, 0.55),
          headFreq: rngRange(rng, 0.09, 0.16),
          headPhase: rngRange(rng, 0, 80),
          headYawAmp: spec.pose === 'raised-phone' ? 0.10 : rngRange(rng, 0.22, 0.36),
          headPitchBase: rngRange(rng, 0.04, 0.12),
          beatPhase: rngRange(rng, -0.5, 0.5),
          raisePhase: spec.pose === 'raised-arm' ? 0.24 + rngRange(rng, -0.05, 0.08) : rngRange(rng, 0, 1),
          raisePeriod: rngRange(rng, 16, 23),
          raiseDuty: rngRange(rng, 0.48, 0.62),
        },
      };

      group.add(root);
      people.push(person);
      if (phoneGroup) phoneHolders.push(person);
    }

    for (const { srcMat } of baseAssets.values()) {
      if (srcMat) srcMat.dispose();
    }

    const paired = new Set();
    for (let i = 0; i < people.length; i++) {
      const a = people[i];
      if (paired.has(i)) continue;
      let j = a.pairIndex;
      if (j < 0 || j >= people.length || j === i || paired.has(j)) {
        if (!isDefault) {
          let bestJ = -1;
          let bestD = 1.35;
          for (let k = i + 1; k < people.length; k++) {
            if (paired.has(k)) continue;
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
      if (j >= 0 && j < people.length && j !== i && !paired.has(j)) {
        const b = people[j];
        paired.add(i);
        paired.add(j);
        const pRng = makeRng(hashSeed(`pair-${Math.min(i, j)}-${Math.max(i, j)}`));
        const period = rngRange(pRng, 15, 22);
        const phase = rngRange(pRng, 0, 1);

        const computeLocalYawTo = (fromP, toP) => {
          const dx = toP.spec.x - fromP.spec.x;
          const dz = toP.spec.z - fromP.spec.z;
          const worldAngle = Math.atan2(-dx, -dz);
          let rel = worldAngle - fromP.spec.yaw;
          while (rel > Math.PI) rel -= TAU;
          while (rel < -Math.PI) rel += TAU;
          return clamp(rel, -1.05, 1.05);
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
      // Balanced cool smartphone fill illuminating face and gripping fingers without blowing out highlights
      phoneUniforms.uPhoneCol.value[i].set(1.15, 1.45, 2.05);
    }

    update(lastT, lastSound);
  })().catch((err) => {
    console.error('[people] Failed to load Renderpeople GLBs:', err);
  });

  group.userData.ready = readyPromise;

  function update(t, sound = 0) {
    const time = Number.isFinite(t) ? t : 0;
    const s = clamp(Number.isFinite(sound) ? sound : 0, 0, 1);
    lastT = time;
    lastSound = s;
    if (people.length === 0) return;

    for (let i = 0; i < people.length; i++) {
      const p = people[i];
      const a = p.anim;
      const b = p.bones;

      // 1. Restore pre-overlay quaternions so PropertyMixer dirty-checking stays exact even on paused frames
      const bq = p.baseQuats;
      for (let k = 0; k < OVERLAY_BONES.length; k++) {
        const bn = OVERLAY_BONES[k];
        if (b[bn] && bq[bn]) b[bn].quaternion.copy(bq[bn]);
      }

      // Deterministic mocap blend (idle -> dance driven smoothly by sound + per-person energy)
      const danceMix = clamp(a.grooveBias * (0.18 + 0.82 * s), 0, 1);
      p.idleAction.setEffectiveWeight(1 - danceMix);
      p.danceAction.setEffectiveWeight(danceMix);
      p.idleAction.time = ((time * a.idleSpeed + a.idlePhase) % p.idleDur + p.idleDur) % p.idleDur;
      p.danceAction.time = ((time * a.danceSpeed + a.dancePhase) % p.danceDur + p.danceDur) % p.danceDur;
      p.mixer.update(0);

      // Snapshot clean post-mixer quaternions before applying procedural gaze/arm/phone overlays
      for (let k = 0; k < OVERLAY_BONES.length; k++) {
        const bn = OVERLAY_BONES[k];
        if (b[bn] && bq[bn]) bq[bn].copy(b[bn].quaternion);
      }

      // 2. Additive natural gaze toward lights, beat head nod & paired talking turns
      const rawBeat = 0.5 - 0.5 * Math.cos(time * 2.02 * TAU + a.beatPhase);
      const beatNod = s * rawBeat * Math.sqrt(rawBeat) * (p.spec.pose === 'raised-phone' ? 0.03 : 0.085);
      const talkEnv = p.pairIndex >= 0 ? talkWindowEnvelope(time, p.pairPhase, p.pairPeriod) : 0;

      const gazeYaw = fbm1(time * a.headFreq + a.headPhase, a.seed + 19) * a.headYawAmp;
      const gazePitch = a.headPitchBase + fbm1(time * a.headFreq * 0.8 + a.headPhase, a.seed + 53) * 0.05;
      const talkNod = talkEnv * Math.sin(time * 1.8 * TAU + a.headPhase) * 0.04;

      const totalYaw = mix(gazeYaw, p.pairYaw * 0.65, talkEnv);
      const totalPitch = -gazePitch + beatNod + talkNod;

      applyAdditiveSpineRot(b.spine_02, totalYaw * 0.20, beatNod * 0.25, 0);
      applyAdditiveSpineRot(b.neck, totalYaw * 0.32, totalPitch * 0.40, 0);
      applyAdditiveSpineRot(b.head, totalYaw * 0.48, totalPitch * 0.60, talkEnv * (p.pairYaw > 0 ? 0.05 : -0.05));

      // 3. Dynamic arm raise overhead & slightly forward (clear of neighbors, natural beat pump)
      const rq = p.restQuats;
      if (p.spec.pose === 'raised-arm') {
        const env = armRaiseEnvelope(time, a.raisePhase, a.raisePeriod, a.raiseDuty);
        if (env > 0.005) {
          const pump = Math.sin(time * 2.02 * TAU + a.beatPhase) * 0.09 * (0.4 + 0.6 * s);
          if (b.shoulder_r && rq.shoulder_r) {
            _q1.setFromAxisAngle(_axY, -0.22);
            _qTarget.multiplyQuaternions(rq.shoulder_r, _q1);
            b.shoulder_r.quaternion.slerp(_qTarget, env * 0.80);
          }
          if (b.upperarm_r && rq.upperarm_r) {
            // R_z(-0.88) swings forward toward stage; R_y(-1.12) lifts ~64 deg UP overhead!
            _q1.setFromAxisAngle(_axZ, -0.88);
            _q2.setFromAxisAngle(_axY, -1.12 - pump);
            _qTarget.multiplyQuaternions(rq.upperarm_r, _q1).multiply(_q2);
            b.upperarm_r.quaternion.slerp(_qTarget, env * 0.90);
          }
          if (b.upperarm_twist_r && rq.upperarm_twist_r) {
            b.upperarm_twist_r.quaternion.slerp(rq.upperarm_twist_r, env * 0.90);
          }
          if (b.lowerarm_r && rq.lowerarm_r) {
            // Natural slight elbow bend upward toward ceiling lights
            _q1.setFromAxisAngle(_axZ, -0.30);
            _q2.setFromAxisAngle(_axY, -0.26 - pump * 0.6);
            _qTarget.multiplyQuaternions(rq.lowerarm_r, _q1).multiply(_q2);
            b.lowerarm_r.quaternion.slerp(_qTarget, env * 0.90);
          }
          if (b.lowerarm_twist_r && rq.lowerarm_twist_r) {
            b.lowerarm_twist_r.quaternion.slerp(rq.lowerarm_twist_r, env * 0.90);
          }
        }
      }

      // 4. Smartphone filming hold: tucked relaxed elbow forward-down, forearm upright in front of face
      if (p.spec.pose === 'raised-phone') {
        const panX = fbm1(time * 0.16 + a.headPhase, a.seed + 101) * 0.06;
        const panY = fbm1(time * 0.13 + a.headPhase * 0.7, a.seed + 149) * 0.05;
        if (b.shoulder_r && rq.shoulder_r) {
          _q1.setFromAxisAngle(_axZ, -0.08);
          _qTarget.multiplyQuaternions(rq.shoulder_r, _q1);
          b.shoulder_r.quaternion.slerp(_qTarget, 0.75);
        }
        if (b.upperarm_r && rq.upperarm_r) {
          // Swing right upper arm forward (-Z) and relaxed down (+Y) so elbow tucks naturally by ribcage!
          _q1.setFromAxisAngle(_axZ, -1.28 + panX);
          _q2.setFromAxisAngle(_axY, 0.56 - panY);
          _qTarget.multiplyQuaternions(rq.upperarm_r, _q1).multiply(_q2);
          b.upperarm_r.quaternion.slerp(_qTarget, 0.92);
        }
        if (b.upperarm_twist_r && rq.upperarm_twist_r) {
          b.upperarm_twist_r.quaternion.slerp(rq.upperarm_twist_r, 0.92);
        }
        if (b.lowerarm_r && rq.lowerarm_r) {
          // Bend forearm cleanly upward (~88 deg) & slightly inward toward centerline eye level
          _q1.setFromAxisAngle(_axY, -1.52 - panY * 0.5);
          _q2.setFromAxisAngle(_axZ, 0.18 - panX * 0.3);
          _qTarget.multiplyQuaternions(rq.lowerarm_r, _q1).multiply(_q2);
          b.lowerarm_r.quaternion.slerp(_qTarget, 0.92);
        }
        if (b.lowerarm_twist_r && rq.lowerarm_twist_r) {
          b.lowerarm_twist_r.quaternion.slerp(rq.lowerarm_twist_r, 0.92);
        }
        if (b.hand_r && rq.hand_r) {
          b.hand_r.quaternion.slerp(rq.hand_r, 0.85);
        }
      }
    }

    // 5. Aim smartphone screen cleanly toward holder's face & update world-space phone bounce lights (0 alloc)
    if (phoneHolders.length > 0) {
      for (let i = 0; i < phoneHolders.length; i++) {
        const ph = phoneHolders[i];
        ph.root.updateMatrixWorld(true);
        ph.phoneGroup.getWorldPosition(_vPhonePos);
        if (ph.bones.head) {
          ph.bones.head.getWorldPosition(_vHeadPos);
          // Point phone +Z screen normal smoothly back toward holder's face (slightly tilted up for upright portrait filming!)
          _vHeadPos.y += 0.06;
          _mLook.lookAt(_vHeadPos, _vPhonePos, _vUp);
          _q1.setFromRotationMatrix(_mLook);
          ph.bones.hand_r.getWorldQuaternion(_qParentWorld);
          _qParentWorld.invert();
          ph.phoneGroup.quaternion.multiplyQuaternions(_qParentWorld, _q1);
          ph.phoneGroup.updateMatrixWorld(true);
        }
        phoneUniforms.uPhonePos.value[i].copy(_vPhonePos);
        ph.phoneGroup.getWorldDirection(phoneUniforms.uPhoneDir.value[i]).normalize();
      }
    }
  }

  function dispose() {
    disposed = true;
    scene.remove(group);
    for (let i = 0; i < people.length; i++) {
      people[i].mixer.stopAllAction();
      people[i].mixer.uncacheRoot(people[i].clone);
    }
    for (let i = 0; i < ownedSkeletons.length; i++) {
      ownedSkeletons[i].dispose();
    }
    for (let i = 0; i < ownedGeoms.length; i++) {
      ownedGeoms[i].dispose();
    }
    for (let i = 0; i < ownedMats.length; i++) {
      ownedMats[i].dispose();
    }
    for (let i = 0; i < ownedTextures.length; i++) {
      ownedTextures[i].dispose();
    }
    people.length = 0;
    phoneHolders.length = 0;
  }

  return { group, update, dispose };
}
