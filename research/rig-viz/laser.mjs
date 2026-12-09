import * as THREE from 'three';
import { createAtmosphere } from './beams.mjs';
import { laserShow } from './laser-scenes.mjs';

const MAX_POINTS = 4096;
const MAX_SHEETS = MAX_POINTS;
const MAX_BEAMS = MAX_POINTS * 2;
const MAX_SEGMENTS = 4608;
const DWELL_ANGLE = 0.0018;
const SHEET_MAX_ANGLE = 0.5;
const CORNER_COSINE = Math.cos(THREE.MathUtils.degToRad(35));
const DEG = THREE.MathUtils.degToRad;
const EMPTY_POINTS = new Float32Array(0);

// Inward normals and diffuse reflectance per room face: -X, +X, -Y, +Y, -Z, +Z.
const FACE_NX = new Float32Array([1, -1, 0, 0, 0, 0]);
const FACE_NY = new Float32Array([0, 0, 1, -1, 0, 0]);
const FACE_NZ = new Float32Array([0, 0, 0, 0, 1, -1]);
// Ceiling is white styrofoam, garage door (-Z) is enamel, walls/floor are dark fabric.
const FACE_ALBEDO = new Float32Array([0.18, 0.18, 0.22, 0.90, 0.62, 0.18]);
const FACE_SCATTER = new Float32Array([0.10, 0.10, 0.12, 0.35, 0.18, 0.10]);

const volumeMediumChunk = `
  uniform vec3 roomMin;
  uniform vec3 roomMax;
  uniform highp sampler3D hazeNoise3D;
  uniform highp sampler3D airField;
  uniform float hasAirField;
  uniform vec3 airMin;
  uniform vec3 airMax;
  uniform float uTime;
  uniform vec3 hazeDrift;
  uniform vec3 nozzlePos;
  uniform vec3 nozzleDir;
  uniform float nozzleOutput;

  void sampleHazeField(vec3 worldPos, out float roomField, out float jetBoost) {
    float roomH = max(0.1, roomMax.y - roomMin.y);
    float hNorm = clamp((worldPos.y - roomMin.y) / roomH, 0.0, 1.0);
    float stratBase = mix(0.72, 1.18, smoothstep(0.0, 0.48, hNorm))
                    * mix(1.0, 0.86, smoothstep(0.84, 1.0, hNorm));

    vec3 drift = hazeDrift + uTime * vec3(0.026, 0.012, 0.038);
    vec3 uvw1 = (worldPos - drift) * vec3(0.18, 0.34, 0.18);
    vec4 n1 = texture(hazeNoise3D, uvw1);

    vec3 warp = (n1.rgb - 0.5) * 0.15;
    vec3 uvw2 = (worldPos - drift * 1.45) * vec3(0.42, 0.62, 0.42) + warp
              + vec3(0.0, -uTime * 0.016, 0.0);
    vec4 n2 = texture(hazeNoise3D, uvw2);

    float strataWave = sin((hNorm * 4.8 + n1.b * 1.65 - uTime * 0.045) * 6.2831853) * 0.5 + 0.5;
    float strata = mix(0.84, 1.18, strataWave);
    float fbm = n1.r * 0.56 + n2.g * 0.30 + n1.a * 0.14;
    float cloud = mix(0.46, 1.62, smoothstep(0.18, 0.82, fbm));
    roomField = stratBase * strata * cloud;

    jetBoost = 0.0;
    if (nozzleOutput > 0.001) {
      vec3 rel = worldPos - nozzlePos;
      float along = dot(rel, nozzleDir);
      if (along > -0.15 && along < 3.6) {
        vec3 perp = rel - nozzleDir * along;
        float jetR = 0.11 + max(0.0, along) * 0.38;
        float r2 = dot(perp, perp) / (jetR * jetR);
        float axial = smoothstep(-0.10, 0.24, along)
                    * (1.0 - smoothstep(1.1, 3.6, along));
        jetBoost = exp(-1.85 * r2) * axial * nozzleOutput * (0.60 + 0.80 * n2.g) * 0.85;
      }
    }
  }

  float sampleLocalMedium(vec3 worldPos, float effDensity, float jetScale) {
    if (hasAirField > 0.5) {
      vec3 airUvw = clamp(
        (worldPos - airMin) / max(airMax - airMin, vec3(0.001)),
        vec3(0.0),
        vec3(1.0)
      );
      float simD = max(0.0, texture(airField, airUvw).r);

      vec3 drift = hazeDrift * 0.45 + uTime * vec3(0.016, 0.008, 0.022);
      vec3 uvw1 = (worldPos - drift) * vec3(0.32, 0.54, 0.32);
      vec4 n1 = texture(hazeNoise3D, uvw1);
      vec3 warp = (n1.rgb - 0.5) * 0.14;
      vec3 uvw2 = (worldPos - drift * 1.35) * vec3(0.68, 0.96, 0.68) + warp
                + vec3(0.0, -uTime * 0.020, 0.0);
      float fineNoise = n1.g * 0.42 + texture(hazeNoise3D, uvw2).g * 0.58;
      float fineDetail = mix(0.68, 1.34, clamp(fineNoise, 0.0, 1.0));
      float localD = simD * (0.45 + 0.75 * clamp(simD, 0.0, 1.5)) * fineDetail;

      if (nozzleOutput > 0.001) {
        vec3 rel = worldPos - nozzlePos;
        float along = dot(rel, nozzleDir);
        if (along > -0.10 && along < 1.35) {
          vec3 perp = rel - nozzleDir * along;
          float jetR = 0.08 + max(0.0, along) * 0.24;
          float r2 = dot(perp, perp) / (jetR * jetR);
          float axial = smoothstep(-0.08, 0.16, along)
                      * (1.0 - smoothstep(0.45, 1.35, along));
          localD += exp(-2.0 * r2) * axial * nozzleOutput
                  * (0.65 + 0.70 * fineNoise) * 0.35 * jetScale;
        }
      }
      return localD;
    }

    float roomField;
    float jetBoost;
    sampleHazeField(worldPos, roomField, jetBoost);
    return effDensity * roomField + jetBoost * jetScale;
  }
`;

const laserScatterChunk = `
  float hg4pi(float cosTheta, float g) {
    float g2 = g * g;
    return (1.0 - g2) / pow(
      max(0.06, 1.0 + g2 - 2.0 * g * cosTheta),
      1.5
    );
  }

  float laserPhase(float cosTheta) {
    float rawPhase = 0.48 * hg4pi(cosTheta, 0.56)
                   + 0.52 * hg4pi(cosTheta, 0.04);
    return rawPhase / (1.0 + 0.14 * rawPhase);
  }

  // Hue-preserving soft knee so bright laser beams stay vivid under ACES without white blobs.
  vec3 softLaserPeak(vec3 value, float cap) {
    float peak = max(value.r, max(value.g, value.b));
    if (peak <= 0.0001) return vec3(0.0);
    float compressed = peak / (1.0 + peak / cap);
    return value * (compressed / peak);
  }
`;

const sheetVertex = `
  in vec4 aSheetEnd0;
  in vec4 aSheetEnd1;
  in vec4 aSheetColor0;
  in vec4 aSheetColor1;
  in vec2 aSheetMeta;

  uniform vec3 uAperture;
  uniform float uNear;

  out vec3 vWorldPos;
  out vec3 vBeamDir;
  out vec3 vWedgeNormal;
  out vec3 vColor;
  out float vAlong;
  out float vRayLen;
  out float vDTheta;
  out float vNearFade;

  void main() {
    float u = position.x;
    float v = position.y;
    vec3 dir0 = (aSheetEnd0.xyz - uAperture) / max(aSheetEnd0.w, 0.001);
    vec3 dir1 = (aSheetEnd1.xyz - uAperture) / max(aSheetEnd1.w, 0.001);
    vec3 beamDir = normalize(mix(dir0, dir1, v));
    float rayLen = mix(aSheetEnd0.w, aSheetEnd1.w, v);
    float along = mix(0.035, rayLen, u);
    vec3 worldPos = uAperture + beamDir * along;
    vec4 viewPos = viewMatrix * vec4(worldPos, 1.0);

    vWorldPos = worldPos;
    vBeamDir = beamDir;
    vWedgeNormal = normalize(cross(dir0, dir1));
    vColor = mix(aSheetColor0.rgb, aSheetColor1.rgb, v) * aSheetMeta.y;
    vAlong = along;
    vRayLen = rayLen;
    vDTheta = max(aSheetMeta.x, 0.0001);
    vNearFade = smoothstep(uNear, uNear + 0.05, -viewPos.z);
    gl_Position = projectionMatrix * viewPos;
  }
`;

const sheetFragment = `
  ${volumeMediumChunk}
  ${laserScatterChunk}

  uniform float uHaze;
  uniform float uSheetGain;

  in vec3 vWorldPos;
  in vec3 vBeamDir;
  in vec3 vWedgeNormal;
  in vec3 vColor;
  in float vAlong;
  in float vRayLen;
  in float vDTheta;
  in float vNearFade;

  out vec4 fragColor;

  void main() {
    if (uHaze <= 0.0001) discard;
    if (
      any(lessThan(vWorldPos, roomMin - 0.04)) ||
      any(greaterThan(vWorldPos, roomMax + 0.04))
    ) discard;

    float effDensity = uHaze * (0.45 + 0.75 * uHaze);
    float localMedium = sampleLocalMedium(vWorldPos, effDensity, 1.0);
    if (localMedium <= 0.00001) discard;

    // Amplify billowing haze-cloud striations sliced by the laser sheet.
    vec3 drift = hazeDrift * 0.55 + uTime * vec3(0.022, 0.011, 0.032);
    vec4 wispA = texture(hazeNoise3D, (vWorldPos - drift) * vec3(0.36, 0.58, 0.36));
    vec4 wispB = texture(hazeNoise3D, (vWorldPos - drift * 1.45) * vec3(0.78, 1.15, 0.78) + (wispA.rgb - 0.5) * 0.18);
    float cloudWave = mix(0.36, 1.82, clamp(wispA.r * 0.55 + wispB.g * 0.45, 0.0, 1.0));
    float mediumResponse = pow(localMedium, 0.62) / (1.0 + 0.55 * localMedium) * cloudWave;

    vec3 toCamVec = cameraPosition - vWorldPos;
    float camDist = max(length(toCamVec), 0.001);
    vec3 toCam = toCamVec / camDist;
    vec3 beamDir = normalize(vBeamDir);
    float cosTheta = clamp(dot(beamDir, toCam), -1.0, 1.0);
    float phase = laserPhase(cosTheta);

    float cosView = abs(dot(toCam, normalize(vWedgeNormal)));
    float limb = 1.0 / sqrt(cosView * cosView + 0.055);
    float arcWidth = max(0.085, vAlong * vDTheta + 0.075);
    float fluxDensity = vColor.r + vColor.g + vColor.b > 0.0 ? 1.0 / arcWidth : 0.0;
    float sourceRamp = smoothstep(0.06, 0.60, vAlong);
    float endFade = 1.0 - smoothstep(max(0.04, vRayLen - 0.025), vRayLen, vAlong);
    float extinction = exp(-effDensity * 0.055 * (vAlong + camDist));

    vec3 radiance = vColor
      * (uSheetGain * mediumResponse * phase * limb * fluxDensity
         * sourceRamp * endFade * extinction * vNearFade);
    fragColor = vec4(softLaserPeak(max(radiance, vec3(0.0)), 11.0), 1.0);
  }
`;

const beamVertex = `
  in vec4 aEnd;
  in vec4 aColor;

  uniform vec3 uAperture;
  uniform float uNear;
  uniform float uBeamRadius0;
  uniform float uHalfDiv;
  uniform vec2 uTargetSize;

  out vec4 vClip;
  out vec3 vWorldPos;
  out vec3 vBeamDir;
  out vec3 vColor;
  out float vAlong;
  out float vBeamLen;
  out float vCross;
  out float vRenderHalfW;
  out float vSinAlpha;

  void main() {
    vec4 viewStart = viewMatrix * vec4(uAperture, 1.0);
    vec4 viewEnd = viewMatrix * vec4(aEnd.xyz, 1.0);
    float nearCut = -(uNear + 0.004);
    if (viewStart.z > nearCut && viewEnd.z > nearCut) {
      vClip = vec4(2.0, 2.0, 2.0, 1.0);
      vWorldPos = vec3(0.0);
      vBeamDir = vec3(0.0, 0.0, -1.0);
      vColor = vec3(0.0);
      vAlong = 0.0;
      vBeamLen = 1.0;
      vCross = 0.0;
      vRenderHalfW = 0.01;
      vSinAlpha = 1.0;
      gl_Position = vClip;
      return;
    }

    float start = 0.0;
    float end = 1.0;
    float viewSpan = viewEnd.z - viewStart.z;
    if (viewStart.z > nearCut && abs(viewSpan) > 0.0001) {
      start = (nearCut - viewStart.z) / viewSpan;
    } else if (viewEnd.z > nearCut && abs(viewSpan) > 0.0001) {
      end = (nearCut - viewStart.z) / viewSpan;
    }

    float u = position.x;
    float v = position.y;
    float clippedU = mix(start, end, u);
    float beamLen = max(aEnd.w, 0.001);
    vec3 beamDir = (aEnd.xyz - uAperture) / beamLen;
    vec3 center = mix(uAperture, aEnd.xyz, clippedU);
    float along = clippedU * beamLen;

    vec4 viewCenter = viewMatrix * vec4(center, 1.0);
    float zEye = max(0.05, -viewCenter.z);
    float worldPerPx = (2.0 * zEye)
                     / max(1.0, uTargetSize.y * projectionMatrix[1][1]);
    float physicalHalfW = (uBeamRadius0 + along * uHalfDiv) * 3.2;
    float renderHalfW = max(physicalHalfW, 4.0 * worldPerPx);

    vec3 toCamVec = cameraPosition - center;
    float cameraDistance = max(length(toCamVec), 0.001);
    vec3 toCam = toCamVec / cameraDistance;
    vec3 sideRaw = cross(beamDir, toCam);
    float sinAlpha = length(sideRaw);
    vec3 side;
    if (sinAlpha > 0.001) {
      side = sideRaw / sinAlpha;
    } else {
      vec3 fallback = abs(beamDir.y) < 0.9
                    ? vec3(0.0, 1.0, 0.0)
                    : vec3(1.0, 0.0, 0.0);
      side = normalize(cross(beamDir, fallback));
      sinAlpha = 0.0;
    }

    float axialPad = (u * 2.0 - 1.0) * renderHalfW * 0.16
                   * (1.0 - smoothstep(0.05, 0.25, sinAlpha));
    vec3 worldPos = center + side * (v * renderHalfW) + beamDir * axialPad;

    vWorldPos = worldPos;
    vBeamDir = beamDir;
    vColor = aColor.rgb;
    vAlong = along;
    vBeamLen = beamLen;
    vCross = v;
    vRenderHalfW = renderHalfW;
    vSinAlpha = sinAlpha;
    vClip = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
    gl_Position = vClip;
  }
`;

const beamFragment = `
  ${volumeMediumChunk}
  ${laserScatterChunk}

  uniform float uHaze;
  uniform float uBeamGain;

  in vec4 vClip;
  in vec3 vWorldPos;
  in vec3 vBeamDir;
  in vec3 vColor;
  in float vAlong;
  in float vBeamLen;
  in float vCross;
  in float vRenderHalfW;
  in float vSinAlpha;

  out vec4 fragColor;

  void main() {
    if (uHaze <= 0.0001) discard;
    if (
      any(lessThan(vWorldPos, roomMin - 0.04)) ||
      any(greaterThan(vWorldPos, roomMax + 0.04))
    ) discard;

    float x = abs(vCross);
    if (x >= 1.0) discard;
    float core = exp(-0.5 * (x / 0.17) * (x / 0.17));
    float sheath = 0.42 * exp(-0.5 * (x / 0.42) * (x / 0.42));
    float aura = 0.11 * exp(-3.2 * x * x);
    float edgeFade = 1.0 - smoothstep(0.72, 1.0, x);
    float profile = (core + sheath + aura) * edgeFade;

    float effDensity = uHaze * (0.45 + 0.75 * uHaze);
    float localMedium = sampleLocalMedium(vWorldPos, effDensity, 1.0);
    if (localMedium <= 0.00001) discard;
    float mediumResponse = pow(localMedium, 0.62) / (1.0 + 0.45 * localMedium);

    vec3 toCamVec = cameraPosition - vWorldPos;
    float camDist = max(length(toCamVec), 0.001);
    vec3 toCam = toCamVec / camDist;
    float cosTheta = clamp(dot(normalize(vBeamDir), toCam), -1.0, 1.0);
    float phase = laserPhase(cosTheta);
    float extinction = exp(-effDensity * 0.055 * (vAlong + camDist));
    float widthFactor = 0.018 / max(vRenderHalfW, 0.006);
    float pathFactor = 1.0 / sqrt(max(0.14, vSinAlpha * vSinAlpha));
    float nearRamp = smoothstep(0.03, 0.20, vAlong);
    float endFade = 1.0 - smoothstep(max(0.03, vBeamLen - 0.024), vBeamLen, vAlong);

    // Slight hot-core tinting while keeping the beam sheath in pure saturated laser chroma.
    float peakC = max(vColor.r, max(vColor.g, vColor.b));
    vec3 coreTint = mix(vColor, vec3(peakC), 0.28 * core);

    vec3 radiance = coreTint
      * (uBeamGain * mediumResponse * phase * extinction * widthFactor
         * pathFactor * profile * nearRamp * endFade);
    fragColor = vec4(softLaserPeak(max(radiance, vec3(0.0)), 38.0), 1.0);
  }
`;

const dotVertex = `
  in vec4 aHitPos;
  in vec4 aHitNormal;
  in vec4 aHitColor;

  uniform vec2 uTargetSize;

  out vec2 vUv;
  out vec3 vColor;
  out float vCoreFrac;
  out float vScatter;
  out float vTotalDist;

  void main() {
    vec3 center = aHitPos.xyz;
    float rSpot = aHitPos.w;
    vec3 n = aHitNormal.xyz;

    vec3 ref = abs(n.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
    vec3 t1 = normalize(cross(ref, n));
    vec3 t2 = cross(n, t1);

    vec4 viewCenter = viewMatrix * vec4(center, 1.0);
    float zEye = max(0.08, -viewCenter.z);
    float worldPerPx = (2.0 * zEye)
                     / max(1.0, uTargetSize.y * projectionMatrix[1][1]);

    float rCore = max(rSpot, 1.35 * worldPerPx);
    float rQuad = max(rCore * 4.2, 0.032 + aHitNormal.w * 0.05);

    vec3 worldPos = center + (t1 * position.x + t2 * position.y) * rQuad;
    vUv = position.xy;
    vColor = aHitColor.rgb * (rSpot / max(rCore, 1e-4));
    vCoreFrac = clamp(rCore / rQuad, 0.04, 0.55);
    vScatter = aHitNormal.w;
    vTotalDist = aHitColor.w + length(cameraPosition - center);

    gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
  }
`;

const dotFragment = `
  uniform float uHaze;
  uniform float uDotGain;

  in vec2 vUv;
  in vec3 vColor;
  in float vCoreFrac;
  in float vScatter;
  in float vTotalDist;

  out vec4 fragColor;

  void main() {
    float r2 = dot(vUv, vUv);
    if (r2 >= 1.0) discard;

    float core = exp(-r2 / max(0.0005, vCoreFrac * vCoreFrac));
    float halo = vScatter * 0.14 * exp(-5.5 * r2);
    float edge = 1.0 - smoothstep(0.55, 1.0, r2);
    float effDensity = uHaze * (0.45 + 0.75 * uHaze);
    float trans = exp(-effDensity * 0.095 * vTotalDist);

    vec3 radiance = vColor * (uDotGain * (core + halo) * edge * trans);
    fragColor = vec4(radiance, 1.0);
  }
`;

const lineVertex = `
  in vec4 aSegStart;
  in vec4 aSegEnd;
  in vec4 aSegNormal;
  in vec4 aSegColor0;
  in vec4 aSegColor1;

  uniform vec2 uTargetSize;

  out vec2 vLocal;
  out float vSegLen;
  out float vHalfW;
  out float vCoreW;
  out vec3 vColor;
  out float vScatter;
  out float vCapStart;
  out float vCapEnd;
  out float vTotalDist;

  void main() {
    vec3 p0 = aSegStart.xyz;
    vec3 p1 = aSegEnd.xyz;
    vec3 n = aSegNormal.xyz;
    vec3 delta = p1 - p0;
    float segLen = max(length(delta), 0.0005);
    vec3 segDir = delta / segLen;
    vec3 side = normalize(cross(n, segDir));

    float u = position.x;
    float v = position.y;
    vec3 basePt = mix(p0, p1, u);
    vec4 viewPt = viewMatrix * vec4(basePt, 1.0);
    float zEye = max(0.08, -viewPt.z);
    float worldPerPx = (2.0 * zEye)
                     / max(1.0, uTargetSize.y * projectionMatrix[1][1]);

    float coreW = max(0.0035, 1.15 * worldPerPx);
    float halfW = max(coreW * 3.0, 0.016 + aSegNormal.w * 0.025);

    float along = u * segLen + (u * 2.0 - 1.0) * halfW;
    vec3 worldPos = p0 + segDir * along + side * (v * halfW);

    vLocal = vec2(along, v * halfW);
    vSegLen = segLen;
    vHalfW = halfW;
    vCoreW = coreW;
    vColor = mix(aSegColor0.rgb, aSegColor1.rgb, u) * (0.004 / max(coreW, 0.002));
    vScatter = aSegNormal.w;
    vCapStart = aSegStart.w;
    vCapEnd = aSegEnd.w;
    vTotalDist = mix(aSegColor0.w, aSegColor1.w, u) + length(cameraPosition - worldPos);

    gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
  }
`;

const lineFragment = `
  uniform float uHaze;
  uniform float uLineGain;

  in vec2 vLocal;
  in float vSegLen;
  in float vHalfW;
  in float vCoreW;
  in vec3 vColor;
  in float vScatter;
  in float vCapStart;
  in float vCapEnd;
  in float vTotalDist;

  out vec4 fragColor;

  void main() {
    float clampedX = clamp(vLocal.x, 0.0, vSegLen);
    float dist = length(vec2(vLocal.x - clampedX, vLocal.y));
    if (dist >= vHalfW) discard;

    float capWeight = 1.0;
    if (vLocal.x < 0.0) capWeight = vCapStart;
    else if (vLocal.x > vSegLen) capWeight = vCapEnd;

    float invCore = 1.0 / max(0.001, vCoreW * 0.55);
    float core = exp(-0.5 * (dist * invCore) * (dist * invCore));
    float normD = dist / vHalfW;
    float halo = vScatter * 0.16 * exp(-4.5 * normD * normD);
    float edge = 1.0 - smoothstep(0.65, 1.0, normD);

    float effDensity = uHaze * (0.45 + 0.75 * uHaze);
    float trans = exp(-effDensity * 0.095 * vTotalDist);

    vec3 radiance = vColor * (uLineGain * (core + halo) * edge * capWeight * trans);
    fragColor = vec4(radiance, 1.0);
  }
`;

function buildHousing(root) {
  const bodyMat = new THREE.MeshStandardMaterial({
    color: 0x1b1d20,
    metalness: 0.42,
    roughness: 0.48,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: 0x2f3338,
    metalness: 0.52,
    roughness: 0.38,
  });
  const recessMat = new THREE.MeshStandardMaterial({
    color: 0x0b0d0f,
    metalness: 0.18,
    roughness: 0.65,
  });
  const apertureMat = new THREE.MeshStandardMaterial({
    color: 0x1f302c,
    metalness: 0.75,
    roughness: 0.12,
    emissive: new THREE.Color(0, 0, 0),
    emissiveIntensity: 1,
  });
  const geometries = [];
  const materials = [bodyMat, trimMat, recessMat, apertureMat];
  const bodyGroup = new THREE.Group();
  bodyGroup.name = 'Laser body';
  root.add(bodyGroup);

  const addBox = (parent, mat, w, h, d, x, y, z) => {
    const geometry = new THREE.BoxGeometry(w, h, d);
    const mesh = new THREE.Mesh(geometry, mat);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
    geometries.push(geometry);
    return mesh;
  };

  addBox(bodyGroup, bodyMat, 0.21, 0.115, 0.165, 0, 0, 0);
  addBox(bodyGroup, trimMat, 0.204, 0.109, 0.006, 0, 0, 0.083);
  addBox(bodyGroup, recessMat, 0.072, 0.052, 0.008, 0, 0, 0.084);
  addBox(bodyGroup, apertureMat, 0.060, 0.042, 0.004, 0, 0, 0.085);

  for (let i = -3; i <= 3; i++) {
    addBox(bodyGroup, recessMat, 0.004, 0.005, 0.12, -0.106, i * 0.012, 0.005);
    addBox(bodyGroup, recessMat, 0.004, 0.005, 0.12, 0.106, i * 0.012, 0.005);
  }

  addBox(root, trimMat, 0.232, 0.006, 0.032, 0, 0.145, 0);
  addBox(root, trimMat, 0.006, 0.152, 0.032, -0.114, 0.071, 0);
  addBox(root, trimMat, 0.006, 0.152, 0.032, 0.114, 0.071, 0);

  return { bodyGroup, apertureMat, geometries, materials };
}

function makeQuadGeometry(u0, u1, v0, v1) {
  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(
      [u0, v0, 0, u1, v0, 0, u1, v1, 0, u0, v1, 0],
      3,
    ),
  );
  geo.setIndex([0, 1, 2, 0, 2, 3]);
  geo.instanceCount = 0;
  return geo;
}

function makeDynamicAttr(array, itemSize) {
  const attr = new THREE.InstancedBufferAttribute(array, itemSize);
  attr.setUsage(THREE.DynamicDrawUsage);
  return attr;
}

function uploadAttr(attr, count) {
  attr.clearUpdateRanges();
  attr.addUpdateRange(0, count * attr.itemSize);
  attr.needsUpdate = true;
}

export function createLaser(scene, spec, room, atmosphere) {
  const atmo = atmosphere ?? createAtmosphere(scene, room);
  const optics = spec.optics ?? {};
  const scanDeg = optics.scanDegrees ?? 60;
  const watts = optics.watts ?? [1, 1, 1];
  const wR = watts[0] ?? 1;
  const wG = watts[1] ?? 1;
  const wB = watts[2] ?? 1;
  const divMrad = optics.divergenceMrad ?? 1.2;
  const halfDiv = 0.5 * divMrad * 0.001;
  const beamRadius0 = 0.002;
  const tanHalf = Math.tan(DEG(scanDeg * 0.5));

  const minX = -room.width / 2;
  const maxX = room.width / 2;
  const minY = 0;
  const maxY = room.height;
  const minZ = -room.length / 2;
  const maxZ = room.length / 2;
  const faceBounds = new Float32Array([minX, maxX, minY, maxY, minZ, maxZ]);

  const root = new THREE.Group();
  root.name = spec.name ?? 'Laser';
  root.userData.fixtureId = spec.id ?? 'laser';
  root.position.fromArray(spec.position ?? [0, 2.45, -3.95]);
  scene.add(root);

  const housing = buildHousing(root);
  const rot = spec.rotation ?? [-12, 0, 0];
  housing.bodyGroup.rotation.set(
    DEG(-(rot[0] ?? -12)),
    DEG(rot[1] ?? 0),
    DEG(rot[2] ?? 0),
  );
  root.updateMatrixWorld(true);

  const viewport = new THREE.Vector4();

  const sheetEnd0Arr = new Float32Array(MAX_SHEETS * 4);
  const sheetEnd1Arr = new Float32Array(MAX_SHEETS * 4);
  const sheetCol0Arr = new Float32Array(MAX_SHEETS * 4);
  const sheetCol1Arr = new Float32Array(MAX_SHEETS * 4);
  const sheetMetaArr = new Float32Array(MAX_SHEETS * 2);
  const sheetEnd0Attr = makeDynamicAttr(sheetEnd0Arr, 4);
  const sheetEnd1Attr = makeDynamicAttr(sheetEnd1Arr, 4);
  const sheetCol0Attr = makeDynamicAttr(sheetCol0Arr, 4);
  const sheetCol1Attr = makeDynamicAttr(sheetCol1Arr, 4);
  const sheetMetaAttr = makeDynamicAttr(sheetMetaArr, 2);
  const sheetGeo = makeQuadGeometry(0, 1, 0, 1);
  sheetGeo.setAttribute('aSheetEnd0', sheetEnd0Attr);
  sheetGeo.setAttribute('aSheetEnd1', sheetEnd1Attr);
  sheetGeo.setAttribute('aSheetColor0', sheetCol0Attr);
  sheetGeo.setAttribute('aSheetColor1', sheetCol1Attr);
  sheetGeo.setAttribute('aSheetMeta', sheetMetaAttr);

  const sheetUniforms = {
    ...atmo.uniforms,
    uAperture: { value: new THREE.Vector3() },
    uNear: { value: 0.03 },
    uTargetSize: { value: new THREE.Vector2(1, 1) },
    uHaze: { value: 0 },
    uSheetGain: { value: 165 },
  };
  const sheetMesh = new THREE.Mesh(
    sheetGeo,
    new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      uniforms: sheetUniforms,
      vertexShader: sheetVertex,
      fragmentShader: sheetFragment,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      depthTest: true,
      transparent: true,
      side: THREE.DoubleSide,
      toneMapped: false,
    }),
  );
  sheetMesh.layers.set(0);
  sheetMesh.frustumCulled = false;
  sheetMesh.renderOrder = 3;
  sheetMesh.visible = false;
  sheetMesh.onBeforeRender = (renderer, _scene, camera) => {
    renderer.getCurrentViewport(viewport);
    sheetUniforms.uNear.value = camera.near;
    sheetUniforms.uTargetSize.value.set(viewport.z, viewport.w);
  };
  scene.add(sheetMesh);

  const beamEndArr = new Float32Array(MAX_BEAMS * 4);
  const beamColArr = new Float32Array(MAX_BEAMS * 4);
  const beamEndAttr = makeDynamicAttr(beamEndArr, 4);
  const beamColAttr = makeDynamicAttr(beamColArr, 4);
  const beamGeo = makeQuadGeometry(0, 1, -1, 1);
  beamGeo.setAttribute('aEnd', beamEndAttr);
  beamGeo.setAttribute('aColor', beamColAttr);

  const beamUniforms = {
    ...atmo.uniforms,
    uAperture: { value: new THREE.Vector3() },
    uNear: { value: 0.03 },
    uBeamRadius0: { value: beamRadius0 },
    uHalfDiv: { value: halfDiv },
    uTargetSize: { value: new THREE.Vector2(1, 1) },
    uHaze: { value: 0 },
    uBeamGain: { value: 1120 },
  };
  const beamMesh = new THREE.Mesh(
    beamGeo,
    new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      uniforms: beamUniforms,
      vertexShader: beamVertex,
      fragmentShader: beamFragment,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      depthTest: true,
      transparent: true,
      side: THREE.DoubleSide,
      toneMapped: false,
    }),
  );
  beamMesh.layers.set(0);
  beamMesh.frustumCulled = false;
  beamMesh.renderOrder = 3;
  beamMesh.visible = false;
  beamMesh.onBeforeRender = (renderer, _scene, camera) => {
    renderer.getCurrentViewport(viewport);
    beamUniforms.uNear.value = camera.near;
    beamUniforms.uTargetSize.value.set(viewport.z, viewport.w);
  };
  scene.add(beamMesh);

  const dotPosArr = new Float32Array(MAX_POINTS * 4);
  const dotNrmArr = new Float32Array(MAX_POINTS * 4);
  const dotColArr = new Float32Array(MAX_POINTS * 4);
  const dotPosAttr = makeDynamicAttr(dotPosArr, 4);
  const dotNrmAttr = makeDynamicAttr(dotNrmArr, 4);
  const dotColAttr = makeDynamicAttr(dotColArr, 4);
  const dotGeo = makeQuadGeometry(-1, 1, -1, 1);
  dotGeo.setAttribute('aHitPos', dotPosAttr);
  dotGeo.setAttribute('aHitNormal', dotNrmAttr);
  dotGeo.setAttribute('aHitColor', dotColAttr);

  const dotUniforms = {
    uTargetSize: { value: new THREE.Vector2(1, 1) },
    uHaze: { value: 0 },
    uDotGain: { value: 16000 },
  };
  const dotMesh = new THREE.Mesh(
    dotGeo,
    new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      uniforms: dotUniforms,
      vertexShader: dotVertex,
      fragmentShader: dotFragment,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      depthTest: true,
      transparent: true,
      side: THREE.FrontSide,
      toneMapped: false,
    }),
  );
  dotMesh.layers.set(0);
  dotMesh.frustumCulled = false;
  dotMesh.renderOrder = 2;
  dotMesh.visible = false;
  dotMesh.onBeforeRender = (renderer) => {
    renderer.getCurrentViewport(viewport);
    dotUniforms.uTargetSize.value.set(viewport.z, viewport.w);
  };
  scene.add(dotMesh);

  const segStartArr = new Float32Array(MAX_SEGMENTS * 4);
  const segEndArr = new Float32Array(MAX_SEGMENTS * 4);
  const segNrmArr = new Float32Array(MAX_SEGMENTS * 4);
  const segCol0Arr = new Float32Array(MAX_SEGMENTS * 4);
  const segCol1Arr = new Float32Array(MAX_SEGMENTS * 4);
  const segStartAttr = makeDynamicAttr(segStartArr, 4);
  const segEndAttr = makeDynamicAttr(segEndArr, 4);
  const segNrmAttr = makeDynamicAttr(segNrmArr, 4);
  const segCol0Attr = makeDynamicAttr(segCol0Arr, 4);
  const segCol1Attr = makeDynamicAttr(segCol1Arr, 4);
  const segGeo = makeQuadGeometry(0, 1, -1, 1);
  segGeo.setAttribute('aSegStart', segStartAttr);
  segGeo.setAttribute('aSegEnd', segEndAttr);
  segGeo.setAttribute('aSegNormal', segNrmAttr);
  segGeo.setAttribute('aSegColor0', segCol0Attr);
  segGeo.setAttribute('aSegColor1', segCol1Attr);

  const lineUniforms = {
    uTargetSize: { value: new THREE.Vector2(1, 1) },
    uHaze: { value: 0 },
    uLineGain: { value: 14000 },
  };
  const segMesh = new THREE.Mesh(
    segGeo,
    new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      uniforms: lineUniforms,
      vertexShader: lineVertex,
      fragmentShader: lineFragment,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      depthTest: true,
      transparent: true,
      side: THREE.FrontSide,
      toneMapped: false,
    }),
  );
  segMesh.layers.set(0);
  segMesh.frustumCulled = false;
  segMesh.renderOrder = 2;
  segMesh.visible = false;
  segMesh.onBeforeRender = (renderer) => {
    renderer.getCurrentViewport(viewport);
    lineUniforms.uTargetSize.value.set(viewport.z, viewport.w);
  };
  scene.add(segMesh);

  const hitX = new Float32Array(MAX_POINTS);
  const hitY = new Float32Array(MAX_POINTS);
  const hitZ = new Float32Array(MAX_POINTS);
  const hitDist = new Float32Array(MAX_POINTS);
  const hitFace = new Uint8Array(MAX_POINTS);
  const hitNdot = new Float32Array(MAX_POINTS);
  const dirX = new Float32Array(MAX_POINTS);
  const dirY = new Float32Array(MAX_POINTS);
  const dirZ = new Float32Array(MAX_POINTS);
  const pairAngle = new Float32Array(MAX_POINTS);
  const litFlag = new Uint8Array(MAX_POINTS);
  const ptR = new Float32Array(MAX_POINTS);
  const ptG = new Float32Array(MAX_POINTS);
  const ptB = new Float32Array(MAX_POINTS);

  const apertureLocal = new THREE.Vector3(0, 0, 0.087);
  const apertureWorld = new THREE.Vector3();

  let sheetCount = 0;
  let beamCount = 0;
  let segCount = 0;

  function pushSheet(index0, index1, angle, dwell) {
    if (sheetCount >= MAX_SHEETS) return;
    const i4 = sheetCount * 4;
    const i2 = sheetCount * 2;
    sheetEnd0Arr[i4] = hitX[index0];
    sheetEnd0Arr[i4 + 1] = hitY[index0];
    sheetEnd0Arr[i4 + 2] = hitZ[index0];
    sheetEnd0Arr[i4 + 3] = hitDist[index0];
    sheetEnd1Arr[i4] = hitX[index1];
    sheetEnd1Arr[i4 + 1] = hitY[index1];
    sheetEnd1Arr[i4 + 2] = hitZ[index1];
    sheetEnd1Arr[i4 + 3] = hitDist[index1];
    sheetCol0Arr[i4] = ptR[index0];
    sheetCol0Arr[i4 + 1] = ptG[index0];
    sheetCol0Arr[i4 + 2] = ptB[index0];
    sheetCol0Arr[i4 + 3] = 1;
    sheetCol1Arr[i4] = ptR[index1];
    sheetCol1Arr[i4 + 1] = ptG[index1];
    sheetCol1Arr[i4 + 2] = ptB[index1];
    sheetCol1Arr[i4 + 3] = 1;
    sheetMetaArr[i2] = angle;
    sheetMetaArr[i2 + 1] = dwell;
    sheetCount++;
  }

  function pushBeam(index, r, g, b) {
    if (beamCount >= MAX_BEAMS) return;
    const i4 = beamCount * 4;
    beamEndArr[i4] = hitX[index];
    beamEndArr[i4 + 1] = hitY[index];
    beamEndArr[i4 + 2] = hitZ[index];
    beamEndArr[i4 + 3] = hitDist[index];
    beamColArr[i4] = r;
    beamColArr[i4 + 1] = g;
    beamColArr[i4 + 2] = b;
    beamColArr[i4 + 3] = 1;
    beamCount++;
  }

  function pushSegment(
    x0, y0, z0, x1, y1, z1,
    face, r0, g0, b0, r1, g1, b1,
    d0, d1, capStart, capEnd,
  ) {
    if (segCount >= MAX_SEGMENTS) return;
    const nx = FACE_NX[face];
    const ny = FACE_NY[face];
    const nz = FACE_NZ[face];
    const off = 0.004;
    const i4 = segCount * 4;
    segStartArr[i4] = x0 + nx * off;
    segStartArr[i4 + 1] = y0 + ny * off;
    segStartArr[i4 + 2] = z0 + nz * off;
    segStartArr[i4 + 3] = capStart;

    segEndArr[i4] = x1 + nx * off;
    segEndArr[i4 + 1] = y1 + ny * off;
    segEndArr[i4 + 2] = z1 + nz * off;
    segEndArr[i4 + 3] = capEnd;

    segNrmArr[i4] = nx;
    segNrmArr[i4 + 1] = ny;
    segNrmArr[i4 + 2] = nz;
    segNrmArr[i4 + 3] = FACE_SCATTER[face];

    segCol0Arr[i4] = r0;
    segCol0Arr[i4 + 1] = g0;
    segCol0Arr[i4 + 2] = b0;
    segCol0Arr[i4 + 3] = d0;

    segCol1Arr[i4] = r1;
    segCol1Arr[i4 + 1] = g1;
    segCol1Arr[i4 + 2] = b1;
    segCol1Arr[i4 + 3] = d1;
    segCount++;
  }

  function update(frame, haze, t = 0) {
    const active = frame === null || frame === undefined ? laserShow(t) : frame;
    const pts = active?.points ?? EMPTY_POINTS;
    const count = Math.min(MAX_POINTS, Math.max(0, Math.floor(pts.length / 5)));
    const safeHaze = Number.isFinite(haze) ? Math.max(0, Math.min(1, haze)) : 0;

    root.updateMatrixWorld(true);
    apertureWorld.copy(apertureLocal).applyMatrix4(housing.bodyGroup.matrixWorld);
    sheetUniforms.uAperture.value.copy(apertureWorld);
    beamUniforms.uAperture.value.copy(apertureWorld);
    atmo.uniforms.uTime.value = Number.isFinite(t) ? t : 0;
    sheetUniforms.uHaze.value = safeHaze;
    beamUniforms.uHaze.value = safeHaze;
    dotUniforms.uHaze.value = safeHaze;
    lineUniforms.uHaze.value = safeHaze;

    if (count === 0) {
      sheetGeo.instanceCount = 0;
      beamGeo.instanceCount = 0;
      dotGeo.instanceCount = 0;
      segGeo.instanceCount = 0;
      sheetMesh.visible = false;
      beamMesh.visible = false;
      dotMesh.visible = false;
      segMesh.visible = false;
      housing.apertureMat.emissive.setRGB(0, 0, 0);
      return;
    }

    const e = housing.bodyGroup.matrixWorld.elements;
    const rLen = Math.hypot(e[0], e[1], e[2]) || 1;
    const uLen = Math.hypot(e[4], e[5], e[6]) || 1;
    const fLen = Math.hypot(e[8], e[9], e[10]) || 1;
    const rx = e[0] / rLen;
    const ry = e[1] / rLen;
    const rz = e[2] / rLen;
    const ux = e[4] / uLen;
    const uy = e[5] / uLen;
    const uz = e[6] / uLen;
    const fx = e[8] / fLen;
    const fy = e[9] / fLen;
    const fz = e[10] / fLen;

    const ox = apertureWorld.x;
    const oy = apertureWorld.y;
    const oz = apertureWorld.z;
    const framePoints = Math.max(1, count);
    const dwell = 1 / framePoints;

    let sumR = 0;
    let sumG = 0;
    let sumB = 0;

    for (let i = 0; i < count; i++) {
      const base = i * 5;
      const r = pts[base + 2] > 0 ? pts[base + 2] * wR : 0;
      const g = pts[base + 3] > 0 ? pts[base + 3] * wG : 0;
      const b = pts[base + 4] > 0 ? pts[base + 4] * wB : 0;
      if (r <= 1e-4 && g <= 1e-4 && b <= 1e-4) {
        litFlag[i] = 0;
        continue;
      }

      litFlag[i] = 1;
      ptR[i] = r;
      ptG[i] = g;
      ptB[i] = b;
      sumR += r;
      sumG += g;
      sumB += b;

      let sx = pts[base];
      let sy = pts[base + 1];
      if (sx < -1) sx = -1;
      else if (sx > 1) sx = 1;
      if (sy < -1) sy = -1;
      else if (sy > 1) sy = 1;

      const lx = sx * tanHalf;
      const ly = sy * tanHalf;
      let dx = lx * rx + ly * ux + fx;
      let dy = lx * ry + ly * uy + fy;
      let dz = lx * rz + ly * uz + fz;
      const dLen = Math.hypot(dx, dy, dz) || 1;
      dx /= dLen;
      dy /= dLen;
      dz /= dLen;

      let tMin = 1e9;
      let face = 4;
      if (dx > 1e-7) {
        const th = (maxX - ox) / dx;
        if (th > 0 && th < tMin) {
          tMin = th;
          face = 1;
        }
      } else if (dx < -1e-7) {
        const th = (minX - ox) / dx;
        if (th > 0 && th < tMin) {
          tMin = th;
          face = 0;
        }
      }
      if (dy > 1e-7) {
        const th = (maxY - oy) / dy;
        if (th > 0 && th < tMin) {
          tMin = th;
          face = 3;
        }
      } else if (dy < -1e-7) {
        const th = (minY - oy) / dy;
        if (th > 0 && th < tMin) {
          tMin = th;
          face = 2;
        }
      }
      if (dz > 1e-7) {
        const th = (maxZ - oz) / dz;
        if (th > 0 && th < tMin) {
          tMin = th;
          face = 5;
        }
      } else if (dz < -1e-7) {
        const th = (minZ - oz) / dz;
        if (th > 0 && th < tMin) {
          tMin = th;
          face = 4;
        }
      }
      if (tMin >= 1e8) tMin = room.length;

      const hx = ox + dx * tMin;
      const hy = oy + dy * tMin;
      const hz = oz + dz * tMin;
      const ndot = Math.max(
        0.2,
        -(dx * FACE_NX[face] + dy * FACE_NY[face] + dz * FACE_NZ[face]),
      );

      dirX[i] = dx;
      dirY[i] = dy;
      dirZ[i] = dz;
      hitX[i] = hx;
      hitY[i] = hy;
      hitZ[i] = hz;
      hitDist[i] = tMin;
      hitFace[i] = face;
      hitNdot[i] = ndot;
    }

    pairAngle[0] = -1;
    for (let i = 1; i < count; i++) {
      if (!litFlag[i] || !litFlag[i - 1]) {
        pairAngle[i] = -1;
        continue;
      }
      const dDot = Math.max(
        -1,
        Math.min(1, dirX[i] * dirX[i - 1] + dirY[i] * dirY[i - 1] + dirZ[i] * dirZ[i - 1]),
      );
      pairAngle[i] = Math.acos(dDot);
    }

    sheetCount = 0;
    for (let i = 1; i < count; i++) {
      const angle = pairAngle[i];
      if (angle >= DWELL_ANGLE && angle < SHEET_MAX_ANGLE) {
        pushSheet(i - 1, i, angle, dwell);
      }
    }

    beamCount = 0;
    for (let i = 0; i < count; ) {
      if (!litFlag[i]) {
        i++;
        continue;
      }

      let runEnd = i;
      while (
        runEnd + 1 < count &&
        litFlag[runEnd + 1] &&
        pairAngle[runEnd + 1] >= 0 &&
        pairAngle[runEnd + 1] < DWELL_ANGLE
      ) {
        runEnd++;
      }

      if (runEnd > i) {
        let runR = 0;
        let runG = 0;
        let runB = 0;
        for (let j = i; j <= runEnd; j++) {
          runR += ptR[j];
          runG += ptG[j];
          runB += ptB[j];
        }
        pushBeam(runEnd, runR * dwell, runG * dwell, runB * dwell);
      } else {
        const anglePrev = pairAngle[i];
        const angleNext = i + 1 < count ? pairAngle[i + 1] : -1;
        const sheetPrev = anglePrev >= DWELL_ANGLE && anglePrev < SHEET_MAX_ANGLE;
        const sheetNext = angleNext >= DWELL_ANGLE && angleNext < SHEET_MAX_ANGLE;
        if (!sheetPrev && !sheetNext) {
          pushBeam(i, ptR[i] * dwell, ptG[i] * dwell, ptB[i] * dwell);
        }
      }
      i = runEnd + 1;
    }

    for (let i = 1; i + 1 < count; i++) {
      if (!litFlag[i - 1] || !litFlag[i] || !litFlag[i + 1]) continue;
      const previousAngle = pairAngle[i];
      const nextAngle = pairAngle[i + 1];
      if (
        previousAngle < DWELL_ANGLE ||
        previousAngle >= SHEET_MAX_ANGLE ||
        nextAngle < DWELL_ANGLE ||
        nextAngle >= SHEET_MAX_ANGLE
      ) {
        continue;
      }

      let ax = dirX[i] - dirX[i - 1];
      let ay = dirY[i] - dirY[i - 1];
      let az = dirZ[i] - dirZ[i - 1];
      let bx = dirX[i + 1] - dirX[i];
      let by = dirY[i + 1] - dirY[i];
      let bz = dirZ[i + 1] - dirZ[i];
      const aLen = Math.hypot(ax, ay, az);
      const bLen = Math.hypot(bx, by, bz);
      if (aLen < 1e-6 || bLen < 1e-6) continue;
      ax /= aLen;
      ay /= aLen;
      az /= aLen;
      bx /= bLen;
      by /= bLen;
      bz /= bLen;
      const turnDot = Math.max(-1, Math.min(1, ax * bx + ay * by + az * bz));
      if (turnDot < CORNER_COSINE) {
        const cornerWeight = 1.6 * dwell;
        pushBeam(
          i,
          ptR[i] * cornerWeight,
          ptG[i] * cornerWeight,
          ptB[i] * cornerWeight,
        );
      }
    }

    let dotCount = 0;
    for (let i = 0; i < count; ) {
      if (!litFlag[i]) {
        i++;
        continue;
      }
      let runEnd = i;
      while (
        runEnd + 1 < count &&
        litFlag[runEnd + 1] &&
        pairAngle[runEnd + 1] >= 0 &&
        pairAngle[runEnd + 1] < DWELL_ANGLE
      ) {
        runEnd++;
      }

      let colorR = 0;
      let colorG = 0;
      let colorB = 0;
      for (let j = i; j <= runEnd; j++) {
        colorR += ptR[j];
        colorG += ptG[j];
        colorB += ptB[j];
      }

      const previousAngle = pairAngle[i];
      const nextAngle = runEnd + 1 < count ? pairAngle[runEnd + 1] : -1;
      const previousMoving =
        previousAngle >= DWELL_ANGLE && previousAngle < SHEET_MAX_ANGLE;
      const nextMoving =
        nextAngle >= DWELL_ANGLE && nextAngle < SHEET_MAX_ANGLE;
      const runCount = runEnd - i + 1;
      const dotWeight = runCount > 1 || (!previousMoving && !nextMoving) ? 1 : 0.16;
      const face = hitFace[runEnd];
      const nx = FACE_NX[face];
      const ny = FACE_NY[face];
      const nz = FACE_NZ[face];
      const surf = FACE_ALBEDO[face] * (0.35 + 0.65 * hitNdot[runEnd]);
      const dotScale = dwell * surf * dotWeight;
      const d4 = dotCount * 4;
      dotPosArr[d4] = hitX[runEnd] + nx * 0.004;
      dotPosArr[d4 + 1] = hitY[runEnd] + ny * 0.004;
      dotPosArr[d4 + 2] = hitZ[runEnd] + nz * 0.004;
      dotPosArr[d4 + 3] = beamRadius0 + hitDist[runEnd] * halfDiv;

      dotNrmArr[d4] = nx;
      dotNrmArr[d4 + 1] = ny;
      dotNrmArr[d4 + 2] = nz;
      dotNrmArr[d4 + 3] = FACE_SCATTER[face];

      dotColArr[d4] = colorR * dotScale;
      dotColArr[d4 + 1] = colorG * dotScale;
      dotColArr[d4 + 2] = colorB * dotScale;
      dotColArr[d4 + 3] = hitDist[runEnd];
      dotCount++;
      i = runEnd + 1;
    }

    segCount = 0;
    for (let i = 1; i < count; i++) {
      const angle = pairAngle[i];
      if (angle < DWELL_ANGLE || angle >= SHEET_MAX_ANGLE) continue;
      const p = i - 1;
      const faceA = hitFace[p];
      const faceB = hitFace[i];
      const dx = hitX[i] - hitX[p];
      const dy = hitY[i] - hitY[p];
      const dz = hitZ[i] - hitZ[p];
      const segLen = Math.hypot(dx, dy, dz);
      if (segLen < 0.001) continue;

      const velScale = Math.min(8, 0.08 / Math.max(segLen, 0.01));
      const surfA = FACE_ALBEDO[faceA] * (0.35 + 0.65 * hitNdot[p]);
      const surfB = FACE_ALBEDO[faceB] * (0.35 + 0.65 * hitNdot[i]);
      const sA = dwell * velScale * surfA;
      const sB = dwell * velScale * surfB;
      const previousAngle = p > 0 ? pairAngle[p] : -1;
      const nextAngle = i + 1 < count ? pairAngle[i + 1] : -1;
      const capStart =
        previousAngle >= DWELL_ANGLE && previousAngle < SHEET_MAX_ANGLE ? 0.5 : 1;
      const capEnd =
        nextAngle >= DWELL_ANGLE && nextAngle < SHEET_MAX_ANGLE ? 0.5 : 1;

      if (faceA === faceB) {
        pushSegment(
          hitX[p], hitY[p], hitZ[p],
          hitX[i], hitY[i], hitZ[i],
          faceA,
          ptR[p] * sA, ptG[p] * sA, ptB[p] * sA,
          ptR[i] * sB, ptG[i] * sB, ptB[i] * sB,
          hitDist[p], hitDist[i],
          capStart, capEnd,
        );
        continue;
      }

      const axisA = faceA >> 1;
      const axisB = faceB >> 1;
      if (axisA === axisB) continue;
      const origA = axisA === 0 ? ox : axisA === 1 ? oy : oz;
      const origB = axisB === 0 ? ox : axisB === 1 ? oy : oz;
      const kA = faceBounds[faceA] - origA;
      const kB = faceBounds[faceB] - origB;
      const dA0 = axisA === 0 ? dirX[p] : axisA === 1 ? dirY[p] : dirZ[p];
      const dA1 = axisA === 0 ? dirX[i] : axisA === 1 ? dirY[i] : dirZ[i];
      const dB0 = axisB === 0 ? dirX[p] : axisB === 1 ? dirY[p] : dirZ[p];
      const dB1 = axisB === 0 ? dirX[i] : axisB === 1 ? dirY[i] : dirZ[i];
      const f0 = kA * dB0 - kB * dA0;
      const f1 = kA * dB1 - kB * dA1;
      const denom = f0 - f1;
      if (Math.abs(denom) <= 1e-6) continue;

      const u = f0 / denom;
      if (u <= 0.001 || u >= 0.999) continue;
      let mx = dirX[p] + u * (dirX[i] - dirX[p]);
      let my = dirY[p] + u * (dirY[i] - dirY[p]);
      let mz = dirZ[p] + u * (dirZ[i] - dirZ[p]);
      const mLen = Math.hypot(mx, my, mz) || 1;
      mx /= mLen;
      my /= mLen;
      mz /= mLen;
      const mA = axisA === 0 ? mx : axisA === 1 ? my : mz;
      if (Math.abs(mA) <= 1e-6) continue;

      const tCorner = kA / mA;
      const cx = Math.min(maxX, Math.max(minX, ox + mx * tCorner));
      const cy = Math.min(maxY, Math.max(minY, oy + my * tCorner));
      const cz = Math.min(maxZ, Math.max(minZ, oz + mz * tCorner));
      const mr = ptR[p] + u * (ptR[i] - ptR[p]);
      const mg = ptG[p] + u * (ptG[i] - ptG[p]);
      const mb = ptB[p] + u * (ptB[i] - ptB[p]);
      pushSegment(
        hitX[p], hitY[p], hitZ[p],
        cx, cy, cz,
        faceA,
        ptR[p] * sA, ptG[p] * sA, ptB[p] * sA,
        mr * sA, mg * sA, mb * sA,
        hitDist[p], tCorner,
        capStart, 0.5,
      );
      pushSegment(
        cx, cy, cz,
        hitX[i], hitY[i], hitZ[i],
        faceB,
        mr * sB, mg * sB, mb * sB,
        ptR[i] * sB, ptG[i] * sB, ptB[i] * sB,
        tCorner, hitDist[i],
        0.5, capEnd,
      );
    }

    housing.apertureMat.emissive.setRGB(
      (sumR / framePoints) * 8,
      (sumG / framePoints) * 8,
      (sumB / framePoints) * 8,
    );

    sheetGeo.instanceCount = sheetCount;
    sheetMesh.visible = sheetCount > 0 && safeHaze > 0.0001;
    if (sheetCount > 0) {
      uploadAttr(sheetEnd0Attr, sheetCount);
      uploadAttr(sheetEnd1Attr, sheetCount);
      uploadAttr(sheetCol0Attr, sheetCount);
      uploadAttr(sheetCol1Attr, sheetCount);
      uploadAttr(sheetMetaAttr, sheetCount);
    }

    beamGeo.instanceCount = beamCount;
    beamMesh.visible = beamCount > 0 && safeHaze > 0.0001;
    if (beamCount > 0) {
      uploadAttr(beamEndAttr, beamCount);
      uploadAttr(beamColAttr, beamCount);
    }

    dotGeo.instanceCount = dotCount;
    dotMesh.visible = dotCount > 0;
    if (dotCount > 0) {
      uploadAttr(dotPosAttr, dotCount);
      uploadAttr(dotNrmAttr, dotCount);
      uploadAttr(dotColAttr, dotCount);
    }

    segGeo.instanceCount = segCount;
    segMesh.visible = segCount > 0;
    if (segCount > 0) {
      uploadAttr(segStartAttr, segCount);
      uploadAttr(segEndAttr, segCount);
      uploadAttr(segNrmAttr, segCount);
      uploadAttr(segCol0Attr, segCount);
      uploadAttr(segCol1Attr, segCount);
    }
  }

  function dispose() {
    for (let i = 0; i < housing.geometries.length; i++) {
      housing.geometries[i].dispose();
    }
    for (let i = 0; i < housing.materials.length; i++) {
      housing.materials[i].dispose();
    }
    sheetGeo.dispose();
    sheetMesh.material.dispose();
    beamGeo.dispose();
    beamMesh.material.dispose();
    dotGeo.dispose();
    dotMesh.material.dispose();
    segGeo.dispose();
    segMesh.material.dispose();
    scene.remove(sheetMesh, beamMesh, dotMesh, segMesh, root);
  }

  return { root, update, dispose };
}
