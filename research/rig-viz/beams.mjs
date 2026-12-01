// A projector illuminates opaque surfaces in candela. Its volume pass integrates
// single scattering along the camera ray, terminating at that same surface.
import * as THREE from 'three'

const volumeLayer = 1
const atmosphereByScene = new WeakMap()

export function createAtmosphere(scene, room) {
  let atmosphere = atmosphereByScene.get(scene)
  if (!atmosphere) {
    const uniforms = {
      opaqueDepth: { value: null },
      nearFar: { value: new THREE.Vector2(0.03, 40) },
      roomMin: { value: new THREE.Vector3() },
      roomMax: { value: new THREE.Vector3() },
    }
    atmosphere = {
      layer: volumeLayer,
      uniforms,
      setDepth(texture, camera) {
        uniforms.opaqueDepth.value = texture
        uniforms.nearFar.value.set(camera.near, camera.far)
      },
    }
    atmosphereByScene.set(scene, atmosphere)
  }
  if (room) {
    atmosphere.uniforms.roomMin.value.set(-room.width/2, 0, -room.length/2)
    atmosphere.uniforms.roomMax.value.set(room.width/2, room.height, room.length/2)
  }
  return atmosphere
}

const depthFunctions = `
  uniform sampler2D opaqueDepth;
  uniform vec2 nearFar;
  uniform vec3 roomMin, roomMax;
  varying vec4 vClip;
  float sceneDepth(vec2 uv) {
    float d = texture2D(opaqueDepth, uv).r;
    return nearFar.x * nearFar.y / (nearFar.y - d * (nearFar.y - nearFar.x));
  }
`

// A square frustum bounds the circular lens. Four half-spaces bound the ray
// interval tightly even when the camera is inside the cone or behind its lens.
const volumeVertex = `
  varying vec4 vClip;
  varying vec3 localPoint;
  varying vec3 localEye;
  varying vec3 worldPoint;
  void main() {
    localPoint = position;
    localEye = transpose(mat3(modelMatrix)) * (cameraPosition - modelMatrix[3].xyz);
    worldPoint = (modelMatrix * vec4(position,1.)).xyz;
    vClip = projectionMatrix * modelViewMatrix * vec4(position, 1.);
    gl_Position = vClip;
  }
`

const volumeFragment = `
  ${depthFunctions}
  varying vec3 localPoint, localEye;
  varying vec3 worldPoint;
  uniform float slope, radius, reach, density, strength;
  uniform vec3 tint;
  #ifdef COOKIE
  uniform sampler2D projectorMap;
  #endif

  void clipPlane(float origin, float direction, inout float enter, inout float leave) {
    if (abs(direction) < 0.00001) {
      if (origin < 0.) leave = -1.;
    } else {
      float time = -origin / direction;
      if (direction > 0.) enter = max(enter, time);
      else leave = min(leave, time);
    }
  }
  void main() {
    vec3 delta = localPoint - localEye;
    float distanceToBack = length(delta);
    vec3 ray = delta / distanceToBack;
    vec3 worldRay = (worldPoint - cameraPosition) / distanceToBack;
    float enter = 0.;
    vec2 screenUV = vClip.xy / vClip.w * 0.5 + 0.5;
    float leave = min(distanceToBack, sceneDepth(screenUV) * distanceToBack / vClip.w);
    // The medium occupies the garage even when the camera hides a wall or roof.
    for (int axis=0; axis<3; axis++) {
      clipPlane(cameraPosition[axis]-roomMin[axis], worldRay[axis], enter, leave);
      clipPlane(roomMax[axis]-cameraPosition[axis], -worldRay[axis], enter, leave);
    }
    float intercept = radius + slope * localEye.z;
    clipPlane(localEye.z, ray.z, enter, leave);
    clipPlane(reach - localEye.z, -ray.z, enter, leave);
    clipPlane(intercept - localEye.x, slope*ray.z-ray.x, enter, leave);
    clipPlane(intercept + localEye.x, slope*ray.z+ray.x, enter, leave);
    clipPlane(intercept - localEye.y, slope*ray.z-ray.y, enter, leave);
    clipPlane(intercept + localEye.y, slope*ray.z+ray.y, enter, leave);
    if (leave <= enter) discard;
    const int STEPS = 12;
    float stride = (leave-enter)/float(STEPS);
    vec3 radiance = vec3(0.);
    for (int i=0; i<STEPS; i++) {
      float t = enter + (float(i) + 0.5)*stride;
      vec3 p = localEye + t*ray;
      vec2 radial = p.xy / (radius+slope*p.z);
      float r = dot(radial,radial);
      float profile = (1.-smoothstep(.60,1.,r));
      vec3 transmission = tint;
      #ifdef COOKIE
      transmission *= texture2D(projectorMap, vec2(-radial.x,radial.y)*0.5+0.5).rgb;
      #endif
      float attenuation = 1./(0.25+p.z*p.z);
      float extinction = exp(-density*0.115*(p.z+t));
      radiance += transmission * profile * attenuation * extinction;
    }
    // Rayleigh-like angular dependence and mild forward scattering of haze.
    float forward = max(0.,-ray.z);
    float phase = .35 + .30*ray.z*ray.z + .75*pow(forward,8.);
    gl_FragColor = vec4(radiance * strength * density * phase * stride,1.);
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
    image.src = '/gobos/' + path.split('/').map(encodeURIComponent).join('/')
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

// The two wheels occupy successive planes in the optical train. Black on either
// original QLC+ icon blocks the ray. A prism makes three rotated, displaced copies.
export function createGoboWheel(fixedSlots, rotatingSlots) {
  const size = 256
  const mask = canvas(size)
  const projector = canvas(size)
  const mc = mask.getContext('2d')
  const out = projector.getContext('2d')
  const texture = new THREE.CanvasTexture(projector)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.generateMipmaps = false
  texture.minFilter = THREE.LinearFilter
  let previous = ''
  return {
    texture,
    update(state, distance) {
      const still = imageFor(state.staticGobo)
      const wheel = imageFor(state.gobo)
      const focalDistance = 0.7 + 12 * state.focus * state.focus
      const blur = Math.min(13, 5.5 * Math.abs(Math.log(Math.max(0.4, distance) / focalDistance)))
      const angle = Math.round(state.goboAngle * 180) / 180
      const stillAngle = Math.round(state.staticGoboAngle * 180) / 180
      const wheelShake = Math.round((state.goboShakeAngle ?? 0) * 180) / 180
      const facet = Math.round(state.prismAngle * 120) / 120
      const key = [still?.src, wheel?.src, angle, stillAngle, wheelShake, state.prism, facet, Math.round(blur * 4), state.spot.rgb.join(), state.spot.rgb2?.join()].join('|')
      if (key === previous) return
      previous = key
      mc.clearRect(0, 0, size, size)
      mc.save()
      mc.beginPath()
      mc.arc(size/2, size/2, size*.493, 0, 2*Math.PI)
      mc.clip()
      mc.fillStyle = css(state.spot.rgb)
      mc.fillRect(0, 0, size, size)
      if (state.spot.rgb2) {
        mc.fillStyle = css(state.spot.rgb2)
        mc.fillRect(size/2, 0, size/2, size)
      }
      for (const [image, rotation, shake, slots] of [[still, stillAngle, stillAngle, fixedSlots], [wheel, angle, wheelShake, rotatingSlots]]) {
        if (!image) continue
        mc.save()
        // Wheel shake rocks the entire carrier around its off-axis spindle.
        // Adjacent apertures are separated by one slot on the pitch circle.
        // Axial gobo rotation turns the pattern in its own seat.
        const pitchRadius = size / (2 * Math.sin(Math.PI / slots))
        mc.translate(size/2 + pitchRadius * Math.sin(shake), size/2 + pitchRadius * (1-Math.cos(shake)))
        mc.rotate(rotation)
        mc.globalCompositeOperation = 'multiply'
        if (shake) {
          mc.fillStyle = '#000'
          mc.beginPath()
          mc.rect(-2*size,-2*size,4*size,4*size)
          mc.moveTo(size*.5,0)
          mc.arc(0,0,size*.5,0,2*Math.PI)
          mc.fill('evenodd')
        }
        mc.drawImage(image, -size/2, -size/2, size, size)
        mc.restore()
      }
      mc.restore()
      out.fillStyle = '#000'
      out.fillRect(0, 0, size, size)
      out.save()
      out.filter = 'blur(' + blur.toFixed(1) + 'px)'
      if (state.prism) {
        out.globalCompositeOperation = 'lighter'
        out.globalAlpha = .65
        for (let i = 0; i < 3; i++) {
          const rotation = facet + i * Math.PI * 2 / 3
          const x = (.5 + .215 * Math.cos(rotation)) * size
          const y = (.5 + .215 * Math.sin(rotation)) * size
          out.drawImage(mask, x-size*.275, y-size*.275, size*.55, size*.55)
        }
      } else {
        out.drawImage(mask, 0, 0)
      }
      out.restore()
      texture.needsUpdate = true
    },
  }
}

// anchor's local +Z is the optical axis. Angles are the full width in degrees.
export function createProjector(scene, anchor, {angle, maxAngle = angle, candela, radius, reach, map = null, penumbra = .28}) {
  const atmosphere = createAtmosphere(scene)
  const radians = THREE.MathUtils.degToRad
  const light = new THREE.SpotLight(0xffffff, 0, reach * 2, radians(angle / 2), penumbra, 2)
  light.position.set(0, 0, 0)
  const target = new THREE.Object3D()
  target.position.z = 1
  light.target = target
  light.map = map
  light.shadow.camera.near = .025
  anchor.add(light, target)
  const uniforms = {
    ...atmosphere.uniforms,
    radius: {value: radius}, reach: {value: reach}, slope: {value: Math.tan(radians(angle / 2))},
    density: {value: 0}, strength: {value: 0}, tint: {value: new THREE.Color()},
    projectorMap: {value: map},
  }
  const volume = new THREE.Mesh(
    frustumGeometry(radius, Math.tan(radians(maxAngle / 2)), reach),
    new THREE.ShaderMaterial({
      uniforms, defines: map ? {COOKIE: 1} : {}, vertexShader: volumeVertex, fragmentShader: volumeFragment,
      blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false, transparent: true, side: THREE.BackSide, toneMapped: false,
    }),
  )
  volume.layers.set(volumeLayer)
  volume.visible = false
  anchor.add(volume)
  const orientation = new THREE.Quaternion()
  const color = new THREE.Color()
  return {
    update(emission, density, fullAngle = angle) {
      color.fromArray(emission.rgb)
      light.color.copy(map ? cssColor.setRGB(1, 1, 1) : color)
      light.intensity = candela * emission.intensity
      light.angle = radians(fullAngle / 2)
      if (map && light.intensity > 0) {
        // Align the projected cookie to the actual roll of the lens.
        anchor.getWorldQuaternion(orientation)
        light.shadow.camera.up.set(0, 1, 0).applyQuaternion(orientation)
        light.updateWorldMatrix(true,false)
        target.updateWorldMatrix(true,false)
        light.shadow.updateMatrices(light)
      }
      uniforms.slope.value = Math.tan(light.angle)
      uniforms.tint.value.copy(light.color)
      uniforms.density.value = density
      uniforms.strength.value = light.intensity * .0085
      volume.visible = density > .0001 && light.intensity > .001 && color.r+color.g+color.b > 0
    },
  }
}

// Each puff leaves the outlet at its current fan velocity. Existing puffs keep
// dispersing after the pump stops. Depth is tested against the opaque scene.
export function createPlume(scene, nozzle) {
  const count = 36
  const geometry = new THREE.BufferGeometry()
  const positions = new Float32Array(3 * count)
  const radii = new Float32Array(count)
  const levels = new Float32Array(count)
  const ages = new Float32Array(count).fill(10)
  const speeds = new Float32Array(count)
  const seeds = new Float32Array(count)
  geometry.setAttribute('position', new THREE.BufferAttribute(positions,3))
  geometry.setAttribute('radius', new THREE.BufferAttribute(radii,1))
  geometry.setAttribute('level', new THREE.BufferAttribute(levels,1))
  const plume = new THREE.Points(geometry, new THREE.ShaderMaterial({
    uniforms:{...createAtmosphere(scene).uniforms, targetSize:{value:new THREE.Vector2(1,1)}},
    vertexShader:`
      attribute float radius,level;
      varying float weight, worldRadius;
      varying vec3 center;
      varying vec4 vClip;
      uniform vec2 targetSize;
      void main() {
        weight=level;
        center=(modelMatrix*vec4(position,1.)).xyz;
        vClip=projectionMatrix*modelViewMatrix*vec4(position,1.);
        gl_Position=vClip;
        gl_PointSize=clamp(targetSize.y*projectionMatrix[1][1]*radius/max(.05,vClip.w),1.,250.);
        worldRadius=gl_PointSize*vClip.w/(targetSize.y*projectionMatrix[1][1]);
      }`,
    fragmentShader:`
      ${depthFunctions}
      uniform vec2 targetSize;
      varying float weight, worldRadius;
      varying vec3 center;
      void main() {
        vec2 p=gl_PointCoord*2.-1.;
        vec3 world=center+transpose(mat3(viewMatrix))*vec3(p.x,-p.y,0.)*worldRadius;
        if (any(lessThan(world,roomMin)) || any(greaterThan(world,roomMax))) discard;
        float gaussian=exp(-3.8*dot(p,p))*(1.-smoothstep(.64,1.,dot(p,p)));
        float occlusion=smoothstep(0.,.2,sceneDepth(gl_FragCoord.xy/targetSize)-vClip.w+.06);
        gl_FragColor=vec4(vec3(.78,.82,.88)*weight*gaussian*occlusion,1.);
      }`,
    transparent:true, depthWrite:false, depthTest:false, blending:THREE.AdditiveBlending, toneMapped:false,
  }))
  const viewport = new THREE.Vector4()
  plume.onBeforeRender = renderer => {
    renderer.getCurrentViewport(viewport)
    plume.material.uniforms.targetSize.value.set(viewport.z,viewport.w)
  }
  plume.layers.set(volumeLayer)
  plume.frustumCulled=false
  nozzle.add(plume)
  let last = null, next = 0, remainder = 0, serial = 0, source = null
  return (state, seconds, desk) => {
    if (desk !== source) {
      source = desk
      ages.fill(10)
      levels.fill(0)
      last = null
      remainder = 0
    }
    const dt = last === null ? 0 : THREE.MathUtils.clamp(seconds-last, 0, .15)
    last = seconds
    remainder += dt
    while (remainder >= .09) {
      remainder -= .09
      if (state.haze > .001) {
        ages[next] = 0
        speeds[next] = .14 + 1.35 * state.fan
        levels[next] = state.haze
        seeds[next] = ++serial * 2.39996
        next = (next+1) % count
      }
    }
    let visible = false
    for (let i = 0; i < count; i++) {
      ages[i] += dt
      const age = ages[i]
      if (age >= 3.15) { levels[i]=0; continue }
      visible = true
      levels[i] *= Math.exp(-dt * 1.4)
      const phase = seeds[i]
      const forward = (1 - Math.exp(-age * .65)) / .65 * speeds[i]
      positions[3*i] = Math.sin(phase+age*1.8)*age*.09
      positions[3*i+1] = age*.12 + Math.sin(phase+age)*age*.035
      positions[3*i+2] = forward
      radii[i] = .055 + age*.24
    }
    plume.visible = visible
    for (const attr of Object.values(geometry.attributes)) attr.needsUpdate = true
  }
}
