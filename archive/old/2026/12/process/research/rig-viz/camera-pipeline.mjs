
import * as T from 'three';
import { createAtmosphere } from './beams.mjs';

const BASE_QUALITY = Object.freeze({
  samples: 4,
  volumeScale: 0.5,
  bilateralVolume: true,
  dofSamples: 20,
  dofMaxRadius: 9.0,
  bloomLevels: 6,
  bloomScatter: 0.65,
  bloomStrength: 0.16,
  bloomThreshold: 0.9,
  bloomKnee: 0.6,
  halationStrength: 0.055,
  halationThreshold: 3.0,
  halationKnee: 1.5,
  grainStrength: 0.018,
});

// Normalized halation weights across mip levels 0..3 (tight-to-medium optical ring).
const RAW_HALATION_WEIGHTS = [0.1, 0.35, 0.4, 0.15];

const screenVertex = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

const depthHelpers = `
  uniform sampler2D depthMap;
  uniform vec2 nearFar;
  float linearDepth(vec2 uv) {
    float d = texture2D(depthMap, uv).r;
    return nearFar.x * nearFar.y / (nearFar.y - d * (nearFar.y - nearFar.x));
  }
`;

const softKneeHelper = `
  float softKnee(float x, vec3 params) {
    float s = clamp(x - params.y, 0.0, params.z);
    s = (s * s) / max(2.0 * params.z, 1e-5);
    return max(s, x - params.x);
  }
`;

const volumeUpsampleFragment = `
  varying vec2 vUv;
  uniform sampler2D opaqueImage;
  uniform sampler2D volumeMap;
  uniform vec2 volumeSize;
  uniform vec2 volumeTexel;
  ${depthHelpers}

  vec3 safeHdr(vec3 c) {
    return vec3(
      c.r >= 0.0 ? min(c.r, 60000.0) : 0.0,
      c.g >= 0.0 ? min(c.g, 60000.0) : 0.0,
      c.b >= 0.0 ? min(c.b, 60000.0) : 0.0
    );
  }

  vec3 upsampleVolume(vec2 uv, float zCenter) {
    #ifndef BILATERAL_VOLUME
      return texture2D(volumeMap, uv).rgb;
    #else
      vec2 halfCoord = uv * volumeSize - 0.5;
      vec2 base = floor(halfCoord);
      vec2 frac = clamp(halfCoord - base, 0.0, 1.0);
      vec2 maxCoord = volumeSize - 1.0;

      // Sample exact half-res texel centers matching beams.mjs depth lookups.
      vec2 uv00 = (clamp(base + vec2(0.0, 0.0), vec2(0.0), maxCoord) + 0.5) * volumeTexel;
      vec2 uv10 = (clamp(base + vec2(1.0, 0.0), vec2(0.0), maxCoord) + 0.5) * volumeTexel;
      vec2 uv01 = (clamp(base + vec2(0.0, 1.0), vec2(0.0), maxCoord) + 0.5) * volumeTexel;
      vec2 uv11 = (clamp(base + vec2(1.0, 1.0), vec2(0.0), maxCoord) + 0.5) * volumeTexel;

      float z00 = linearDepth(uv00);
      float z10 = linearDepth(uv10);
      float z01 = linearDepth(uv01);
      float z11 = linearDepth(uv11);

      float d00 = abs(z00 - zCenter) / max(min(z00, zCenter), 0.05);
      float d10 = abs(z10 - zCenter) / max(min(z10, zCenter), 0.05);
      float d01 = abs(z01 - zCenter) / max(min(z01, zCenter), 0.05);
      float d11 = abs(z11 - zCenter) / max(min(z11, zCenter), 0.05);

      const float INV_SIGMA_SQ = 408.0;
      float w00 = (1.0 - frac.x) * (1.0 - frac.y) * exp(-d00 * d00 * INV_SIGMA_SQ);
      float w10 = frac.x * (1.0 - frac.y) * exp(-d10 * d10 * INV_SIGMA_SQ);
      float w01 = (1.0 - frac.x) * frac.y * exp(-d01 * d01 * INV_SIGMA_SQ);
      float w11 = frac.x * frac.y * exp(-d11 * d11 * INV_SIGMA_SQ);

      vec3 v00 = texture2D(volumeMap, uv00).rgb;
      vec3 v10 = texture2D(volumeMap, uv10).rgb;
      vec3 v01 = texture2D(volumeMap, uv01).rgb;
      vec3 v11 = texture2D(volumeMap, uv11).rgb;

      float weightSum = w00 + w10 + w01 + w11;
      if (weightSum > 0.01) {
        return (v00 * w00 + v10 * w10 + v01 * w01 + v11 * w11) / weightSum;
      }

      // Fallback on thin foreground edges where all 4 neighbors crossed a discontinuity.
      vec2 centerTexel = clamp(floor(uv * volumeSize), vec2(0.0), maxCoord);
      float bestDiff = d00;
      vec3 bestVol = v00;
      if (d10 < bestDiff) { bestDiff = d10; bestVol = v10; }
      if (d01 < bestDiff) { bestDiff = d01; bestVol = v01; }
      if (d11 < bestDiff) { bestDiff = d11; bestVol = v11; }

      vec3 ringSum = vec3(0.0);
      float ringWeight = 0.0;
      for (int oy = -1; oy <= 1; oy++) {
        for (int ox = -1; ox <= 1; ox++) {
          vec2 c = clamp(centerTexel + vec2(float(ox), float(oy)), vec2(0.0), maxCoord);
          vec2 cuv = (c + 0.5) * volumeTexel;
          float cz = linearDepth(cuv);
          float cd = abs(cz - zCenter) / max(min(cz, zCenter), 0.05);
          float cw = exp(-cd * cd * INV_SIGMA_SQ);
          vec3 cv = texture2D(volumeMap, cuv).rgb;
          ringSum += cv * cw;
          ringWeight += cw;
          if (cd < bestDiff) {
            bestDiff = cd;
            bestVol = cv;
          }
        }
      }
      return ringWeight > 0.001 ? (ringSum / ringWeight) : bestVol;
    #endif
  }

  void main() {
    vec3 opaque = safeHdr(texture2D(opaqueImage, vUv).rgb);
    float zCenter = linearDepth(vUv);
    vec3 vol = safeHdr(upsampleVolume(vUv, zCenter));
    gl_FragColor = vec4(safeHdr(opaque + vol), 1.0);
  }
`;

const dofFragment = `
  varying vec2 vUv;
  uniform sampler2D radianceMap;
  uniform vec2 resolution;
  uniform vec2 texelSize;
  uniform float focus;
  uniform float focal;
  uniform float fstop;
  uniform float sensor;
  uniform float maxRadius;
  ${depthHelpers}

  float cocRadius(float z) {
    float denom = max(fstop, 0.1) * max(focus - focal, 0.001);
    float coc = abs(z - focus) / max(z, 0.001) * (focal * focal) / denom;
    return clamp(0.5 * coc * resolution.x / max(sensor, 0.001), 0.0, maxRadius);
  }

  void main() {
    vec3 centerColor = texture2D(radianceMap, vUv).rgb;
    float zCenter = linearDepth(vUv);
    float radius = cocRadius(zCenter);
    if (radius < 0.15) {
      gl_FragColor = vec4(centerColor, 1.0);
      return;
    }

    vec3 accum = centerColor;
    float totalWeight = 1.0;
    const float GOLDEN_ANGLE = 2.39996323;

    for (int i = 0; i < DOF_SAMPLES; i++) {
      float frac = sqrt((float(i) + 0.5) / float(DOF_SAMPLES));
      float angle = float(i) * GOLDEN_ANGLE;
      float tapRadius = frac * radius;
      vec2 offset = vec2(cos(angle), sin(angle)) * tapRadius * texelSize;
      vec2 sampleUv = clamp(vUv + offset, texelSize * 0.5, 1.0 - texelSize * 0.5);

      float zSample = linearDepth(sampleUv);
      float rSample = cocRadius(zSample);

      // Block sharp foreground silhouettes from bleeding onto out-of-focus backgrounds.
      float bgMask = smoothstep(-0.08 * zCenter, 0.08 * zCenter, zSample - zCenter);
      float fgCover = smoothstep(tapRadius - 1.0, tapRadius + 1.0, rSample);
      float w = mix(fgCover, 1.0, bgMask);

      accum += texture2D(radianceMap, sampleUv).rgb * w;
      totalWeight += w;
    }

    gl_FragColor = vec4(accum / totalWeight, 1.0);
  }
`;

const bloomPrefilterFragment = `
  varying vec2 vUv;
  uniform sampler2D sourceMap;
  uniform vec2 texelSize;
  uniform float exposure;
  uniform vec3 bloomParams;
  uniform vec3 halationParams;
  ${softKneeHelper}

  vec4 extractSample(vec2 uv) {
    vec3 exposed = max(texture2D(sourceMap, uv).rgb, vec3(0.0)) * exposure;
    float luma = dot(exposed, vec3(0.2126, 0.7152, 0.0722));
    float peak = max(max(exposed.r, exposed.g), exposed.b);
    float br = mix(luma, peak, 0.75);
    float bloomContrib = softKnee(br, bloomParams);
    vec3 bloomRgb = exposed * (bloomContrib / max(br, 1e-5));

    float halEnergy = dot(exposed, vec3(0.65, 0.27, 0.08));
    float hal = softKnee(halEnergy, halationParams);
    return vec4(bloomRgb, hal);
  }

  void main() {
    vec2 t = texelSize;
    vec4 a = extractSample(vUv + vec2(-2.0,  2.0) * t);
    vec4 b = extractSample(vUv + vec2( 0.0,  2.0) * t);
    vec4 c = extractSample(vUv + vec2( 2.0,  2.0) * t);
    vec4 d = extractSample(vUv + vec2(-1.0,  1.0) * t);
    vec4 e = extractSample(vUv + vec2( 1.0,  1.0) * t);
    vec4 f = extractSample(vUv + vec2(-2.0,  0.0) * t);
    vec4 g = extractSample(vUv);
    vec4 h = extractSample(vUv + vec2( 2.0,  0.0) * t);
    vec4 i = extractSample(vUv + vec2(-1.0, -1.0) * t);
    vec4 j = extractSample(vUv + vec2( 1.0, -1.0) * t);
    vec4 k = extractSample(vUv + vec2(-2.0, -2.0) * t);
    vec4 l = extractSample(vUv + vec2( 0.0, -2.0) * t);
    vec4 m = extractSample(vUv + vec2( 2.0, -2.0) * t);

    vec4 g0 = (d + e + i + j) * 0.25;
    vec4 g1 = (a + b + f + g) * 0.25;
    vec4 g2 = (b + c + g + h) * 0.25;
    vec4 g3 = (f + g + k + l) * 0.25;
    vec4 g4 = (g + h + l + m) * 0.25;

    // Soft Karis weights damp 1-pixel specular fireflies while keeping LED pixels bright.
    float kw0 = 0.500 / (1.0 + 0.20 * max(max(g0.r, g0.g), g0.b));
    float kw1 = 0.125 / (1.0 + 0.20 * max(max(g1.r, g1.g), g1.b));
    float kw2 = 0.125 / (1.0 + 0.20 * max(max(g2.r, g2.g), g2.b));
    float kw3 = 0.125 / (1.0 + 0.20 * max(max(g3.r, g3.g), g3.b));
    float kw4 = 0.125 / (1.0 + 0.20 * max(max(g4.r, g4.g), g4.b));

    gl_FragColor = (g0 * kw0 + g1 * kw1 + g2 * kw2 + g3 * kw3 + g4 * kw4) / (kw0 + kw1 + kw2 + kw3 + kw4);
  }
`;

const bloomDownsampleFragment = `
  varying vec2 vUv;
  uniform sampler2D sourceMap;
  uniform vec2 texelSize;

  void main() {
    vec2 t = texelSize;
    vec4 a = texture2D(sourceMap, vUv + vec2(-2.0,  2.0) * t);
    vec4 b = texture2D(sourceMap, vUv + vec2( 0.0,  2.0) * t);
    vec4 c = texture2D(sourceMap, vUv + vec2( 2.0,  2.0) * t);
    vec4 d = texture2D(sourceMap, vUv + vec2(-1.0,  1.0) * t);
    vec4 e = texture2D(sourceMap, vUv + vec2( 1.0,  1.0) * t);
    vec4 f = texture2D(sourceMap, vUv + vec2(-2.0,  0.0) * t);
    vec4 g = texture2D(sourceMap, vUv);
    vec4 h = texture2D(sourceMap, vUv + vec2( 2.0,  0.0) * t);
    vec4 i = texture2D(sourceMap, vUv + vec2(-1.0, -1.0) * t);
    vec4 j = texture2D(sourceMap, vUv + vec2( 1.0, -1.0) * t);
    vec4 k = texture2D(sourceMap, vUv + vec2(-2.0, -2.0) * t);
    vec4 l = texture2D(sourceMap, vUv + vec2( 0.0, -2.0) * t);
    vec4 m = texture2D(sourceMap, vUv + vec2( 2.0, -2.0) * t);

    vec4 result = g * 0.125;
    result += (d + e + i + j) * 0.125;
    result += (b + f + h + l) * 0.0625;
    result += (a + c + k + m) * 0.03125;
    gl_FragColor = result;
  }
`;

const bloomUpsampleFragment = `
  varying vec2 vUv;
  uniform sampler2D lowerMap;
  uniform sampler2D higherMap;
  uniform vec2 texelSize;
  uniform float bloomScatter;
  uniform vec2 halWeights;

  void main() {
    vec2 t = texelSize;
    vec4 up = texture2D(higherMap, vUv) * 4.0;
    up += (
      texture2D(higherMap, vUv + vec2(-t.x,  0.0)) +
      texture2D(higherMap, vUv + vec2( t.x,  0.0)) +
      texture2D(higherMap, vUv + vec2( 0.0, -t.y)) +
      texture2D(higherMap, vUv + vec2( 0.0,  t.y))
    ) * 2.0;
    up +=
      texture2D(higherMap, vUv + vec2(-t.x, -t.y)) +
      texture2D(higherMap, vUv + vec2( t.x, -t.y)) +
      texture2D(higherMap, vUv + vec2(-t.x,  t.y)) +
      texture2D(higherMap, vUv + vec2( t.x,  t.y));
    up *= (1.0 / 16.0);

    vec4 down = texture2D(lowerMap, vUv);
    vec3 bloom = mix(down.rgb, up.rgb, bloomScatter);
    float halation = down.a * halWeights.x + up.a * halWeights.y;
    gl_FragColor = vec4(bloom, halation);
  }
`;

const compositeFragment = `
  varying vec2 vUv;
  uniform sampler2D sceneMap;
  uniform sampler2D bloomMap;
  uniform vec2 bloomTexel;
  uniform float exposure;
  uniform vec3 bloomParams;
  uniform float bloomStrength;
  uniform float halationStrength;
  uniform float grainStrength;
  uniform vec2 grainSeed;
  ${softKneeHelper}

  float hash13(vec3 p3) {
    p3 = fract(p3 * 0.1031);
    p3 += dot(p3, p3.zyx + 31.32);
    return fract((p3.x + p3.y) * p3.z);
  }

  void main() {
    vec3 radiance = max(texture2D(sceneMap, vUv).rgb, vec3(0.0));
    float safeExposure = max(exposure, 1e-4);
    vec3 exposed = radiance * safeExposure;

    vec3 combined = exposed;
    if (bloomStrength > 0.0 || halationStrength > 0.0) {
      vec2 h = bloomTexel * 0.5;
      vec4 bh = (
        texture2D(bloomMap, vUv + vec2(-h.x, -h.y)) +
        texture2D(bloomMap, vUv + vec2( h.x, -h.y)) +
        texture2D(bloomMap, vUv + vec2(-h.x,  h.y)) +
        texture2D(bloomMap, vUv + vec2( h.x,  h.y))
      ) * 0.25;

      float luma = dot(exposed, vec3(0.2126, 0.7152, 0.0722));
      float peak = max(max(exposed.r, exposed.g), exposed.b);
      float br = mix(luma, peak, 0.75);
      float bloomInContrib = softKnee(br, bloomParams);
      vec3 bloomIn = exposed * (bloomInContrib / max(br, 1e-5));

      // Energy-conserving lens scatter: PSF tail energy comes out of the bright source core.
      combined = exposed + bloomStrength * (bh.rgb - bloomIn);

      float hal = bh.a / (1.0 + 0.04 * bh.a);
      combined += hal * halationStrength * vec3(1.0, 0.22, 0.03);
    }

    gl_FragColor = vec4(max(combined, vec3(0.0)) / safeExposure, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>

    if (grainStrength > 0.0) {
      float outLuma = dot(gl_FragColor.rgb, vec3(0.2126, 0.7152, 0.0722));
      float env = smoothstep(0.02, 0.16, outLuma) * (1.0 - 0.65 * smoothstep(0.65, 1.0, outLuma));
      vec2 p = gl_FragCoord.xy + grainSeed * 173.0;
      float z = grainSeed.x * 59.0 + grainSeed.y * 97.0;
      float n0 = hash13(vec3(p, z + 1.0));
      float n1 = hash13(vec3(p, z + 17.0));
      float n2 = hash13(vec3(p, z + 37.0));
      float lumaGrain = n0 + n1 - 1.0;
      vec3 chromaGrain = (vec3(n0, n1, n2) - 0.5) * 1.4;
      vec3 grain = mix(vec3(lumaGrain), chromaGrain, 0.22);
      gl_FragColor.rgb += grain * (grainStrength * env);
    }

    float lumaCheck = dot(gl_FragColor.rgb, vec3(0.2126, 0.7152, 0.0722));
    if (lumaCheck > 0.002) {
      float d0 = hash13(vec3(gl_FragCoord.xy, 13.0));
      float d1 = hash13(vec3(gl_FragCoord.xy, 41.0));
      gl_FragColor.rgb += (d0 + d1 - 1.0) * (0.5 / 255.0);
    }

    gl_FragColor.rgb = clamp(gl_FragColor.rgb, 0.0, 1.0);
  }
`;

function createFullscreenTriangle() {
  const geometry = new T.BufferGeometry();
  geometry.setAttribute(
    'position',
    new T.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3),
  );
  geometry.setAttribute('uv', new T.Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2));
  return geometry;
}

function createHdrTarget(w, h, { filter = T.LinearFilter, samples = 0, depthBuffer = false } = {}) {
  return new T.WebGLRenderTarget(w, h, {
    type: T.HalfFloatType,
    samples,
    depthBuffer,
    stencilBuffer: false,
    minFilter: filter,
    magFilter: filter,
    wrapS: T.ClampToEdgeWrapping,
    wrapT: T.ClampToEdgeWrapping,
    generateMipmaps: false,
  });
}

function createPass(geometry, fragmentShader, uniforms, { toneMapped = false, defines = {} } = {}) {
  const material = new T.ShaderMaterial({
    uniforms,
    defines,
    vertexShader: screenVertex,
    fragmentShader,
    depthTest: false,
    depthWrite: false,
    toneMapped,
  });
  const mesh = new T.Mesh(geometry, material);
  mesh.frustumCulled = false;
  const passScene = new T.Scene();
  passScene.add(mesh);
  return { scene: passScene, material, uniforms };
}

function softKneeParams(threshold, knee) {
  const t = Math.max(0, threshold);
  const k = Math.max(0, Math.min(knee, t));
  return new T.Vector3(t, t - k, 2 * k);
}

function setGrainSeed(out, time) {
  const t = Number.isFinite(time) ? time : 0;
  const ticks = Math.floor(t * 1000) >>> 0;
  let h = (ticks ^ 0x9e3779b9) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
  const h1 = (h ^ (h >>> 16)) >>> 0;
  let h2 = Math.imul(h1 ^ 0x6c8e9cf5, 0x27d4eb2d) >>> 0;
  h2 = (h2 ^ (h2 >>> 15)) >>> 0;
  out.set(h1 / 4294967296, h2 / 4294967296);
}

// `overrides`: a lighter quality for a small view, for example no multisampling and no depth of field.
export function createCameraPipeline(renderer, scene, exposure, overrides = {}) {
  const QUALITY = { ...BASE_QUALITY, ...overrides };
  const target = createHdrTarget(16, 16, { samples: QUALITY.samples, depthBuffer: true });
  target.depthTexture = new T.DepthTexture(16, 16, T.UnsignedIntType);
  target.depthTexture.minFilter = T.NearestFilter;
  target.depthTexture.magFilter = T.NearestFilter;
  target.depthTexture.wrapS = T.ClampToEdgeWrapping;
  target.depthTexture.wrapT = T.ClampToEdgeWrapping;

  const volume = createHdrTarget(8, 8, {
    filter: QUALITY.bilateralVolume ? T.NearestFilter : T.LinearFilter,
  });
  const radianceTarget = createHdrTarget(16, 16);

  const dofSamples = Math.max(0, Math.floor(QUALITY.dofSamples));
  const dofTarget = dofSamples > 0 ? createHdrTarget(16, 16) : null;
  const hdrTarget = dofTarget ?? radianceTarget;

  const maxBloomLevels = Math.max(0, Math.floor(QUALITY.bloomLevels));
  const bloomDown = Array.from({ length: maxBloomLevels }, () => createHdrTarget(8, 8));
  const bloomUp = Array.from({ length: Math.max(0, maxBloomLevels - 1) }, () =>
    createHdrTarget(8, 8),
  );
  const bloomSizes = Array.from({ length: maxBloomLevels }, () => ({ w: 8, h: 8 }));
  const halationLevelWeights = new Float32Array(Math.max(1, maxBloomLevels));
  let activeBloomLevels = maxBloomLevels;

  const atmosphere = createAtmosphere(scene);
  const quadGeometry = createFullscreenTriangle();
  const orthographic = new T.Camera();
  const savedClearColor = new T.Color();

  const bloomParams = softKneeParams(QUALITY.bloomThreshold, QUALITY.bloomKnee);
  const halationParams = softKneeParams(QUALITY.halationThreshold, QUALITY.halationKnee);

  const volumeUpsamplePass = createPass(
    quadGeometry,
    volumeUpsampleFragment,
    {
      opaqueImage: { value: target.texture },
      depthMap: { value: target.depthTexture },
      volumeMap: { value: volume.texture },
      nearFar: { value: new T.Vector2(0.03, 40) },
      volumeSize: { value: new T.Vector2(8, 8) },
      volumeTexel: { value: new T.Vector2(1 / 8, 1 / 8) },
    },
    { defines: QUALITY.bilateralVolume ? { BILATERAL_VOLUME: 1 } : {} },
  );

  const dofPass =
    dofSamples > 0
      ? createPass(
          quadGeometry,
          dofFragment,
          {
            radianceMap: { value: radianceTarget.texture },
            depthMap: { value: target.depthTexture },
            resolution: { value: new T.Vector2(16, 16) },
            texelSize: { value: new T.Vector2(1 / 16, 1 / 16) },
            nearFar: { value: new T.Vector2(0.03, 40) },
            focus: { value: 1 },
            focal: { value: 0.022 },
            fstop: { value: 4 },
            sensor: { value: 0.035 },
            maxRadius: { value: QUALITY.dofMaxRadius },
          },
          { defines: { DOF_SAMPLES: dofSamples } },
        )
      : null;

  const bloomPrefilterPass =
    maxBloomLevels > 0
      ? createPass(quadGeometry, bloomPrefilterFragment, {
          sourceMap: { value: hdrTarget.texture },
          texelSize: { value: new T.Vector2(1 / 16, 1 / 16) },
          exposure: { value: exposure },
          bloomParams: { value: bloomParams },
          halationParams: { value: halationParams },
        })
      : null;

  const bloomDownsamplePass =
    maxBloomLevels > 1
      ? createPass(quadGeometry, bloomDownsampleFragment, {
          sourceMap: { value: null },
          texelSize: { value: new T.Vector2(1 / 8, 1 / 8) },
        })
      : null;

  const bloomUpsamplePass =
    maxBloomLevels > 1
      ? createPass(quadGeometry, bloomUpsampleFragment, {
          lowerMap: { value: null },
          higherMap: { value: null },
          texelSize: { value: new T.Vector2(1 / 8, 1 / 8) },
          bloomScatter: { value: QUALITY.bloomScatter },
          halWeights: { value: new T.Vector2(0, 0) },
        })
      : null;

  const compositePass = createPass(
    quadGeometry,
    compositeFragment,
    {
      sceneMap: { value: hdrTarget.texture },
      bloomMap: { value: hdrTarget.texture },
      bloomTexel: { value: new T.Vector2(1 / 8, 1 / 8) },
      exposure: { value: exposure },
      bloomParams: { value: bloomParams },
      bloomStrength: { value: maxBloomLevels > 0 ? QUALITY.bloomStrength : 0 },
      halationStrength: { value: maxBloomLevels > 0 ? QUALITY.halationStrength : 0 },
      grainStrength: { value: QUALITY.grainStrength },
      grainSeed: { value: new T.Vector2() },
    },
    { toneMapped: true },
  );

  renderer.toneMapping = T.ACESFilmicToneMapping;
  renderer.toneMappingExposure = exposure;
  renderer.outputColorSpace = T.SRGBColorSpace;

  function resize(w, h) {
    const width = Math.max(1, Math.floor(w));
    const height = Math.max(1, Math.floor(h));
    const vw = Math.max(1, Math.ceil(width * QUALITY.volumeScale));
    const vh = Math.max(1, Math.ceil(height * QUALITY.volumeScale));

    target.setSize(width, height);
    volume.setSize(vw, vh);
    radianceTarget.setSize(width, height);
    if (dofTarget) dofTarget.setSize(width, height);

    volumeUpsamplePass.uniforms.volumeSize.value.set(vw, vh);
    volumeUpsamplePass.uniforms.volumeTexel.value.set(1 / vw, 1 / vh);

    if (dofPass) {
      dofPass.uniforms.resolution.value.set(width, height);
      dofPass.uniforms.texelSize.value.set(1 / width, 1 / height);
    }

    if (bloomPrefilterPass) {
      bloomPrefilterPass.uniforms.texelSize.value.set(1 / width, 1 / height);
    }

    let bw = width;
    let bh = height;
    activeBloomLevels = 0;
    for (let i = 0; i < maxBloomLevels; i++) {
      bw = Math.max(1, Math.ceil(bw / 2));
      bh = Math.max(1, Math.ceil(bh / 2));
      bloomSizes[i].w = bw;
      bloomSizes[i].h = bh;
      bloomDown[i].setSize(bw, bh);
      if (i < bloomUp.length) bloomUp[i].setSize(bw, bh);
      activeBloomLevels = i + 1;
      if (bw <= 2 && bh <= 2) break;
    }

    if (activeBloomLevels > 0) {
      compositePass.uniforms.bloomTexel.value.set(1 / bloomSizes[0].w, 1 / bloomSizes[0].h);
      let halSum = 0;
      for (let i = 0; i < activeBloomLevels; i++) {
        const wHal = i < RAW_HALATION_WEIGHTS.length ? RAW_HALATION_WEIGHTS[i] : 0;
        halationLevelWeights[i] = wHal;
        halSum += wHal;
      }
      const invHalSum = halSum > 0 ? 1 / halSum : 0;
      for (let i = 0; i < activeBloomLevels; i++) {
        halationLevelWeights[i] *= invHalSum;
      }
    }
  }

  function draw(camera, lens, time = 0) {
    const currentExposure = renderer.toneMappingExposure;

    camera.layers.set(0);
    renderer.setRenderTarget(target);
    renderer.render(scene, camera);

    atmosphere.setDepth(target.depthTexture, camera);
    const background = scene.background;
    scene.background = null;
    const prevClearAlpha = renderer.getClearAlpha();
    renderer.getClearColor(savedClearColor);
    camera.layers.set(atmosphere.layer);
    renderer.setClearColor(0x000000, 0);
    renderer.setRenderTarget(volume);
    renderer.render(scene, camera);
    renderer.setClearColor(savedClearColor, prevClearAlpha);
    scene.background = background;
    camera.layers.set(0);

    volumeUpsamplePass.uniforms.nearFar.value.set(camera.near, camera.far);
    renderer.setRenderTarget(radianceTarget);
    renderer.render(volumeUpsamplePass.scene, orthographic);

    if (dofPass) {
      const u = dofPass.uniforms;
      u.nearFar.value.set(camera.near, camera.far);
      u.focus.value = lens.focusDistance;
      u.focal.value = lens.focalLength * 0.001;
      u.fstop.value = lens.aperture;
      u.sensor.value = camera.getFilmWidth() * 0.001;
      renderer.setRenderTarget(dofTarget);
      renderer.render(dofPass.scene, orthographic);
    }

    if (activeBloomLevels > 0) {
      bloomPrefilterPass.uniforms.exposure.value = currentExposure;
      renderer.setRenderTarget(bloomDown[0]);
      renderer.render(bloomPrefilterPass.scene, orthographic);

      for (let i = 1; i < activeBloomLevels; i++) {
        const u = bloomDownsamplePass.uniforms;
        u.sourceMap.value = bloomDown[i - 1].texture;
        u.texelSize.value.set(1 / bloomSizes[i - 1].w, 1 / bloomSizes[i - 1].h);
        renderer.setRenderTarget(bloomDown[i]);
        renderer.render(bloomDownsamplePass.scene, orthographic);
      }

      for (let i = activeBloomLevels - 2; i >= 0; i--) {
        const higher = i + 1;
        const u = bloomUpsamplePass.uniforms;
        u.lowerMap.value = bloomDown[i].texture;
        u.higherMap.value =
          i === activeBloomLevels - 2 ? bloomDown[higher].texture : bloomUp[higher].texture;
        u.texelSize.value.set(1 / bloomSizes[higher].w, 1 / bloomSizes[higher].h);
        u.halWeights.value.set(
          halationLevelWeights[i],
          i === activeBloomLevels - 2 ? halationLevelWeights[higher] : 1,
        );
        renderer.setRenderTarget(bloomUp[i]);
        renderer.render(bloomUpsamplePass.scene, orthographic);
      }
    }

    const cu = compositePass.uniforms;
    cu.exposure.value = currentExposure;
    cu.bloomMap.value =
      activeBloomLevels > 1
        ? bloomUp[0].texture
        : activeBloomLevels === 1
          ? bloomDown[0].texture
          : hdrTarget.texture;
    setGrainSeed(cu.grainSeed.value, time);
    renderer.setRenderTarget(null);
    renderer.render(compositePass.scene, orthographic);
  }

  function setGrain(strength) {
    compositePass.uniforms.grainStrength.value = Math.max(0, Number(strength) || 0);
  }

  function dispose() {
    target.depthTexture.dispose();
    target.dispose();
    volume.dispose();
    radianceTarget.dispose();
    if (dofTarget) dofTarget.dispose();
    for (const rt of bloomDown) rt.dispose();
    for (const rt of bloomUp) rt.dispose();
    quadGeometry.dispose();
    volumeUpsamplePass.material.dispose();
    if (dofPass) dofPass.material.dispose();
    if (bloomPrefilterPass) bloomPrefilterPass.material.dispose();
    if (bloomDownsamplePass) bloomDownsamplePass.material.dispose();
    if (bloomUpsamplePass) bloomUpsamplePass.material.dispose();
    compositePass.material.dispose();
  }

  resize(16, 16);

  return {
    resize,
    draw,
    setGrain,
    dispose,
  };
}
