
// Volumetric projectors, stratified drifting haze, ambient air in-scatter,
// gobo/prism optics and hazer nozzle plume. WebGL2 / three r187.
import * as THREE from 'three'

const volumeLayer = 1
const atmosphereByScene = new WeakMap()

// Deterministic periodic 3D noise texture shared by all atmosphere passes.
// Channels: R = large clouds, G = fine wisps, B = strata warp, A = secondary cloud.
let sharedHazeNoise = null
function hash3(ix, iy, iz, seed) {
  let h =
    Math.imul(ix, 374761393) ^
    Math.imul(iy, 668265263) ^
    Math.imul(iz, 2147483647) ^
    Math.imul(seed, 1274126177)
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}

function periodicNoise3(x, y, z, px, py, pz, seed) {
  const fx = x * px
  const fy = y * py
  const fz = z * pz
  const ix = Math.floor(fx)
  const iy = Math.floor(fy)
  const iz = Math.floor(fz)
  const tx = fx - ix
  const ty = fy - iy
  const tz = fz - iz
  const ux = tx * tx * tx * (tx * (tx * 6 - 15) + 10)
  const uy = ty * ty * ty * (ty * (ty * 6 - 15) + 10)
  const uz = tz * tz * tz * (tz * (tz * 6 - 15) + 10)
  const x0 = ((ix % px) + px) % px
  const x1 = (x0 + 1) % px
  const y0 = ((iy % py) + py) % py
  const y1 = (y0 + 1) % py
  const z0 = ((iz % pz) + pz) % pz
  const z1 = (z0 + 1) % pz
  const c000 = hash3(x0, y0, z0, seed)
  const c100 = hash3(x1, y0, z0, seed)
  const c010 = hash3(x0, y1, z0, seed)
  const c110 = hash3(x1, y1, z0, seed)
  const c001 = hash3(x0, y0, z1, seed)
  const c101 = hash3(x1, y0, z1, seed)
  const c011 = hash3(x0, y1, z1, seed)
  const c111 = hash3(x1, y1, z1, seed)
  const nx00 = c000 + (c100 - c000) * ux
  const nx10 = c010 + (c110 - c010) * ux
  const nx01 = c001 + (c101 - c001) * ux
  const nx11 = c011 + (c111 - c011) * ux
  const nxy0 = nx00 + (nx10 - nx00) * uy
  const nxy1 = nx01 + (nx11 - nx01) * uy
  return nxy0 + (nxy1 - nxy0) * uz
}

function getHazeNoise3D() {
  if (sharedHazeNoise) return sharedHazeNoise
  const size = 32
  const data = new Uint8Array(size * size * size * 4)
  let ptr = 0
  for (let z = 0; z < size; z++) {
    const fz = z / size
    for (let y = 0; y < size; y++) {
      const fy = y / size
      for (let x = 0; x < size; x++) {
        const fx = x / size
        const cloud =
          periodicNoise3(fx, fy, fz, 4, 4, 4, 11) * 0.68 +
          periodicNoise3(fx, fy, fz, 8, 8, 8, 29) * 0.32
        const wisp =
          periodicNoise3(fx, fy, fz, 8, 8, 8, 47) * 0.58 +
          periodicNoise3(fx, fy, fz, 16, 16, 16, 83) * 0.42
        const strata =
          periodicNoise3(fx, fy, fz, 4, 8, 4, 109) * 0.72 +
          periodicNoise3(fx, fy, fz, 8, 16, 8, 137) * 0.28
        const alt =
          periodicNoise3(fx, fy, fz, 4, 4, 4, 193) * 0.65 +
          periodicNoise3(fx, fy, fz, 8, 8, 8, 241) * 0.35
        data[ptr++] = Math.min(255, Math.max(0, Math.round(cloud * 255)))
        data[ptr++] = Math.min(255, Math.max(0, Math.round(wisp * 255)))
        data[ptr++] = Math.min(255, Math.max(0, Math.round(strata * 255)))
        data[ptr++] = Math.min(255, Math.max(0, Math.round(alt * 255)))
      }
    }
  }
  const tex = new THREE.Data3DTexture(data, size, size, size)
  tex.format = THREE.RGBAFormat
  tex.type = THREE.UnsignedByteType
  tex.minFilter = THREE.LinearFilter
  tex.magFilter = THREE.LinearFilter
  tex.wrapS = THREE.RepeatWrapping
  tex.wrapT = THREE.RepeatWrapping
  tex.wrapR = THREE.RepeatWrapping
  tex.generateMipmaps = false
  tex.unpackAlignment = 1
  tex.needsUpdate = true
  sharedHazeNoise = tex
  return tex
}

let dummyShadowTexture = null
function getDummyShadowTexture() {
  if (!dummyShadowTexture) {
    dummyShadowTexture = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1, THREE.RGBAFormat)
    dummyShadowTexture.minFilter = THREE.NearestFilter
    dummyShadowTexture.magFilter = THREE.NearestFilter
    dummyShadowTexture.needsUpdate = true
  }
  return dummyShadowTexture
}

let dummyAirTexture = null
function getDummyAirTexture() {
  if (!dummyAirTexture) {
    dummyAirTexture = new THREE.Data3DTexture(new Uint16Array([0x3c00]), 1, 1, 1)
    dummyAirTexture.format = THREE.RedFormat
    dummyAirTexture.type = THREE.HalfFloatType
    dummyAirTexture.minFilter = THREE.LinearFilter
    dummyAirTexture.magFilter = THREE.LinearFilter
    dummyAirTexture.wrapS = THREE.ClampToEdgeWrapping
    dummyAirTexture.wrapT = THREE.ClampToEdgeWrapping
    dummyAirTexture.wrapR = THREE.ClampToEdgeWrapping
    dummyAirTexture.generateMipmaps = false
    dummyAirTexture.unpackAlignment = 1
    dummyAirTexture.needsUpdate = true
  }
  return dummyAirTexture
}

function copyVec3(target, src) {
  if (!src) return false
  if (Array.isArray(src) || ArrayBuffer.isView(src)) {
    target.set(src[0] ?? 0, src[1] ?? 0, src[2] ?? 0)
    return true
  }
  if (typeof src.x === 'number') {
    target.set(src.x, src.y ?? 0, src.z ?? 0)
    return true
  }
  return false
}

const commonVolumeChunk = `
  uniform sampler2D opaqueDepth;
  uniform vec2 nearFar;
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

  float sceneDepth(vec2 uv) {
    float d = texture(opaqueDepth, uv).r;
    return nearFar.x * nearFar.y / (nearFar.y - d * (nearFar.y - nearFar.x));
  }

  float ign(vec2 pixel) {
    return fract(52.9829189 * fract(dot(pixel, vec2(0.06711056, 0.00583715))));
  }

  void clipPlane(float origin, float direction, inout float enter, inout float leave) {
    if (abs(direction) < 0.00001) {
      if (origin < 0.0) leave = -1.0;
    } else {
      float time = -origin / direction;
      if (direction > 0.0) enter = max(enter, time);
      else leave = min(leave, time);
    }
  }

  void sampleHazeField(vec3 worldPos, out float roomField, out float jetBoost) {
    float roomH = max(0.1, roomMax.y - roomMin.y);
    float hNorm = clamp((worldPos.y - roomMin.y) / roomH, 0.0, 1.0);

    // Stratified height profile: slightly thinner near the cold floor, fuller in
    // the beam zone, easing slightly against the ceiling.
    float stratBase = mix(0.72, 1.18, smoothstep(0.0, 0.48, hNorm))
                    * mix(1.0, 0.86, smoothstep(0.84, 1.0, hNorm));

    vec3 drift = hazeDrift + uTime * vec3(0.026, 0.012, 0.038);
    vec3 uvw1 = (worldPos - drift) * vec3(0.18, 0.34, 0.18);
    vec4 n1 = texture(hazeNoise3D, uvw1);

    vec3 warp = (n1.rgb - 0.5) * 0.15;
    vec3 uvw2 = (worldPos - drift * 1.45) * vec3(0.42, 0.62, 0.42) + warp + vec3(0.0, -uTime * 0.016, 0.0);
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
        float axial = smoothstep(-0.10, 0.24, along) * (1.0 - smoothstep(1.1, 3.6, along));
        jetBoost = exp(-1.85 * r2) * axial * nozzleOutput * (0.60 + 0.80 * n2.g) * 0.85;
      }
    }
  }

  float sampleLocalMedium(vec3 worldPos, float effDensity, float jetScale) {
    if (hasAirField > 0.5) {
      vec3 airUvw = clamp((worldPos - airMin) / max(airMax - airMin, vec3(0.001)), vec3(0.0), vec3(1.0));
      float simD = max(0.0, texture(airField, airUvw).r);

      // Sub-grid fine wisp detail below the coarse fluid cell size.
      vec3 drift = hazeDrift * 0.45 + uTime * vec3(0.016, 0.008, 0.022);
      vec3 uvw1 = (worldPos - drift) * vec3(0.32, 0.54, 0.32);
      vec4 n1 = texture(hazeNoise3D, uvw1);
      vec3 warp = (n1.rgb - 0.5) * 0.14;
      vec3 uvw2 = (worldPos - drift * 1.35) * vec3(0.68, 0.96, 0.68) + warp + vec3(0.0, -uTime * 0.020, 0.0);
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
          float axial = smoothstep(-0.08, 0.16, along) * (1.0 - smoothstep(0.45, 1.35, along));
          localD += exp(-2.0 * r2) * axial * nozzleOutput * (0.65 + 0.70 * fineNoise) * 0.35 * jetScale;
        }
      }
      return localD;
    }

    float roomField;
    float jetBoost;
    sampleHazeField(worldPos, roomField, jetBoost);
    return effDensity * roomField + jetBoost * jetScale;
  }
`

const ambientVertex = `
  out vec4 vClip;
  out vec3 worldPoint;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    worldPoint = wp.xyz;
    vClip = projectionMatrix * viewMatrix * wp;
    gl_Position = vClip;
  }
`

const ambientFragment = `
  ${commonVolumeChunk}
  in vec4 vClip;
  in vec3 worldPoint;
  uniform vec3 airLight;
  uniform vec3 roomScatter;
  uniform float roomDensity;
  out vec4 fragColor;

  void main() {
    vec3 delta = worldPoint - cameraPosition;
    float distanceToBack = length(delta);
    vec3 worldRay = delta / max(distanceToBack, 0.0001);
    vec2 screenUV = clamp(vClip.xy / max(vClip.w, 0.0001) * 0.5 + 0.5, 0.0005, 0.9995);
    float sceneDist = sceneDepth(screenUV) * distanceToBack / max(vClip.w, 0.0001);
    float enter = 0.0;
    float leave = min(distanceToBack, sceneDist);
    for (int axis = 0; axis < 3; axis++) {
      clipPlane(cameraPosition[axis] - roomMin[axis], worldRay[axis], enter, leave);
      clipPlane(roomMax[axis] - cameraPosition[axis], -worldRay[axis], enter, leave);
    }
    if (leave <= enter) discard;

    float effDensity = roomDensity * (0.45 + 0.75 * roomDensity);
    const int AMBIENT_STEPS = 12;
    float stride = (leave - enter) / float(AMBIENT_STEPS);
    float jitter = ign(gl_FragCoord.xy);
    float opticalDepth = enter * effDensity * 0.085;
    vec3 acc = vec3(0.0);

    for (int i = 0; i < AMBIENT_STEPS; i++) {
      float t = enter + (float(i) + jitter) * stride;
      vec3 wp = cameraPosition + t * worldRay;
      float localD = sampleLocalMedium(wp, effDensity, 0.55);

      // LED Matrix ceiling lines have black tape above: tint only the air below them.
      float belowLines = 1.0 - smoothstep(roomMax.y - 0.26, roomMax.y - 0.10, wp.y);
      float ledFalloff = mix(0.36, 1.0, smoothstep(roomMin.y, roomMax.y - 0.28, wp.y));
      vec3 localLight = roomScatter * 0.068 + airLight * (belowLines * ledFalloff * 0.19);

      float trans = exp(-opticalDepth);
      acc += localLight * localD * trans * stride;
      opticalDepth += localD * 0.095 * stride;
    }

    fragColor = vec4(acc, 1.0);
  }
`

const ambientMeshState = new WeakMap()

export function createAtmosphere(scene, room) {
  let atmosphere = atmosphereByScene.get(scene)
  if (!atmosphere) {
    const uniforms = {
      opaqueDepth: { value: null },
      nearFar: { value: new THREE.Vector2(0.03, 40) },
      roomMin: { value: new THREE.Vector3(-2.5, 0, -6) },
      roomMax: { value: new THREE.Vector3(2.5, 2.6, 6) },
      hazeNoise3D: { value: getHazeNoise3D() },
      airField: { value: getDummyAirTexture() },
      hasAirField: { value: 0 },
      airMin: { value: new THREE.Vector3(-2.5, 0, -6) },
      airMax: { value: new THREE.Vector3(2.5, 2.6, 6) },
      uTime: { value: 0 },
      hazeDrift: { value: new THREE.Vector3() },
      nozzlePos: { value: new THREE.Vector3() },
      nozzleDir: { value: new THREE.Vector3(0, 0, 1) },
      nozzleOutput: { value: 0 },
      airLight: { value: new THREE.Color(0, 0, 0) },
      roomScatter: { value: new THREE.Color(0, 0, 0) },
      roomDensity: { value: 0 },
    }
    const projectors = []
    const ambientMesh = new THREE.Mesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.ShaderMaterial({
        glslVersion: THREE.GLSL3,
        uniforms,
        vertexShader: ambientVertex,
        fragmentShader: ambientFragment,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        depthTest: false,
        transparent: true,
        side: THREE.BackSide,
        toneMapped: false,
      }),
    )
    ambientMesh.layers.set(volumeLayer)
    ambientMesh.frustumCulled = false
    ambientMesh.visible = false
    scene.add(ambientMesh)

    const scatterAcc = new THREE.Color()

    atmosphere = {
      layer: volumeLayer,
      uniforms,
      setDepth(texture, camera) {
        uniforms.opaqueDepth.value = texture
        uniforms.nearFar.value.set(camera.near, camera.far)

        // Sync rendered shadow maps and compute room-wide ambient haze scatter.
        scatterAcc.setRGB(0, 0, 0)
        let maxDensity = 0
        for (let i = 0; i < projectors.length; i++) {
          const entry = projectors[i]
          if (entry.density > maxDensity) maxDensity = entry.density
          if (entry.castsShadow) {
            const sm = entry.light.shadow.map
            if (sm && sm.texture) {
              const smTex = sm.texture
              entry.uniforms.shadowMap.value = smTex
              entry.uniforms.shadowMatrix.value.copy(entry.light.shadow.matrix)
              entry.uniforms.hasShadowMap.value = 1
              entry.uniforms.shadowIsDepthTex.value =
                smTex.isDepthTexture ||
                smTex.format === THREE.DepthFormat ||
                smTex.format === THREE.DepthStencilFormat ||
                smTex.format === THREE.RedFormat
                  ? 1
                  : 0
              entry.uniforms.shadowTexel.value.set(1 / Math.max(1, sm.width), 1 / Math.max(1, sm.height))
            } else {
              entry.uniforms.hasShadowMap.value = 0
            }
          }
          if (entry.intensity <= 0.001) continue
          const halfAngle = entry.light.angle
          const solidAngle = 2 * Math.PI * (1 - Math.cos(halfAngle))
          const flux = entry.intensity * solidAngle
          const slope = Math.tan(halfAngle)
          // Wide washes (UV, strobe, flood) fill the room air; narrow shafts stay dark between beams.
          const washWeight = THREE.MathUtils.smoothstep(slope, 0.18, 0.75)
          const c = entry.emissionColor
          const sumRGB = c.r + c.g + c.b + 0.001
          const violetness = THREE.MathUtils.clamp((c.b - c.g) / sumRGB, 0, 1)
          const rayleighBoost = 1 + 4.4 * violetness * washWeight
          const gain = flux * (0.032 + 0.968 * washWeight) * rayleighBoost * 0.00055
          scatterAcc.r += c.r * gain
          scatterAcc.g += c.g * gain
          scatterAcc.b += c.b * gain
        }
        // Softly compress peak scatter so strobe flashes illuminate without turning opaque white.
        const peak = Math.max(scatterAcc.r, scatterAcc.g, scatterAcc.b)
        if (peak > 0) {
          const comp = 1 / (1 + 0.35 * peak)
          scatterAcc.multiplyScalar(comp)
        }
        uniforms.roomScatter.value.copy(scatterAcc)
        uniforms.roomDensity.value = maxDensity

        const hasAir =
          uniforms.airLight.value.r + uniforms.airLight.value.g + uniforms.airLight.value.b > 0.0001
        const hasScatter = scatterAcc.r + scatterAcc.g + scatterAcc.b > 0.0001
        ambientMesh.visible = (maxDensity > 0.0001 || uniforms.nozzleOutput.value > 0.001) && (hasAir || hasScatter)
      },
      setAirLight(rgb) {
        if (!rgb) {
          uniforms.airLight.value.setRGB(0, 0, 0)
        } else if (Array.isArray(rgb) || ArrayBuffer.isView(rgb)) {
          uniforms.airLight.value.setRGB(rgb[0] ?? 0, rgb[1] ?? 0, rgb[2] ?? 0)
        } else if (typeof rgb === 'number') {
          uniforms.airLight.value.setRGB(rgb, rgb, rgb)
        } else {
          uniforms.airLight.value.setRGB(rgb.r ?? rgb.x ?? 0, rgb.g ?? rgb.y ?? 0, rgb.b ?? rgb.z ?? 0)
        }
      },
      setAirField(texture, min, max) {
        uniforms.airField.value = texture ?? getDummyAirTexture()
        uniforms.hasAirField.value = texture ? 1 : 0
        const internal = ambientMeshState.get(atmosphere)
        const setMin = copyVec3(uniforms.airMin.value, min)
        const setMax = copyVec3(uniforms.airMax.value, max)
        if (setMin || setMax) {
          if (internal) internal.hasCustomAirBounds = true
        } else if (!internal || !internal.hasCustomAirBounds) {
          uniforms.airMin.value.copy(uniforms.roomMin.value)
          uniforms.airMax.value.copy(uniforms.roomMax.value)
        }
      },
    }
    ambientMeshState.set(atmosphere, { ambientMesh, projectors, hasCustomAirBounds: false })
    atmosphereByScene.set(scene, atmosphere)
  }
  if (room) {
    atmosphere.uniforms.roomMin.value.set(-room.width / 2, 0, -room.length / 2)
    atmosphere.uniforms.roomMax.value.set(room.width / 2, room.height, room.length / 2)
    const internal = ambientMeshState.get(atmosphere)
    if (internal) {
      if (!internal.hasCustomAirBounds) {
        atmosphere.uniforms.airMin.value.copy(atmosphere.uniforms.roomMin.value)
        atmosphere.uniforms.airMax.value.copy(atmosphere.uniforms.roomMax.value)
      }
      internal.ambientMesh.position.set(0, room.height / 2, 0)
      internal.ambientMesh.scale.set(room.width, room.height, room.length)
      internal.ambientMesh.updateMatrixWorld(true)
    }
  }
  return atmosphere
}

const volumeVertex = `
  out vec4 vClip;
  out vec3 localPoint;
  out vec3 localEye;
  out vec3 worldPoint;
  void main() {
    localPoint = position;
    localEye = transpose(mat3(modelMatrix)) * (cameraPosition - modelMatrix[3].xyz);
    vec4 wp = modelMatrix * vec4(position, 1.0);
    worldPoint = wp.xyz;
    vClip = projectionMatrix * viewMatrix * wp;
    gl_Position = vClip;
  }
`

const volumeFragment = `
  ${commonVolumeChunk}
  #ifdef SHADOW_MAP
  #include <packing>
  uniform sampler2D shadowMap;
  uniform mat4 shadowMatrix;
  uniform float hasShadowMap;
  uniform float shadowIsDepthTex;
  uniform vec2 shadowTexel;

  float readShadowDepth(vec2 uv) {
    vec4 s = texture(shadowMap, uv);
    return shadowIsDepthTex > 0.5 ? s.r : unpackRGBAToDepth(s);
  }

  float sampleShadow(vec3 worldPos, float jitter) {
    if (hasShadowMap < 0.5) return 1.0;
    vec4 sc = shadowMatrix * vec4(worldPos, 1.0);
    if (sc.w <= 0.0001) return 1.0;
    vec3 proj = sc.xyz / sc.w;
    if (proj.z <= 0.0 || proj.z >= 1.0 || proj.x <= 0.0 || proj.x >= 1.0 || proj.y <= 0.0 || proj.y >= 1.0) {
      return 1.0;
    }
    float bias = 0.0009;
    float angle = jitter * 6.2831853;
    vec2 ofs = vec2(cos(angle), sin(angle)) * shadowTexel * 0.75;
    float s0 = step(proj.z - bias, readShadowDepth(proj.xy + ofs));
    float s1 = step(proj.z - bias, readShadowDepth(proj.xy - ofs));
    return 0.5 * (s0 + s1);
  }
  #endif

  in vec4 vClip;
  in vec3 localPoint;
  in vec3 localEye;
  in vec3 worldPoint;
  uniform float slope;
  uniform float radius;
  uniform float reach;
  uniform float penumbra;
  uniform float density;
  uniform float strength;
  uniform vec3 tint;
  uniform vec3 beamWorldDir;
  #ifdef COOKIE
  uniform sampler2D projectorMap;
  #endif
  out vec4 fragColor;

  float hg4pi(float cosTheta, float g) {
    float g2 = g * g;
    return (1.0 - g2) / pow(max(0.08, 1.0 + g2 - 2.0 * g * cosTheta), 1.5);
  }

  vec3 sampleCookie(vec2 radial) {
    vec3 c = tint;
    #ifdef COOKIE
    vec3 tex = texture(projectorMap, vec2(-radial.x, radial.y) * 0.5 + 0.5).rgb;
    // Sharpen dark areas of the cookie so gobo light curtains stay distinct in haze.
    float lum = max(tex.r, max(tex.g, tex.b));
    float crisp = smoothstep(0.025, 0.20, lum);
    c *= tex * mix(0.25, 1.18, crisp);
    #endif
    return c;
  }

  float beamProfile(float r2) {
    float inner = max(0.0, (1.0 - penumbra) * (1.0 - penumbra));
    float edge = 1.0 - smoothstep(inner * 0.85, 1.0, r2);
    // Velvety Gaussian falloff for soft wash cones (mover wash, UV, strobe).
    float softBlend = smoothstep(0.35, 0.65, penumbra);
    float washShape = exp(-1.65 * r2) * (1.0 - r2);
    edge = mix(edge, edge * washShape * 1.45, softBlend);
    // Hot collimated core for ultra-narrow pin shafts (Beam Ball).
    float narrow = 1.0 - smoothstep(0.03, 0.13, slope);
    edge *= mix(1.0, 0.72 + 0.92 * exp(-3.4 * r2), narrow);
    return edge;
  }

  void main() {
    vec3 delta = localPoint - localEye;
    float distanceToBack = length(delta);
    vec3 ray = delta / max(distanceToBack, 0.0001);
    vec3 worldRay = (worldPoint - cameraPosition) / max(distanceToBack, 0.0001);
    float enter = 0.0;
    vec2 screenUV = clamp(vClip.xy / max(vClip.w, 0.0001) * 0.5 + 0.5, 0.0005, 0.9995);
    float sceneDist = sceneDepth(screenUV) * distanceToBack / max(vClip.w, 0.0001);
    float leave = min(distanceToBack, sceneDist);

    // Medium fills the garage volume even when cutaway walls are hidden.
    for (int axis = 0; axis < 3; axis++) {
      clipPlane(cameraPosition[axis] - roomMin[axis], worldRay[axis], enter, leave);
      clipPlane(roomMax[axis] - cameraPosition[axis], -worldRay[axis], enter, leave);
    }
    float intercept = radius + slope * localEye.z;
    clipPlane(localEye.z, ray.z, enter, leave);
    clipPlane(reach - localEye.z, -ray.z, enter, leave);
    clipPlane(intercept - localEye.x, slope * ray.z - ray.x, enter, leave);
    clipPlane(intercept + localEye.x, slope * ray.z + ray.x, enter, leave);
    clipPlane(intercept - localEye.y, slope * ray.z - ray.y, enter, leave);
    clipPlane(intercept + localEye.y, slope * ray.z + ray.y, enter, leave);
    if (leave <= enter) discard;

    float jitter = ign(gl_FragCoord.xy);
    float effDensity = density * (0.45 + 0.75 * density);
    float virtualOffset = max(0.18, radius / max(slope, 0.03));
    float narrowBoost = 1.0 + 1.85 * (1.0 - smoothstep(0.03, 0.14, slope));
    float wideScale = 1.0 / (1.0 + 0.55 * max(0.0, slope - 0.35));

    // Short-wavelength violet/blue light scatters more efficiently in fine haze droplets.
    float tintSum = tint.r + tint.g + tint.b + 0.001;
    float violetness = clamp((tint.b - tint.g) / tintSum, 0.0, 1.0);
    vec3 wavelengthScatter = vec3(0.95, 1.00, 1.18) * (1.0 + 1.35 * violetness * smoothstep(0.3, 0.8, slope));

    vec3 radiance = vec3(0.0);

    if (effDensity > 0.00004 || nozzleOutput > 0.001) {
      float stride = (leave - enter) / float(STEPS);
      float camOpticalDepth = enter * effDensity * 0.095;

      for (int i = 0; i < STEPS; i++) {
        float t = enter + (float(i) + jitter) * stride;
        vec3 p = localEye + t * ray;
        float beamR = radius + slope * p.z;
        vec2 radial = p.xy / max(beamR, 0.0001);
        float r2 = dot(radial, radial);
        if (r2 >= 1.0) {
          camOpticalDepth += effDensity * 0.095 * stride;
          continue;
        }

        vec3 wp = cameraPosition + t * worldRay;
        float localMedium = sampleLocalMedium(wp, effDensity, 1.0);
        if (localMedium <= 0.0001) continue;

        float vis = 1.0;
        #ifdef SHADOW_MAP
        vis = sampleShadow(wp, fract(jitter + float(i) * 0.6180339));
        #endif

        float profile = beamProfile(r2);
        vec3 transmission = sampleCookie(radial);

        float dist = virtualOffset + p.z;
        float attenuation = 1.0 / (0.12 + dist * dist);

        // Dual-lobe Henyey-Greenstein phase function for mineral-oil haze.
        vec3 lightDir = normalize(p + vec3(0.0, 0.0, 0.001));
        float cosTheta = dot(lightDir, -ray);
        float phase = 0.38 * hg4pi(cosTheta, 0.58) + 0.62 * hg4pi(cosTheta, -0.10);

        // Beer-Lambert extinction along both light path and camera ray.
        float lightOpticalDepth = p.z * effDensity * 0.095;
        float extinction = exp(-(camOpticalDepth + lightOpticalDepth));

        // Soft diffuse bounce back into the haze right beneath a white ceiling hit.
        float ceilBounce = 0.0;
        if (beamWorldDir.y > 0.04 && p.z > 0.25) {
          float nearCeil = smoothstep(roomMax.y - 0.55, roomMax.y - 0.02, wp.y);
          ceilBounce = nearCeil * beamWorldDir.y * 0.32;
        }

        radiance += transmission * (profile * attenuation * extinction * localMedium * vis * (phase + ceilBounce)) * stride;
        camOpticalDepth += localMedium * 0.105 * stride;
      }

      radiance *= strength * narrowBoost * wideScale * wavelengthScatter;
    }

    // Soft diffuse halation where an upward beam strikes the white styrofoam ceiling.
    bool hitOpaque = (sceneDist < distanceToBack - 0.005) && (abs(leave - sceneDist) < 0.015);
    if (hitOpaque && beamWorldDir.y > 0.04) {
      vec3 hitWorld = cameraPosition + leave * worldRay;
      float onCeiling = smoothstep(roomMax.y - 0.032, roomMax.y - 0.004, hitWorld.y);
      if (onCeiling > 0.001) {
        vec3 pHit = localEye + leave * ray;
        if (pHit.z > 0.25) {
          float beamR = radius + slope * pHit.z;
          vec2 radial = pHit.xy / max(beamR, 0.0001);
          float r2 = dot(radial, radial);
          if (r2 < 1.0) {
            float vis = 1.0;
            #ifdef SHADOW_MAP
            vec3 probeWorld = cameraPosition + max(enter, leave - 0.06) * worldRay;
            vis = sampleShadow(probeWorld, jitter);
            #endif
            float dist = virtualOffset + pHit.z;
            float atten = 1.0 / (0.12 + dist * dist);
            float halo = (1.0 - smoothstep(0.0, 1.0, r2)) * exp(-1.15 * r2);
            vec3 cookie = sampleCookie(radial);
            float camTrans = exp(-effDensity * 0.095 * (leave + pHit.z));
            radiance += cookie * (strength * atten * halo * beamWorldDir.y * onCeiling * vis * camTrans * 0.19);
          }
        }
      }
    }

    fragColor = vec4(radiance, 1.0);
  }
`

function frustumGeometry(radius, slope, reach) {
  const vertices = []
  const indices = []
  for (const z of [0, reach]) {
    const r = radius + z * slope
    vertices.push(-r, -r, z, r, -r, z, r, r, z, -r, r, z)
  }
  indices.push(0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7)
  for (let i = 0; i < 4; i++) {
    const next = (i + 1) % 4
    indices.push(i, next, next + 4, i, next + 4, i + 4)
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3))
  geometry.setIndex(indices)
  return geometry
}

const sourceImages = new Map()
function imageFor(path) {
  if (!path) return null
  if (!sourceImages.has(path)) {
    const image = new Image()
    // A plain string join: Vite turns a template URL into a one-level glob, which misses gobos/<maker>/.
    image.src = new URL('./gobos/' + path, import.meta.url).href
    sourceImages.set(path, image)
  }
  const image = sourceImages.get(path)
  return image.complete && image.naturalWidth ? image : null
}

function canvas(size) {
  const element = document.createElement('canvas')
  element.width = element.height = size
  return element
}

const cssColor = new THREE.Color()
function css(rgb) {
  return cssColor.fromArray(rgb).getStyle(THREE.SRGBColorSpace)
}

// Two gobo wheels occupy successive planes in the optical train.
// Produces a focus-blurred 512px cookie for surfaces and a crisp 256px cookie
// (texture.userData.volumeMap) so gobo patterns and prism facets stay sharp in haze.
export function createGoboWheel(fixedSlots, rotatingSlots) {
  const size = 512
  const volSize = 256
  const mask = canvas(size)
  const projector = canvas(size)
  const sharp = canvas(volSize)
  const mc = mask.getContext('2d')
  const out = projector.getContext('2d')
  const sc = sharp.getContext('2d')

  const texture = new THREE.CanvasTexture(projector)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.generateMipmaps = true
  texture.minFilter = THREE.LinearMipmapLinearFilter
  texture.magFilter = THREE.LinearFilter
  texture.anisotropy = 4

  const volumeTexture = new THREE.CanvasTexture(sharp)
  volumeTexture.colorSpace = THREE.SRGBColorSpace
  volumeTexture.generateMipmaps = true
  volumeTexture.minFilter = THREE.LinearMipmapLinearFilter
  volumeTexture.magFilter = THREE.LinearFilter
  texture.userData.volumeMap = volumeTexture

  let previous = ''

  function drawLayout(ctx, targetSize, prism, facet, blurPx) {
    ctx.save()
    ctx.filter = 'none'
    ctx.fillStyle = '#000'
    ctx.fillRect(0, 0, targetSize, targetSize)
    if (blurPx >= 0.35) ctx.filter = 'blur(' + blurPx.toFixed(1) + 'px)'
    if (prism) {
      ctx.globalCompositeOperation = 'lighter'
      ctx.globalAlpha = 0.78
      const facetOffset = 0.242 * targetSize
      const drawSize = 0.45 * targetSize
      const half = drawSize * 0.5
      for (let i = 0; i < 3; i++) {
        const rotation = facet + (i * Math.PI * 2) / 3
        const x = targetSize * 0.5 + facetOffset * Math.cos(rotation)
        const y = targetSize * 0.5 + facetOffset * Math.sin(rotation)
        ctx.drawImage(mask, x - half, y - half, drawSize, drawSize)
      }
    } else {
      ctx.drawImage(mask, 0, 0, targetSize, targetSize)
    }
    ctx.restore()
  }

  return {
    texture,
    update(state, distance) {
      const still = imageFor(state.staticGobo)
      const wheel = imageFor(state.gobo)
      const focalDistance = 0.7 + 12 * state.focus * state.focus
      const blur = Math.min(11, 4.4 * Math.abs(Math.log(Math.max(0.4, distance) / focalDistance)))
      const angle = Math.round(state.goboAngle * 180) / 180
      const stillAngle = Math.round(state.staticGoboAngle * 180) / 180
      const wheelShake = Math.round((state.goboShakeAngle ?? 0) * 180) / 180
      const facet = Math.round(state.prismAngle * 120) / 120
      const key = [
        still?.src,
        wheel?.src,
        angle,
        stillAngle,
        wheelShake,
        state.prism,
        facet,
        Math.round(blur * 4),
        state.spot.rgb.join(),
        state.spot.rgb2?.join(),
      ].join('|')
      if (key === previous) return
      previous = key

      mc.clearRect(0, 0, size, size)
      mc.save()
      mc.beginPath()
      mc.arc(size / 2, size / 2, size * 0.488, 0, 2 * Math.PI)
      mc.clip()
      mc.fillStyle = css(state.spot.rgb)
      mc.fillRect(0, 0, size, size)
      if (state.spot.rgb2) {
        mc.fillStyle = css(state.spot.rgb2)
        mc.fillRect(size / 2, 0, size / 2, size)
      }
      for (const [image, rotation, shake, slots] of [
        [still, stillAngle, stillAngle, fixedSlots],
        [wheel, angle, wheelShake, rotatingSlots],
      ]) {
        if (!image) continue
        mc.save()
        const pitchRadius = size / (2 * Math.sin(Math.PI / slots))
        mc.translate(size / 2 + pitchRadius * Math.sin(shake), size / 2 + pitchRadius * (1 - Math.cos(shake)))
        mc.rotate(rotation)
        mc.globalCompositeOperation = 'multiply'
        if (shake) {
          mc.fillStyle = '#000'
          mc.beginPath()
          mc.rect(-2 * size, -2 * size, 4 * size, 4 * size)
          mc.moveTo(size * 0.5, 0)
          mc.arc(0, 0, size * 0.5, 0, 2 * Math.PI)
          mc.fill('evenodd')
        }
        mc.drawImage(image, -size / 2, -size / 2, size, size)
        // Second light multiply pass deepens semi-grey bleed in gobo icons for crisp shafts.
        mc.globalAlpha = 0.45
        mc.drawImage(image, -size / 2, -size / 2, size, size)
        mc.restore()
      }
      mc.restore()

      drawLayout(out, size, state.prism, facet, Math.min(14, blur * 1.4))
      drawLayout(sc, volSize, state.prism, facet, 0)
      texture.needsUpdate = true
      volumeTexture.needsUpdate = true
    },
  }
}

// anchor's local +Z is the optical axis. Angles are the full width in degrees.
export function createProjector(
  scene,
  anchor,
  { angle, maxAngle = angle, candela, radius, reach, map = null, penumbra = 0.28 },
) {
  const atmosphere = createAtmosphere(scene)
  const radians = THREE.MathUtils.degToRad
  const light = new THREE.SpotLight(0xffffff, 0, reach * 2, radians(angle / 2), penumbra, 2)
  light.position.set(0, 0, 0)
  const target = new THREE.Object3D()
  target.position.z = 1
  light.target = target
  light.map = map
  const castsShadow = Boolean(map)
  if (castsShadow) {
    light.castShadow = true
    light.shadow.mapSize.set(512, 512)
    light.shadow.camera.near = 0.04
    light.shadow.camera.far = reach * 2
    light.shadow.bias = -0.0004
    light.shadow.normalBias = 0.015
  } else {
    light.shadow.camera.near = 0.025
  }
  anchor.add(light, target)

  const volumeCookie = map ? (map.userData?.volumeMap ?? map) : null
  const uniforms = {
    ...atmosphere.uniforms,
    radius: { value: radius },
    reach: { value: reach },
    slope: { value: Math.tan(radians(angle / 2)) },
    penumbra: { value: penumbra },
    density: { value: 0 },
    strength: { value: 0 },
    tint: { value: new THREE.Color() },
    beamWorldDir: { value: new THREE.Vector3(0, 0, 1) },
    projectorMap: { value: volumeCookie },
    shadowMap: { value: getDummyShadowTexture() },
    shadowMatrix: { value: new THREE.Matrix4() },
    hasShadowMap: { value: 0 },
    shadowIsDepthTex: { value: 0 },
    shadowTexel: { value: new THREE.Vector2(1 / 512, 1 / 512) },
  }

  const defines = { STEPS: castsShadow ? 28 : 20 }
  if (map) defines.COOKIE = 1
  if (castsShadow) defines.SHADOW_MAP = 1

  const volume = new THREE.Mesh(
    frustumGeometry(radius, Math.tan(radians(maxAngle / 2)), reach),
    new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      uniforms,
      defines,
      vertexShader: volumeVertex,
      fragmentShader: volumeFragment,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      depthTest: false,
      transparent: true,
      side: THREE.BackSide,
      toneMapped: false,
    }),
  )
  volume.layers.set(volumeLayer)
  volume.visible = false
  anchor.add(volume)

  const orientation = new THREE.Quaternion()
  const beamDir = new THREE.Vector3()
  const color = new THREE.Color()
  const color2 = new THREE.Color()
  const entry = {
    light,
    uniforms,
    castsShadow,
    intensity: 0,
    density: 0,
    emissionColor: new THREE.Color(),
  }
  const internal = ambientMeshState.get(atmosphere)
  if (internal) internal.projectors.push(entry)

  return {
    update(emission, density, fullAngle = angle) {
      color.fromArray(emission.rgb)
      entry.emissionColor.copy(color)
      if (emission.rgb2) {
        entry.emissionColor.lerp(color2.fromArray(emission.rgb2), 0.5)
      }
      light.color.copy(map ? cssColor.setRGB(1, 1, 1) : color)
      light.intensity = candela * emission.intensity
      light.angle = radians(fullAngle / 2)

      anchor.getWorldQuaternion(orientation)
      beamDir.set(0, 0, 1).applyQuaternion(orientation).normalize()
      uniforms.beamWorldDir.value.copy(beamDir)

      if (map && light.intensity > 0) {
        // Align the projected cookie and shadow map to the physical roll of the lens.
        light.shadow.camera.up.set(0, 1, 0).applyQuaternion(orientation)
        light.updateWorldMatrix(true, false)
        target.updateWorldMatrix(true, false)
        light.shadow.updateMatrices(light)
      }

      uniforms.slope.value = Math.tan(light.angle)
      uniforms.tint.value.copy(light.color)
      uniforms.density.value = density
      uniforms.strength.value = light.intensity * 0.0055

      entry.intensity = light.intensity
      entry.density = density

      const hasFlux = light.intensity > 0.001 && color.r + color.g + color.b > 0
      const hasMedium = density > 0.0001 || atmosphere.uniforms.nozzleOutput.value > 0.001
      const hitsCeiling = beamDir.y > 0.04
      volume.visible = hasFlux && (hasMedium || hitsCeiling)
    },
  }
}

const plumeVertex = `
  in float radius;
  in float level;
  in float seed;
  out float weight;
  out float worldRadius;
  out float puffSeed;
  out vec3 center;
  out vec4 vClip;
  uniform vec2 targetSize;
  void main() {
    weight = level;
    puffSeed = seed;
    center = (modelMatrix * vec4(position, 1.0)).xyz;
    vClip = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    gl_Position = vClip;
    gl_PointSize = clamp(targetSize.y * projectionMatrix[1][1] * radius / max(0.05, vClip.w), 1.0, 260.0);
    worldRadius = gl_PointSize * vClip.w / max(1.0, targetSize.y * projectionMatrix[1][1]);
  }
`

const plumeFragment = `
  uniform sampler2D opaqueDepth;
  uniform vec2 nearFar;
  uniform vec3 roomMin;
  uniform vec3 roomMax;
  uniform highp sampler3D hazeNoise3D;
  uniform float uTime;
  uniform vec3 airLight;
  uniform vec3 roomScatter;
  uniform vec2 targetSize;
  in float weight;
  in float worldRadius;
  in float puffSeed;
  in vec3 center;
  in vec4 vClip;
  out vec4 fragColor;

  float sceneDepth(vec2 uv) {
    float d = texture(opaqueDepth, uv).r;
    return nearFar.x * nearFar.y / (nearFar.y - d * (nearFar.y - nearFar.x));
  }

  void main() {
    vec2 p = gl_PointCoord * 2.0 - 1.0;
    float r2 = dot(p, p);
    if (r2 >= 1.0) discard;
    vec3 world = center + transpose(mat3(viewMatrix)) * vec3(p.x, -p.y, 0.0) * worldRadius;
    if (any(lessThan(world, roomMin)) || any(greaterThan(world, roomMax))) discard;

    float n = texture(hazeNoise3D, world * 0.95 + vec3(puffSeed * 0.17, -uTime * 0.14, puffSeed * 0.11)).g;
    float gaussian = exp(-3.4 * r2) * (1.0 - smoothstep(0.55, 1.0, r2)) * mix(0.55, 1.35, n);
    float occlusion = smoothstep(0.0, 0.20, sceneDepth(gl_FragCoord.xy / targetSize) - vClip.w + 0.06);

    float belowLines = 1.0 - smoothstep(roomMax.y - 0.26, roomMax.y - 0.10, world.y);
    vec3 lit = vec3(0.025, 0.028, 0.034) + roomScatter * 0.42 + airLight * (belowLines * 0.65);
    fragColor = vec4(lit * weight * gaussian * occlusion, 1.0);
  }
`

// Each puff leaves the nozzle at the current fan velocity and drives the shared
// atmosphere clock and fan-drift vector deterministically from seconds.
export function createPlume(scene, nozzle) {
  const atmosphere = createAtmosphere(scene)
  const count = 48
  const geometry = new THREE.BufferGeometry()
  const positions = new Float32Array(3 * count)
  const radii = new Float32Array(count)
  const levels = new Float32Array(count)
  const ages = new Float32Array(count).fill(10)
  const speeds = new Float32Array(count)
  const seeds = new Float32Array(count)
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  geometry.setAttribute('radius', new THREE.BufferAttribute(radii, 1))
  geometry.setAttribute('level', new THREE.BufferAttribute(levels, 1))
  geometry.setAttribute('seed', new THREE.BufferAttribute(seeds, 1))

  const plume = new THREE.Points(
    geometry,
    new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      uniforms: { ...atmosphere.uniforms, targetSize: { value: new THREE.Vector2(1, 1) } },
      vertexShader: plumeVertex,
      fragmentShader: plumeFragment,
      transparent: true,
      depthWrite: false,
      depthTest: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    }),
  )
  const viewport = new THREE.Vector4()
  plume.onBeforeRender = (renderer) => {
    renderer.getCurrentViewport(viewport)
    plume.material.uniforms.targetSize.value.set(viewport.z, viewport.w)
  }
  plume.layers.set(volumeLayer)
  plume.frustumCulled = false
  nozzle.add(plume)

  const nozzleWorldPos = new THREE.Vector3()
  const nozzleWorldDir = new THREE.Vector3(0, 0, 1)
  const drift = new THREE.Vector3()
  let last = null
  let next = 0
  let remainder = 0
  let serial = 0
  let source = null
  let smoothedOutput = 0

  return (state, seconds, desk) => {
    if (desk !== source || (last !== null && seconds < last)) {
      source = desk
      ages.fill(10)
      levels.fill(0)
      drift.set(0, 0, 0)
      smoothedOutput = 0
      last = null
      remainder = 0
      serial = 0
    }
    const dt = last === null ? 0 : THREE.MathUtils.clamp(seconds - last, 0, 0.15)
    last = seconds

    nozzle.updateWorldMatrix(true, false)
    nozzleWorldPos.setFromMatrixPosition(nozzle.matrixWorld)
    nozzleWorldDir.set(0, 0, 1).transformDirection(nozzle.matrixWorld).normalize()

    const fan = state.fan ?? 0
    const fanSpeed = 0.05 + 0.55 * fan
    drift.addScaledVector(nozzleWorldDir, dt * fanSpeed)
    drift.y += dt * (0.014 + 0.036 * fan)

    const targetOut = state.haze > 0.001 ? state.haze : 0
    const rate = targetOut > smoothedOutput ? 3.5 : 0.65
    smoothedOutput += (targetOut - smoothedOutput) * (1 - Math.exp(-dt * rate))

    atmosphere.uniforms.uTime.value = seconds
    atmosphere.uniforms.hazeDrift.value.copy(drift)
    atmosphere.uniforms.nozzlePos.value.copy(nozzleWorldPos)
    atmosphere.uniforms.nozzleDir.value.copy(nozzleWorldDir)
    atmosphere.uniforms.nozzleOutput.value = smoothedOutput

    remainder += dt
    while (remainder >= 0.07) {
      remainder -= 0.07
      if (state.haze > 0.001) {
        ages[next] = 0
        speeds[next] = 0.14 + 1.35 * fan
        levels[next] = state.haze
        seeds[next] = ++serial * 2.39996
        next = (next + 1) % count
      }
    }

    let visible = false
    for (let i = 0; i < count; i++) {
      ages[i] += dt
      const age = ages[i]
      if (age >= 3.35) {
        levels[i] = 0
        continue
      }
      visible = true
      levels[i] *= Math.exp(-dt * 1.25)
      const phase = seeds[i]
      const forward = ((1 - Math.exp(-age * 0.65)) / 0.65) * speeds[i]
      positions[3 * i] = Math.sin(phase + age * 1.7) * age * 0.10
      positions[3 * i + 1] = age * 0.13 + Math.sin(phase + age * 0.9) * age * 0.04
      positions[3 * i + 2] = forward
      radii[i] = 0.055 + age * 0.25
    }
    plume.visible = visible
    for (const attr of Object.values(geometry.attributes)) attr.needsUpdate = true
  }
}
