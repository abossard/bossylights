
import * as THREE from 'three';
import { createAtmosphere } from './beams.mjs';

const MAX_POINTS = 4096;
const MAX_SEGMENTS = 4608;
const DEG = THREE.MathUtils.degToRad;

// Inward normals and diffuse reflectance per room face: -X, +X, -Y, +Y, -Z, +Z.
const FACE_NX = new Float32Array([1, -1, 0, 0, 0, 0]);
const FACE_NY = new Float32Array([0, 0, 1, -1, 0, 0]);
const FACE_NZ = new Float32Array([0, 0, 0, 0, 1, -1]);
// Ceiling is white styrofoam, garage door (-Z) is enamel, walls/floor are dark fabric.
const FACE_ALBEDO = new Float32Array([0.18, 0.18, 0.22, 0.90, 0.62, 0.18]);
const FACE_SCATTER = new Float32Array([0.10, 0.10, 0.12, 0.35, 0.18, 0.10]);

const beamVertex = `
  in vec4 aEnd;
  in vec4 aColor;

  uniform vec2 nearFar;
  uniform vec3 uAperture;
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
  out float vPhysHalfW;
  out float vRenderHalfW;
  out float vSinAlpha;

  void main() {
    vec4 vp0 = viewMatrix * vec4(uAperture, 1.0);
    vec4 vp1 = viewMatrix * vec4(aEnd.xyz, 1.0);
    float nearCut = -(nearFar.x + 0.04);
    if (vp0.z > nearCut && vp1.z > nearCut) {
      vClip = vec4(2.0, 2.0, 2.0, 1.0);
      vWorldPos = vec3(0.0);
      vBeamDir = vec3(0.0, 0.0, -1.0);
      vColor = vec3(0.0);
      vAlong = 0.0;
      vBeamLen = 1.0;
      vCross = 0.0;
      vPhysHalfW = 0.002;
      vRenderHalfW = 0.01;
      vSinAlpha = 1.0;
      gl_Position = vClip;
      return;
    }

    float t0 = 0.0;
    float t1 = 1.0;
    if (vp0.z > nearCut) {
      t0 = (nearCut - vp0.z) / (vp1.z - vp0.z);
    } else if (vp1.z > nearCut) {
      t1 = (nearCut - vp0.z) / (vp1.z - vp0.z);
    }

    float u = position.x;
    float v = position.y;
    float uClip = mix(t0, t1, u);
    float beamLen = max(aEnd.w, 0.001);
    vec3 beamDir = (aEnd.xyz - uAperture) / beamLen;
    vec3 wpCenter = mix(uAperture, aEnd.xyz, uClip);
    float s = uClip * beamLen;

    vec4 viewCenter = viewMatrix * vec4(wpCenter, 1.0);
    float zEye = max(0.08, -viewCenter.z);
    float worldPerPx = (2.0 * zEye) / max(1.0, uTargetSize.y * projectionMatrix[1][1]);

    float rPhys = uBeamRadius0 + s * uHalfDiv;
    float rRender = max(rPhys, 1.55 * worldPerPx);

    vec3 toCamVec = cameraPosition - wpCenter;
    float camDist = max(length(toCamVec), 0.001);
    vec3 toCam = toCamVec / camDist;

    vec3 sideRaw = cross(beamDir, toCam);
    float sinAlpha = length(sideRaw);
    vec3 side;
    if (sinAlpha > 0.001) {
      side = sideRaw / sinAlpha;
    } else {
      vec3 fallback = abs(beamDir.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
      side = normalize(cross(beamDir, fallback));
    }

    float axialPad = (u * 2.0 - 1.0) * rRender * 0.25 * (1.0 - smoothstep(0.05, 0.25, sinAlpha));
    vec3 worldPos = wpCenter + side * (v * rRender) + beamDir * axialPad;

    vWorldPos = worldPos;
    vBeamDir = beamDir;
    vColor = aColor.rgb;
    vAlong = s;
    vBeamLen = beamLen;
    vCross = v;
    vPhysHalfW = rPhys;
    vRenderHalfW = rRender;
    vSinAlpha = sinAlpha;

    vClip = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
    gl_Position = vClip;
  }
`;

const beamFragment = `
  uniform sampler2D opaqueDepth;
  uniform vec2 nearFar;
  uniform vec3 roomMin;
  uniform vec3 roomMax;
  uniform highp sampler3D hazeNoise3D;
  uniform float uLaserTime;
  uniform vec3 hazeDrift;
  uniform vec3 nozzlePos;
  uniform vec3 nozzleDir;
  uniform float nozzleOutput;
  uniform float uHaze;
  uniform float uBeamGain;

  in vec4 vClip;
  in vec3 vWorldPos;
  in vec3 vBeamDir;
  in vec3 vColor;
  in float vAlong;
  in float vBeamLen;
  in float vCross;
  in float vPhysHalfW;
  in float vRenderHalfW;
  in float vSinAlpha;

  out vec4 fragColor;

  float sceneDepth(vec2 uv) {
    float d = texture(opaqueDepth, uv).r;
    return nearFar.x * nearFar.y / (nearFar.y - d * (nearFar.y - nearFar.x));
  }

  float hg4pi(float cosTheta, float g) {
    float g2 = g * g;
    return (1.0 - g2) / pow(max(0.06, 1.0 + g2 - 2.0 * g * cosTheta), 1.5);
  }

  void sampleHazeField(vec3 worldPos, out float roomField, out float jetBoost) {
    float roomH = max(0.1, roomMax.y - roomMin.y);
    float hNorm = clamp((worldPos.y - roomMin.y) / roomH, 0.0, 1.0);
    float stratBase = mix(0.72, 1.18, smoothstep(0.0, 0.48, hNorm))
                    * mix(1.0, 0.86, smoothstep(0.84, 1.0, hNorm));

    vec3 drift = hazeDrift + uLaserTime * vec3(0.026, 0.012, 0.038);
    vec3 uvw1 = (worldPos - drift) * vec3(0.18, 0.34, 0.18);
    vec4 n1 = texture(hazeNoise3D, uvw1);

    vec3 warp = (n1.rgb - 0.5) * 0.15;
    vec3 uvw2 = (worldPos - drift * 1.45) * vec3(0.42, 0.62, 0.42) + warp + vec3(0.0, -uLaserTime * 0.016, 0.0);
    vec4 n2 = texture(hazeNoise3D, uvw2);

    float strataWave = sin((hNorm * 4.8 + n1.b * 1.65 - uLaserTime * 0.045) * 6.2831853) * 0.5 + 0.5;
    float strata = mix(0.84, 1.18, strataWave);

    float fbm = n1.r * 0.56 + n2.g * 0.30 + n1.a * 0.14;
    float cloud = mix(0.42, 1.70, smoothstep(0.18, 0.82, fbm));
    roomField = stratBase * strata * cloud;

    jetBoost = 0.0;
    if (nozzleOutput > 0.001) {
      vec3 rel = worldPos - nozzlePos;
      float along = dot(rel, nozzleDir);
      if (along > -0.15 && along < 3.6) {
        vec3 perp = rel - nozzleDir * along;
        float jetR = 0.11 + max(0.0, along) * 0.38;
        float r2 = dot(perp, perp) / (jetR * jetR);
        float axial = smoothstep(-0.10, 0.24, along) * (1.0 - smoothstep(1.1, 3.6, along));
        jetBoost = exp(-1.85 * r2) * axial * nozzleOutput * (0.60 + 0.80 * n2.g) * 0.85;
      }
    }
  }

  void main() {
    float effDensity = uHaze * (0.45 + 0.75 * uHaze);
    if (effDensity <= 0.0001 && nozzleOutput <= 0.001) discard;
    if (any(lessThan(vWorldPos, roomMin - 0.04)) || any(greaterThan(vWorldPos, roomMax + 0.04))) discard;

    vec2 screenUV = clamp(vClip.xy / max(vClip.w, 0.0001) * 0.5 + 0.5, 0.0005, 0.9995);
    float zScene = sceneDepth(screenUV);
    float depthVis = smoothstep(-0.02, 0.02, zScene - vClip.w);
    if (depthVis <= 0.001) discard;

    float x = abs(vCross);
    if (x >= 1.0) discard;
    float coreSigma = clamp(max(vPhysHalfW / max(vRenderHalfW, 1e-5), 0.34), 0.34, 0.65);
    float core = exp(-0.5 * (x / coreSigma) * (x / coreSigma));
    float sheath = 0.12 * exp(-3.2 * x * x);
    float edgeFade = 1.0 - smoothstep(0.68, 1.0, x);
    float profile = (core + sheath) * edgeFade;

    float endFade = smoothstep(0.0, 0.025, vAlong)
                  * (1.0 - smoothstep(vBeamLen - 0.015, vBeamLen + 0.01, vAlong));

    float roomField;
    float jetBoost;
    sampleHazeField(vWorldPos, roomField, jetBoost);
    float localMedium = effDensity * roomField + jetBoost;
    if (localMedium <= 0.0001) discard;

    vec3 toCamVec = cameraPosition - vWorldPos;
    float camDist = max(length(toCamVec), 0.001);
    vec3 toCam = toCamVec / camDist;
    float cosTheta = dot(normalize(vBeamDir), toCam);
    float phase = 0.48 * hg4pi(cosTheta, 0.68) + 0.52 * hg4pi(cosTheta, -0.12);

    float extinction = exp(-effDensity * 0.095 * (vAlong + camDist));
    float widthFactor = 0.018 / max(vRenderHalfW, 0.003);
    float pathFactor = 1.0 / max(vSinAlpha, 0.22);

    vec3 radiance = vColor
      * (uBeamGain * localMedium * phase * extinction * widthFactor * pathFactor * profile * endFade * depthVis);
    fragColor = vec4(radiance, 1.0);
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
    float worldPerPx = (2.0 * zEye) / max(1.0, uTargetSize.y * projectionMatrix[1][1]);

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
    float worldPerPx = (2.0 * zEye) / max(1.0, uTargetSize.y * projectionMatrix[1][1]);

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
  const bodyMat = new THREE.MeshStandardMaterial({ color: 0x1b1d20, metalness: 0.42, roughness: 0.48 });
  const trimMat = new THREE.MeshStandardMaterial({ color: 0x2f3338, metalness: 0.52, roughness: 0.38 });
  const recessMat = new THREE.MeshStandardMaterial({ color: 0x0b0d0f, metalness: 0.18, roughness: 0.65 });
  const apertureMat = new THREE.MeshStandardMaterial({
    color: 0x1f302c,
    metalness: 0.75,
    roughness: 0.12,
    emissive: new THREE.Color(0, 0, 0),
    emissiveIntensity: 1,
  });

  const addBox = (mat, w, h, d, x, y, z) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z);
    m.castShadow = true;
    m.receiveShadow = true;
    root.add(m);
    return m;
  };

  addBox(bodyMat, 0.21, 0.115, 0.165, 0, 0, 0);
  addBox(trimMat, 0.204, 0.109, 0.006, 0, 0, -0.083);
  addBox(recessMat, 0.072, 0.052, 0.008, 0, 0, -0.084);
  addBox(apertureMat, 0.060, 0.042, 0.004, 0, 0, -0.085);

  // Side cooling fins.
  for (let i = -3; i <= 3; i++) {
    addBox(recessMat, 0.004, 0.005, 0.12, -0.106, i * 0.012, 0.005);
    addBox(recessMat, 0.004, 0.005, 0.12, 0.106, i * 0.012, 0.005);
  }

  // Ceiling yoke bracket reaching up toward the mount.
  addBox(trimMat, 0.232, 0.006, 0.032, 0, 0.138, 0);
  addBox(trimMat, 0.006, 0.145, 0.032, -0.114, 0.068, 0);
  addBox(trimMat, 0.006, 0.145, 0.032, 0.114, 0.068, 0);

  return apertureMat;
}

function makeQuadGeometry(u0, u1, v0, v1) {
  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute(
    'position',
    new THREE.Float32BufferAttribute([u0, v0, 0, u1, v0, 0, u1, v1, 0, u0, v1, 0], 3),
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
  const nominalPps = optics.pps ?? 20000;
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
  root.rotation.set(...(spec.rotation ?? [-12, 0, 0]).map(DEG));
  scene.add(root);
  const apertureMat = buildHousing(root);
  root.updateMatrixWorld(true);

  const viewport = new THREE.Vector4();

  // Instanced beams rendered in the volume layer.
  const beamEndArr = new Float32Array(MAX_POINTS * 4);
  const beamColArr = new Float32Array(MAX_POINTS * 4);
  const beamEndAttr = makeDynamicAttr(beamEndArr, 4);
  const beamColAttr = makeDynamicAttr(beamColArr, 4);
  const beamGeo = makeQuadGeometry(0, 1, -1, 1);
  beamGeo.setAttribute('aEnd', beamEndAttr);
  beamGeo.setAttribute('aColor', beamColAttr);

  const beamUniforms = {
    ...atmo.uniforms,
    uAperture: { value: new THREE.Vector3() },
    uBeamRadius0: { value: beamRadius0 },
    uHalfDiv: { value: halfDiv },
    uTargetSize: { value: new THREE.Vector2(1, 1) },
    uLaserTime: { value: 0 },
    uHaze: { value: 0 },
    uBeamGain: { value: 1100 },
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
      depthTest: false,
      transparent: true,
      side: THREE.DoubleSide,
      toneMapped: false,
    }),
  );
  beamMesh.layers.set(atmo.layer);
  beamMesh.frustumCulled = false;
  beamMesh.visible = false;
  beamMesh.onBeforeRender = (renderer) => {
    renderer.getCurrentViewport(viewport);
    beamUniforms.uTargetSize.value.set(viewport.z, viewport.w);
  };
  scene.add(beamMesh);

  // Instanced surface hit dots on layer 0 for bloom and halation.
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
    uDotGain: { value: 28000 },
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
  dotMesh.frustumCulled = false;
  dotMesh.renderOrder = 2;
  dotMesh.visible = false;
  dotMesh.onBeforeRender = (renderer) => {
    renderer.getCurrentViewport(viewport);
    dotUniforms.uTargetSize.value.set(viewport.z, viewport.w);
  };
  scene.add(dotMesh);

  // Instanced drawn graphic segments on room surfaces (layer 0).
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
    uLineGain: { value: 18000 },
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
  segMesh.frustumCulled = false;
  segMesh.renderOrder = 2;
  segMesh.visible = false;
  segMesh.onBeforeRender = (renderer) => {
    renderer.getCurrentViewport(viewport);
    lineUniforms.uTargetSize.value.set(viewport.z, viewport.w);
  };
  scene.add(segMesh);

  // Preallocated scratch buffers for zero-allocation updates up to 4096 points.
  const hitX = new Float32Array(MAX_POINTS);
  const hitY = new Float32Array(MAX_POINTS);
  const hitZ = new Float32Array(MAX_POINTS);
  const hitDist = new Float32Array(MAX_POINTS);
  const hitFace = new Uint8Array(MAX_POINTS);
  const hitNdot = new Float32Array(MAX_POINTS);
  const dirX = new Float32Array(MAX_POINTS);
  const dirY = new Float32Array(MAX_POINTS);
  const dirZ = new Float32Array(MAX_POINTS);
  const litFlag = new Uint8Array(MAX_POINTS);
  const ptR = new Float32Array(MAX_POINTS);
  const ptG = new Float32Array(MAX_POINTS);
  const ptB = new Float32Array(MAX_POINTS);

  const apertureLocal = new THREE.Vector3(0, 0, -0.087);
  const apertureWorld = new THREE.Vector3();

  // Preallocated default test frame: 9 sweeping green beams separated by blanked moves.
  const fanPoints = new Float32Array(17 * 5);
  const defaultFrame = { source: 'default', fixture: spec.id ?? 'laser', pps: nominalPps, points: fanPoints };

  function fillDefaultFan(t) {
    const spread = 0.72 + 0.10 * Math.sin(t * 0.45);
    const ySweep = 0.26 * Math.sin(t * 0.65);
    const tilt = 0.14 * Math.sin(t * 0.37);
    let idx = 0;
    for (let i = 0; i < 9; i++) {
      const u = i * 0.25 - 1;
      const x = u * spread;
      const y = ySweep + u * tilt;
      fanPoints[idx++] = x;
      fanPoints[idx++] = y;
      fanPoints[idx++] = 0;
      fanPoints[idx++] = 1;
      fanPoints[idx++] = 0;
      if (i < 8) {
        fanPoints[idx++] = x;
        fanPoints[idx++] = y;
        fanPoints[idx++] = 0;
        fanPoints[idx++] = 0;
        fanPoints[idx++] = 0;
      }
    }
    return defaultFrame;
  }

  let segCount = 0;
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
    const active = frame && frame.points ? frame : fillDefaultFan(t);
    const pts = active.points;
    const count = Math.min(MAX_POINTS, Math.floor(pts.length / 5));

    root.updateMatrixWorld(true);
    apertureWorld.copy(apertureLocal).applyMatrix4(root.matrixWorld);
    beamUniforms.uAperture.value.copy(apertureWorld);
    beamUniforms.uLaserTime.value = t;
    beamUniforms.uHaze.value = haze;
    dotUniforms.uHaze.value = haze;
    lineUniforms.uHaze.value = haze;

    if (count === 0) {
      beamGeo.instanceCount = 0;
      dotGeo.instanceCount = 0;
      segGeo.instanceCount = 0;
      beamMesh.visible = false;
      dotMesh.visible = false;
      segMesh.visible = false;
      apertureMat.emissive.setRGB(0, 0, 0);
      return;
    }

    const e = root.matrixWorld.elements;
    const rLen = Math.hypot(e[0], e[1], e[2]) || 1;
    const uLen = Math.hypot(e[4], e[5], e[6]) || 1;
    const fLen = Math.hypot(e[8], e[9], e[10]) || 1;
    const rx = e[0] / rLen, ry = e[1] / rLen, rz = e[2] / rLen;
    const ux = e[4] / uLen, uy = e[5] / uLen, uz = e[6] / uLen;
    const fx = -e[8] / fLen, fy = -e[9] / fLen, fz = -e[10] / fLen;

    const ox = apertureWorld.x;
    const oy = apertureWorld.y;
    const oz = apertureWorld.z;

    // Each point is lit for 1/pps of the N/pps frame period, giving duty 1/N.
    const framePps = active.pps > 0 ? active.pps : nominalPps;
    const dwell = (1 / count) * Math.min(1.5, Math.max(0.5, Math.sqrt(nominalPps / framePps)));

    let beamCount = 0;
    let sumR = 0, sumG = 0, sumB = 0;

    for (let i = 0; i < count; i++) {
      const base = i * 5;
      const rIn = pts[base + 2];
      const gIn = pts[base + 3];
      const bIn = pts[base + 4];
      const r = rIn > 0 ? rIn * wR : 0;
      const g = gIn > 0 ? gIn * wG : 0;
      const b = bIn > 0 ? bIn * wB : 0;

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
        if (th > 0 && th < tMin) { tMin = th; face = 1; }
      } else if (dx < -1e-7) {
        const th = (minX - ox) / dx;
        if (th > 0 && th < tMin) { tMin = th; face = 0; }
      }
      if (dy > 1e-7) {
        const th = (maxY - oy) / dy;
        if (th > 0 && th < tMin) { tMin = th; face = 3; }
      } else if (dy < -1e-7) {
        const th = (minY - oy) / dy;
        if (th > 0 && th < tMin) { tMin = th; face = 2; }
      }
      if (dz > 1e-7) {
        const th = (maxZ - oz) / dz;
        if (th > 0 && th < tMin) { tMin = th; face = 5; }
      } else if (dz < -1e-7) {
        const th = (minZ - oz) / dz;
        if (th > 0 && th < tMin) { tMin = th; face = 4; }
      }
      if (tMin >= 1e8) tMin = room.length;

      const hx = ox + dx * tMin;
      const hy = oy + dy * tMin;
      const hz = oz + dz * tMin;
      const ndot = Math.max(0.2, -(dx * FACE_NX[face] + dy * FACE_NY[face] + dz * FACE_NZ[face]));

      dirX[i] = dx;
      dirY[i] = dy;
      dirZ[i] = dz;
      hitX[i] = hx;
      hitY[i] = hy;
      hitZ[i] = hz;
      hitDist[i] = tMin;
      hitFace[i] = face;
      hitNdot[i] = ndot;

      const b4 = beamCount * 4;
      beamEndArr[b4] = hx;
      beamEndArr[b4 + 1] = hy;
      beamEndArr[b4 + 2] = hz;
      beamEndArr[b4 + 3] = tMin;
      beamColArr[b4] = r * dwell;
      beamColArr[b4 + 1] = g * dwell;
      beamColArr[b4 + 2] = b * dwell;
      beamColArr[b4 + 3] = 1;
      beamCount++;
    }

    let dotCount = 0;
    segCount = 0;

    for (let i = 0; i < count; i++) {
      if (!litFlag[i]) continue;

      const prevLit = i > 0 && litFlag[i - 1] === 1;
      const nextLit = i + 1 < count && litFlag[i + 1] === 1;
      let prevMoving = false;
      let nextMoving = false;
      if (prevLit) {
        const dpx = hitX[i] - hitX[i - 1];
        const dpy = hitY[i] - hitY[i - 1];
        const dpz = hitZ[i] - hitZ[i - 1];
        prevMoving = dpx * dpx + dpy * dpy + dpz * dpz > 1e-6;
      }
      if (nextLit) {
        const dnx = hitX[i + 1] - hitX[i];
        const dny = hitY[i + 1] - hitY[i];
        const dnz = hitZ[i + 1] - hitZ[i];
        nextMoving = dnx * dnx + dny * dny + dnz * dnz > 1e-6;
      }

      const face = hitFace[i];
      const nx = FACE_NX[face];
      const ny = FACE_NY[face];
      const nz = FACE_NZ[face];
      const surf = FACE_ALBEDO[face] * (0.35 + 0.65 * hitNdot[i]);
      const dotWeight = prevMoving || nextMoving ? 0.16 : 1.0;
      const dotScale = dwell * surf * dotWeight;

      const d4 = dotCount * 4;
      dotPosArr[d4] = hitX[i] + nx * 0.004;
      dotPosArr[d4 + 1] = hitY[i] + ny * 0.004;
      dotPosArr[d4 + 2] = hitZ[i] + nz * 0.004;
      dotPosArr[d4 + 3] = beamRadius0 + hitDist[i] * halfDiv;

      dotNrmArr[d4] = nx;
      dotNrmArr[d4 + 1] = ny;
      dotNrmArr[d4 + 2] = nz;
      dotNrmArr[d4 + 3] = FACE_SCATTER[face];

      dotColArr[d4] = ptR[i] * dotScale;
      dotColArr[d4 + 1] = ptG[i] * dotScale;
      dotColArr[d4 + 2] = ptB[i] * dotScale;
      dotColArr[d4 + 3] = hitDist[i];
      dotCount++;

      if (!prevMoving) continue;

      const p = i - 1;
      const faceA = hitFace[p];
      const faceB = face;
      const dx = hitX[i] - hitX[p];
      const dy = hitY[i] - hitY[p];
      const dz = hitZ[i] - hitZ[p];
      const segLen = Math.hypot(dx, dy, dz);
      if (segLen < 0.001) continue;

      // Energy per unit path length is inverse to scan distance per step.
      const velScale = Math.min(8.0, 0.08 / Math.max(segLen, 0.01));
      const surfA = FACE_ALBEDO[faceA] * (0.35 + 0.65 * hitNdot[p]);
      const surfB = surf;
      const sA = dwell * velScale * surfA;
      const sB = dwell * velScale * surfB;

      const prevPrevMoving = p > 0 && litFlag[p - 1] === 1;
      const capStart = prevPrevMoving ? 0.5 : 1.0;
      const capEnd = nextMoving ? 0.5 : 1.0;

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
      } else {
        const axisA = faceA >> 1;
        const axisB = faceB >> 1;
        if (axisA !== axisB) {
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
          if (Math.abs(denom) > 1e-6) {
            const u = f0 / denom;
            if (u > 0.001 && u < 0.999) {
              let mx = dirX[p] + u * (dirX[i] - dirX[p]);
              let my = dirY[p] + u * (dirY[i] - dirY[p]);
              let mz = dirZ[p] + u * (dirZ[i] - dirZ[p]);
              const mLen = Math.hypot(mx, my, mz) || 1;
              mx /= mLen; my /= mLen; mz /= mLen;
              const mA = axisA === 0 ? mx : axisA === 1 ? my : mz;
              if (Math.abs(mA) > 1e-6) {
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
            }
          }
        }
      }
    }

    const avgScale = (1 / count) * 14;
    apertureMat.emissive.setRGB(sumR * avgScale, sumG * avgScale, sumB * avgScale);

    beamGeo.instanceCount = beamCount;
    beamMesh.visible = beamCount > 0 && (haze > 0.0001 || atmo.uniforms.nozzleOutput.value > 0.001);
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
    beamGeo.dispose();
    beamMesh.material.dispose();
    dotGeo.dispose();
    dotMesh.material.dispose();
    segGeo.dispose();
    segMesh.material.dispose();
    scene.remove(beamMesh, dotMesh, segMesh, root);
  }

  return { root, update, dispose };
}
